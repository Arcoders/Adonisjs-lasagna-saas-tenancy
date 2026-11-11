/**
 * `14-metering.md`'s four unions: does anything notice when a sentinel comes back?
 *
 * THIS DIRECTORY NAMES NO ROUND THAT WAS SAT. The round-and-record loop was closed by the user's
 * decision of 2026-11-07, "no mas rondas", so node B1 of
 * `PLAN-2026-11-11-dag-parallel-execution.md` has no lens. The `round-` prefix is the layout rule 1
 * of `check-mutant-campaigns.mjs` discovers campaigns by, and nothing more. What that decision
 * costs is what section F of `WAVE-4-2026-11-07-the-nineteen-and-the-end-of-the-loop.md` says it
 * costs: these repairs rest on their witnesses and not on a reader. A dead mutant is the strongest
 * substitute available, because a green spec proves a mechanism works today and a dead mutant
 * proves the spec would NOTICE if it stopped.
 *
 * WHY THE MUTANTS ARE MOSTLY IN THE ENGINE AND NOT IN THE KERNEL. MTR-01, MTR-03, MTR-06 and
 * MTR-07 are four discriminated unions in `packages/sol/src/metering/types.ts`, and a type's guard
 * is the compiler. Planting a mutant in a type measures TypeScript, which nobody here doubts. What
 * is worth measuring is the half this repository keeps paying for in the other direction: A TYPE
 * THAT ADMITS A MEMBER IS NOT CODE THAT USES IT. Every defect `14-metering.md` section 2 lists is
 * still writable inside the new union, by answering the wrong member, and the mutants below are
 * exactly those rewrites. M6 is the clearest: it reinstates the ledger's F4, the one critical row
 * no invariant touched, by having the usage read answer `read` with a zero on a store it could not
 * reach. The union is untouched, every type is satisfied, and the defect is back.
 *
 * THE SIX ORACLES
 *   tsc      `npm run typecheck` in the package the mutant edits, and in `packages/ai` where the
 *            seam it changes is one the satellite consumes.
 *   quotas   `npm test` in `packages/quotas`, whose floor is ZERO: this suite has no deliberate
 *            failures, so any failure is the kill. Thirty-seven cases, nine of them written with
 *            this change.
 *   ai       `npm test` in `packages/ai`, floor ZERO over 2463 cases. It runs where it is the
 *            declared oracle and where nothing cheaper fired, so a mutant is never judged by
 *            silence and a full campaign still fits in a sitting.
 *   scan     `scripts/check-sol-contract-consumers.mjs`, BND-02's gate, which is the only oracle
 *            that sees a deleted consumer row: nothing in a typecheck or a suite does.
 *   matrix   `scripts/check-policy-matrix.mjs`, BND-03's half of it, which is the only oracle
 *            that sees a matrix row describing a posture the code does not take.
 *   sol      `npm test` in `packages/sol`, against a declared floor of FIVE. The suite exits 1 on
 *            every run because of that floor, so the exit code is not the signal and the tally is.
 *            A probe written in the pass of 2026-11-05 read that exit code as a kill and reported
 *            green over three real holes.
 *
 * THE THREE NULL ARMS, because a campaign that only plants failures cannot tell a suite that works
 * from a suite that is red at everything. M11, M13 and M20 are edits that must change NOTHING, and a
 * kill on any of them is the finding. M12 was written as a fourth and the measurement refuted it,
 * which its own row records.
 *
 * WHAT NO ORACLE HERE CAN SEE.
 *   1. THE LUA. The reaped sentinel, the clamp and the atomicity all live in three scripts that run
 *      inside Redis, and this repository has no integration tier. M3 and M4 feed the documented
 *      return through a fake store, so what they measure is the TypeScript half: that `-1` is read
 *      as `reaped` and that the overspill is computed from what was asked against what was held.
 *      `14-metering.md`'s acceptance asks for the reaped case against a real Redis and that case is
 *      owed, which `MTR-07|spec` in `anchor-debt.json` also says of the fault-injection tier.
 *   2. A CONSUMER KEYING A HANDLER ON AN OPENED VOCABULARY. The three closed arrays buy a set a
 *      validator can derive, and `check-closed-record-keys.mjs` already holds the shape. Nothing
 *      here re-measures that gate.
 *   3. THE AI RAIL READING THE VERDICT. Four structural seams now carry `SettleOutcome` and no
 *      caller reads it, which is the AI bundle's D5 and is declared in the seams themselves. There
 *      is no behaviour to mutate yet, and M10 measures the one reader that DOES exist.
 *
 * Run:   node design/sol-build/_evidence/round-2026-11-11/kill-metering-mutants.mjs [--only <n>]
 * Ask:   node design/sol-build/_evidence/round-2026-11-11/kill-metering-mutants.mjs --dry-run
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const SOL_FAILURE_FLOOR = 5
const QUOTAS_FAILURE_FLOOR = 0
const AI_FAILURE_FLOOR = 0

const F = {
  types: 'packages/sol/src/metering/types.ts',
  parser: 'packages/sol/src/metering/parse_quota_reservation.ts',
  rail: 'packages/sol/src/metering/metering_rail.ts',
  capability: 'packages/sol/src/metering/metering_capability.ts',
  door: 'packages/sol/src/plugin/capability_requirement.ts',
  engine: 'packages/quotas/src/quota_service.ts',
  costGate: 'packages/ai/src/gateway/cost_gate.ts',
  offload: 'packages/ai/src/services/ingestion_offload.ts',
}

const MUTANTS = [
  // ---- MTR-06: the name nobody declared ------------------------------------------------------
  {
    n: 1,
    mustKill: 'quotas',
    what: 'an unrecognised quota name folded back to unlimited, which is the frozen defect',
    file: F.engine,
    from: "    return authority.names.has(quota) ? { kind: 'unlimited' } : { kind: 'unknown-quota' }",
    to: "    return { kind: 'unlimited' }",
    why: "MTR-06's whole subject in one line. The frozen engine resolved an unknown name to `Infinity`, `Infinity` reads as unlimited, and a typo in a quota name bought unbounded spend on both the counter and the hold path. The union admits the distinction and this mutant declines to make it, which is the state a reviewer cannot tell from the correct one by looking at the TYPE",
  },
  {
    n: 2,
    mustKill: 'quotas',
    what: 'the name authority collapsed to a bare set, so an unconfigured host refuses everything',
    file: F.engine,
    from: "    const declared = this.#seams.plans()\n    if (!declared) return { kind: 'unconfigured' }",
    to: '    const declared = this.#plans()',
    why: "THIS IS THE NEAR-MISS THIS CAMPAIGN EXISTS FOR, and it was written before the spec caught it. A bare set is the obvious shape: derive the names from the plans block and ask whether the quota is in it. A host with no `plans` block falls back to `DEFAULT_PLANS`, which declares no limits, so that set is EMPTY, every name on that host answers `unknown-quota`, and MTR-06 makes `unknown-quota` fail-closed on the reserve path. Installing the satellite without configuring it would then refuse every reservation, which is precisely the breaking install `DEFAULT_PLANS` exists to prevent and says so in its own docblock. A host that named no quotas cannot MISNAME one",
  },
  {
    n: 3,
    mustKill: 'quotas',
    what: 'the reserve path treating an undeclared name as nothing to enforce instead of refusing',
    file: F.engine,
    from: "    if (ceiling.kind === 'unknown-quota') {\n      throw new Error(",
    to: "    if (false as boolean) {\n      throw new Error(",
    why: "MTR-06 has two halves and M1 is the other one: this keeps `getLimit` honest and makes the RESERVE path ignore the answer. The ceiling then falls through to the infinity branch, the reserve returns the inert member, and a misspelled quota spends with no budget held, which is the frozen behaviour with a correct type over it. The posture is stated as a decision rather than a default: fail-closed, because the one typo a reviewer cannot see is the one that costs money",
  },

  // ---- MTR-03: the reaped hold and the clamp -------------------------------------------------
  {
    n: 4,
    mustKill: 'quotas',
    what: 'the reaped sentinel reported as a settle, which is the frozen telemetry defect',
    file: F.engine,
    from: "        if (delta === -1) return { kind: 'reaped' }",
    to: '        // the sentinel falls through',
    why: "`14-metering.md`'s own mutant for MTR-03, and the defect it describes is worse than a merge. On a reaped hold the script answers `{-1, 0, 0}`, so `worst` is zero: without this line the outcome is `settled` with `committedDelta: -1`, the sentinel itself, and `clampedBy` becomes the whole requested amount because the ceiling read as zero. The frozen engine emitted exactly that arithmetic as a `clamped` telemetry attribute, and no consumer of it existed anywhere to notice",
  },
  {
    n: 5,
    mustKill: 'quotas',
    what: 'the clamp fixed at zero, so a misreported total reads as having fit',
    file: F.engine,
    from: "        return { kind: 'settled', committedDelta: delta, clampedBy: Math.max(0, requested - worst) }",
    to: "        return { kind: 'settled', committedDelta: delta, clampedBy: 0 }",
    why: "`clampedBy` is a number rather than a boolean so that nothing clamped is zero, and this mutant makes every settle say nothing clamped. The script clamps `used` to `worst` before it commits, so the overspill is real and silent: a provider reporting more than the hold is charged the hold and the caller cannot learn the difference, which is the AI rail's clamp counter and Conto's reconciliation both reading a constant",
  },
  {
    n: 6,
    mustKill: 'quotas',
    what: 'a settle the store refused reported as a commit of zero rather than as unavailable',
    file: F.engine,
    from: "      fallback: () => ({ kind: 'unavailable', dependency: 'redis' }),\n      run: async () => {\n        const redis = await this.#seams.redis()\n        const answer = await redis.eval(",
    to: "      fallback: () => ({ kind: 'settled', committedDelta: 0, clampedBy: 0 }),\n      run: async () => {\n        const redis = await this.#seams.redis()\n        const answer = await redis.eval(",
    why: "the fail-open posture is untouched and the information is gone, which is the exact confusion MTR-03 removes: fail-open means the REQUEST is not failed, and it has never meant that the caller is told nothing happened. A caller counting what it spent would record a zero for an outage and reconcile against it later",
  },

  // ---- MTR-07: the counter nobody read -------------------------------------------------------
  {
    n: 7,
    mustKill: 'quotas',
    what: "THE LEDGER'S F4, rewritten inside the new union: an unreachable store reads zero",
    file: F.engine,
    from: "      operation: 'quota.getUsage',\n      policy: 'fail-open',\n      tenantId: tenant.id,\n      fallback: () => ({ kind: 'unavailable', dependency: 'redis' }),",
    to: "      operation: 'quota.getUsage',\n      policy: 'fail-open',\n      tenantId: tenant.id,\n      fallback: () => ({ kind: 'read', value: 0 }),",
    why: "the single most important mutant here, because it is the proof that the union is not the mechanism on its own. `UsageOutcome` still has its `unavailable` member, every type is satisfied, and the answer is a counter of zero for a store nobody reached. That is the audit of 2026-09-14's finding 24 and the ledger's F4 rated critical: the admission check downstream computes `current + amount <= limit` over the zero and admits a tenant already at its ceiling. The line that closes it is a FALLBACK VALUE and not a type",
  },
  {
    n: 8,
    mustKill: 'quotas',
    what: 'the usage read out of the resilience runner again, so an outage throws instead of answering',
    file: F.engine,
    from: `    return this.#seams.resilience.run<UsageOutcome>({
      dependency: 'redis',
      operation: 'quota.getUsage',
      policy: 'fail-open',
      tenantId: tenant.id,
      fallback: () => ({ kind: 'unavailable', dependency: 'redis' }),
      run: async () => {`,
    to: `    return await (async () => {`,
    tail: {
      from: `        return { kind: 'read', value: snapshot !== null ? Number(snapshot) || 0 : 0 }
      },
    })`,
      to: `        return { kind: 'read', value: snapshot !== null ? Number(snapshot) || 0 : 0 }
      })()`,
    },
    why: "the OTHER half of F4, which the audit states separately: unlike `track`, `consume` and `reserve`, the usage read did not pass through the resilience runner AT ALL, so there was no policy, no degraded event and no log either. The first version of this mutant called a method that does not exist and was killed by `tsc` for that reason alone, which measured nothing: a mutant whose edit does not compile cannot tell you whether anything would have noticed the behaviour. This one keeps the whole read and takes the runner off it, so the program compiles and the store's rejection propagates out of `getUsage` as a throw instead of coming back as `unavailable`",
  },

  // ---- MTR-01: the brand and the mint ---------------------------------------------------------
  {
    n: 9,
    mustKill: 'sol',
    what: 'the mint accepting the empty string, which is the inert handle coming back',
    file: F.types,
    from: "  if (typeof raw !== 'string' || raw.length === 0) {",
    to: '  if (false as boolean) {',
    why: "the empty id is how the frozen engine spelled the inert reservation, and `settle` and `release` recognised it with `if (!reservation.id)`. An id is the member name a settle addresses inside the hold container, so an empty one addresses every hold or none depending on what the store does with it. The brand is what makes an empty string unobtainable, and this line is the brand's only enforcement: the type-level `unique symbol` has no runtime existence, so there is nothing else anywhere to check",
  },

  // ---- The one consumer that reads an outcome today -------------------------------------------
  {
    n: 10,
    mustKill: 'tsc',
    what: 'the cost snapshot reading an unavailable usage as a spend of zero',
    file: F.costGate,
    from: "  if (usage.kind !== 'read') return null\n  if (ceiling.kind === 'unknown-quota') return null",
    to: '',
    why: "the only place in this workspace that READS a usage verdict today, and `14-metering.md` names it: `readCostBudget` wrapped the two reads in a `try` that returned `null`, care that could not fire because `getUsage` never threw, and a store it could not reach answered zero, so the snapshot told a tenant it had spent nothing. The compiler is the oracle rather than the spec, because `usage.value` does not exist until `kind` is narrowed to `read`, which is MTR-07's own mechanism field: a consumer that reads the outcome as a number does not compile",
  },

  // ---- The two null arms ----------------------------------------------------------------------
  {
    n: 11,
    expect: 'alive',
    what: 'NULL ARM: the unknown-name check in the usage read written the other way round',
    file: F.engine,
    from: "    if (authority.kind === 'declared' && !authority.names.has(quota)) {",
    to: "    if (!(authority.kind === 'unconfigured' || authority.names.has(quota))) {",
    why: "the same predicate spelled by its complement, which must change nothing. If this DIED the suite would be pinning the shape of an expression rather than the behaviour it decides, and every kill above would be worth less than it looks. It also exercises the one thing a reader might get wrong about the two-member authority: `unconfigured` is admitted and not refused",
  },
  {
    n: 12,
    mustKill: 'tsc',
    what: 'a member added to the settle vocabulary with nothing deciding what it means',
    file: F.types,
    from: "export const SETTLE_OUTCOME_KINDS = ['inert', 'settled', 'reaped', 'unavailable'] as const",
    to: "export const SETTLE_OUTCOME_KINDS = ['inert', 'settled', 'reaped', 'unavailable', 'planted'] as const",
    why: "THIS WAS WRITTEN AS A NULL ARM AND THE MEASUREMENT REFUTED IT, which is worth more than the mutant. The reasoning was CTR-08's narrow claim: an array beside a union buys a set a validator can derive and NOT the totality of a consumer's map, which the compiler keeps over the closed union by itself, so widening the array alone should change nothing. It does not survive. `tests/@guarantees/behavior/unit/quota_reservation_vocabulary.spec.ts` keys its handler `Record` on `(typeof SETTLE_OUTCOME_KINDS)[number]` and fills it with the union's members, so a fifth array member demands a fifth key and the typecheck goes red. The array and the union ARE held together here, by a spec rather than by a type, and that is a stronger property than the invariant claims. It is also a fragile one: delete that `Record` and this mutant goes quiet",
  },
  // ---- MTR-02: the parser, which is the runtime half of MTR-01 --------------------------------
  {
    n: 14,
    mustKill: 'tsc',
    what: "one field's check removed from the parser, which is MTR-02's own mutant",
    file: F.parser,
    from: '  if (!isDurationMs(row.ttlMs)) return undefined',
    to: '  // the ttl is taken on trust',
    why: "`ttlMs` is one of the THREE fields the hand-rolled validator in `packages/ai` never read, alongside the period and the operator flag, and together they are the half of section 2's second defect that ACCEPTS a reservation rather than rejecting one. THIS WAS DECLARED AGAINST THE SPEC AND THE COMPILER TOOK IT FIRST, which is a stronger result than the one that was expected and is why the declaration moved rather than the mutant: in a parser that returns the union, a field's check IS its narrowing, so `row.ttlMs` is `unknown` at the construction site the moment the guard goes and there is no way to delete one and leave a compiling program. The spec table is not thereby decorative, which M17 is here to show: it covers the values of the RIGHT TYPE that are still not reservations, and the compiler cannot see one of those",
  },
  {
    n: 17,
    mustKill: 'sol',
    what: 'the parser accepting any kind as held, which compiles because the literal says held',
    file: F.parser,
    from: "  if (row.kind !== 'held') return undefined",
    to: '  // whatever this is, it is held',
    why: "the mutant M14 was supposed to be, found by M14 failing to be it. The returned literal hardcodes `kind: 'held'`, so removing the discriminant's own check costs nothing at the typecheck and the parser answers a held reservation for any object carrying the right fields under any kind, including `'inert'` carrying an id and including a kind from a future version this one does not understand. That is the field whose check is NOT its own narrowing, and it is the one case that proves the spec's table is doing work the compiler is not",
  },
  {
    n: 15,
    mustKill: 'sol',
    what: 'the parser demanding an id of the inert member, which is the hand-rolled defect exactly',
    file: F.parser,
    from: "  if (row.kind === 'inert') {",
    to: "  if (row.kind === 'inert' && isFilled(row.id)) {",
    why: "the OTHER direction of the same defect, and the one that costs a tenant a request rather than money. `isCarriedReservation` required a non-empty `id`, and the inert member has no id at all because nothing was held, so a tenant with no limit for a quota and no operator ceiling had its perfectly valid job refused at the queue boundary. MTR-02's mutant field names this case as 'the exact case the AI package gets wrong today'. The planted condition is not an error anybody would write deliberately; it is what 'a reservation has an id' looks like when somebody reasons about the common case",
  },
  {
    n: 16,
    mustKill: 'ai',
    what: 'the carried reservation no longer checked against the tenant the payload names',
    file: F.offload,
    from: '  return parsed.tenantId === tenantId ? parsed : undefined',
    to: '  return parsed',
    why: "the rule MTR-02 does NOT own, kept separate on purpose and mutated here to prove the split did not lose it. 'Is this a reservation' is sol's question and the parser is its one answer; 'does it name MY tenant' is this package's, because it is a rule about the payload. A reservation is plain data by the time it reaches Redis, so a mismatched pair settles one tenant's budget for another tenant's work, and the two batch cases that plant a foreign tenant id are what notice",
  },
  // ---- MTR-04: the rail, and the gate that keeps it from being decoration -------------------
  {
    n: 18,
    mustKill: 'tsc',
    what: "a provider whose settle answers nothing, which is MTR-04's own mutant",
    file: F.engine,
    from: '  async settle(reservation: QuotaReservation, cumulativeUsed: number): Promise<SettleOutcome> {',
    to: '  async settle(reservation: QuotaReservation, cumulativeUsed: number): Promise<void> {',
    why: "MTR-04 asks for exactly this, 'register a provider whose `settle` returns `void`: type error at registration'. There is no capability registration in this tree yet, which is MTR-05 and another wave's, so the registration point is the `implements MeteringRail` clause on the engine plus the four `Pick` projections the AI assigns it to. The clause is what makes the error land ON the class rather than at whichever consumer happened to be compiled first, which is the difference between a provider being told it is wrong and a consumer being told somebody else is",
  },
  {
    n: 19,
    mustKill: 'scan',
    what: 'a consumer row deleted from the contract, which is the empty-capabilities state arriving',
    file: F.rail,
    from: '// @consumers @adonisjs-lasagna/quotas packages/quotas/src/quota_service.ts\n',
    to: '',
    why: "BND-02's own mutant, 'delete the only consumer of the metering contract; the gate goes red', planted on the one that matters: the row naming the only IMPLEMENTOR. `LasagnaCapabilities` is in this repository to look at, declared empty with no first-party provider and no gate anywhere noticing, and `14-metering.md`'s honesty bound says a kernel contract with no implementation is that shape. Nothing in the typecheck or in any suite sees this edit, which is the whole argument for the gate: the contract still compiles, the engine still satisfies it, and the only thing that changed is that the repository stopped recording who needs it",
  },
  {
    n: 20,
    expect: 'alive',
    what: 'NULL ARM: a seam projection widened to the methods it already picks, in another order',
    file: F.costGate,
    from: "export type CostQuotaRail = Pick<MeteringRail, 'reserve' | 'settle' | 'release'>",
    to: "export type CostQuotaRail = Pick<MeteringRail, 'release' | 'settle' | 'reserve'>",
    why: "`Pick` over the same three keys in a different order is the same type, and it must stay green. What it proves is the thing the projection was chosen FOR: the seam's narrowness is a selection and not a restatement, so reordering it cannot change a signature, where a hand-written interface in three places could drift one of them without the other two noticing. A kill here would mean something is reading the seam's declaration order, which nothing should",
  },
  // ---- MTR-05: the posture of an absent meter ------------------------------------------------
  {
    n: 21,
    mustKill: 'matrix',
    what: 'the declared posture flipped to fail-open, so the document describes what the code does not do',
    file: F.capability,
    from: "  whenAbsent: 'fail-closed',",
    to: "  whenAbsent: 'fail-open',",
    why: "BND-03 asks only that a declared capability HAVE a matrix row, and rule 8 of `check-policy-matrix.mjs` holds the two postures EQUAL, which is stronger and costs nothing because both are machine-readable. This mutant is the drift that rule exists for: the row in `12-contracts.md` section 4a still argues fail-closed, at length, and the code now admits unmetered work. The sol suite fires too, because the spec asserts the constant, and that is the point of having both: the suite says the VALUE moved and the gate says the DOCUMENT and the value disagree",
  },
  {
    n: 22,
    mustKill: 'sol',
    what: 'the fail-closed arm answering undefined instead of refusing',
    file: F.door,
    from: "    case 'fail-closed':\n      throw new CapabilityAbsentException(",
    to: "    case 'fail-closed':\n      return undefined\n    case 'never-reached':\n      throw new CapabilityAbsentException(",
    why: "MTR-05's statement in one line: 'a consumer that cannot resolve the metering capability refuses the work'. Under this mutant a host that installed `ai` without `quotas` gets `undefined` where it declared a refusal, and the AI's three bindings hand that `undefined` to a service typed to receive a rail, so the first call is a property read on nothing rather than a 503 naming the capability. The invariant's own words for what this costs: a satellite silently admitting unmetered work",
  },
  {
    n: 23,
    mustKill: 'sol',
    what: 'the no-application guard removed, which is the TypeError this pass repaired',
    file: F.door,
    from: "  if (app === undefined || app === null) {",
    to: "  if (false as boolean) {",
    why: "THE DEFECT THIS MUTANT PLANTS WAS REALLY SHIPPED FOR AN HOUR, and it is why the posture has a spec at all. `@adonisjs/core/services/app` resolves to `undefined` in a process where no application has been created, so reading `app.container` threw a `TypeError` BEFORE the posture was reached: a caller under `fail-closed` got an untyped crash instead of `CapabilityAbsentException`, and one under `fail-open` got a crash instead of carrying on. It was found by running the built module in a bare process, not by reading, and the repair is what made every case in `capability_requirement.spec.ts` reachable",
  },
  {
    n: 13,
    expect: 'alive',
    what: 'NULL ARM: the settle script answer read through differently named locals',
    file: F.engine,
    from: "        const delta = Number(answer[0])\n        const worst = Number(answer[2])",
    to: "        const committed = Number(answer[0])\n        const ceilingHeld = Number(answer[2])\n        const delta = committed\n        const worst = ceilingHeld",
    why: "the genuine null arm, after M12 turned out not to be one. It renames nothing the outside can see and computes the same two numbers, so every oracle must stay quiet. If it DIED, the suites would be pinning the shape of an expression rather than the verdict it produces, and every kill above would be worth less than it looks",
  },
]

/**
 * The edits one mutant makes, in order, all inside its own file.
 *
 * Most are a single replacement. M8 takes the resilience runner off the usage read, and a runner
 * is a call wrapping a body, so removing it is a head and a tail: anything that edited only one
 * end would leave a file that does not parse, and a mutant that does not compile measures nothing
 * but the compiler.
 */
function editsOf(mutant) {
  return mutant.tail ? [{ from: mutant.from, to: mutant.to }, mutant.tail] : [{ from: mutant.from, to: mutant.to }]
}

function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8')
}
function write(rel, text) {
  writeFileSync(join(ROOT, rel), text)
}

/** A typecheck of one workspace, spawned with no shell reading its exit code. */
function typecheckFails(pkg) {
  const out = spawnSync('npm', ['run', 'typecheck', '--silent'], {
    cwd: join(ROOT, 'packages', pkg),
    encoding: 'utf8',
    shell: true,
  })
  return out.status !== 0
}

/** Every package whose typecheck can see a mutation of this file. */
function reach(file) {
  if (file === F.types || file === F.parser) return ['sol', 'quotas', 'ai']
  if (file === F.engine) return ['quotas', 'ai']
  return ['ai']
}

function runTsc(file) {
  const red = reach(file).filter(typecheckFails)
  return { killed: red.length > 0, detail: red.length ? `typecheck red in ${red.join(', ')}` : 'typecheck clean' }
}

/**
 * The shape oracle: BND-02's gate, spawned directly with no shell between.
 *
 * A pipe would hand back the pipe's own exit code, which is finding 7 of the wave 4 record and the
 * incident of 2026-11-08 in one. It needs no build, because the gate reads sources.
 */
function runScan() {
  const scan = spawnSync(process.execPath, [join('scripts', 'check-sol-contract-consumers.mjs')], {
    cwd: ROOT,
    encoding: 'utf8',
  })
  return {
    killed: scan.status !== 0,
    detail: scan.status === 0 ? 'the consumers resolve' : 'check-sol-contract-consumers went red',
  }
}

/**
 * The document oracle: BND-03's half of `check-policy-matrix.mjs`.
 *
 * It is the only thing in the repository that can see a matrix row describing a posture the code
 * does not take, which is a state no typecheck and no suite reaches, and it is separate from
 * `runScan` because neither gate can stand in for the other: one holds the document against the
 * declaration and the other holds the contract against its consumers.
 */
function runMatrix() {
  const scan = spawnSync(process.execPath, [join('scripts', 'check-policy-matrix.mjs')], {
    cwd: ROOT,
    encoding: 'utf8',
  })
  return {
    killed: scan.status !== 0,
    detail: scan.status === 0 ? 'the postures agree' : 'check-policy-matrix went red',
  }
}

/** One suite run in one package, reduced to its own tally. */
function tally(pkg) {
  const out = spawnSync('npm', ['test', '--silent'], {
    cwd: join(ROOT, 'packages', pkg),
    encoding: 'utf8',
    shell: true,
  })
  const text = `${out.stdout ?? ''}${out.stderr ?? ''}`
  const line = /sol test harness: (\d+) tests, (\d+) passed, (\d+) failed/.exec(text)
  return line ? Number(line[3]) : undefined
}

/**
 * A suite oracle against a declared floor.
 *
 * The exit code is NOT the signal for sol, whose floor is five deliberate failures, so the suite
 * exits 1 on every run including a clean one. The tally is. A floor of zero still reads the tally
 * rather than the code, so the two packages are judged by one rule.
 */
function runSuite(pkg, floor) {
  const failed = tally(pkg)
  if (failed === undefined) {
    return { killed: true, detail: `${pkg} printed no tally, so the suite did not run` }
  }
  return { killed: failed > floor, detail: `${pkg}: ${failed} failed against a floor of ${floor}` }
}

/**
 * The dry run: does every edit still name code that is there?
 *
 * It plants nothing. `check-mutant-campaigns.mjs` reads this branch off the parse tree before it
 * will spawn this file at all, because a campaign that ignored the flag would plant twelve mutants
 * across three packages inside a guard register run and leave them there.
 */
if (process.argv.includes('--dry-run')) {
  let missing = 0
  for (const mutant of MUTANTS) {
    for (const edit of editsOf(mutant)) {
      if (!read(mutant.file).includes(edit.from)) {
        console.log(`MISSING  M${mutant.n}  ${mutant.file}  ${JSON.stringify(edit.from.slice(0, 70))}`)
        missing += 1
      }
    }
  }
  console.log(
    missing === 0
      ? `dry run: all ${MUTANTS.length} mutant(s) still name code that is there`
      : `dry run: ${missing} target(s) absent, so the campaign has stopped measuring what it names`
  )
  process.exit(missing === 0 ? 0 : 1)
}

const only = process.argv.includes('--only')
  ? Number(process.argv[process.argv.indexOf('--only') + 1])
  : undefined
const selected = only === undefined ? MUTANTS : MUTANTS.filter((m) => m.n === only)

const originals = new Map()
for (const rel of Object.values(F)) originals.set(rel, read(rel))
const restore = () => {
  for (const [rel, text] of originals) write(rel, text)
}

/**
 * Restore on every signal a run of this file actually receives, and not on `SIGINT` alone.
 *
 * What killed the run of 2026-11-03 was a `timeout`, which sends `SIGTERM`, and nothing was
 * listening: five live mutations in four files sat behind a green cadence. `SIGHUP` joins them
 * because a run started from a shell that goes away gets that one, and `uncaughtException` because
 * an oracle that throws mid-campaign leaves the same mess as a kill.
 */
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    restore()
    process.exit(130)
  })
}
process.on('uncaughtException', (error) => {
  restore()
  console.error(error)
  process.exit(1)
})

const results = []
console.log(`metering campaign: ${selected.length} mutant(s), six oracles, three null arms\n`)

for (const mutant of selected) {
  let applicable = true
  for (const edit of editsOf(mutant)) {
    const source = read(mutant.file)
    if (!source.includes(edit.from)) {
      applicable = false
      break
    }
    write(mutant.file, source.replace(edit.from, edit.to))
  }
  if (!applicable) {
    restore()
    results.push({ ...mutant, verdict: 'NO LONGER APPLICABLE' })
    console.log(`  M${mutant.n}  NO LONGER APPLICABLE  ${mutant.what}`)
    continue
  }

  const killers = []
  const details = []
  const tsc = runTsc(mutant.file)
  if (tsc.killed) {
    killers.push('tsc')
    details.push(tsc.detail)
  }
  // A package whose typecheck is red cannot run its suite, and a tally that never printed would
  // read as a kill by the wrong oracle. So the suites run only where the build still stands.
  if (!tsc.killed) {
    const quotas = runSuite('quotas', QUOTAS_FAILURE_FLOOR)
    if (quotas.killed) {
      killers.push('quotas')
      details.push(quotas.detail)
    }
    const sol = runSuite('sol', SOL_FAILURE_FLOOR)
    if (sol.killed) {
      killers.push('sol')
      details.push(sol.detail)
    }
    const scan = runScan()
    if (scan.killed) {
      killers.push('scan')
      details.push(scan.detail)
    }
    const matrix = runMatrix()
    if (matrix.killed) {
      killers.push('matrix')
      details.push(matrix.detail)
    }
    // The satellite suite is 2463 cases and runs only where it is the declared oracle or where
    // nothing cheaper fired, which keeps a full campaign inside a sitting without ever letting a
    // mutant be judged by silence.
    if (mutant.mustKill === 'ai' || killers.length === 0) {
      const ai = runSuite('ai', AI_FAILURE_FLOOR)
      if (ai.killed) {
        killers.push('ai')
        details.push(ai.detail)
      }
    }
  }

  restore()

  const detail = `${killers.length === 0 ? 'nothing fired' : killers.join(' + ')}: ${details.join('; ')}`
  const verdict =
    mutant.expect === 'alive'
      ? killers.length === 0
        ? 'survived (null arm)'
        : `NULL ARM DIED (${killers.join(' + ')})`
      : killers.length === 0
        ? 'ALIVE'
        : killers.includes(mutant.mustKill)
          ? 'killed'
          : `KILLED WITHOUT ITS OWN ORACLE (${killers.join(' + ')}, needs ${mutant.mustKill})`
  results.push({ ...mutant, verdict, killers, detail })
  console.log(`  M${mutant.n}  ${verdict.padEnd(44)} ${mutant.what}  [${detail}]`)
}

const alive = results.filter((r) => r.verdict === 'ALIVE')
const wrong = results.filter((r) => r.verdict.startsWith('KILLED WITHOUT'))
const nullDied = results.filter((r) => r.verdict.startsWith('NULL ARM DIED'))
const stale = results.filter((r) => r.verdict === 'NO LONGER APPLICABLE')

console.log(
  `\nmetering campaign: ${results.length} judged, ${alive.length} alive, ${wrong.length} killed by the wrong oracle, ` +
    `${nullDied.length} null arm(s) died, ${stale.length} no longer applicable`
)
for (const r of [...alive, ...wrong, ...nullDied]) {
  console.log(`\nM${r.n}  ${r.verdict}\n  ${r.what}\n  ${r.why}`)
}
process.exit(alive.length + wrong.length + nullDied.length + stale.length === 0 ? 0 : 1)
