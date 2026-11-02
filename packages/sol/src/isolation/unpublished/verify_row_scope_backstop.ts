import { ISOLATION_PLANES, type Plane } from '../../types/isolation_kind.js'
import IsolationConfigException from '../../exceptions/unpublished/isolation_config_exception.js'
import type { MultitenancyConfig } from '../../types/config.js'
import { PLANE_ROW_SCOPE } from '../plane_row_scope.js'
import type { DriverProtection } from '../driver.js'
import type { ProtectedRelation } from '../protected_relation.js'
import { assertRowScopeRlsPresent, assertRowScopeTablesDeclared } from '../rls_boot_probe.js'
import type { EngineCatalog } from '../engine_catalog.js'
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
  const { db, config, protection, catalog, scoped, warn } = input
  const rowScopePlanes = rowScopePlanesOf(protection)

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
  assertRowScopeTablesDeclared(relations, armedPlanes)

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
      throw new IsolationConfigException(
        `The active driver declares no engine catalog (${catalog.reason}) and ${groups.size} ` +
          `group(s) of derived relations on an armed row-scope plane need their policy checked. sol ` +
          `has no way to find out whether those policies exist, so the wall reads identically ` +
          `whether it was installed or not. ISO-06 refuses this pair at registration, so reaching ` +
          `it here means the driver was not registered through IsolationDriverRegistry.`
      )
    }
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
      assertRowScopeRlsPresent(report, group.rows)
    }
  }

  // A PLANE DECLARED AND NOT APPLIED IS TOLD, which is what survives of the warning this rewrite
  // deleted. The old one fired on `choice === 'rowscope-pg' && !config.isolation.rowScopeRls`, so it
  // read a flag an operator set rather than a fact, and it could not fire at all for the shared plane
  // under the default driver. This one reads the ledger. It is a warning here and becomes a REFUSAL
  // with ISO-09's default install, where a host that has not applied the shared plane's migration
  // says so with `acknowledgeNoBackofficeBackstop` or does not boot; the tenant plane's entry is
  // `declinable: false`, because under `rowscope-pg` the row predicate is the only wall there is.
  for (const plane of unarmedPlanes) {
    const entry = PLANE_ROW_SCOPE[plane]
    if (!entry.rowScope) continue
    warn(
      `multitenancy: the "${plane}" isolation plane is walled by row-level security under the ` +
        `active driver, and the "${entry.installedBy}" migration is not in the applied-migration ` +
        `ledger. Nothing in the engine separates this plane's rows: isolation rests on the query ` +
        `shape alone, which a hand-written top-level orWhere escapes. Run the migration ` +
        `(node ace configure --with=${plane === 'backoffice' ? 'rls-backoffice' : 'rls'}, then ` +
        `node ace migration:run).`
    )
  }

  const counts = new Map<Plane, number>()
  for (const plane of ISOLATION_PLANES) counts.set(plane, 0)
  for (const relation of relations) {
    counts.set(relation.plane, (counts.get(relation.plane) ?? 0) + 1)
  }

  return { armedPlanes, relations, countByPlane: counts, unarmedPlanes }
}
