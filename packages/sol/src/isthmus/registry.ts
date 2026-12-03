import type {
  IsthmusEvidence,
  IsthmusFailMode,
  IsthmusPhase,
  IsthmusPillar,
  IsthmusSeverity,
} from '../types/isthmus.js'

/**
 * The Isthmus registry: the single source of truth for every named fail-closed
 * guard in the package, in the declarative style of `SECRET_CONFIG_FIELDS`.
 *
 * Thinness discipline: an entry exists only for a guard that exists in source
 * and carries real evidence (a CVE, an incident, an inherent risk, or an
 * invariant). No speculative entries. The `@architecture` contract spec
 * (isthmus_contract.spec.ts) pins the shape: every non-audit entry's
 * `guardFile` must contain an `emitIsthmusEvent(` call, every emit call in
 * `src` must reference a registered id, and every entry must carry evidence
 * and review dates. `scripts/check-isthmus.mjs` reads this file textually for
 * the CI audit-coverage gate, so entries must stay literal (no computed
 * values).
 *
 * `resolution_safety.ts` is deliberately NOT a separate entry: it is a pure
 * detector (it returns findings, dispatches nothing), single-sourced and
 * pinned by its own spec. Its enforcement point, the production hard-fail in
 * `assertConfigBounds`, is what rejects, so that is what the registry names
 * (`guard.resolution_safety`).
 */

/** ISO calendar date, e.g. '2026-07-02'. */
type IsoDate = `${number}-${number}-${number}`

/**
 * Event taxonomy: `isthmus:<pillar>:<class>:<outcome>` for EVERY event, with no exception.
 *
 * THERE IS NO GRANDFATHERED ARM AND REMOVING IT IS WHAT MAKES THE OLD NAME INEXPRESSIBLE. This type
 * carried `| 'scope:bypass'` until 2026-12-01, on the stated reason that "renaming a public event
 * would break subscribed hosts". That reason was measured false by GRD-05's own block: no production
 * file in the frozen tree ever dispatched the legacy spelling, so there was no subscriber to break,
 * and `09-isthmus.md` section 7's decision 5 took the rename on that measurement.
 * `HARDENING-2026-09-17-review-debt.md` then WITHDREW the alias table and the dual emission it had
 * been given, because carrying an alias would have made sol EMIT the legacy name as a new emission
 * for one release, which is the opposite of what the carry was for. What survives is the rename
 * alone, and this is the arm whose deletion lands it.
 *
 * So `audit.scope_bypass` declares class `scope` and outcome `bypass` like every other row and
 * derives `isthmus:audit:scope:bypass`. The deletion is the mechanism rather than the edit beside
 * it: with the arm gone the old spelling does not typecheck in this file at all, so WRM-04's rename
 * cannot be half-reverted by one row, and the `action` written to `tenant_audit_logs` is read off
 * this row rather than from a constant of its own. Rows written before the rename keep the old
 * spelling and are never rewritten, because both chain tables are append-only in the engine and
 * their triggers reject the `UPDATE` a rewrite would need.
 */
type IsthmusEventName = `isthmus:${IsthmusPillar}:${string}:${string}`

interface IsthmusRegistryEntryShape {
  /** Stable id, `<pillar>.<name>`. This is what call sites pass to emitIsthmusEvent. */
  readonly id: `${IsthmusPillar}.${string}`
  readonly pillar: IsthmusPillar
  /** Short bug-class tag for dashboards and triage. */
  readonly bugClass: string
  readonly failMode: IsthmusFailMode
  /** 'config' = trips at register()/boot()/start() and aborts the deploy; 'runtime' = post-ready. */
  readonly phase: IsthmusPhase
  readonly event: IsthmusEventName
  readonly severity: IsthmusSeverity
  /**
   * Dispatch policy (S3). Omit (the default `'broadcast'`) for a guard whose trip
   * is low-volume and whose `IsthmusGuardTripped` event a host may want in real
   * time. Set `'count-only'` for a guard reachable at HIGH VOLUME from
   * unauthenticated/pre-tenant request input: it records on the counters but never
   * broadcasts, so an attacker cannot flood it to exhaust its severity's shared
   * dispatch window and suppress a co-severity security guard's alerts for other
   * tenants. Enforced in the shared emit machinery, so the classification cannot
   * be bypassed at a call site.
   */
  readonly dispatchPolicy?: 'broadcast' | 'count-only'
  /** Required, non-empty: why this guard exists. */
  readonly evidence: IsthmusEvidence
  /** Path of the module containing the throw site(s), relative to packages/sol/. */
  readonly guardFile: string
  readonly reviewed: IsoDate
  /** Drives the 6-month review; check-isthmus.mjs lists entries past this date. */
  readonly nextReview: IsoDate
}

export const ISTHMUS_REGISTRY = [
  {
    id: 'guard.tenant_identifier',
    pillar: 'guard',
    bugClass: 'sql-identifier-injection',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:identifier:rejected',
    severity: 'high',
    // Attacker-reachable at volume: a lax custom resolver could feed unsafe ids
    // that reach a driver (throw path) or an attribution seam (degrade path) on
    // every request. Count-only so a flood records on the counter but can never
    // consume the shared `high` dispatch window and suppress another tenant's
    // high-severity alerts (S3). The near-miss still surfaces: the throw aborts
    // the operation and the trip lands on `multitenancy_isthmus_rejected_total`.
    dispatchPolicy: 'count-only',
    evidence: {
      kind: 'inherent-risk',
      ref: 'tenant ids are interpolated into quoted PG DDL (CREATE SCHEMA/DROP DATABASE) and Redis key segments; a homoglyph or quote reaches raw SQL',
    },
    guardFile: 'src/sdk/guarded_identifier.ts',
    reviewed: '2026-07-13',
    nextReview: '2027-01-13',
  },
  {
    id: 'guard.plugin_authorizer',
    pillar: 'guard',
    bugClass: 'authorizer-fail-open',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:plugin_authorizer:denied',
    severity: 'high',
    evidence: {
      kind: 'inherent-risk',
      ref: 'a plugin authorizer that THROWS must be treated as a DENY (fail-closed); a swallowed throw would open tenant access to a caller the chain meant to reject',
    },
    guardFile: 'src/plugin/unpublished/authorizer_registry.ts',
    reviewed: '2026-07-07',
    nextReview: '2027-01-07',
  },
  {
    id: 'guard.plugin_core_access',
    pillar: 'guard',
    bugClass: 'untrusted-plugin-core-access',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:plugin_core_access:denied',
    severity: 'high',
    evidence: {
      kind: 'inherent-risk',
      ref: 'untrusted plugin code that resolves the host tenant repository or the shared db handle could enumerate or mutate other tenants; the sanctioned funnel denies it (in-process friction; the Postgres read-only role is the hard boundary)',
    },
    guardFile: 'src/plugin/unpublished/plugin_core_access.ts',
    reviewed: '2026-07-08',
    nextReview: '2027-01-08',
  },
  {
    id: 'guard.plugin_capability_trust',
    pillar: 'guard',
    bugClass: 'untrusted-capability-access',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:plugin_capability_trust:denied',
    severity: 'high',
    evidence: {
      kind: 'inherent-risk',
      ref: 'a sensitive capability (raw tenant data or key material) provided or consumed by a plugin outside the trusted allowlist crosses the composition boundary; the registry refuses it unless the plugin is trusted',
    },
    guardFile: 'src/plugin/unpublished/capability_registry.ts',
    reviewed: '2026-07-08',
    nextReview: '2027-01-08',
  },
  {
    id: 'guard.plugin_extension_identifier',
    pillar: 'guard',
    bugClass: 'plugin-identifier-injection',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:plugin_extension_identifier:rejected',
    severity: 'high',
    evidence: {
      kind: 'inherent-risk',
      ref: 'a plugin name, authorizer, capability key, or model name is minted from author input and interpolated into a Redis key, a Symbol, or DDL; a homoglyph or a colon must be rejected at the plugin surface, not folded onto an existing id',
    },
    guardFile: 'src/sdk/unpublished/brands.ts',
    reviewed: '2026-07-08',
    nextReview: '2027-01-08',
  },
  {
    id: 'guard.config_bounds',
    pillar: 'guard',
    bugClass: 'config-out-of-bounds',
    failMode: 'closed',
    phase: 'config',
    event: 'isthmus:guard:config_bounds:rejected',
    severity: 'warn',
    evidence: {
      kind: 'invariant',
      ref: 'a zero pool size, negative grace window, or weak standing secret must abort the deploy, not surface later as eviction churn or a dead pool',
    },
    guardFile: 'src/boot/assert_config_bounds.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'guard.resolution_safety',
    pillar: 'guard',
    bugClass: 'cross-tenant-resolution-posture',
    failMode: 'closed',
    phase: 'config',
    event: 'isthmus:guard:resolution_safety:rejected',
    severity: 'high',
    evidence: {
      kind: 'inherent-risk',
      ref: 'a client-controlled strategy with no membership gate is an IDOR; a host strategy with no expectedHostSuffix is a spoofable tenant-hop (resolutionSafetyAudit)',
    },
    guardFile: 'src/boot/assert_config_bounds.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'guard.resolver_chain',
    pillar: 'guard',
    bugClass: 'resolver-misconfig',
    failMode: 'closed',
    phase: 'config',
    event: 'isthmus:guard:resolver_chain:rejected',
    severity: 'warn',
    evidence: {
      kind: 'invariant',
      ref: 'a resolverChain entry naming no known resolver would pick the wrong (or no) tenant; fail at boot with the offender named',
    },
    guardFile: 'src/identity/resolver_chain.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'guard.metrics_endpoint',
    pillar: 'guard',
    bugClass: 'tenant-enumeration-exposure',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:metrics_endpoint:rejected',
    severity: 'high',
    evidence: {
      kind: 'inherent-risk',
      ref: 'a public /metrics leaks tenant enumeration and business KPIs; mounting it without a guard must be an explicit opt-out, never a default',
    },
    guardFile: 'src/health/unpublished/assert_metrics_guarded.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'guard.rls_guc_name',
    pillar: 'guard',
    bugClass: 'rls-misconfig',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:rls_guc:rejected',
    severity: 'high',
    evidence: {
      kind: 'invariant',
      ref: 'a malformed RLS setting name makes the policy read an unset GUC and silently return zero rows; surface the config bug loudly',
    },
    guardFile: 'src/isolation/rls.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'guard.broadcast_channel',
    pillar: 'guard',
    bugClass: 'channel-namespace-escape',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:broadcast_channel:rejected',
    severity: 'high',
    evidence: {
      kind: 'inherent-risk',
      ref: 'Transmit treats "/" as hierarchy; an unfiltered ".." channel segment broadcasts into a sibling tenant namespace',
    },
    guardFile: 'src/scope/transmit_bootstrapper.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'guard.outbound_fetch',
    pillar: 'guard',
    bugClass: 'ssrf',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:outbound_fetch:rejected',
    severity: 'high',
    evidence: {
      kind: 'incident',
      ref: 'the PR-0 safeFetch spike: attacker-influenced destinations (webhooks, OIDC discovery) must resolve to a pinned public address — private/link-local targets are SSRF',
    },
    guardFile: 'src/egress/safe_fetch.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    // LIF-04. The row that makes LIF-02's refusal operable: a job or a command that stops because a
    // tenant is suspended, soft-deleted or still provisioning says so, rather than succeeding at
    // nothing. Emitted from the one door, `scope/active_tenant_scope.ts`, so a refusal branch cannot
    // be added without the emission.
    //
    // ITS ID IS NOT THE ONE THE INVARIANT WROTE, AND THAT IS MEASURED RATHER THAN A SLIP.
    // `07-lifecycle.md`'s LIF-04 asks for `lifecycle.background_refused`, which is not spellable
    // here: `id` is typed with the `IsthmusPillar` prefix and that union is the closed
    // `'guard' | 'seal' | 'audit'`, three POSTURES rather than three subsystems, and
    // `09-isthmus.md`'s GRD-05 makes the id prefix the one place a plane is ever written. A fourth
    // plane named after a subsystem would widen a published union, move a golden, and put a category
    // beside three postures. So the posture is the plane and the subsystem is GRD-05's class segment,
    // which is where `lifecycle` appears in the event name. The user took this on 2026-11-01 and the
    // body correction is named debt for the post-deadline round, on the same footing as LIF-01's own
    // measured-false sentence.
    id: 'guard.background_refused',
    pillar: 'guard',
    bugClass: 'lifecycle-unchecked-entry',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:lifecycle:refused',
    // LIF-04 asks for `severity: 'medium'` and `IsthmusSeverity` is the closed
    // `'critical' | 'high' | 'warn' | 'info'`, which has no such member. Same cause as the id above,
    // an invariant body written before the code's own vocabulary was read, and the same remedy: the
    // nearest honest member of the published scale now, the body correction in the post-deadline
    // round. `warn` and not `high`, because a refused tenant is operable news rather than a breach,
    // and not `info`, because a suspended tenant whose jobs keep arriving is a host misconfiguration
    // somebody has to see.
    severity: 'warn',
    evidence: {
      kind: 'invariant',
      ref: "07-lifecycle.md's LIF-04, over the ten background sites section 2 measured opening a tenant connection with no lifecycle check at all",
    },
    guardFile: 'src/scope/active_tenant_scope.ts',
    reviewed: '2026-11-01',
    nextReview: '2027-05-01',
  },
  {
    id: 'seal.connection_identity',
    pillar: 'seal',
    bugClass: 'cross-tenant-connection',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:seal:connection:mismatch',
    severity: 'critical',
    evidence: {
      kind: 'inherent-risk',
      ref: 'a name collision or stale registration would serve a cached connection pinned to another tenant (schema-pg checks searchPath, database-pg checks the database) — a silent cross-tenant leak',
    },
    guardFile: 'src/isolation/unpublished/connection_identity_seal.ts',
    reviewed: '2026-07-12',
    nextReview: '2027-01-12',
  },
  {
    id: 'seal.scope_required',
    pillar: 'seal',
    bugClass: 'unscoped-query',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:seal:scope:missing',
    severity: 'high',
    evidence: {
      kind: 'invariant',
      ref: 'a scoped model queried outside tenancy.run() and unscoped() must not fall through to a global (cross-tenant) query',
    },
    guardFile: 'src/scoping.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'seal.scope_owner_mismatch',
    pillar: 'seal',
    bugClass: 'cross-tenant-write',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:seal:scope:mismatch',
    severity: 'critical',
    evidence: {
      kind: 'invariant',
      ref: 'creating/updating/deleting a row owned by another tenant from the active context is a cross-tenant write; require unscoped() for a deliberate one',
    },
    guardFile: 'src/scoping.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    // SCP-01. The horizon refusal, on the SEAL plane and not the guard plane, which is what
    // `08-scope.md`'s Guard field asks for in those words: "the registry row sits on the same plane
    // as the four seals". The distinction is posture. A guard refuses a value somebody supplied; a
    // seal holds a boundary this package drew, and an expired scope is the second: nobody passed a
    // bad argument, the clock moved.
    id: 'seal.scope_horizon',
    pillar: 'seal',
    bugClass: 'stale-scope-write',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:seal:scope:expired',
    severity: 'high',
    evidence: {
      kind: 'invariant',
      ref: "08-scope.md's SCP-01: LIF-02 reads a tenant's disposition once at entry, so without a horizon a job that started before a tenant was suspended keeps writing to it; the horizon is the entire bound on that window",
    },
    guardFile: 'src/identity/tenant_context_resolver.ts',
    reviewed: '2026-11-01',
    nextReview: '2027-05-01',
  },
  {
    id: 'seal.tenant_context',
    pillar: 'seal',
    bugClass: 'context-confusion',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:seal:tenant:mismatch',
    severity: 'critical',
    evidence: {
      kind: 'invariant',
      ref: 'I1: never route tenant A queries under tenant B context — when the tenancy scope and the request resolve different tenants, refuse to route',
    },
    guardFile: 'src/identity/tenant_context_resolver.ts',
    reviewed: '2026-07-13',
    nextReview: '2027-01-13',
  },
  {
    id: 'audit.scope_bypass',
    pillar: 'audit',
    bugClass: 'cross-tenant-escape-hatch',
    failMode: 'open',
    phase: 'runtime',
    event: 'isthmus:audit:scope:bypass',
    severity: 'info',
    evidence: {
      kind: 'invariant',
      ref: 'every outermost unscoped() emits one attributed, rate-limited audit event so a cross-tenant escape is never invisible',
    },
    guardFile: 'src/audit/unpublished/scope_bypass_audit.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    // WRM-04'S SECOND HALF, AND THE ROW TWO DOCUMENTS NAMED BEFORE IT EXISTED. `09-isthmus.md:445`
    // counts `audit.sink_write_failed` among the seven ids named in prose on the two planes whose
    // triple nothing wrote, and `13-audit-worm.md`'s acceptance line requires that
    // `recordScopeBypass` with a broken sink emits it while the `unscoped()` call still succeeds.
    // Neither had a row here, so the emission the acceptance line asks for could not be written: the
    // id parameter of `emitIsthmusEvent` is typed off this array, which is exactly the property that
    // made the absence findable rather than a silent `undefined` at a call site.
    //
    // THE FAIL MODE IS `open` AND THAT IS THE INVARIANT RATHER THAN A CONVENIENCE. WRM-04's fail
    // posture is explicit that a legitimate `unscoped()` must not break because auditing failed, so
    // the write failure is reported and swallowed. What makes that honest instead of the bare
    // `catch {}` it replaces is that the report EXISTS: the old catch covered a failed write and an
    // unbooted container with one arm and emitted nothing, so the registry row's promise that a
    // cross-tenant escape is "never invisible" was false on any host whose append was refused, and
    // silently. That is not hypothetical here: `AuditLogService.log()` throws when the append
    // function returns no row, and under the missing owner-scoped `INSERT` policy this wave opens
    // with, every append on a default host is refused by row security.
    //
    // `high` SEVERITY, NOT `info` LIKE THE BYPASS ROW ABOVE IT, because the subjects differ: a
    // bypass is a legitimate operation being recorded, and a failure to record one is the audit
    // floor not holding. The word is WRM-04's own, "the failure to record is a high-severity event",
    // and it is taken from there rather than chosen: a first draft of this row wrote `'error'`,
    // which is not a member of `IsthmusSeverity` at all, and the compiler refused it. That is the
    // closed vocabulary doing its job, and it is also the cheaper lesson of the two, since the
    // invariant had already written the answer down. `broadcast` rather than `count-only`: this is
    // reachable only from a bypass that already passed the limiter, so it is bounded by that limiter
    // and not by unauthenticated request input.
    id: 'audit.sink_write_failed',
    pillar: 'audit',
    bugClass: 'unrecorded-cross-tenant-escape',
    failMode: 'open',
    phase: 'runtime',
    event: 'isthmus:audit:sink:write_failed',
    severity: 'high',
    evidence: {
      kind: 'invariant',
      ref: 'a scope-bypass audit write that fails is reported rather than swallowed, so the promise that a cross-tenant escape is never invisible cannot be false in silence',
    },
    guardFile: 'src/audit/unpublished/scope_bypass_audit.ts',
    reviewed: '2026-12-01',
    nextReview: '2027-06-01',
  },
  {
    // WRM-09'S NAMED COST, WHICH IS THE ONE ARM OF ITS FAIL POSTURE THAT COULD REGRESS IN SILENCE.
    // The append retries a unique violation only when the engine reports the chain's own constraint,
    // and a 23505 the driver reported with NO constraint at all is SURFACED rather than retried,
    // because retrying an unrelated collision three times against an append-only chain spends the
    // budget the real collision needs. That is the right posture and it rests on a fact about the
    // driver: WRM-09's block says in those words that the driver populating `constraint` is "the
    // ledger row's claim, not an observation made here". So if a driver upgrade stopped populating
    // it, every append under contention would stop retrying and start failing, and the symptom at
    // the host would be write errors with no obvious cause.
    //
    // THIS ROW IS WHAT MAKES THAT GRADUAL REGRESSION A VISIBLE ONE, per discipline rule 6, and it is
    // the reason `retryOnConstraint` answers a four-member verdict rather than a boolean: without a
    // `no-constraint` member distinct from `other-constraint` there would be nothing to emit on, and
    // the two collapse into "not mine" at the exact point where one of them means "I could not
    // tell". `failMode: 'open'` because the append is ALREADY failing when this fires: the event is
    // the diagnosis beside the throw and never a second refusal. `count-only`, because its rate is
    // the rate of append collisions under contention and an operator needs the count rather than one
    // broadcast per attempt.
    id: 'guard.worm_retry_unattributed',
    pillar: 'audit',
    bugClass: 'unretried-chain-collision',
    failMode: 'open',
    phase: 'runtime',
    event: 'isthmus:audit:worm:retry_unattributed',
    // `warn` AND NOT `high`, and the first draft wrote `'medium'`, which is not a member of
    // `IsthmusSeverity` at all: the vocabulary is `critical | high | warn | info` and the compiler
    // refused it, which is the same closed-vocabulary lesson `audit.sink_write_failed` records two
    // rows up about `'error'`. Twice in two commits, so it is worth the sentence: the severity words
    // here are a published union and not a scale somebody picks from memory. `warn` is the honest
    // level, because the append this fires beside is ALREADY throwing and the caller already knows:
    // what this adds is which of the four reasons it threw for, which is an operator's diagnosis
    // rather than an incident of its own.
    severity: 'warn',
    evidence: {
      kind: 'invariant',
      ref: 'a 23505 the driver reported with no constraint is surfaced rather than retried, and the surfacing is counted so a driver that stopped populating `constraint` is a visible regression rather than appends that quietly stopped retrying',
    },
    guardFile: 'src/audit/worm_ledger_writer.ts',
    reviewed: '2026-12-02',
    nextReview: '2027-06-02',
  },
  {
    // WRM-07'S FAIL-CLOSED REFUSAL, AND THE REASON IT NEEDS A ROW IS THE CLASS IT REFUSES. The
    // writer's seam answers one of four situations and `unscoped` is the only one the default
    // refuses, which is section 8's decision 4. What makes that decision operable rather than merely
    // taken is that the refusal is ATTRIBUTABLE: every scheduled job, CLI command and migration that
    // writes an audit row is in the `unscoped` state, so on a host that has not set the flag the
    // refusal is a legitimate class of append being rejected, and an operator needs to see which
    // ones rather than discover it from a job that stopped recording.
    //
    // `high` AND NOT `warn`, which is the distinction `audit.sink_write_failed` two rows up makes in
    // the other direction. That row is `warn`-adjacent reasoning about a write that failed beside a
    // successful operation; this is the audit floor REFUSING a row, so after it there is no record of
    // whatever the job did. The posture is deliberate and the host can decline it, which is why this
    // is not `critical`: a configuration a host chose is not an incident.
    //
    // `failMode: 'closed'` BECAUSE THE APPEND IS REFUSED, which is the one place in this file where
    // that word is literal: the event is emitted on the path that throws, so the guard and the
    // refusal are the same decision rather than a report beside one.
    id: 'guard.worm_unscoped_append_refused',
    pillar: 'audit',
    bugClass: 'unscoped-chain-append',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:audit:worm:unscoped_append_refused',
    severity: 'high',
    evidence: {
      kind: 'invariant',
      ref: "an append made with no tenancy scope is refused unless the host set `acknowledgeUnscopedAuditAppends`, and the refusal names the row so a legitimate job's appends are visible rather than silently absent",
    },
    guardFile: 'src/audit/worm_ledger_writer.ts',
    reviewed: '2026-12-02',
    nextReview: '2027-06-02',
  },
  {
    // WRM-06'S REPORTED OUTCOME, AND THE REASON IT IS A ROW RATHER THAN A LOG LINE. The carried
    // fan-out awaited `destination.write(entry)` and read only whether the promise rejected, which
    // was all a `Promise<void> | void` could tell it: a sink whose remote REFUSED the row and a sink
    // that stored it were the same outcome. The receipt makes them different values, and this row is
    // what makes the difference reach an operator: an off-box anchor that was never acknowledged can
    // no longer be mistaken for one that was, which is the whole of WRM-06's fail posture.
    //
    // `malformed-receipt` ARRIVES THROUGH THIS ROW AND NOT A SECOND ONE, with the reason in the
    // metadata, because it IS a member of `AUDIT_SINK_REJECTIONS`: a plain-JavaScript sink returning
    // `undefined` has not accepted the row, and giving it a row of its own would make one question,
    // "did this destination take it", into two counters an operator has to add up. The invariant asks
    // for "its own metric" and the metadata field is that, on one event an operator can alert on.
    //
    // `failMode: 'open'` AND THAT IS DECISION ONE. A rejected receipt does not fail the request that
    // produced the row: an audit write that fails its own request converts an observability control
    // into an availability risk, and the canonical database row is already written before any
    // destination is called. What the rejection costs is the off-box copy, which is exactly what
    // this event says.
    id: 'audit.sink_rejected',
    pillar: 'audit',
    bugClass: 'unacknowledged-audit-sink',
    failMode: 'open',
    phase: 'runtime',
    event: 'isthmus:audit:sink:rejected',
    severity: 'high',
    evidence: {
      kind: 'invariant',
      ref: 'a destination that did not accept the row reports WHY, over a closed rejection vocabulary, so a remote that refused it is distinguishable from one that stored it and from one that returned something that is not a receipt',
    },
    guardFile: 'src/audit/audit_log_service.ts',
    reviewed: '2026-12-02',
    nextReview: '2027-06-02',
  },
  {
    // THE MEMBER THAT EXISTS SO A RATE LIMIT IS NOT REPORTED AS A REFUSAL. WRM-06's `deferred` is
    // not a rejection: a remote saying "come back in 30 seconds" has not refused the row, and
    // folding it into the row above would be two paths and one status again, which is the R6 shape
    // this bundle counts 75 instances of in the old core. It is a separate row rather than a reason
    // on the one above for the same argument read in the other direction: an operator alerting on
    // refused rows does not want to be woken by a throttle.
    //
    // `info` AND NOT `high`, because nothing is wrong yet: the host's retry reads `retryAfterMs` and
    // the canonical row is already written. What makes the event worth emitting at all is that sol
    // advances no anchor for it, so a chain of deferrals is an off-box copy quietly falling behind,
    // and the count is how that becomes visible before it becomes a gap.
    id: 'audit.sink_deferred',
    pillar: 'audit',
    bugClass: 'unacknowledged-audit-sink',
    failMode: 'open',
    phase: 'runtime',
    event: 'isthmus:audit:sink:deferred',
    severity: 'info',
    evidence: {
      kind: 'invariant',
      ref: 'a destination that asked to be retried is reported as deferred and never as a rejection, and no anchor advances for it, so a throttled remote falling behind is a count rather than a silence',
    },
    guardFile: 'src/audit/audit_log_service.ts',
    reviewed: '2026-12-02',
    nextReview: '2027-06-02',
  },
] as const satisfies readonly IsthmusRegistryEntryShape[]

/** Compile-time id union: emitIsthmusEvent(id) cannot reference an unregistered guard. */
export type IsthmusGuardId = (typeof ISTHMUS_REGISTRY)[number]['id']
export type IsthmusRegistryEntry = (typeof ISTHMUS_REGISTRY)[number]

const BY_ID = new Map<IsthmusGuardId, IsthmusRegistryEntry>(
  ISTHMUS_REGISTRY.map((entry) => [entry.id, entry])
)

/** Look up a registry entry by id. Total: the id union guarantees a hit. */
export function isthmusEntry(id: IsthmusGuardId): IsthmusRegistryEntry {
  return BY_ID.get(id)!
}
