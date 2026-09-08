# 09 Provider health: a breaker that can actually see the provider (Wave 7)

STATUS: Bundle II, Wave 7. Shipped. Read `00-foundation.md` first; where this disagrees with it,
the foundation is right.

## 1. What already shipped

`StreamExtensionService.#preflight` has always run a breaker before reserving budget, and the
wiring is real: `AiProvider` resolves core's `CircuitBreakerService` and hands it to the spine.
A tenant whose database is unreachable is refused before any spend, which is a legitimate and
useful pre-flight.

The satellite also already refuses well when a provider fails a single call. A non-2xx head
becomes a typed `AIException` before the first byte, so a 429 surfaces as `rate_limited` and a
5xx as `provider_unavailable`, each with its own pinned status and retryability. The reserve
and settle rails mean a failed call is charged for what it actually produced.

## 2. The gap

Core's breaker probes `SELECT 1` against the tenant's Postgres
([circuit_breaker_service.ts:96-102](../../packages/core/src/services/circuit_breaker_service.ts#L96-L102)).
It answers "is this tenant's database alive". It cannot observe an LLM, and it was never meant
to. So the satellite had no memory of provider outcomes at all: every request against a vendor
that had been failing for ten minutes still resolved a provider, still passed the residency
gate, still consumed a rate-limit hit, still reserved its worst-case tokens, and still opened a
socket, before failing exactly the way the previous hundred had.

That is the whole gap. Not "we handle failures badly", but "we have no idea this is the
hundredth one".

Two smaller things ride along with it. A refusal we make and a failure they have looked
identical in the logs, because both surfaced as `provider_unavailable`. And a client had no way
to know how long to back off, because nothing knew.

## 3. The mitigation

### 3a. A second breaker, keyed on the credential

`src/services/provider_circuit.ts` is an AI-owned circuit observed from real egress outcomes.
Core's breaker stays exactly where it is; the two answer different questions and refuse with
different codes so an operator can tell them apart.

The key is `(provider, credential fingerprint)`, not `(provider, tenant)`. A shared operator key
therefore aggregates every tenant's observations and reaches the volume threshold while the
outage is still happening, while a BYOK key gets its own circuit so one tenant's revoked key
cannot refuse anybody else's traffic. Keying per tenant would need `tenants x volumeThreshold`
observations and would never trip for the small tenants who most need it.

### 3b. Two arms, both rate-based, both gated on volume

`volumeThreshold` (20) is what makes shipping this ON safe. Below it neither arm can open the
circuit however bad the sample looks, because two failures out of two is evidence about two
requests, not about a provider.

The error arm opens above `errorRateThreshold` (0.05) of a sliding `windowMs` (60s) window. The
window matters as much as the rate: the reference implementation we measured this against
computes `failures / (failures + successes)` over all-time counters where `successes` never
resets, so its rate decays toward zero forever and the real trigger is a `failures > 5` all-time
counter. That breaker fires on cumulative history and can never recover. A window is the fix.

The latency arm measures **time to first fragment** and trips on a slow-call **rate**
(`slowRateThreshold`, half the window, above `slowTtfbMs`, 10s). Two deliberate choices there:

- TTFB rather than total duration, because total duration is dominated by how long the answer
  is. A cap on it opens the circuit on a long reply rather than on a sick provider.
- A rate rather than a percentile. The plan called this field `p99LatencyMs`, and implementing
  it literally would have been a defect: at a 20-observation window the p99 IS the maximum, so a
  single slow answer would open the circuit. The field is `slowTtfbMs` plus a rate instead. This
  is a deliberate deviation from the plan text, recorded here rather than left to be discovered.

### 3c. Exactly one observation per logical call

`record()` is called once per `StreamExtensionService.stream()`, from the orchestrator rather
than from inside the pump. A tool loop makes five provider round trips inside one pump and an
adapter may retry internally; both still count once. Recording per attempt is how the reference
implementation's breaker ends up tripping on its own exponential-backoff retry policy rather
than on provider health, and it is the subtlest bug available in this wave.

Attribution is equally deliberate. Only `provider_unavailable` and `rate_limited` (plus an
untyped throw, which maps to the former) are provider-health outcomes. A model allow-list
refusal, a blocked BYOK endpoint or a malformed request are permanently true config faults, and
because the circuit is keyed on the credential, counting them would let one tenant asking for a
model they are not allowed open the circuit every other tenant on that key streams through. A
client disconnect, a suspended tenant and an exhausted output budget record nothing at all:
none of them says anything about the provider, and counting them would let a flaky network open
a circuit on a healthy vendor.

### 3d. The credential never leaves the module

The circuit is keyed on the credential, so every surface it naturally wants (a metric label, a
guard event, a doctor line, a snapshot) would be keyed by credential too. An unauthenticated
`/metrics` scrape would then be an inventory of the keys the process holds, which is a worse
disclosure than the outage the breaker exists for.

`circuitToken()` is `HMAC(processKey, provider || fingerprint)` truncated to `ctok_<12 hex>`,
reusing the kernel's `tokenizeTenantId` discipline verbatim: derived from `APP_KEY` when it is
set, so a fleet agrees and an operator can correlate a circuit across replicas, and a per-process
random salt otherwise. The fingerprint appears in no guard event, no metric, no span, no doctor
line, and `check-ai-invariant-9` fails the build on any telemetry line that mentions one.

### 3e. Fail posture

OPEN is fail-closed: `provider_circuit_open`, 503, retryable, with a `Retry-After` derived from
what is left of the open window. It is a distinct code from `provider_unavailable` because "we
refused" and "they failed" are different incidents with different fixes.

Admission runs before core's breaker and before `quota.reserve`, so a refused request costs no
held budget, no database probe and no socket. A refused call records nothing, which matters more
than it looks: if refusals counted as failures the circuit would feed itself and never recover.

HALF_OPEN admits exactly one probe. The second concurrent caller is refused, because letting a
herd through on the first hint of recovery is how a recovering provider gets knocked over again.
The probe carries a lease of one open window, so a probe whose process died mid-call cannot
wedge the circuit forever.

### 3f. Re-routing is refused by default, and only ever gated

A bare retry against a second provider is a residency bypass wearing a resilience costume: the
tenant's posture, the allow-list and every other gate were evaluated against the provider that
was *selected*. So `reroute` defaults off, and when it is on the candidate re-enters the whole
gate chain from the top. A residency posture naming one provider refuses the re-route with its
own 403 rather than being quietly widened, and the candidate must be in the tenant's default-deny
allow-list to be considered at all. What stays forbidden forever, flag or no flag, is reusing the
first provider's gate result for a second provider.

## 4. Config

`config.ai.providerCircuit`, every field optional, every default a named constant. `enabled`
defaults **true**: a breaker that ships off is a breaker that gets turned on after the incident
rather than before it, and `volumeThreshold` is what makes that safe rather than reckless.

Validation catches the two mistakes that are otherwise silent. A rate written as a whole number
(`errorRateThreshold: 5`, meaning "five percent") can never be exceeded by a fraction, so the
error arm would simply never fire while looking installed; it is a boot abort. And `openMs`
carries a ceiling, because an open window of a day looks like a working breaker while actually
being an outage nobody is told about.

## 5. Blast radius

AI only. No core change, no migration, no `exports` or `typesVersions` change, no api-extractor
churn. One new `AIErrorCode` (`provider_circuit_open`), one new guard registry entry (33 to 34),
one new invariant (I9) with its scan, one new doctor check.

`AIException` gained an optional `retryAfterSeconds`, matching core's
`DependencyUnavailableException` and `TenantMaintenanceException` convention, so the three AI
controllers can render a `Retry-After` without a parallel table.

The circuit is a REQUIRED dependency at every call site rather than an optional one. That is the
point: an optional circuit would mean "none wired implies admit everything", which is the silent
fail-open this wave exists to remove. Making it required turned ~30 spec construction sites into
compile errors, which is exactly the coverage a scan would have had to approximate.

## 6. Tests

| Slot | What it proves |
|---|---|
| `@guarantees/security/unit/security_provider_circuit_no_fallback.spec.ts` | **Flagship.** An open circuit refuses and NOTHING downstream runs: the producer is never pulled, no budget is reserved, no byte is flushed, and the refusal keeps its own code. |
| `@guarantees/security/unit/security_provider_circuit_reroute_regated.spec.ts` | Re-routing off by default; on, the candidate re-enters residency and the allow-list, and a one-provider posture refuses the re-route rather than being widened. |
| `@guarantees/security/unit/security_provider_circuit_key_never_exposed.spec.ts` | The token is not the fingerprint nor a prefix of it; snapshots and guard metadata carry the token only; a BYOK circuit does not refuse the shared key. |
| `@guarantees/resilience/unit/resilience_provider_circuit_state_machine.spec.ts` | CLOSED to OPEN to HALF_OPEN on a controlled clock, both arms, anti-flap below volume, window ageing, one probe with a lease, `record` totality, bounded map that never evicts an OPEN circuit. |
| `@guarantees/resilience/unit/resilience_provider_circuit_one_outcome_per_call.spec.ts` | One observation per logical call including a five-round tool loop; TTFB not total duration; config faults and client disconnects record nothing; admit before reserve. |
| `@guarantees/behavior/unit/behavior_provider_circuit_config.spec.ts` | Defaults, partial blocks, the percentage-as-whole-number boot abort, the ceilings, and the doctor check's postures. |
| `@architecture/boundaries/ai_invariant_9_provider_circuit_egress.spec.ts` | The I9 scan's own rules, including that a moved egress module fails loudly rather than passing vacuously. |
| `@integration/fault_injection/provider_brownout_trips_circuit.spec.ts` | **Chaos.** A stalling provider through the REAL `executeExtension` deadline: the circuit opens, the next request costs nothing, another credential is unaffected, and one probe restores service. |
| `examples/api/tests/@integration/e2e/ai/ai_provider_circuit_opens.spec.ts` | **E2E.** The same story over real HTTP with real Redis and Postgres, including the `Retry-After` header, with a healthy control that runs first. |

The chaos spec recorded one thing worth knowing that no unit test suggests: a provider that
unwinds cooperatively on the abort ends its iteration cleanly, so the spine commits an empty
stream and resolves `aborted` with reason `timeout` rather than a pre-flight failure. The client
gets a 200 with nothing in it. That is precisely why "the request did not error" is not evidence
of provider health, and it is why the pre-first-fragment stall is recorded as a failure.

## 7. Anti-drift

**Invariant I9**, scanned by `scripts/check-ai-invariant-9.mjs`: the closed egress set (a new
module that dials a provider is a red build), admission before the dial and before the reserve,
both recording arms present, no optional-circuit shape, the tool loop recording nothing, and no
credential fingerprint on a telemetry line. A pinned file that moves fails loudly rather than
passing vacuously.

**This wave also carries the docs walker**, which is the highest-leverage item in the bundle and
the reason it ships before waves 8, 10, 11, 13 and 14. `docs_ai_surface_documented.spec.ts` used
to check one hardcoded pair (`AIToolsConfig` against `ai-tools.md`), so every nested `config.ai.*`
block was invisible to every gate. It is now table-driven over `{ interfaceName, configPath,
docPages, sanityKeys }`, uses core's stricter two-regex predicate instead of a bare substring
match, and carries a meta-guard asserting that every `AI*Config` interface has a row. Each later
wave adds one line.

Turning it on immediately exposed four real gaps that had been green for months:
`config.ai.injection` was undocumented on every page, and so were `kimi`, `timeoutMs`,
`resolvePrincipal`, `purgeStatementTimeoutMs`, four `embedding` bounds, three `audit` hooks and
the anomaly block. Rather than a debt ledger, the fix is a complete `## AI` section in
`docs/reference/configuration.md` carrying the whole dotted-path surface, following the
WebSockets precedent for documenting a satellite block in the central reference.

## 8. Honesty bound

- **Per process.** A twenty-pod fleet needs `volumeThreshold` observations per pod, and each pod
  learns independently. There is no shared state and there will not be one on the request path.
- **It measures transport and protocol health, not answer quality.** A provider returning fast,
  cheap nonsense is a perfectly healthy circuit.
- **It cannot tell an outage from a revoked credential from a deprecated model**, and it does not
  try. All three look like failures on that credential, which is the right response to all three.
- **Opening after 20 failures means 20 failed calls were already paid for.** The breaker stops the
  twenty-first; the reserve/settle rail is what refunds the ones that produced nothing.
- **A provider that answers fast and then dies mid-stream is recorded as a success by the latency
  arm**, because TTFB is what the latency arm measures. The error arm still counts the failure,
  so a persistent mid-stream failure does open the circuit; what it will not do is look slow.
- **A timed-out call is not cancelled upstream.** The deadline aborts our side; the vendor may
  finish generating an answer we never read and may still bill for. The breaker's job is to stop
  us starting the next one.
- **The circuit token is stable per process, or per fleet when `APP_KEY` is set.** Without
  `APP_KEY` a restart re-salts it and dashboards lose continuity across restarts. That is the
  fail-closed direction: it loses correlation, never leaks.
- **Re-routing does not make a second provider safe**, it makes a second provider *gated*. If the
  tenant's posture permits both, both may see their prompts. The operator who enables it is
  saying that, and the doctor check keeps saying it back to them.
