import type { AppEnvironments } from '@adonisjs/core/types/app'
import { ISOLATION_PLANES, type Plane } from '../../types/isolation_kind.js'
import IsolationConfigException from '../../exceptions/unpublished/isolation_config_exception.js'
import type { MultitenancyConfig } from '../../types/config.js'
import { PLANE_ROW_SCOPE } from '../plane_row_scope.js'
import type { DriverProtection } from '../driver.js'
import type { ProtectedRelation } from '../protected_relation.js'
import {
  assertPlaneFunctionsAgree,
  assertRowScopeRlsPresent,
  assertRowScopeTablesDeclared,
  probePlaneFunctions,
} from '../rls_boot_probe.js'
import type { EngineCatalog } from '../engine_catalog.js'
import { IMMUTABLE_TABLES } from '../../audit/immutable_tables.js'
import { PLATFORM_SESSION_RELATIONS } from '../platform_read_functions.js'
import { probeRuntimeRoleShape, probeTenantKeys } from '../rls_boot_probe.js'
import type { AuditChainSubject } from '../runtime_role_shape.js'
import { declaredSubjectOf, deriveReferenceFindings } from '../tenant_keys.js'
import type { ReferenceFinding } from '../tenant_keys.js'
import { assertRuntimeRoleShape } from './runtime_role_verdict.js'
import { recordAcknowledgedRoleFindings } from './runtime_role_report.js'
import {
  isMigrationApplied,
  readAppliedMigrations,
  rowScopePlanesOf,
  type LedgerReader,
} from './derive_protected_relations.js'

/**
 * Boot's reader of ISO-05's derivation: which planes are armed, whether every derived relation
 * carries its policy, and what the per-plane count was.
 *
 * WHAT THIS REPLACES, and the condition it replaces is the whole defect. The provider used to run
 * the probe behind `if (choice === 'rowscope-pg' && config.isolation?.rowScopeRls === true)`, two
 * gates on facts that have nothing to do with whether a relation needs a policy: a driver NAME
 * compared at a call site, and an operator's claim. For a `schema-pg` host, which is this package's
 * headline topology, the probe never ran at all, so a host that applied the backoffice backstop and
 * declared per-tenant models on the shared plane got no check of either. The trigger is now the
 * derived set and the driver's own declaration, which is what ISO-06's statement asks for.
 *
 * IT IS NOT YET ISO-06's CHOKE AND THAT IS DELIBERATE. ISO-06 publishes
 * `assertIsolationPreconditions(protectedRelations)` as a single unconditional statement at the top
 * level of the provider's boot, with `check-rls-probe-choke.mjs` as an AST scan whose subject is that
 * call expression, its position AND its sole argument, so that re-adding a gate, or moving the gate
 * INTO the argument, is a CI failure rather than a review miss. `06-isolation.md` section 4 puts
 * ISO-05 before ISO-06 "because the choke needs a subject", and this is that subject landing first.
 * What this function already does is the half ISO-05 owns, and the call below is written
 * UNCONDITIONALLY so that ISO-06 publishes a name and adds a scan rather than having to unwind a
 * condition this commit wrote.
 *
 * THE PROBE IS CALLED ONCE PER GROUP AND NOT ONCE, which this commit measured against the probe's own
 * signature. `probeRlsCatalog` takes one schema and one scope column for a list of tables, and
 * neither is constant across a derived set: the shared plane lives in `backofficeSchemaName` while
 * the tenant plane under `rowscope-pg` lives in `centralSchemaName`, and each shared-plane model
 * declares its OWN `tenantColumn`, which `tests/fixtures/models` exercises on purpose with a second
 * column name. A single call would have probed one schema for relations in two and asked one column
 * of relations carrying another, and the NOT NULL half of the answer would have come back false for
 * every relation whose column was not the one asked about. So the relations are grouped by the pair
 * the probe is parameterised on. ISO-07 reworks that signature into a report object, and the grouping
 * here is what it will replace.
 */

/** What boot hands in, so this module reads no ambient state and a spec needs no app. */
export interface RowScopeBackstopInput {
  readonly db: LedgerReader
  readonly config: MultitenancyConfig
  readonly protection: DriverProtection
  /**
   * ISO-06's catalog answer, taken from the ACTIVE DRIVER's own declaration.
   *
   * It arrives as an argument rather than being read here, for the same reason `db` does: this module
   * reads no ambient state and a spec needs no app. And it is the driver's answer rather than a
   * comparison against the driver's NAME, which is the defect ISO-06 replaces at this very call.
   */
  readonly catalog: EngineCatalog
  /** ISO-05's derived set, unfiltered: this function applies the applied-migration filter itself. */
  readonly scoped: readonly ProtectedRelation[]
  readonly warn: (message: string) => void
  /**
   * The process this boot is running in, which decides whether a refusal here REFUSES or is
   * deferred to the doctor. See `deferRefusalsToDoctorIn` for the vocabulary and its reasons.
   */
  readonly environment: AppEnvironments
}

/**
 * The one environment in which a boot-phase isolation refusal is deferred to the doctor instead of
 * stopping the process, and the four that still refuse.
 *
 * `console` ALONE, because that is the environment every `ace` command boots in, and the whole
 * defect is that the repair each of these refusals prints is a migration: AdonisJS boots the
 * application before it constructs the migration runner, so the refusal fires inside
 * `node ace migration:run` and the host can neither boot nor migrate. `06-isolation.md` states this
 * as the first of the two things that make ISO-17's refusal survivable, and it is equally the fix
 * for ISO-05's and ISO-09's, which the round of 2026-11-04 found deadlocked in the same way.
 *
 * `test` REFUSES, and that is the load-bearing half of this vocabulary. Sol's own specs assert these
 * refusals, and they run under `test`: exempting it would leave every one of them passing while
 * asserting nothing, which is the inert-guard shape this package spends most of its gates on. A
 * change here that turns the suite green has disarmed it rather than fixed it.
 *
 * `repl` REFUSES, named rather than left to fall through. A repl is diagnostic and an argument could
 * be made for exempting it, but the diagnosis path this design actually names is `node ace doctor`,
 * which is `console`, so a repl buys nothing a doctor does not and refusing keeps the exemption to
 * one word. `unknown` refuses because an environment sol cannot read is not one it can clear.
 */
export function deferRefusalsToDoctorIn(environment: AppEnvironments): boolean {
  return environment === 'console'
}

export interface RowScopeBackstopResult {
  /** Planes the driver walls with a row predicate AND whose migration the ledger carries. */
  readonly armedPlanes: readonly Plane[]
  /** The protected set: the derived relations on those planes. */
  readonly relations: readonly ProtectedRelation[]
  /** Per-plane count, which is what the metric emits for every plane including zero. */
  readonly countByPlane: ReadonlyMap<Plane, number>
  /** Planes the driver walls with a row predicate and whose migration the ledger does NOT carry. */
  readonly unarmedPlanes: readonly Plane[]
}

/** The schema a plane's relations live in, which is a property of the plane and of configuration. */
export function schemaOfPlane(plane: Plane, config: MultitenancyConfig): string {
  // The tenant plane only reaches here under a driver that row-scopes it, which is `rowscope-pg`,
  // where every tenant's rows live in the central connection and schema. That is what demand 18's
  // anchor means when it says the probe runs against `centralConnectionName` and `centralSchemaName`,
  // and ISO-05 spells it out: the `none` answer for the central PLANE is not a statement about the
  // central SCHEMA.
  if (plane === 'backoffice') return config.backofficeSchemaName
  return config.centralSchemaName
}

/**
 * The connection a plane's relations are probed on.
 *
 * Both are central-connection reads today and they are written as two lines rather than one, because
 * the shared plane has its own configurable connection and a host that points `backofficeConnection`
 * elsewhere would otherwise have its shared relations probed on a connection they are not in. The
 * boot wiring makes the same distinction when it assigns `connection` per plane out of `planeOf`.
 */
export function connectionOfPlane(plane: Plane, config: MultitenancyConfig): string {
  if (plane === 'backoffice') return config.backofficeConnectionName
  return config.centralConnectionName
}

export async function verifyRowScopeBackstop(
  input: RowScopeBackstopInput
): Promise<RowScopeBackstopResult> {
  const { db, config, protection, catalog, scoped, warn, environment } = input
  const rowScopePlanes = rowScopePlanesOf(protection)
  // Computed once and named, so every refusal below reads the same decision and a reader can see
  // which refusals it reaches. `refuseOrDefer` is what each of them calls instead of throwing.
  const deferring = deferRefusalsToDoctorIn(environment)
  const refuseOrDefer = (message: string): never | void => {
    if (!deferring) throw new IsolationConfigException(message)
    // DEFERRED AND NOT SWALLOWED. The finding travels out as a warning on the same sink ISO-05's
    // text already uses, so `node ace doctor` and the boot log both carry it, and the process that
    // can apply the repair is the one that gets to see it. The sentence says the refusal was
    // deferred rather than passed, because a line that reads like an ordinary warning is how a
    // host learns the wrong thing about its own posture.
    warn(
      `multitenancy: ${message} This is an ace command, so sol is not refusing the boot here, ` +
        `which is the only way the migration that repairs it can run. A serving process REFUSES ` +
        `on this same state, so the deploy is still blocked until it is repaired or acknowledged.`
    )
  }

  // ONE LEDGER READ FOR EVERY PLANE, and it throws rather than defaulting to empty. "I could not ask
  // the ledger" and "nothing is applied" are two states, and conflating them here would mean a
  // database the boot cannot reach reads as a host with no backstop, which under ISO-09's default
  // install is a refusal and under this commit is a silent skip of the probe. The pool item of wave 3
  // took the same decision one commit earlier with its `unreadable` member.
  const applied =
    rowScopePlanes.length > 0
      ? await readAppliedMigrations(db, config.centralConnectionName, config.centralSchemaName)
      : new Set<string>()

  const armedPlanes: Plane[] = []
  const unarmedPlanes: Plane[] = []
  for (const plane of rowScopePlanes) {
    const entry = PLANE_ROW_SCOPE[plane]
    if (!entry.rowScope) continue
    if (isMigrationApplied(applied, entry.installedBy)) armedPlanes.push(plane)
    else unarmedPlanes.push(plane)
  }

  const relations = scoped.filter((relation) => armedPlanes.includes(relation.plane))

  // ISO-05's third fail state, before the probe rather than after it: a plane whose wall is armed and
  // whose derived set is empty is a wall with nothing behind it, and running the probe over an empty
  // subject first would report clean and make the refusal look like a second opinion.
  //
  // IT IS CAUGHT RATHER THAN GIVEN A CALLBACK, and the reason is ownership. The refusal's text and
  // its two repairs live in `rls_boot_probe.ts`, which ISO-08 makes the single owner of the catalog
  // vocabulary, and threading a `refuse` callback through that module would put this module's
  // deferral decision inside ISO-08's. So the throw stays where it is and the environment decision
  // stays here, narrowed to this one exception type: anything else, including a programming error
  // in the assertion itself, propagates untouched. This refusal is the one the round of 2026-11-04
  // measured on every bare install, where it names two repairs a refused host cannot perform.
  try {
    assertRowScopeTablesDeclared(relations, armedPlanes)
  } catch (error) {
    if (!deferring || !(error instanceof IsolationConfigException)) throw error
    refuseOrDefer(error.message)
  }

  // Grouped by the pair `probeRlsCatalog` is parameterised on. See this module's docblock for why one
  // call cannot answer for a set spanning two schemas and two tenant columns.
  const groups = new Map<string, { plane: Plane; column: string; rows: ProtectedRelation[] }>()
  for (const relation of relations) {
    const key = `${relation.plane}\u0000${relation.tenantColumn}`
    const group = groups.get(key)
    if (group) group.rows.push(relation)
    else groups.set(key, { plane: relation.plane, column: relation.tenantColumn, rows: [relation] })
  }
  // ISO-06's trigger, and the one thing that is NOT a condition anybody wrote at a call site: the
  // driver's own declaration. A driver with no catalog reader cannot reach here with a group to probe,
  // because a plane it walls with a row predicate would have been refused at registration by the pair
  // `assertDriverCatalog` holds. This is defence in depth and the refusal says so, rather than being
  // a skip that reads at boot exactly like a plane with nothing to protect. The narrowing is also
  // what gives the loop below a reader at all: `EngineCatalog` has no `probe` until the `none` arm is
  // out, so there is no spelling in which a group is probed by a driver that said it cannot answer.
  if (groups.size > 0) {
    if (catalog.catalog === 'none') {
      refuseOrDefer(
        `The active driver declares no engine catalog (${catalog.reason}) and ${groups.size} ` +
          `group(s) of derived relations on an armed row-scope plane need their policy checked. sol ` +
          `has no way to find out whether those policies exist, so the wall reads identically ` +
          `whether it was installed or not. ISO-06 refuses this pair at registration, so reaching ` +
          `it here means the driver was not registered through IsolationDriverRegistry.`
      )
    }
    // THE PROBE LOOP IS AN `else` AND THAT IS NOT TIDYING. `EngineCatalog` has no `probe` member
    // until the `none` arm is narrowed out, so before the deferral above could return rather than
    // throw, falling through to this loop was unreachable and the narrowing was free. It is
    // reachable now in an `ace` command, where there is nothing to probe with and nothing to
    // report, so the deferred warning is the whole of what that process can say.
    else {
      for (const group of groups.values()) {
        // THREE INVARIANTS MEET ON THIS ONE CALL. ISO-08 made the probe read the roles this
        // connection holds in the same call on the same connection, so the role comparison can never
        // be handed a set read against a different `current_user`. ISO-06 made the reader the DRIVER's
        // declaration rather than an import, so "can this engine be questioned" is answered by a
        // declaration and never by a name compared here. And ISO-07 made what comes back a REPORT
        // whose only accessor is a total `verdictFor`, so there is no collection at this call site
        // whose emptiness could be read as a pass.
        const report = await catalog.probe(
          db as never,
          connectionOfPlane(group.plane, config),
          schemaOfPlane(group.plane, config),
          group.rows.map((relation) => relation.relation),
          group.column
        )
        // ROUTED THROUGH `refuseOrDefer` LIKE EVERY OTHER REFUSAL IN THIS FUNCTION, which is root 3
        // of the round of 2026-11-07 and the one refusal here that was not.
        //
        // WHAT IT COST. `deferRefusalsToDoctorIn('console')` is true and exists, in its own words,
        // because deferring is "the only way the migration that repairs it can run". Five sibling
        // assertions ask it; this loop threw directly. So the day-2 workflow sol documents was
        // closed: a host adds a per-tenant shared-plane model, writes the migration that creates the
        // table and its policy, runs `node ace migration:run`, and `ready` derives a relation the
        // migration has not created yet, this call throws `not-found`, `kernel.loading` rejects out
        // of `Kernel.find()`, and THE COMMAND NEVER RUNS. The host cannot reach the repair the
        // refusal names. It was unreachable before `f19aa7f` only because the derivation then ran in
        // `boot`, where no host model had registered and this loop therefore saw sol's own two
        // relations and nothing else.
        //
        // Narrowed to the same exception type as its sibling above, so a programming error inside
        // the assertion still propagates untouched.
        try {
          assertRowScopeRlsPresent(report, group.rows)
        } catch (error) {
          if (!deferring || !(error instanceof IsolationConfigException)) throw error
          refuseOrDefer(error.message)
        }
      }
    }
  }

  // A PLANE DECLARED AND NOT APPLIED IS A REFUSAL NOW, which is ISO-09's default install arriving
  // and the sentence the previous version of this block promised. It was a warning for two commits
  // because the migration was opt-in: a host that never asked for `--with=rls-backoffice` had no
  // backstop and no reason to be told it was missing in a way that stopped the boot. The default
  // install inverts that. sol's own configure step now puts the `installedBy` migration of every
  // plane the built-in PostgreSQL drivers wall with a row predicate into the host's plan without
  // being asked, so a plane whose migration the ledger does not carry is a host that EITHER has not
  // run its migrations or has decided it does not want the wall, and those two are told apart by one
  // thing only: whether the configuration says so.
  //
  // THE FLAG'S NAME IS READ OFF THE RECORD AND NOT WRITTEN HERE, which is what `declinable` is for.
  // `AcknowledgementFlag` ties that name to the config type's own keys, so a flag the record names
  // and the configuration does not carry is a compile error, and this refusal, the doctor's line and
  // the config field are three readers of one declaration rather than three strings.
  //
  // A PLANE WHOSE ENTRY IS NOT DECLINABLE REFUSES WITH NO FLAG TO NAME, which is the tenant plane
  // under `rowscope-pg`: there the row predicate is the entire boundary, so there is no weaker
  // posture to acknowledge, and the refusal says that instead of naming a flag a host could set.
  for (const plane of unarmedPlanes) {
    const entry = PLANE_ROW_SCOPE[plane]
    if (!entry.rowScope) continue

    const shared =
      `The "${plane}" isolation plane is walled by row-level security under the active driver, and ` +
      `the "${entry.installedBy}" migration is not in the applied-migration ledger. Nothing in the ` +
      `engine separates this plane's rows: isolation rests on the query shape alone, which a ` +
      `hand-written top-level orWhere escapes.`

    if ('declinable' in entry.declinable) {
      refuseOrDefer(
        `${shared} This plane cannot be declined: ${entry.declinable.reason} Run ` +
          `node ace migration:run.`
      )
      continue
    }

    const flag = entry.declinable.flag
    if (config[flag] === true) {
      // ACKNOWLEDGED, SO THE BOOT PROCEEDS AND THE WARNING STAYS, which is discipline rule 7's shape:
      // the flag is the only way through, and what it buys the host is a boot rather than silence.
      // `16-health-doctor.md`'s doctor lists the flag with the fact beside it, so the posture is
      // reported by something an operator reads on purpose rather than only by a line in a boot log.
      warn(
        `multitenancy: ${shared} The configuration sets ${flag}, so sol is booting without it. ` +
          `This plane now rests on ISO-02's typed entry, ISO-12's choke filter and the CI scan ` +
          `alone, and a raw spelling the scan cannot see, such as a relation name assembled by ` +
          `concatenation, reaches every tenant's rows. node ace doctor reports this posture.`
      )
      continue
    }

    refuseOrDefer(
      `${shared} Run the "${entry.installedBy}" migration (node ace migration:run), or, if this ` +
        `deployment deliberately runs without the engine backstop on this plane, set ${flag}: true ` +
        `in config/multitenancy.ts. sol refuses rather than warning because the two states it ` +
        `cannot tell apart, a host that has not finished migrating and a host that decided against ` +
        `the wall, have the same reads and different intentions, and only the configuration can say ` +
        `which this is.`
    )
  }

  // ISO-09'S CATALOG GUARD, EXTENDED TO THE PLANE'S OWN FUNCTIONS. The GUC-name half runs per
  // relation inside `assertRowScopeRlsPresent` above, where ISO-08 armed it on `policyQuals`. This is
  // the half ISO-09's extension of 2026-09-16 added, and it is per PLANE rather than per relation
  // because the six functions are one set created once: reading them per relation would issue the
  // same two statements for every table on the plane.
  //
  // IT RUNS ONLY FOR AN ARMED PLANE WITH RELATIONS ON IT. A plane nobody armed has no policies for a
  // dependency to exist on, and a host that declined the backstop has no platform policies either, so
  // demanding the functions there would refuse a boot over objects the host deliberately does not
  // use. The functions themselves land on every PostgreSQL host, which is ISO-13's statement, so this
  // condition is about the POLICIES that call them and not about their existence.
  if (catalog.catalog === 'engine') {
    for (const plane of armedPlanes) {
      const onPlane = relations.filter((relation) => relation.plane === plane)
      if (onPlane.length === 0) continue
      const entry = PLANE_ROW_SCOPE[plane]
      if (!entry.rowScope) continue
      if (entry.platformReadClause.kind !== 'admitted') continue
      const probe = await probePlaneFunctions(
        db as never,
        connectionOfPlane(plane, config),
        config.centralSchemaName,
        schemaOfPlane(plane, config),
        onPlane.map((relation) => relation.relation)
      )
      assertPlaneFunctionsAgree(probe, config.centralSchemaName, entry.platformReadClause.claim)
    }
  }

  // ISO-15, AND IT RUNS BEHIND THE SAME CHOKE FOR THE REASON ISO-06 GIVES. The choke's own docblock
  // has said since ISO-06 landed that "ISO-15's owner and role reads and ISO-13's dependency reads
  // are wave 4's and land behind this same call", and this is that. A second unconditional statement
  // in the provider would be a second thing somebody has to remember to add, which is the whole
  // argument for a choke; `check-rls-probe-choke.mjs` holds the provider to one call with one
  // argument, so a precondition that could not live here could not land at all.
  //
  // THE RECORDING IS OUTSIDE THE ENGINE CONDITION AND THE READ IS INSIDE IT, which the closing round
  // of 2026-11-03 found the wrong way round. `runtime_role_report.ts` keeps three states apart:
  // `undefined` means nothing booted sol in this process, `[]` means a boot looked and acknowledged
  // nothing, and a non-empty list is what a flag admitted. With the call inside the condition below, a
  // `sqlite-memory` host booted, read nothing because there is nothing to read, and recorded NOTHING,
  // so the doctor could not tell it from a process that never booted and reported
  // `runtime_role_posture_unknown` as a warning on a host that is entirely correct. A false warning on
  // a correct host is how an operator learns to stop reading the report, so the empty list is written
  // first and the engine block overwrites it with what it found.
  // ---- ISO-17: the engine's referential integrity reads no policy -----------------------------
  //
  // THE SUBJECT IS `scoped` AND NOT `relations`, and the difference is the invariant. `relations` is
  // `scoped` filtered by the armed planes, which is the applied backstop migration; ISO-17 says in so
  // many words that its subject is deliberately NOT that, because a host that declined its row
  // policies under `acknowledgeNoBackofficeBackstop` declined POLICIES and did not thereby decline
  // referential integrity. One boolean waiving a second guarantee is the conflation section 7's
  // decision 13 spent a pass undoing. It is also both sources rather than one: `scoped` is
  // `deriveScopedRelations`'s result, which answers for the shared plane from ISO-01's declarations
  // and for the tenant plane under `rowscope-pg` from the driver's configured column, and a subject
  // read from ISO-01 alone omits every tenant-plane relation on the one driver where the row
  // predicate is the whole wall.
  if (catalog.catalog === 'engine') {
    const planes = [...new Set(scoped.map((relation) => relation.plane))]
    const findings: ReferenceFinding[] = []
    for (const plane of planes) {
      const onPlane = scoped.filter((relation) => relation.plane === plane)
      if (onPlane.length === 0) continue
      const rows = await probeTenantKeys(
        db as never,
        connectionOfPlane(plane, config),
        schemaOfPlane(plane, config),
        declaredSubjectOf(onPlane)
      )
      findings.push(...deriveReferenceFindings(rows))
    }

    // TWO KINDS REFUSE AND FOURTEEN ARE LINES, and the split is read off the vocabulary rather than
    // compared against a list here. Every other kind is a shape a host can hold on purpose, like a
    // deliberately fleet-wide idempotency key, or cannot repair at all, like the unique constraint a
    // partitioned parent refuses outright, and `00-foundation.md`'s discipline rule 8 is that a
    // control which cannot be obeyed is not a control.
    const refused = findings.filter((finding) => finding.refuses)
    if (refused.length > 0) {
      const lines = refused.map(
        (finding) => `  - [${finding.kind}] ${finding.object}: ${finding.reads}`
      )
      const unkeyed =
        `Refusing to boot: the engine resolves a reference between two per-tenant relations without ` +
        `consulting any policy in 06-isolation.md, so these constraints cross the tenant ` +
        `boundary.\n${lines.join('\n')}\n` +
        `A reference from one tenant's row to another's is ACCEPTED, the same reference to an id ` +
        `that exists for nobody is refused 23503 and is therefore an existence oracle over another ` +
        `tenant's primary keys, the referenced row can then not be deleted by its owner, and under ` +
        `ON DELETE CASCADE its owner's delete destroys the referencing row. The repair carries the ` +
        `tenant column on both sides at the same position, FOREIGN KEY (tenant_column, parent_id) ` +
        `REFERENCES parent (tenant_column, id), answered by UNIQUE (tenant_column, id) on the ` +
        `parent, and it is staged: ADD CONSTRAINT ... NOT VALID first, then VALIDATE, then drop the ` +
        `old single-column reference, whose lock is the widest of the three. 06-isolation.md's ` +
        `ISO-17 carries the measured lock and index costs, and they are not small.`

      // ISO-17'S DECLINE FLAG, WHICH `06-isolation.md` SPECIFIED AND NOTHING LANDED. The design's
      // own closing round added two things to stop this refusal being a deadlock, and the round of
      // 2026-11-04 measured that neither arrived: the flag appeared nowhere in the package while
      // four documents named it, and the refusal fired in every `ace` command. This is the flag.
      //
      // It is a POSTURE and not a per-constraint exception list, which the design states and the
      // pass that proposed the list had withdrawn: it declares that this host's references are
      // unkeyed, it admits no entries, and sol derives nothing from it. Attached to the refusal and
      // never to a warning, which is discipline rule 7 and what `acknowledgeNoBackofficeBackstop`
      // and `acknowledgeUnadjudicatedEngineVersion` already do.
      if (config.isolation?.acknowledgeUnkeyedTenantReferences === true) {
        warn(
          `multitenancy: ${unkeyed} The configuration sets ` +
            `isolation.acknowledgeUnkeyedTenantReferences, so sol is booting with these references ` +
            `in place. Every read above is available to request-path code inside one tenant's ` +
            `claim with no platform session in existence, and node ace doctor reports this posture.`
        )
      } else {
        refuseOrDefer(
          `${unkeyed} If this deployment cannot carry the composite keys today, set ` +
            `isolation.acknowledgeUnkeyedTenantReferences: true in config/multitenancy.ts, which ` +
            `declares the posture in writing rather than leaving the host to choose between an ` +
            `outage and a rollback.`
        )
      }
    }
    // THE NON-REFUSING FINDINGS ONLY, and the filter is what the deferral made necessary. Before
    // this change a refusing finding threw, so this loop only ever saw reportable ones and could
    // say "ISO-17 reports this rather than refusing" about every row it printed. Now a refusing
    // finding can reach here, in an `ace` command or under the flag, and printing that sentence
    // beside it would tell the operator the opposite of what just happened.
    for (const finding of findings.filter((row) => !row.refuses)) {
      warn(
        `multitenancy: [${finding.kind}] ${finding.object}. ${finding.reads}. ISO-17 reports this ` +
          `rather than refusing, and node ace doctor lists it.`
      )
    }
  }

  recordAcknowledgedRoleFindings([])

  // THE TRIGGER IS THE DRIVER'S OWN DECLARATION AND NEVER ITS NAME, which is ISO-06's rule applied
  // once more. Under `sqlite-memory` there are no roles, no row security and no definer functions, so
  // both layers would derive an empty subject and the boot would pass with no flag, which section 5's
  // acceptance line requires; asking anyway would issue `pg_roles` reads against a driver that has no
  // such catalog. The condition is `catalog.catalog === 'engine'`, the same declaration the probe
  // above is reached through.
  if (catalog.catalog === 'engine') {
    // THE SUBJECT IS WIDER THAN THE PROTECTED SET, and each addition is one ISO-15 names. The derived
    // relations on every armed plane are the policies' own subject. `IMMUTABLE_TABLES` and SCP-05's
    // ledger and closures are there because their OWNERSHIP is a separate question from their
    // policies: a host that declined its row policies has not thereby declined the integrity of its
    // own audit trail, which is why those facts name their own flag.
    const qualified = (schema: string, relation: string): string => `"${schema}"."${relation}"`

    // THE AUDIT SUBJECT IS PARTITIONED HERE, ONCE, AND THE VERDICT IS HANDED THE PARTITION. The two
    // halves expect different privileges of the serving role, and until 2026-11-05 they were one
    // array: `AuditChainSubject`'s block carries the contradiction that made it one and why it could
    // not stay one. It is assembled at this line rather than re-derived in the decider because these
    // two constants are the only authority for which relation is which, and a decider that matched
    // relation names would be that authority spelt a second time.
    const auditSubject: AuditChainSubject = {
      sessionLedger: PLATFORM_SESSION_RELATIONS.map((relation) =>
        qualified(config.centralSchemaName, relation)
      ),
      chainTables: IMMUTABLE_TABLES.map((relation) =>
        qualified(config.backofficeSchemaName, relation)
      ),
    }
    const ledger = [...auditSubject.sessionLedger, ...auditSubject.chainTables]
    const subject = {
      relations: [
        ...relations.map((relation) =>
          qualified(schemaOfPlane(relation.plane, config), relation.relation)
        ),
        ...ledger,
      ],
      schemas: [...new Set([config.backofficeSchemaName, config.centralSchemaName])],
      ledger,
    }

    // ON EVERY CONNECTION THE APPLICATION SERVES WITH, which is ISO-15's statement and not a loop for
    // its own sake: "the central and the shared plane's when they are two". A host that points the
    // shared plane at another connection has two serving roles to answer for, and reading one of them
    // twice would report clean about a role nobody asked about.
    const acknowledgedLines: string[] = []
    for (const connectionName of [
      ...new Set([config.centralConnectionName, config.backofficeConnectionName]),
    ]) {
      const facts = await probeRuntimeRoleShape(db as never, connectionName, subject)
      for (const line of assertRuntimeRoleShape(facts, config, auditSubject)) {
        const said = `${line} (connection "${connectionName}")`
        warn(said)
        acknowledgedLines.push(said)
      }
    }
    // RECORDED AS WELL AS WARNED, so the posture survives the boot log. A warning is a line that
    // scrolls past, which is the argument `membership_gate_check.ts` already makes about ISO-04's
    // IDOR posture: a host that acknowledged a fact kept serving, and the only trace was one line in
    // a log nobody greps during an incident. The recording is unconditional, empty list included,
    // because an empty list is the answer on a clean host and is what tells it apart from a process
    // that never looked.
    recordAcknowledgedRoleFindings(acknowledgedLines)
  }

  const counts = new Map<Plane, number>()
  for (const plane of ISOLATION_PLANES) counts.set(plane, 0)
  for (const relation of relations) {
    counts.set(relation.plane, (counts.get(relation.plane) ?? 0) + 1)
  }

  return { armedPlanes, relations, countByPlane: counts, unarmedPlanes }
}
