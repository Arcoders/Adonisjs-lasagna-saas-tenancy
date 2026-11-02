import { probeRlsCatalog } from './rls_boot_probe.js'

/**
 * A driver that can be asked what its engine's catalog says about a relation's row policy.
 *
 * `probe` is typed as `typeof probeRlsCatalog` and not as a signature written out again, which is
 * the same discipline ISO-08 applies one module over: a second spelling of a signature is a second
 * place it can drift, and this one would drift in the direction that matters, since a reader whose
 * `probe` took four arguments where the real one takes five would compile against a stale shape.
 * ISO-06's altitude is that "publication removes the reason to write" a second probe, so the type
 * says out loud that an engine reader IS sol's published probe or something with exactly its
 * signature.
 */
export interface EngineCatalogReader {
  readonly catalog: 'engine'
  readonly probe: typeof probeRlsCatalog
}

/**
 * A driver whose engine has no catalog to question, with the reason written down.
 *
 * `none` CARRIES A REASON AND THE OTHER ARM DOES NOT, which is the same asymmetry ISO-05 took on
 * `PlaneProtectionPolicy`: an engine answering `engine` has said what it is, and `none` is the answer
 * that needs a sentence. `11-config-boot.md`'s CFG-05 removed the environment branch that used to let
 * this be implied, so a test driver says it is a test driver with no engine rather than being skipped
 * by a condition somebody wrote at the call site. That skip is the whole defect ISO-06 replaces: the
 * carried provider gated the probe on `isolation.driver === 'rowscope-pg'`, so for a `schema-pg` host,
 * which is this package's headline topology, the probe never ran at all.
 */
export interface NoCatalog {
  readonly catalog: 'none'
  readonly reason: string
}

/** A driver's answer to whether its engine can be questioned about a row policy. */
export type EngineCatalog = EngineCatalogReader | NoCatalog

/**
 * The answer every PostgreSQL driver gives, declared ONCE and referenced by each of them.
 *
 * The three pg drivers share it rather than each writing `{ catalog: 'engine', probe: ... }`, because
 * unlike `protection`, which differs between them in the tenant plane, this is one fact about the
 * engine and not three facts about three topologies. `schema_pg_driver.ts` already carries the same
 * note about the shared plane's backstop being one answer all three give.
 */
export const PG_CATALOG: EngineCatalogReader = { catalog: 'engine', probe: probeRlsCatalog }

/** The answer the test driver gives, with the sentence `none` owes. */
export const SQLITE_NO_CATALOG: NoCatalog = {
  catalog: 'none',
  reason:
    'sqlite-memory is an in-memory test driver with no PostgreSQL catalog: there is no pg_class and ' +
    'no pg_policies to question, and no engine-level row security for a policy to be found in. It ' +
    'declares no row-scope plane for the same reason, so sol never has a relation to ask about.',
}
