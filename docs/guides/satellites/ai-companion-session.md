---
title: AI companion session
description: Hand a document from a phone into a session the desktop already has open — a single-use pairing token, an SSE channel that survives a tunnel drop, and no table to sweep.
---

# AI companion session

A user is at a desk with a form on screen and a paper invoice in their hand. The
desktop has no camera worth the name; the phone in their pocket does. A companion
session is the handoff: the desktop opens a channel and shows a QR code, the phone
posts one payload, and the bytes arrive on the desktop's open stream. What the
desktop then does with them — send them to an extraction, attach them to a record,
show them for confirmation — is your application's decision, not this satellite's.

This page covers:

- the [three requests](#the-three-requests) that make up a handoff
- what [the desktop](#the-desktop-side) does, including resuming after a drop
- what [the phone](#the-phone-side) does, and why the token is where it is
- the [security posture](#the-security-posture): two capabilities, and what each one can do
- the [bounds](#bounds) on payloads, sessions and concurrent streams
- what [an operator can see](#operating-it) when a scan does not arrive
- the [honest limits](#honest-limits)

<Callout type="note" title="No table, and no sweep">
A session is a short-lived token and one payload, which is what Redis with a TTL is
for. There is no migration to run and nothing to purge on a schedule: an abandoned
session is gone within its own TTL because nothing renewed it. The longest a session
can live is the retention bound this package publishes for everything it writes.
An erasure somebody asks for is a different thing, and it is covered:
[on request](#erasure-on-request).
</Callout>

## The three requests

```
desktop                          satellite                      phone
  |  POST /ai/companion  ------------>|
  |<---- SSE: ready {sessionId, token, expiresAt}
  |  (renders a QR pointing at YOUR page, carrying the token)
  |                                   |<--- POST /ai/companion/handoff
  |                                   |     x-ai-companion-token: <token>
  |<---- SSE: payload {rev, mediaType, data}
```

`POST /ai/companion` is a normal AI route: it runs your middleware chain, resolves
the tenant the way every other request does, and requires a principal. It answers
with an SSE stream rather than JSON, and the first frame carries everything the
desktop needs to build the QR.

`POST /ai/companion/handoff` is the phone's, and it is the only route in this
satellite reachable without your auth chain. It authenticates with the pairing token
and nothing else. It is mounted outside the guarded group, under a middleware chain
you declare, because the phone's request has no session, no auth header and no
principal for your ordinary chain to work with.

## The desktop side

```ts
const response = await fetch('/ai/companion', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({}),
})

// Standard SSE reading; the satellite stamps monotonic ids on every frame.
for await (const frame of readSse(response.body)) {
  if (frame.event === 'ready') {
    const { sessionId, token, handle, expiresAt } = JSON.parse(frame.data)
    // `token` is present only when this request OPENED a session. A resume carries
    // none, because a second live pairing token for one session is a second phone
    // that can overwrite the first one's document.
    if (token) showQr(`https://app.example.com/scan?s=${sessionId}&t=${token}`)
    localStorage.setItem('companion.handle', handle)
  }
  if (frame.event === 'payload') {
    const { rev, mediaType, data } = JSON.parse(frame.data)
    if (rev > lastRenderedRev) render(mediaType, data)
  }
}
```

Two things in that snippet are load-bearing.

**The QR points at your page, not at the satellite.** The satellite cannot build that
URL: which host, which path, and how the tenant is identified are all yours, and a
`tenantHeaderKey` deployment cannot put a tenant in a QR at all. Your page reads `s`
and `t` from its own query string and calls the handoff.

**`handle` is not `sessionId`.** The handle is what the desktop keeps to resume; the
session id is what the phone gets. They are different values on purpose, and the
[security posture](#the-security-posture) below is why.

### Resuming after a drop

A phone on a train loses its tunnel; a laptop lid closes; a load balancer recycles a
connection. Reconnect with the handle and the last id you saw:

```ts
await fetch('/ai/companion', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'last-event-id': String(lastId) },
  body: JSON.stringify({ handle: localStorage.getItem('companion.handle') }),
})
```

The satellite re-emits the payload if the session has one, every time, and the frame
carries a `rev` so your client can tell a re-emit from a new scan. That direction is
deliberate: an ambiguous case delivers the document again rather than reasoning about
what the last connection managed to write to a socket that is now gone.

<Callout type="warning" title="De-duplicate on `rev`, not on the SSE id">
SSE ids count frames on one connection. `rev` counts payloads in the session, and it
is the only number that means the same thing across a reconnect.
</Callout>

## The phone side

Your page holds the token in memory and sends it as a header:

```ts
await fetch('/ai/companion/handoff', {
  method: 'POST',
  headers: {
    'x-ai-companion-token': token,
    'x-ai-companion-session': sessionId,
    'content-type': 'application/json',
  },
  body: JSON.stringify({ data: base64OfThePhoto }),
})
```

The payload is base64 inside a JSON body, the same shape `/ai/extract` takes its
images in, and the reason is what it does to your middleware chain: the handoff needs
its own chain (see below), and a plain JSON parser with a byte limit is something you
can write in one line. `ai.companion.payloadMaxBytes` bounds the DECODED bytes, so
budget about a third more for the request itself.

The token reaches the phone inside a URL, because a QR code is a URL and there is no
other way to hand a credential to a device the desktop cannot talk to. That hop is
why the token is single-use and dies in two minutes. What the satellite does not do
is add a second exposure on the hop it owns: by the time your page posts, it is
running JavaScript with the token already in memory, so it travels in a header rather
than on a request line every default access-log format records.

<Callout type="warning" title="The handoff chain is yours, and it owes a body limit">
`multitenancyAiRoutes({ companion: { handoffMiddleware } })` is required when the
companion routes are mounted. Give it a chain that parses a JSON body and caps it at
or above `ai.companion.payloadMaxBytes` plus base64 overhead. Cap it: the satellite
refuses an over-length payload, but by then your parser has already read every byte.
This is also the chain that stands in for the auth middleware the other AI routes run,
so anything you want in front of an anonymous request belongs here.
</Callout>

## The security posture

A session hands out two capabilities, and they are deliberately different things.

| | Pairing token | Session handle |
|---|---|---|
| Who holds it | the phone | the desktop |
| What it does | write one payload, once | read the session's stream |
| How long | 2 minutes, and burned at first use | the session's life |
| Where it travels | a URL, then a header | a request body only |
| If it leaks | it addresses a key that is already deleted | it is worthless without the principal it was minted for |

The token carries no claims: it names no tenant and no person, and a copy lifted from
a log resolves to a key the first legitimate use already deleted. That burn is one
atomic delete and it happens **before** the payload is written, so a replay can never
overwrite a scan that already landed.

The handle is `<sessionId>.<mac>` and both halves are demanded, with the MAC bound to
the principal that opened the session. This matters more than it looks: without it, a
session id read out of one access-log line would be a read handle on somebody's
scanned document for anyone whose principal your deployment accepts. It is the same
shape conversation memory already uses for the same attack.

**The bytes decide the media type.** The declared `Content-Type` is checked against
what the leading bytes actually are, and what is stored and delivered is the detected
type. A name is whatever the client typed.

<Callout type="warning" title="The handoff is outside your membership gate">
`authorizeAIAccess` guards every other AI route. It cannot guard this one: there is
no principal on the phone's request. Wire `ai.companion.authorizeHandoff` instead —
it runs after the token is burned and the session is read, so it is handed a session
that exists and the owner it belongs to. Mounting without it requires
`acknowledgeNoCompanionGate: true`, so the posture is a decision somebody wrote down
rather than a gap nobody noticed.
</Callout>

## Bounds

| Option | Default | Ceiling | Caps |
|---|---|---|---|
| `sessionTtlMs` | 300000 | 360000 | How long a session stays open. |
| `tokenTtlMs` | 120000 | 300000 | How long the pairing token is spendable. Must stay below the session TTL. |
| `maxStreamsPerUser` | 2 | 8 | Concurrent companion streams one principal holds, across replicas. |
| `payloadMaxBytes` | 262144 | 1048576 | Bytes one payload may carry, before base64. |
| `handoffPerMinute` | 12 | 240 | Handoff attempts per minute, per tenant and session. |

The stream cap counts across replicas, not per pod, because a per-pod cap in a
four-replica deployment is four times the number you wrote. It never admits more than
the cap; under a simultaneous race across replicas at exactly the cap it may refuse
one stream that would have fit, which is the safe direction for a control whose job
is to bound sockets.

## Operating it

Every companion request writes an audit row, so "my scan did not arrive" has an
answer after the Redis state is gone:

```bash
node ace tenant:ai:audit --op=companion
```

Three rows tell the three stories apart: a refused handoff, an accepted one, and the
delivery. If the phone never posted there is no handoff row at all.

| Signal | What it means |
|---|---|
| `ai_companion_session_endings_total{outcome="expired"}` climbing | Sessions open and nothing is posted. Usually a QR your page is building wrong. |
| `ai_companion_payloads_total{outcome="unreadable"}` climbing | A rolling deploy is in flight and one build wrote an envelope the other cannot read. It should subside as the rollout finishes. |
| `ai_companion_bus_total{outcome="reconciled"}` climbing | Pub/sub is not delivering on this pod and the heartbeat's reconcile read is doing the work instead. Delivery still happens, roughly a heartbeat late. |
| `guard.ai_companion_token_invalid` | A token was presented that does not resolve. Alert on the **counter**, not the event: this guard is `count-only` precisely because it fires on an endpoint anybody can reach. |

### Erasure on request

TTLs answer "this will not accumulate". They do not answer "erase mine now", so the
companion session is a step of the GDPR purge like every other store:

```bash
node ace tenant:ai:purge --tenant=<id> --principal=<userId>   # one person
node ace tenant:ai:purge --tenant=<id> --force                # the whole tenant
```

A tenant purge sweeps three key families: the session records, the pairing tokens and
the per-principal stream leases. A per-user purge reads the session records to find
that person's, because the key layout is forced by what the phone can know: it holds a
tenant, a session id and a token, and can never know who owns the session, so the owner
lives inside the record rather than in the key.

Two things it deliberately does not do, both worth knowing before an audit asks:

- **Pairing tokens are erased at tenant scope only.** A token record is the value `1`
  under a key made of a random session id and a MAC of a random nonce. It names nobody,
  it links to nobody once the record holding the owner is gone, and it expires within
  the token TTL. After a per-user erasure it addresses a session that no longer exists
  and resolves to a clean `companion_token_invalid`.
- **The erasure mark survives the sweep that wrote it.** A purge stamps a high-water
  mark first, so a handoff already in flight while the sweep runs is dropped rather than
  re-filling a record about to be deleted. Deleting that mark along with everything else
  would reopen the window it exists to close.

The narrower race, a handoff that had already read its record before the mark was
written, is closed by the write itself: the payload write is update-only, so it cannot
re-create a key an erasure has removed.

## Honest limits

**A companion payload is bounded, never inspected.** The output DLP rail covers model
output; these bytes are a document your user deliberately sent, and running a detector
walk over base64 would cost bytes for no signal. If a payload must be inspected before
anyone sees it, that is your `authorizeHandoff` hook's job.

**The satellite does not build your QR, resize your photograph, or OCR anything.** It
moves bytes from one device to a session on another, with a bound and an audit row at
each end. The extraction that reads them is [a separate call](/guides/satellites/ai)
you make with the payload in hand.

**Delivery is at-least-once.** Every ambiguous case re-emits, which is why the frame
carries `rev`.

**A stream is delivered by the pod holding it.** Pub/sub is a latency optimisation,
not the source of truth: if a subscriber drops, the heartbeat's reconcile read still
delivers the payload within about one heartbeat, and the metric above says it is
happening.

## Read next

- [AI](/guides/satellites/ai) — the gateway itself: chat, extraction, cost and audit.
- [AI security](/guides/satellites/ai-security) — the guard catalogue and the threat model this feature is judged against.
- [AI runbook](/guides/satellites/ai-runbook) — what to do when one of the signals above fires.
- [Configuration reference](/reference/configuration) — every `ai.companion` option with its bound.
