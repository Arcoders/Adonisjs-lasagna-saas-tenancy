import type { IsolationDriverName } from '../isolation/driver.js'

/**
 * The shipped drivers plus any custom driver name registered through
 * `IsolationDriverRegistry`. Aliases the driver contract's own name type so
 * the two unions cannot drift apart.
 */
export type IsolationDriverChoice = IsolationDriverName

export interface IsolationConfig {
  /**
   * Which isolation strategy to use. Defaults to `schema-pg`. All four drivers
   * (`schema-pg`, `database-pg`, `rowscope-pg`, `sqlite-memory`) are
   * implemented and selectable.
   */
  driver: IsolationDriverChoice
  /**
   * For `schema-pg` and `database-pg`: the Lucid connection name whose
   * config is cloned to register tenant connections. Defaults to `'tenant'`.
   * `rowscope-pg` ignores this and shares `centralConnectionName` (it has no
   * per-tenant connection to clone).
   */
  templateConnectionName?: string
  /**
   * Lucid connection used for privileged provisioning DDL that the app's
   * request-serving role must NOT be able to run, currently `CREATE EXTENSION`
   * for pgvector (see `tenant:vector:provision` and the `pgvector_extension`
   * doctor check). It should point at a role with the required privilege
   * (superuser or a specifically granted role), kept separate from the app role
   * so the request path stays least-privilege. Defaults to
   * `centralConnectionName`; the app's normal query path never uses it.
   */
  provisionConnectionName?: string

  /**
   * ISO-15's declared exceptions: what this host knows its serving role can reach, each with a
   * required reason.
   *
   * IT IS UNDER THE `isolation` BLOCK AND NOT AT THE TOP LEVEL, by the same argument
   * `provisionConnectionName` already uses: `11-config-boot.md`'s acceptance bound of 32 top-level
   * fields is already passed, and this is an isolation fact rather than a deployment-wide one.
   *
   * THE HOST'S WORD ADMITS THE ENTRY INTO THE COMPARISON AND IT DOES NOT ADMIT THE CAPABILITY, which
   * is the sentence to read before writing one. For every declared ROLE the boot runs the attribute
   * axes over that role and then asks the one question that matters, what it confers on THIS
   * deployment's own relations: an entry passes when it holds no privilege on ISO-05's derived set, on
   * `13-audit-worm.md`'s `IMMUTABLE_TABLES`, on SCP-05's ledger or on its closures, owns none of them,
   * carries no privileged attribute, and cannot become a role that does. An entry whose own subject
   * fails its own check refuses the boot naming the entry and the fact.
   *
   * A ROLE THE SERVER PINS IS DECLARABLE, and an earlier version of ISO-15 made it the one thing that
   * was not. That version refused any entry naming a role below `FirstNormalObjectId`, on the
   * reasoning that a predefined role is PostgreSQL's and not the host's to vouch for, and the pass's
   * own closing round showed where that lands: a platform team adds an agent that needs
   * `pg_stat_activity`, the DBA runs `GRANT pg_read_all_stats TO app`, which is what PostgreSQL's own
   * documentation says to do and which confers nothing over any tenant row, and the fleet then drains
   * pod by pod with the only repair being to give up the monitoring. So the test is what the role
   * confers and not where its OID sits: `pg_read_all_stats` passes with its reason recorded,
   * `pg_read_all_data` holds `SELECT` on every relation in the subject and is refused, and the three
   * operating-system roles are refused by layer one before any declaration is read.
   *
   * WHAT A DECLARED FUNCTION IS TESTED BY IS NARROWER, which is section 7's decision 16 answered by
   * refusing its own recommendation: the attribute half of the role test applied to the function's
   * OWNER, and not the ownership clause, because that clause would refuse WRM-11's append functions,
   * which are owned by the chain tables' owner by design. Two honest bounds come with it: a definer
   * function owned by an ordinary role whose body CALLS one owned by a bypassing role hands its caller
   * the fleet and this read answers the ordinary role [G4-O4b], and the owner is one `ALTER FUNCTION`
   * away at any moment [G4-O5], which is decision 14's window and the reason the doctor's re-read
   * carries this fact rather than the boot alone.
   */
  runtimeRolePermitted?: readonly RuntimeRolePermittedEntry[]
  /**
   * ISO-16: boot on a PostgreSQL major sol records no baseline for, with three axes silent.
   *
   * WHY IT IS NOT THE SHARED PLANE'S DECLINE FLAG, which is ISO-16's own sentence and the reason this
   * is a field rather than a reuse. A host upgrading PostgreSQL has not declined its backstop and must
   * not be made to say that it did: `acknowledgeNoBackofficeBackstop` means "run the shared plane on
   * the type, the choke and the scan alone", and a cluster on major 16 is running every one of ISO-15's
   * engine reads and all three of the axes that are not per-major.
   *
   * WHAT IT ADMITS, which the first version of this invariant did not say and which made the flag
   * worthless. Axes 1, 3 and 5 of ISO-15's layer two compare against a set recorded per major, and on
   * an unadjudicated major there is no such set. Comparing against another major's set reports every
   * element that major added or dropped and refuses under layer two's own posture, which names no flag
   * at all, so a version flag that admitted the READ would hand the host straight to an unflaggable
   * refusal: a cluster on 16 would be told `pg_maintain` has vanished, a role 17 introduced. So this
   * flag admits the BOOT and the three axes do not run, which is a value the report carries per axis
   * rather than an empty difference. `node ace doctor` lists the version and which axes are silent.
   *
   * The way off this flag is not to set it for longer: it is to derive a baseline for the major on a
   * throwaway cluster and record it in `engine_baselines.ts`, which is what turns this host into a
   * compared one.
   */
  acknowledgeUnadjudicatedEngineVersion?: boolean

  /**
   * Declares that this host's per-tenant shared-plane references are unkeyed, so ISO-17's boot read
   * reports them instead of refusing.
   *
   * WHY IT EXISTS AND WHY IT IS LATE. `06-isolation.md` specified this field as one of the two
   * things ISO-17's own design round added "after measuring that without them it is a deadlock",
   * and it was named in four documents while existing in no source file. The closing round of
   * 2026-11-04 measured the consequence: a fleet with one ordinary single-column foreign key
   * between two per-tenant relations could not boot, could not migrate, because the repair is a
   * migration and AdonisJS boots every provider before it builds the migration runner, and could
   * not run `node ace doctor` either. The only exits were a hand-written psql session this design
   * never mentions or rolling sol back.
   *
   * IT IS A POSTURE AND ADMITS NO ENTRIES, which is the shape ISO-17's design chose over the
   * per-constraint exception list an earlier pass wrote and its panel withdrew. It says this host's
   * references are unkeyed; it does not say which, it cannot be made to say which, and sol derives
   * nothing from it. A list would have become a place to add a constraint rather than fix one.
   *
   * WHAT IT COSTS, stated rather than implied, because this is the weakest posture in this file. A
   * host that sets it keeps every read ISO-17 refuses for: a reference from one tenant's row to
   * another's is accepted, the same reference to an id that exists for nobody is refused `23503`
   * and is therefore an existence oracle over another tenant's primary keys, the referenced row
   * cannot then be deleted by its owner, and under `ON DELETE CASCADE` its owner's delete destroys
   * the referencing row. All of it is reachable from request-path code inside one tenant's claim
   * with no platform session in existence. `16-health-doctor.md`'s doctor lists the posture.
   *
   * The way off it is the staged repair the refusal prints, not setting it for longer.
   */
  acknowledgeUnkeyedTenantReferences?: boolean

  /**
   * Declares that this host's chain-table immutability triggers predate the shape WRM-05 requires, so
   * the boot reports them instead of refusing.
   *
   * WHAT THE REFUSAL IS AND WHY IT NEEDS A FLAG AT ALL. `13-audit-worm.md`'s WRM-05 reads each
   * immutability trigger's shape from the catalog and refuses a boot where a chain table admits a
   * mutation: no trigger for a mutating command, one that is disabled, one enabled for replica
   * sessions only, one carrying a `WHEN` clause, or one with the wrong timing or level. Every one of
   * those is a state in which the rows this package promises are append-only can be rewritten, and
   * the only remaining detection is WRM-03's checksum chain.
   *
   * THE STATE A REAL HOST IS IN TODAY IS NEITHER REFUSED NOR CLEAN, which is why the refusal is
   * narrower than the flag's name suggests. `CREATE TRIGGER` gives `tgenabled = 'O'`, and both
   * published chain-table stubs used it, so every existing host's triggers refuse an ordinary write
   * and do NOT fire in a session whose `session_replication_role` is `replica`, which is what
   * `pg_restore` and several migration tools set (**observed**,
   * `_evidence/wave8-2026-12-01/RESULT-w4.txt`, W4-08 to W4-10). That is reported and never refused on,
   * because refusing it would brick every host that took the migration over a state only the table's
   * owner can leave, which is the mistake the hardening pass of 2026-09-17 made four times before its
   * closing round found it.
   *
   * THE WAY OFF IT IS `node ace sol:audit:harden`, which renders and runs the shape install on the
   * provisioning connection and is idempotent (**observed**, W4-11 and W4-12). `20-execution.md`'s
   * twelfth ordering sequences that command before this refusal for the reason WRM-05 states: a host
   * that published `create_tenant_audit_logs_table` months ago never receives a regenerated stub, so
   * the command is the artefact that makes the refusal reachable and this flag is what a host sets
   * until it has run it. The doctor lists the posture beside the trigger shapes it found.
   *
   * IT LIVES IN THIS BLOCK AND NOT AT THE TOP LEVEL, which `11-config-boot.md` adjudicated against the
   * field budget, and it is therefore NOT a member of `AcknowledgementFlag`, which reads top-level
   * keys. That is the same position `acknowledgeUnadjudicatedEngineVersion` and
   * `acknowledgeUnkeyedTenantReferences` are in, and the cost is the same and is worth stating: the
   * refusal names this key as a string, so nothing ties the name to the field the way `keyof` ties
   * the four top-level ones.
   */
  acknowledgeUnhardenedAuditTriggers?: boolean
  /**
   * For `database-pg`: prefix used to name the per-tenant PostgreSQL
   * database (`<prefix><tenantId>`). Defaults to `tenant_`.
   */
  tenantDatabasePrefix?: string
  /**
   * For `rowscope-pg`: name of the column carrying the tenant id. Defaults
   * to `tenant_id`.
   */
  rowScopeColumn?: string
  // THE TWO FIELDS THAT USED TO SIT HERE ARE GONE, AND ISO-05 IS WHY. `rowScopeTables` listed the
  // tenant-scoped relations in the shared schema and `rowScopeRls` asserted that their policies were
  // installed. The invariant's words for this pair: "the two places core lets the two statements
  // disagree, a configuration array and a driver flag, both stop existing". The list was a second
  // statement of what every model already declares through ISO-01, and nothing compared the two, so
  // the decision that got skipped was adding a name for the relation somebody added in a hurry. The
  // flag was a claim: `true` meant an operator said the migration had run, and until the boot probe
  // landed nothing checked it, while a half-applied migration left the escapable `withTenantScope`
  // mixin as the only real boundary under a configuration that implied a hard one.
  //
  // What replaces them reads facts rather than intentions. The relations come from
  // `deriveProtectedRelations`, over the models that registered at ISO-01's choke and the active
  // driver's own `protection` record. Whether the policies exist comes from the applied-migration
  // ledger, `adonis_schema`, rather than from a boolean. A host that wants the weaker posture says so
  // with `acknowledgeNoBackofficeBackstop`, which is attached to a refusal in every environment
  // rather than to a warning, and which ISO-09's default install reads later in this wave.
  //
  // Removing them is BREAKING for a host that configured either, and deliberately so: the derived set
  // is a superset of any correctly maintained list, so what the host meets is a boot failure naming
  // the relations it had forgotten, which is the point.
  /**
   * For `rowscope-pg` (or any code using `withTenantScope`): how to behave
   * when a scoped model query runs outside both `tenancy.run()` and
   * `unscoped()`.
   *
   *  - `'strict'` (default): throw. The safe choice: a forgotten
   *    `tenancy.run()` in a job/script becomes a loud failure instead of
   *    a silent cross-tenant query.
   *  - `'allowGlobal'`: log nothing, skip the scope. Backwards-compatible
   *    with code that relied on the v1.x behavior.
   */
  rowScopeMode?: 'strict' | 'allowGlobal'
  /**
   * For `schema-pg` and `database-pg`: how many tenant connections may stay
   * open in Lucid's manager before the LRU evicts the oldest IDLE one.
   * Default 50. Each tenant connection holds its own pool, so keep this under
   * your PostgreSQL `max_connections` budget (roughly
   * `maxTenantConnections * poolMax` server connections). The LRU never evicts
   * a connection used within `evictionGracePeriodMs`.
   *
   * SIZING WARNING: this is a SOFT cap by default. Open connections scale with
   * concurrently ACTIVE tenants, not with this number: a burst of N active
   * tenants opens ~N pools (none are evictable inside the grace window), and
   * exhausting PostgreSQL `max_connections` takes down the whole database, not
   * just the burst. Size `max_connections` for your peak concurrent-tenant
   * count, front Postgres with PgBouncer at higher tenant counts, and see
   * `enforceConnectionCap` for the hard-bound trade-off. Full guidance:
   * docs "Scaling limits".
   */
  maxTenantConnections?: number
  /**
   * For `schema-pg`/`database-pg`: a tenant connection touched more recently
   * than this (ms) is treated as in-use and is never evicted, even when over
   * `maxTenantConnections`. Set comfortably above your p99 request duration so
   * an in-flight request is never severed. Default 30000.
   */
  evictionGracePeriodMs?: number
  /**
   * For `schema-pg`/`database-pg`: turn `maxTenantConnections` into a HARD cap.
   *
   * By default (`false`) the in-use-aware LRU favours availability: when the cap
   * is reached and every open connection is still inside `evictionGracePeriodMs`
   * (so none can be evicted without severing an in-flight request), it lets the
   * pool exceed the cap and warns. Under a burst of more than `maxTenantConnections`
   * concurrently-active tenants, open connections therefore trend toward the
   * number of active tenants, not the cap.
   *
   * Set this to `true` to favour a bounded server-connection budget instead:
   * `connect()` then refuses a NEW tenant connection in that situation and
   * throws `TenantConnectionLimitException` (HTTP 503), rather than exceeding the
   * cap. Recommended when you front PostgreSQL with PgBouncer or must keep server
   * connections strictly under `max_connections`. Default false.
   */
  enforceConnectionCap?: boolean
  /**
   * An ABSOLUTE upper bound on the connections THIS PROCESS holds open, the second tier above
   * `maxTenantConnections`. Unset by default (no ceiling).
   *
   * IT COUNTS EVERY POOL AND NOT THE TENANT POOL ALONE, which changed in wave 3 and is the half of
   * this field that was documented and not true. The count is the per-tenant pool, the read-replica
   * pool, and the template, central and backoffice connections; the replica pool used to carry its
   * own cap and no ceiling at all, so two pools each sat under their own bound while their sum went
   * past this one. Set BELOW `maxTenantConnections` the ceiling simply wins and the cap becomes
   * unreachable, which boot warns about; every pool sheds its idle connections once the ceiling is
   * reached, so nothing grows past it.
   *
   * `maxTenantConnections` is a SOFT target: with `enforceConnectionCap: false`
   * (the default) a burst of concurrently-active tenants lets the pool grow past
   * it, trending toward the active-tenant count and, unchecked, toward PostgreSQL
   * `max_connections`. This ceiling is the last-resort backstop: once the pool
   * reaches it, `connect()` refuses a NEW tenant connection with
   * `TenantConnectionLimitException` (HTTP 503) REGARDLESS of `enforceConnectionCap`,
   * so even an availability-favouring deployment can never exhaust the database.
   * It is UNBYPASSABLE: unlike the soft cap, operational paths (provisioning,
   * migrations, seeding) do NOT bypass it, and bulk/parallel operational paths
   * draw from a ceiling-derived `operationalConnectionBudget`, so no path can push
   * the pool past it. Leaving it unset trades that guarantee for availability.
   *
   * Set it generously ABOVE `maxTenantConnections` (headroom for burst) but safely
   * under `max_connections * poolMax`: the unit here is a registered CONNECTION, which is a knex
   * pool of up to its own `pool.max` sockets, so the server-side arithmetic is the operator's half
   * of the sum. Leave it unset only if another layer (PgBouncer, `enforceConnectionCap`) already
   * bounds server connections.
   */
  maxTenantConnectionsHardCeiling?: number
  /**
   * How many processes share this PostgreSQL server, so sol can divide its capacity and derive the
   * connection ceiling at boot instead of asking you to compute one. Every node of the deployment
   * that runs this application counts, including the ones that only run jobs or commands.
   *
   * Unset, no ceiling is derived and the one in `maxTenantConnectionsHardCeiling` stands (unset
   * there means no ceiling at all), with a diagnostic at boot. One is NOT the default: a fleet that
   * forgot this field would get a share computed as if it were alone on the server, which is exactly
   * the incident the derivation exists to prevent, so an undeclared count means no derivation rather
   * than an optimistic one.
   *
   * With it set, boot reads the server's `max_connections` and
   * `superuser_reserved_connections`, subtracts {@link IsolationConfig.reservedConnectionHeadroom}, divides by this
   * number, and REFUSES to start when the share cannot hold what this host is configured to want
   * (the tenant pool's cap, the replica pool's cap where replicas are configured, and the three
   * connections sol opens outside any pool). The refusal names every number in that sum.
   */
  deploymentNodes?: number
  /**
   * How many of the server's connections to leave for everyone who is not this fleet: a `psql`
   * session, migrations run from somebody's laptop, monitoring, a pooler's own bookkeeping. Default
   * 10. Only read when {@link IsolationConfig.deploymentNodes} is set, since it is a term of that derivation.
   *
   * The server's own `superuser_reserved_connections` is read and subtracted separately, so this
   * number is only about the slots a non-superuser could otherwise take.
   */
  reservedConnectionHeadroom?: number
  /**
   * For `schema-pg`/`database-pg`: how many connections the bulk/parallel
   * OPERATIONAL paths (the migration worker pool, the warm pool, satellite
   * migration temp clones) may hold open at once. Default 4.
   *
   * Operational work is bursty and must never crowd out request-serving
   * connections, so keep this small. It is a SOFT budget for those paths,
   * additionally clamped at runtime to `maxTenantConnectionsHardCeiling` (when
   * set) so a parallel/warm operation can never push the pool past the absolute
   * ceiling. Request-serving `connect()` calls do not draw from it.
   */
  operationalConnectionBudget?: number
  /**
   * Migrate (and seed) a tenant to head as part of provisioning, BEFORE it is
   * marked `active`. Default `false`, preserving the deliberate separation of
   * provision and migrate for existing consumers (who migrate the fleet on their
   * own schedule).
   *
   * With it `true`, the `InstallTenant` job provisions the storage, fires the
   * provision hooks, then applies all pending migrations and runs the `after:migrate`
   * seeders (via `healTenant`) and only THEN flips the tenant to `active`. A
   * UI-created tenant is therefore born fully migrated + seeded and can never land in
   * the active-but-unmigrated state that serves 500s and trips the doctor. A
   * migration failure leaves the tenant `failed` (never a half-baked `active`).
   * Idempotent with any separate fleet-migrate step (migrations are pending-only).
   */
  migrateOnProvision?: boolean
  /**
   * For `schema-pg`/`database-pg`: opt-in connection WARM POOL (F2). Pre-opens
   * connections for a set of OPERATOR-declared hot tenants at boot, so their first
   * request skips the cold-connection cliff (connection registration + physical
   * open) that an idle tenant otherwise pays on its first query.
   *
   * Off unless `enabled: true`. The tenant set is always operator-declared (a
   * static `tenants` list or an authenticated `selectTenants` hook), NEVER derived
   * from request input, so it cannot become an attacker-forced warm DoS. Warming
   * runs through the capped `connect()` (bounded by `operationalConnectionBudget`
   * and refused by the absolute ceiling), and fails closed: a warm failure is
   * logged and skipped, never thrown into a request.
   */
  warmPool?: WarmPoolConfig
  /**
   * For `schema-pg`/`database-pg`: PgBouncer awareness (F3). Detects whether the
   * database is fronted by a connection pooler and, in transaction-pooling mode,
   * confirms the tenant routing path is pooler-safe. Fail-closed: detection never
   * ASSUMES transaction pooling and never RAISES a cap or the ceiling. Off (or
   * `mode: 'off'`) unless configured. See {@link PgBouncerConfig}.
   */
  pgBouncer?: PgBouncerConfig
}

/** Opt-in connection warm pool (F2). See {@link IsolationConfig.warmPool}. */
export interface WarmPoolConfig {
  /** Warm the declared tenants at boot. Off (no-op) unless true. */
  enabled?: boolean
  /**
   * How many connections to pre-open per tenant. Default 1 (enough to erase the
   * cold cliff). Bounded, and the absolute ceiling still caps the total.
   */
  count?: number
  /**
   * The OPERATOR-declared hot tenants to warm, by id. Ignored when `selectTenants`
   * is set. Never populated from request input.
   */
  tenants?: string[]
  /**
   * An authenticated policy hook that returns the tenant ids to warm (an
   * alternative to a static `tenants` list, e.g. "the top N tenants by traffic").
   * Called once at boot, in the app's own context, never per request.
   */
  selectTenants?: () => string[] | Promise<string[]>
}

/** PgBouncer awareness + conservative auto-tune (F3). See {@link IsolationConfig.pgBouncer}. */
export interface PgBouncerConfig {
  /**
   * `'auto'` probes the server and adapts conservatively; `'transaction'` /
   * `'session'` assert a known pooling mode without probing; `'off'` (the default
   * when the block is absent) disables the feature. Detection is FAIL-CLOSED: it
   * never assumes transaction pooling unless confirmed.
   */
  mode?: 'auto' | 'transaction' | 'session' | 'off'
  /**
   * When true, a CONFIRMED transaction-pooling posture may apply a conservative
   * auto-tune (never RAISING a cap or the ceiling beyond the configured values;
   * detection can only confirm or tighten, never loosen). Default false.
   */
  autoTuneCaps?: boolean
}

/**
 * One declared exception: a role name, a definer function identity or a catalog grant, and why.
 *
 * `reason` IS REQUIRED AND NOT OPTIONAL, which is the only thing a type can enforce about an entry
 * whose whole content is a human judgement. ISO-15 asks the question of the entry itself at boot, so
 * the reason is not what admits it; what the reason buys is that the next operator reading the
 * configuration learns why somebody decided this was acceptable, which is the difference between a
 * declaration and an allowlist that grew.
 */
export interface RuntimeRolePermittedEntry {
  /**
   * The role name, the function identity as `regprocedure` prints it, or the catalog grant.
   *
   * One field for the three kinds rather than a discriminated union, because the comparison it feeds
   * is a set difference over strings the catalog returned: a union would ask the host to classify an
   * entry sol is about to classify by which axis observed it, and a host that classified it wrongly
   * would have a declaration that admits nothing while reading as though it did.
   */
  readonly entry: string

  /** Why this deployment accepts it. Required. */
  readonly reason: string
}
