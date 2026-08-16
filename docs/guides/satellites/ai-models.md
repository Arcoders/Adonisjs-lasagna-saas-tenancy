---
title: AI models
description: Ask the model endpoints you configured whether they are actually there, read the answer, and know which failures are yours.
---

# AI models

A model endpoint that is not where your config says it is fails exactly like a vendor
outage: a stream that errors, a circuit that opens, a retry that fails the same way. For a
hosted vendor that ambiguity costs you little, because there is a status page to read. For
a model you run yourself there is nothing else to ask, and the question underneath is much
cheaper than the one the circuit breaker answers: did anything answer at all.

This page covers the reachability check that asks it:

- how to run it, and what one probe actually does
- the eight verdicts it can report, and what each one means you should do next
- why reaching the network is something a doctor **run** grants rather than something a
  check decides, and which callers grant it
- how to give a provider of your own a probe, and what happens to one without

Configuring a self-hosted endpoint in the first place is a different job, and it lives in
the AI guide under [Running a model you host yourself](/guides/satellites/ai#running-a-model-you-host-yourself).
Read that first if `byok_endpoint_blocked` is what brought you here.

## Run it

```sh
node ace tenant:doctor --check=ai_model_endpoint
```

For every registered provider that implements a probe, that performs a single `GET` for
model metadata against the endpoint **the operator configured**, bounded by a three second
deadline, over the same pinned transport a completion uses, carrying the same credential
and the same declared origins.

Everything in that sentence is load-bearing. It asks the configured endpoint rather than
the vendor's public one, because "is vLLM up" has an answer and "is a public vendor up"
mostly has the answer "yes, your network is not". It asks for metadata rather than a
completion, so it costs nothing and answers immediately even while a model server is still
loading weights, which is precisely the state a probe has to be able to see through. And it
dials on the same terms as the real call, so a `401` here predicts a `401` there instead of
being an artefact of how the probe was written.

<Callout type="note" title="It is not admitted by the provider circuit">
A probe is how you find out what the circuit is reacting to, so gating it behind an open
circuit would answer the question with the question. It reserves no quota either. The
guard that keeps request-path code from borrowing it is invariant I9, in
[AI security](/guides/satellites/ai-security).
</Callout>

## Reaching the network is granted per run, not assumed

The doctor's check registry is not only a CLI. `GET /health/report` on the admin surface
runs **every** registered check on every request, so a check that dials a third party would
turn one poll from a monitoring system into one outbound call per configured provider per
poll, forever, with no breaker in front of it and nothing metering it. A satellite author
cannot see that from inside their own check.

So the permission belongs to the run:

| Caller | Probes | Why |
|---|---|---|
| `tenant:doctor` | yes | A human typed it and is waiting for the answer. |
| `tenant:doctor --fix` | yes | Same, including its detect and confirm passes. |
| `tenant:doctor --watch` | **no** | A loop on an interval is the same repeated-polling shape the grant exists to keep away from a third party. |
| `GET /health/report` | **no** | One poll would become one dial per provider, forever. |
| Any other caller of `DoctorService.run()` | **no** | The default is off, and it is read strictly, so a truthy accident never opens the network. |

A run that does not grant it still reports, as `ai_endpoint_not_probed` at `info`. That is
deliberate: a diagnosis that says nothing about an endpoint reads exactly like one that
found nothing wrong with it.

If you are writing a doctor check of your own that needs the network, consult
`ctx.allowNetworkProbes` and report the fact that you did not probe. Do not skip in
silence.

## Reading the verdict

| Code | Severity | What happened | What to do |
|---|---|---|---|
| `ai_endpoint_reachable` | `info` | Something answered, including a non-2xx that is not a gateway status. | Nothing. A `404` lands here too: TGI and some vLLM builds do not serve `/models`, and answering at all was the question. |
| `ai_endpoint_degraded` | `error` | An endpoint you **declared** as your own infrastructure answered `502`, `503` or `504`. | Something is listening and could not reach the model server behind it. Check that the model server is running and that the proxy in front of it points at the port it is actually on. |
| `ai_endpoint_unauthorized` | `error` | The endpoint answered `401` or `403` to the probe, which used the configured credential. | Check the key. If completions still work, that endpoint authorizes the metadata path differently from the completions path. |
| `ai_endpoint_unreachable` | `error` if declared, `warn` otherwise | Nothing answered: refused, reset, a name that does not resolve, or nothing within the deadline. The message tells those two apart. | For a declared origin, the box is down or is not where the config says. For a hosted vendor, this is usually the network in between and there is nothing in this config to change. |
| `ai_endpoint_tls_untrusted` | `error` | Something accepted the connection and the TLS handshake was rejected: an expired or self-signed certificate, a private CA this host does not trust, or plaintext behind an `https:` origin. | The server is **running** — do not restart it. Check the certificate is valid for the name in the config and that this host trusts the issuer; a private CA has to be in this host's trust store. |
| `ai_endpoint_blocked` | `error` | The SSRF pin refused the endpoint. | If the origin is not declared, declare it. If it **is** declared and was still refused, the address was rejected rather than the declaration: check what the name resolves to from this host. |
| `ai_endpoint_unprobed` | `info` | The provider does not implement a probe. | Nothing, unless you wrote that provider. See below. |
| `ai_endpoint_not_probed` | `info` | The run did not grant outbound calls. | Run the command above if you want an answer. |
| `ai_providers_unavailable` | `error` | The provider registry could not be resolved at all. | This is a boot problem, not an endpoint problem. |

### Whose problem is it

Severity follows who can fix it, which is the only rule that survives contact with an
on-call rotation. An endpoint declared in `config.ai.selfHosted.origins` is infrastructure
you run, so silence from it is your box being down and is worth failing a doctor run over.
A public vendor that does not answer is very often the network in between, and a doctor run
that goes red on somebody else's blip is a doctor run that stops being believed.

The declaration is read through the same origin matcher the transport uses, so the check
and the pin cannot end up disagreeing about a trailing slash.

<Callout type="warning" title="An error verdict exits 1">
`tenant:doctor` exits non-zero when any check reports an `error`, so a declared endpoint
that is down or degraded will fail a deploy gate that runs it. That is the intent. If your
CI runs the doctor against an environment where the model server starts independently,
name the checks that gate the deploy explicitly: `--check` is an allow-list (`--check=a
--check=b` runs a and b and nothing else), so there is no way to subtract one check from
the default set. Do that rather than lowering the severity, and list the endpoint check in
your runbook instead, where somebody will read it.

A name that matches no registered check fails the run rather than selecting nothing.
Before, a stale name in a CI gate ran zero checks and exited 0, which is the worst
possible answer: a green deploy gate that examined nothing. `--check=list` prints what is
registered.
</Callout>

## Giving a provider of your own a probe

`probe` is optional on `AIProviderContract`. A provider written against an earlier contract
keeps working and is reported as `ai_endpoint_unprobed` rather than being scored as
unhealthy, because absent means "cannot say", never "down".

If your provider extends `HttpAiProvider`, the shared half is already written. Supply the
path and nothing else:

```ts
// app/ai/my_provider.ts
import { HttpAiProvider } from '@adonisjs-lasagna/ai'
import type { AIProviderProbe, AIStreamRequest, StreamFragment } from '@adonisjs-lasagna/ai'

export default class MyProvider extends HttpAiProvider {
  readonly name = 'my-provider'

  // Whatever your constructor resolved from `cfg.baseUrl`, the same value
  // `endpoint()` builds the completions URL from.
  readonly #baseUrl: string = 'https://models.example.com/v1'

  async probe(signal: AbortSignal): Promise<AIProviderProbe> {
    return this.probeReachability(`${this.#baseUrl}/models`, signal)
  }

  // The members every provider already implements. Adding a probe changes none of
  // them; see "Add a custom provider" in the AI guide for what belongs in each.
  protected endpoint(): string {
    return `${this.#baseUrl}/chat/completions`
  }
  protected headers(): Record<string, string> {
    throw new Error('your auth headers')
  }
  protected requestBody(request: AIStreamRequest, model: string): unknown {
    throw new Error('your wire shape')
  }
  protected parseBody(source: AsyncIterable<Uint8Array>): AsyncIterable<StreamFragment> {
    throw new Error('your dialect parser')
  }
}
```

`probeReachability` dials through the same pinned transport as the stream, carries the
operator's declared origins, and never throws: it returns a verdict. That last part is the
contract, not an implementation detail. A probe that threw would make "the endpoint is not
there" indistinguishable from "the probe is broken", which is the one distinction the whole
check exists to make.

Three rules apply to any probe you write, and each is enforced by a guard rather than by
this paragraph: it must not be admitted by the provider-health circuit, it must not reserve
quota, and it must not run on a request path. A probe on a request path is one extra dial at
the vendor per inbound request, unmetered and with no breaker in front of it.

<Callout type="tip" title="Registering your provider">
A provider registered by the host receives the declared origins through `aiProviderDeps`,
the same way the built-ins do. See
[Add a custom provider](/guides/satellites/ai#add-a-custom-provider).
</Callout>

## What this will not tell you

**That the model is loaded.** `/models` answers out of memory, which is what makes it safe
to probe a server that is still loading weights. A box that answers here can still take a
minute before it completes anything.

**That completions will work.** The probe predicts, it does not promise. It dials the same
origin with the same credential, which is as close as a metadata request gets, and a server
that authorizes its two paths differently will disagree with it.

**Anything about a request-path egress.** The document fetch behind `/ai/ingest` takes a URL
from the caller and stays pinned whatever you declare, so nothing here changes what it can
reach.

And one residual worth knowing before it surprises you at three in the morning. An
`ai_endpoint_blocked` verdict always arrives with the isthmus guard event
`isthmus:guard:outbound_fetch:rejected` (`guard.outbound_fetch`, bug class `ssrf`, severity
`high`), because it is the same transport doing the same job as a request-path egress, and
it emits before it throws. If you alert on that event, a doctor run against a misconfigured
endpoint pages somebody. The verdict and the alert have one remedy between them, so treat
the alert as confirmation rather than as a second incident.

The pairing is exact in the other direction too, and that is deliberate: a connection the
guard permitted and could not complete is reported `unreachable`, not `blocked`, and raises
no guard event. A box being switched off is not an intrusion signal, and the two verdicts
send you to different places.

## Read next

- [AI](/guides/satellites/ai) for the satellite itself, including how to configure a
  self-hosted endpoint and what declaring an origin does and does not buy.
- [AI runbook](/guides/satellites/ai-runbook) for what to do when one of these verdicts
  arrives out of hours.
- [AI security](/guides/satellites/ai-security) for the threat model, the invariants and
  the guard registry.
- [Configuration](/reference/configuration) for `ai.selfHosted.origins` and the provider
  blocks in full.
