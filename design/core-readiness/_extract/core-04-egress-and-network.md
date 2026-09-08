# core-04 — Egress and network: everything that leaves the process

## What I read and how I searched

I read `packages/core/src/utils/safe_fetch.ts` end to end (650 lines, all four modes and both
pinned/non-pinned transports), `packages/core/src/utils/url.ts` end to end (592 lines, every
classifier and both pinned resolvers), `packages/core/src/utils/signals.ts` (64 lines),
`scripts/check-safe-fetch-classification.mjs` end to end, and
`packages/core/tests/@architecture/boundaries/no_raw_outbound_fetch.spec.ts` end to end. I then
read every shipped call site of the seam — `packages/core/src/services/webhook_service.ts`
(`send()` and `truncateBody`), `packages/sso/src/sso_service.ts`,
`packages/crypto/src/services/http_key_provider.ts`, both billing drivers,
`packages/ai/src/validate_config.ts` — plus the specs that claim coverage
(`security_safe_fetch.spec.ts`, `security_safe_fetch_failure_taxonomy.spec.ts`,
`security_safe_fetch_real_egress_pin.spec.ts`, `@integration/fault_injection/safe_fetch_pinning.spec.ts`,
`security_isthmus_guard_emission_matrix.spec.ts`, `@architecture/contracts/public_api_surface.spec.ts`).

Searches run: `fetch(`, `node:https`, `node:http`, `node:net`, `node:dgram`, `child_process`,
`undici`, `axios` across `packages/core/src` (three hits total, all accounted for below); `maxBytes`,
`max_bytes`, `content-length`, `bodyLimit`, `MAX_RESPONSE` across `packages/core/src`;
`isInternalAddressLiteral` / `isLoopbackUrl` / `hostForms` / `allAddressesInternal` /
`resolvePinnedInternalTarget` across every package `src` and the two design trees; `utils/url.js`
re-export sites; `safe-fetch-ok` opt-outs; `validateResolvedHostIsPublic` call sites; the
`exports` map and `typesVersions` of `packages/core/package.json` (read through `node -e`);
the four `api-extractor*.json` configs and `scripts/check-api-report.mjs`. I confirmed URL-parse
and abort-reason behaviour by running Node directly rather than reasoning about it.

## Findings

| # | Finding | Severity | Anchor | Root family | Guard today | What would close it |
|---|---|---|---|---|---|---|
| 1 | The buffered pinned path accumulates the entire response into `chunks` and `Buffer.concat`s it with no cap of any kind, and it is the DEFAULT mode reached from `WebhookService.send()` with a URL a tenant stored, so a receiver that answers with a multi-gigabyte body exhausts the worker heap for every tenant sharing the process. | critical | `packages/core/src/utils/safe_fetch.ts:624-628` | R6-adjacent fold on resources: "a body" and "a body of any size" are the same case | none — `security_safe_fetch.spec.ts` and `security_safe_fetch_failure_taxonomy.spec.ts` never assert on size, and `truncateBody` (`webhook_service.ts:25-28`, cap 4096 chars) runs on an already-resident string at `webhook_service.ts:312`, so it is a storage cap, not a memory one | A byte counter inside the `res.on('data')` loop that destroys the socket and throws a typed refusal past a ceiling. |
| 2 | `SafeFetchOptions` has no byte-ceiling member at all (`method`, `headers`, `body`, `timeoutMs`, `signal`, `trustedHost`, `allowLoopback`, `streaming`, `allowedOrigins`), so on the default buffered path a caller cannot impose one by any means; the only way to bound bytes today is `streaming: true` plus draining the web stream yourself, which is available on exactly two of the four modes. | high | `packages/core/src/utils/safe_fetch.ts:63-124` | R6: the absence of a declared limit is represented as "unlimited" rather than refused | none; control grep for `maxBytes`/`content-length` in `packages/core/src` returns zero hits. The only bounded drain in the repo is `packages/ai/src/services/embedding_ingestion_service.ts:541-556`, written in the satellite because the seam offers nothing | A `maxBytes` option on `SafeFetchOptions` enforced by both transports. |
| 3 | The streaming path is not bounded either: `Readable.toWeb(res)` is handed out with no byte accounting, so "streaming" buys incrementality and cancellability, not a ceiling — each consumer must re-implement the drain, and one already has. | high | `packages/core/src/utils/safe_fetch.ts:617-622` | duplicated-invariant family: the same rule re-derived per consumer | none — the streaming spec at `security_safe_fetch.spec.ts:120` asserts incremental delivery and socket destruction on cancel, never a size stop | Ship the bounded drain beside the seam so the ceiling is written once. |
| 4 | There is no default deadline. When neither `timeoutMs` nor `signal` is given, `combinedSignal` returns `undefined`, `pinnedRequest` passes `signal: undefined` and sets no `timeout` option on `transport()`, so a pinned request to a host that connects and never answers hangs forever holding a socket and the caller's continuation. | high | `packages/core/src/utils/safe_fetch.ts:355-362` and `:583-602`; live call sites that omit `timeoutMs`: `packages/sso/src/sso_service.ts:113-119` (OIDC discovery and the token POST carrying the decrypted client secret), `packages/billing/src/drivers/paddle/paddle_driver.ts:88` and `:238`, `packages/billing/src/drivers/lemon_squeezy/lemon_squeezy_driver.ts:70` and `:262` | R6: an absent deadline is folded into "no deadline" instead of a default | none. The non-pinned modes are accidentally covered by undici's own header/body timeouts; the pinned mode, which is the one for attacker-influenced destinations, is not covered at all | A non-optional default `timeoutMs` on the seam that a caller may raise but not remove. |
| 5 | `isLoopbackUrl` is exported from `utils/url.ts` but re-exported from **no** public subpath: `./safe-fetch` re-exports only `isInternalAddressLiteral` and `validateExternalHttpsUrl`, `./internal` only `validateExternalHttpsUrl` and `validateResolvedHostIsPublic`. A satellite literally cannot import the narrow predicate, so `design/ai-rebuild/05-egress.md`'s D1-I2 fix ("re-point `residency_gate.ts:113` at core's `isLoopbackUrl`") cannot be executed without touching core. | high | `packages/core/src/utils/url.ts:387` (definition); `packages/core/src/utils/safe_fetch.ts:18` and `packages/core/src/internal.ts:85` (the two re-export sites, neither carries it) | R4: a control that is written, documented and tested, and then read by nobody outside its own module | none — `@architecture/contracts/public_api_surface.spec.ts` lists `safeFetch`, `SafeFetchError` and `TRUSTED_FETCH_HOSTS` only to assert they stay OFF the root barrel; it holds no positive inventory of `/safe-fetch` | Re-export `isLoopbackUrl` from `./safe-fetch` beside the predicate it is meant to be contrasted with. |
| 6 | The naming and docblocks are what misled the careful reader. `isInternalAddressLiteral` is named and documented in general-purpose terms ("loopback or a private range", "exported because a caller that validates configuration at BOOT needs the same answer") while `isLoopbackUrl` is documented as webhook machinery ("Scopes the webhook delivery escape hatch"), so the general-sounding name is the broad one and the narrow one reads as single-purpose. The two also differ on two axes at once — breadth (internal vs loopback) and input type (address literal vs URL string) — and neither name signals the second axis; there is no `isLoopbackAddressLiteral` and `classifyIpLiteral` is module-private (`url.ts:461`). Under a local-only residency mode the wrong reach reports every RFC1918 endpoint as loopback. | high | `packages/core/src/utils/url.ts:266-279` against `:378-398`; the consequence is recorded at `design/ai-rebuild/COVERAGE.md:93` | R4 plus a naming fold: the narrow control exists and its docblock steers readers away from it | none. `packages/ai/src/validate_config.ts:2514` and `:2598` are the two shipped uses and both genuinely want the broad predicate, so no scan can see the near miss | Cross-reference the two docblocks explicitly ("for loopback only, use X"), and expose a loopback predicate at the same input granularity. |
| 7 | `isLoopbackUrl` answers `false` for input it could not parse, so "this is not loopback" and "I could not read this" are one value. Verified in Node: `new URL('127.0.0.1')` and `new URL('::1')` throw (caught at `:392-394`, returns false), and `new URL('localhost:11434')` parses with `hostname === ''` (returns false at `:396-397`) — and `localhost:11434` is exactly the spelling an operator writes for a local model server. | medium | `packages/core/src/utils/url.ts:387-398` | R6 | none | Return a three-state verdict, or refuse an unparseable input instead of answering "no". |
| 8 | `hostForms` — whose own docblock says "the whole bug class here is using one where the other belongs" — is exported from `url.ts` but reachable on no subpath, so satellites hand-roll the bracket and root-label stripping it owns. Two shipped sites do it inline: `packages/ai/src/validate_config.ts:2512` and, per its own comment, `residency_gate.ts`. | medium | `packages/core/src/utils/url.ts:446-451`; hand-rolled copy at `packages/ai/src/validate_config.ts:2512` | R4 — the canonical normalizer exists and cannot be consumed, so the rule is re-derived per caller | none | Put `hostForms` on `./safe-fetch` next to the predicates that consume it. |
| 9 | The failure taxonomy does not exist on two of the four modes. `trustedHostFetch` and `loopbackFetch` call the global `fetch` with no `try`/`catch`, so a DNS failure, a refused connection or a TLS rejection there rejects with undici's raw `TypeError: fetch failed` — no `kind`, no `retryable`, `instanceof SafeFetchError` false, `isPinRefusal` false. The class docblock at `:147-154` states the class carries all four kinds; for `trustedHost` (every Paddle and Lemon Squeezy call) that is untrue. | high | `packages/core/src/utils/safe_fetch.ts:510` and `:517` | R6: "the guard refused it", "the box is down" and "the certificate is bad" arrive as one untyped rejection | inert for this case — `scripts/check-safe-fetch-classification.mjs` counts `instanceof SafeFetchError` against decisions in *callers* and cannot see that the seam never throws that class here; `security_safe_fetch_failure_taxonomy.spec.ts:110-190` drives only the pinned transport | Wrap both non-pinned calls in the same `classifyTransportFailure` mapping the pinned path uses. |
| 10 | Two more unclassified escapes from the pinned path itself: a mid-body transport error rejects with the raw Node error (`res.on('error', reject)` passes it straight through, bypassing `classifyTransportFailure`), and a synchronous throw out of `transport(...)` — Node's `ERR_INVALID_CHAR` on a caller-supplied header value, for instance — rejects the executor's promise with a bare `TypeError`. | medium | `packages/core/src/utils/safe_fetch.ts:633` and `:584` | R6 | none — the taxonomy spec's transport group covers connect-time failures only | Route both through the same classifier as `req.on('error')`. |
| 11 | A deadline expiry and a caller cancellation are the same value: both surface as `code: 'request_aborted'`, `kind: 'aborted'`, `retryable: false`. The discriminator is present and discarded — Node attaches `signal.reason` as `err.cause`, and `AbortSignal.timeout` sets a `TimeoutError` there while `onRequestDisconnect` sets a plain `Error('client_disconnect')` (`signals.ts:55`) — but `classifyTransportFailure` reads only `err.name` and `err.code`. "Our budget was too short, retry with more" and "the client hung up, do nothing" get one label, and `retryable: false` is wrong for the first. | medium | `packages/core/src/utils/safe_fetch.ts:197-199` | R6 | inert for this case — `security_safe_fetch_failure_taxonomy.spec.ts:27-42` asserts that both the `AbortError` name and the `ABORT_ERR` code classify identically, i.e. it *pins* the fold | Split the deadline case out by reading `err.cause`. |
| 12 | Every socket-level failure collapses into one code. `ECONNREFUSED`, `ECONNRESET`, `EHOSTUNREACH`, `ENETUNREACH`, `ETIMEDOUT` and (on the non-pinned modes) `ENOTFOUND` all return `code: 'network_error'`, `kind: 'transient'`; `url_dns_failure` exists only as a pre-connect verdict from the resolvers and never from the transport. An operator reading a persisted `network_error` cannot tell "nothing is listening on that port" from "your DNS is broken" from "the far side reset us mid-transfer". | medium | `packages/core/src/utils/safe_fetch.ts:203` | R6 | none — the taxonomy spec asserts a dead port is `transient` and retryable, which this satisfies | Map the distinct Node codes onto distinct `code` values under the existing `transient` kind. |
| 13 | `res.statusCode ?? 502` folds "the response carried no status" into a real, meaningful gateway status, so a malformed response is indistinguishable downstream from an upstream 502 — including in `webhook_service.ts:311`, which persists it as the delivery's `statusCode`. | low | `packages/core/src/utils/safe_fetch.ts:604` | R6 | none | Treat a missing status as a transport failure rather than as a status. |
| 14 | Non-2xx is outside the taxonomy entirely: `SafeFetchFailureKind` has four members and none of them is "the server answered and said no", because `safeFetch` resolves the `Response`. The seam's own docblock asserts "every caller treats a 3xx as a terminal failure" — true today (`webhook_service.ts:301-309`, `http_key_provider.ts:78`, and `!res.ok` in both billing drivers) but enforced by nothing, so the not-following is structural while the treating-it-as-terminal is advisory. | low | `packages/core/src/utils/safe_fetch.ts:137-145` and `:629-631` | R4: the "redirects are never followed" posture is stated at the seam and depended on at four call sites with no mechanism between them | none for the caller half; the not-following half IS enforced (`redirect: 'manual'` at `:373` with no caller override — `SafeFetchOptions` has no `redirect` member — and the pinned transport cannot follow at all) | A guard that every `safeFetch` caller branches on 3xx, or a `throwOnRedirect` option. |
| 15 | `guard.outbound_fetch` fires on only some refusals. The pinned and declared-origin paths emit for every structural rejection (`:473`, `:529`), and the trusted-host path emits for `host_not_trusted` (`:499`) — but its `url_invalid` and `url_must_be_https` refusals throw silently, so a subscriber to the guard bus sees a partial record of what core refused to dial. | medium | `packages/core/src/utils/safe_fetch.ts:490` and `:493` (silent) against `:499` (emits) | R4: the guard event is registered, documented in the isthmus registry with a severity and a review date, and not emitted from every site that refuses | inert for this case — `security_isthmus_guard_emission_matrix.spec.ts:214-221` holds exactly one trip recipe per guard id (`safeFetch('https://10.0.0.1/x')`), so it proves the id CAN fire and can never see a throw site that does not fire it | Emit from every refusal throw in the file. |
| 16 | The single-seam guard is narrower than its own claim. `no_raw_outbound_fetch.spec.ts` walks `packages/*/src` only — `apps/`, `examples/`, and a package's non-`src` directories such as `packages/ai/providers/` are outside its corpus; its import regex `/from\s+['"]node:https?['"]\|require\(...\)/` misses the bare specifier `from 'https'` and `await import('node:https')`; it does not look at `node:net`, `node:tls` or `node:dgram` at all; and any file can leave the corpus with a free-text `// safe-fetch-ok:` comment on an adjacent line. No live violation exists today (I grepped `apps/` and `examples/api/app`, and `packages/ai/providers/ai_provider.ts:32` correctly imports the seam), so this is a weakness, not a breach. | medium | `packages/core/tests/@architecture/boundaries/no_raw_outbound_fetch.spec.ts:21`, `:32`, `:39` | guard-scope family: the corpus is narrower than the rule it advertises | this IS the guard; it is partly inert as described | Widen the walk past `packages/*/src`, add the bare and dynamic import forms, and require a reason on the opt-out the way `check-no-silent-catch.mjs` does. |
| 17 | Two sibling validators reach opposite verdicts on the same event. `validateResolvedHostIsPublic` swallows a resolution error and returns `null` (allow), documented as deliberate; `resolvePinnedHttpsTarget` returns `url_dns_failure` (refuse) on the identical input. The fail-open one is the sole pre-flight gate SSO applies to `token_endpoint`/`jwks_uri` at `sso_service.ts:134-136`. Defense in depth still holds because the actual dial goes through the fail-closed resolver, but the two published guards disagree about the same DNS failure. | medium | `packages/core/src/utils/url.ts:113-115` against `:181-185` | fail-open-versus-fail-closed split across sibling guards | `scripts/check-no-silent-catch.mjs` exists but is scoped to eleven named plugin files (`:24-34`) and does not cover `utils/url.ts`; the catch here would otherwise be flagged as a swallow | Return a distinct "could not resolve" verdict and let each caller pick its posture. |
| 18 | The entire egress public surface has no api-extractor golden. There are four configs — `api-extractor.json` (`build/src/index.d.ts`), `.mixins`, `.plugin`, `.sdk` — and `safeFetch`, `SafeFetchOptions`, `SafeFetchError`, `SafeFetchFailureKind`, `isPinRefusal`, `classifyTransportFailure`, `connectionFailureReason`, `matchesDeclaredOrigin`, `pinnedLookup`, `pinnedLookupAll` and `TRUSTED_FETCH_HOSTS` are on `./safe-fetch`, which no config names. A signature change or a removal on the one surface both satellite rebuilds are pinned to is invisible to the gate. | high | `packages/core/api-extractor*.json` (four files, entry points at `:12`, `:10`, `:10`, `:9`); `packages/core/package.json` `exports['./safe-fetch'] = './build/src/utils/safe_fetch.js'`; `scripts/check-api-report.mjs:36-47` (it enumerates configs, so a subpath with no config is skipped, not failed) | R4: the golden mechanism exists and is not pointed at the surface that matters most here | `scripts/check-api-report.mjs` runs and passes; it is silent on `/safe-fetch`, `/internal`, `/services`, `/health`, `/config` and `/signals` by construction | Add `api-extractor.safe-fetch.json` and commit its golden. |
| 19 | The seam's own protective header is caller-overridable while the identity header is not: `'accept-encoding': 'identity'` is written first and `...(opts.headers ?? {})` is spread over it, whereas `'host'` is written after the spread and cannot be overridden. A caller that passes `accept-encoding: gzip` gets a `Response` built from undecoded bytes carrying a `content-encoding: gzip` header, and `.json()`/`.text()` on it returns garbage rather than failing. | low | `packages/core/src/utils/safe_fetch.ts:560-578` | precedence inconsistency between two headers the seam owns | none | Write both seam-owned headers after the caller spread. |
| 20 | Multi-valued response headers are folded with `', '`, which is not valid for `Set-Cookie`: `outHeaders.set(k, v.join(', '))` destroys the boundary between cookies whose `Expires` attribute itself contains a comma. No core caller reads `Set-Cookie` from a pinned response today, so this is latent. | low | `packages/core/src/utils/safe_fetch.ts:606-609` | lossy normalization of a multi-valued field | none | Append rather than join, or special-case `set-cookie`. |
| 21 | `health:check` exits 0 when the audit could not run. `#runAudit` returns `null` for every failure — npm absent, the registry unreachable, `execFileSync`'s default 1 MiB `maxBuffer` exceeded on a large tree, unparseable JSON — and `run()` computes `const blocking = audit ? countAtOrAbove(audit, 'high') : 0`, so a command whose stated job is to fail on high/critical advisories reports success when it did not look. It logs a warning, but the exit code is what CI reads. | high | `packages/core/src/commands/health_check.ts:75` (the fold) and `:98-108` (`#runAudit` returning `null` for four different reasons) | R6 | none — `security_supply_chain_audit.spec.ts` covers the pure `parseNpmAudit`/`countAtOrAbove` helpers and asserts nothing about the command's exit code; grep for `exitCode` in that spec returns zero hits | Exit non-zero when the audit could not be performed, distinct from the clean-result exit. |

## Notes

### Searched and found clean

Core's egress surface is genuinely narrow and the SSRF core of it is strong; the findings above are
almost all about what happens *after* the address is chosen, not about the address choice.
Specifically clean:

- **No second egress path.** Grepping `packages/core/src` for `fetch(`, `node:https`, `node:http`,
  `node:net`, `node:dgram`, `child_process`, `undici`, `axios` and `got(` returns exactly three
  hits: `safe_fetch.ts` itself, `isIP` from `node:net` in `url.ts`, and `execFileSync` in
  `health_check.ts`. `TelemetryService` has no network surface at all; audit destinations
  (`audit_log_service.ts:86-90`) are host-registered callbacks bounded by `executeExtension`, not
  core-issued requests.
- **The pin itself.** Single resolution then a custom `lookup` that ignores the hostname
  (`safe_fetch.ts:315-353`), the whole validated set handed to Happy Eyeballs rather than one
  arbitrary record, SNI and `Host` on the original name, and `pinnedRequest` shared by both pinned
  paths so the two cannot drift. I could not find a way for a second resolution to occur between
  validation and connect.
- **The address classifier.** IPv4-mapped and IPv4-compatible IPv6, NAT64/6to4/Teredo transition
  prefixes, ambiguous numeric encodings, the root-label distinction between the matching form and
  the resolving form, and `fd00:ec2::254` (the IPv6 metadata endpoint inside ULA) are all handled
  with reasons written down. `allAddressesInternal` fails closed on an empty record set. I looked
  for a bypass and did not find one.
- **Redirect following.** Structurally impossible on both pinned paths (`node:http` does not
  follow), and `redirect: 'manual'` on both non-pinned paths with no caller-reachable override,
  since `SafeFetchOptions` has no `redirect` member. Finding 14 is about the caller-side half only.
- **Declared origins.** `matchesDeclaredOrigin` compares parsed origins, rejects the `'null'`
  origin, and is evaluated before the loopback hatch so a more permissive flag combination cannot
  throw; a declared origin that resolves public is refused by `resolvePinnedInternalTarget`. The
  feature does not widen the pin.
- **`check-safe-fetch-classification.mjs`** is a well-built guard: it derives its corpus from
  `git ls-files` rather than a path prefix, it has an explicit anti-inert clause that fails on an
  empty corpus or on a corpus that stopped reaching core/crypto/ai, and its own header states
  honestly that the count is a floor and names the sharper AI-side rule. Nothing I found is a
  defect *in* that script; finding 9 is a case it structurally cannot see.
- **Isthmus emission under load** is covered by dedicated specs
  (`security_isthmus_emit_never_breaks_reject_path.spec.ts`, `security_isthmus_emit_chaos.spec.ts`),
  so I did not re-derive it.
- **Docs.** `docs/guides/security.md:30` and `docs/reference/production-checklist.md:50` describe
  the pin, the trusted-host allowlist and the redirect posture accurately, and claim no byte cap and
  no default timeout. There is no doc/code drift to report on the two biggest gaps.

### Could not verify

- Whether a real deadline expiry on the pinned path reaches `classifyTransportFailure` as
  `name: 'AbortError'` (finding 11's premise). I verified in Node that `AbortSignal.timeout` sets
  `reason.name === 'TimeoutError'` and that a manual `controller.abort(new Error(...))` sets
  `reason.name === 'Error'`, and I read Node's contract that `addAbortSignal` wraps the reason as
  the `cause` of an `AbortError`; I did not drive a real socket to observe it. If Node instead
  surfaced the reason directly, the fold in finding 11 would be narrower than stated — the
  discarded-discriminator point stands either way.
- Whether `npm audit --json` actually exceeds `execFileSync`'s 1 MiB default `maxBuffer` on this
  repository. I did not run it. That is one of four routes to `null` in finding 21 and the finding
  does not depend on it.
- Severity of finding 1 as *critical* rests on `WebhookService` delivering to a URL a tenant
  controls. I read the write path (`registerWebhook` validates the URL) but did not trace every
  administrative route that can set `hook.url`, so "attacker-influenced" is the seam's own
  characterisation of that destination class, which I take at its word.
- I did not attempt to execute any suite; every claim above is from reading source, reading guard
  scripts, and two small direct Node probes (URL parsing, abort reasons).

### If only three could be fixed

1. **Findings 1 and 2 together — the missing byte ceiling.** It is the shared root under both of the
   AI design's out-of-memory defects, it is reachable from a tenant-controlled destination on the
   default mode, and no satellite can fix it from outside core. Everything else on this list
   degrades an operator's diagnosis; this one ends the process.
2. **Findings 5 and 18 together — the surface the rebuilds are pinned to.** `isLoopbackUrl` being
   unreachable on any subpath makes a prescribed fix in `design/ai-rebuild/05-egress.md`
   unexecutable without touching core, and `/safe-fetch` having no api-extractor golden means the
   next change to that surface — including the one that closes finding 5 — lands with no gate
   behind it. These two decide whether "execute without touching core" is even available.
3. **Finding 4 — no default deadline.** Four shipped call sites across three packages already omit
   `timeoutMs`, one of them the OIDC token POST that carries a decrypted client secret. A seam whose
   safe behaviour depends on every caller remembering an optional field has already demonstrated, in
   this repository, that callers do not.
