/**
 * ISO-17's derivation: every reference between two per-tenant relations that the engine will resolve
 * across the tenant boundary, read from the catalog at boot.
 *
 * PostgreSQL applies a unique index, an exclusion constraint and a referential-integrity check with
 * row security BYPASSED, so nothing in `06-isolation.md` is consulted on any of those paths. That was
 * observed from zero on 2026-09-18 as an ordinary runtime role, inside one tenant's claim, with no
 * platform session in existence: a reference from tenant A's row to a row of B's that A cannot read is
 * accepted, while the same reference to an id that exists for nobody is refused `23503`, which is an
 * existence oracle over another tenant's primary keys; after it exists B cannot delete its own row even
 * having deleted every referencing row B can see; and under `ON DELETE CASCADE` B's delete destroys
 * A's row. The composite key closes the oracle, the pin and the cascade.
 *
 * THE QUERY IS CARRIED AND NOT RETYPED, which is the first thing to know before editing it. It is
 * `derivationV2` from
 * `design/sol-build/_evidence/decision-17-2026-09-18/engine/derivation.mjs`, the version the
 * referential-integrity pass's panel left standing, with exactly two substitutions and no other
 * change: the schema is a BINDING rather than a string interpolated into the statement, and the
 * declared subject arrives as three parallel arrays rather than from the `public.sol_declared` table
 * the probes created for it. `scripts/check-tenant-keys.mjs` holds this body against that evidence in
 * both directions, so a hand edit here is a red run rather than a diff nobody reads. Four of its
 * clauses exist because a lens measured a host getting WORSE without them, and
 * `06-isolation.md`'s ISO-17 lists them; the one to remember is that a declared relation's name is
 * resolved schema-qualified and never through `search_path`, because ISO-15 empties that setting for
 * the duration of its own axes and an unqualified `to_regclass` there resolves every declared name to
 * `NULL`, which is this whole invariant answering silently green on a host that has the defect.
 *
 * THE SUBJECT IS TWO SOURCES AND NOT ONE, and the pass's closing round measured that the hard way. On
 * the shared plane the tenant column is ISO-01's declaration. On the tenant plane under
 * `rowscope-pg` there is no such declaration, because ISO-01 gives that plane no scope axis, and the
 * column is the one the driver is configured with: a subject read from ISO-01 alone omits every
 * tenant-plane relation on the one driver where the row predicate is the whole wall. Both arrive here
 * already derived, because `deriveScopedRelations` answers for both planes and ISO-05 needed the same
 * two sources. What the subject is deliberately NOT is that set filtered by the applied backstop
 * migration: a host that declined the row policies under `acknowledgeNoBackofficeBackstop` declined
 * POLICIES and did not thereby decline referential integrity, and one boolean waiving a second
 * guarantee is the conflation section 7's decision 13 spent a pass undoing.
 *
 * TWO KINDS REFUSE AND FOURTEEN ARE LINES, which is {@link REFERENCE_FINDING_KINDS}'s `refuses` field
 * and not a second list. The refusing pair is the reference that does not carry the tenant column and
 * the referential action that writes it; everything else is reported, because every one of them is a
 * shape a host can hold on purpose or cannot repair at all, and `00-foundation.md`'s discipline rule 8
 * is that a control which cannot be obeyed is not a control.
 */
import type { ProtectedRelation } from './protected_relation.js'

/** Every finding the derivation can emit, with whether it refuses a boot and what it reads. */
// @sol-invariant ISO-17 exhaustive
// ISO-17's closed vocabulary: every finding the derivation can emit, with whether it refuses a boot.
// `deriveReferenceFindings` is total over it and throws on a kind nobody declared, and
// `scripts/check-tenant-keys.mjs` rule 2 holds it against the statement's own emitted kinds in both
// directions.
export const REFERENCE_FINDING_KINDS = {
  'reference-without-tenant': {
    refuses: true,
    reads:
      'a foreign key between two per-tenant relations that does not carry and pair the tenant column, which the engine resolves across the tenant boundary with row security bypassed',
  },
  'reference-action-writes-tenant': {
    refuses: true,
    reads:
      'a referential action that writes the tenant column, which is ON UPDATE SET NULL or SET DEFAULT, since ON UPDATE takes no column list at all and so rewrites every referencing column',
  },
  'declared-relation-missing': {
    refuses: false,
    reads:
      'a relation ISO-01 declared that the schema does not have, reported rather than taking the whole read down with 42P01',
  },
  'declared-column-missing': {
    refuses: false,
    reads:
      'a declared tenant column the relation does not carry, which is its own finding rather than a NULL that downgrades a refusal to a report',
  },
  'relation-not-declared': {
    refuses: false,
    reads:
      'a relation in the plane schema that no model declared, whose rows may belong to a tenant through a parent while no column says so',
  },
  'reference-from-undeclared-relation': {
    refuses: false,
    reads:
      'a reference INTO a per-tenant relation from one nobody declared, which is the shape of the only cascade sol itself ships that crosses tenants',
  },
  'reference-to-undeclared-relation': {
    refuses: false,
    reads:
      'a reference from a per-tenant relation to one nobody declared, so the parent has no tenant column to pair with',
  },
  'reference-tenant-nullable': {
    refuses: false,
    reads:
      'a reference whose tenant column is nullable on either side, where the composite key is not a tighter check but no check at all, because MATCH SIMPLE skips a key with any null in it',
  },
  'reference-partitioned': {
    refuses: false,
    reads:
      'a reference with a partitioned relation on either end, where the shape this invariant asks for cannot be written: a unique constraint on a partitioned table must contain every partition column',
  },
  'reference-action-clears-tenant': {
    refuses: false,
    reads:
      'ON DELETE SET NULL or SET DEFAULT over the tenant column, which publishes the row to every tenant or hands it to whoever the column default names',
  },
  'reference-action-cascades-tenant': {
    refuses: false,
    reads:
      'ON UPDATE CASCADE over the tenant column, reported rather than refused because it moves a subtree consistently and no tenant can reach it',
  },
  'reference-not-validated': {
    refuses: false,
    reads:
      'a constraint added NOT VALID and never validated, which refuses the next crossing row and says nothing about the rows already there',
  },
  'unique-key-fleet-wide': {
    refuses: false,
    reads:
      'a unique key on a per-tenant relation that does not carry the tenant column, which is an INVENTORY line and never a refusal, because a deliberately fleet-wide key is indistinguishable in the catalog from one that forgot the tenant',
  },
  'unique-index-invalid': {
    refuses: false,
    reads:
      'a unique index left behind invalid, which a cancelled CREATE UNIQUE INDEX CONCURRENTLY produces and whose retry then fails 42P07',
  },
  'surrogate-key-sequential': {
    refuses: false,
    reads:
      'a per-tenant relation whose surrogate primary key is sequential rather than random, which is the one fact that decides whether the ON CONFLICT value oracle is reachable at all',
  },
  'exclusion-without-tenant-equality': {
    refuses: false,
    reads:
      'an exclusion constraint a caller can collide with that does not carry the tenant column under equality, which separates one tenant namespace from another one range at a time',
  },
} as const
// @sol-invariant-end ISO-17

/** One finding kind, read off the record so a new kind cannot be handled without being declared. */
export type ReferenceFindingKind = keyof typeof REFERENCE_FINDING_KINDS

/** The kinds that refuse a boot, derived from the record rather than listed a second time. */
export const REFUSING_FINDING_KINDS = Object.entries(REFERENCE_FINDING_KINDS)
  .filter(([, entry]) => entry.refuses)
  .map(([kind]) => kind as ReferenceFindingKind)

/**
 * One row of the derivation, typed.
 *
 * `kind` is the closed vocabulary and `object` is the constraint, index or relation the engine named,
 * which is what a refusal quotes and what an operator alters.
 */
export interface ReferenceFinding {
  readonly kind: ReferenceFindingKind
  readonly object: string
  readonly refuses: boolean
  readonly reads: string
}

/** The declared subject, as the three arrays the statement binds. */
export interface DeclaredSubject {
  readonly relations: readonly string[]
  readonly tenantColumns: readonly (string | null)[]
  readonly tenantNulls: readonly (string | null)[]
}

/**
 * The subject the statement binds, from relations `deriveScopedRelations` already answered for.
 *
 * THE TENANT PLANE CARRIES NO `tenantNull` AND THAT IS A VALUE HERE. ISO-14's meaning is a shared-plane
 * declaration, so a tenant-plane relation under `rowscope-pg` has none to give, and the column is
 * nullable in the statement for exactly that reason. It is read only to say what an action that nulls
 * the tenant column COSTS, which is a sentence about the shared plane, so a `null` there suppresses a
 * cost sentence rather than changing a verdict.
 */
export function declaredSubjectOf(relations: readonly ProtectedRelation[]): DeclaredSubject {
  return {
    relations: relations.map((r) => r.relation),
    tenantColumns: relations.map((r) => r.tenantColumn),
    tenantNulls: relations.map((r) => (r.plane === 'backoffice' ? r.tenantNull : null)),
  }
}

// @sol-invariant ISO-17 derivation
// ISO-17's verdict: the rows the engine returned become typed findings, and a kind the vocabulary does
// not declare refuses rather than arriving at a boot as an advisory. The statement itself lives in
// `rls_boot_probe.ts`, which ISO-08 makes the one owner of this package's catalog reads.
/**
 * Turn the rows the engine returned into typed findings, refusing a kind nobody declared.
 *
 * THE THROW IS THE POINT AND NOT A GUARD AGAINST BAD DATA. The statement and the vocabulary are two
 * halves of one declaration, and the failure this closes is a `UNION ALL` arm added to the query with
 * no row in the record: under a lookup that tolerated it, the new finding would arrive at the boot
 * carrying `refuses: false` by default and be printed as a doctor line, so a shape somebody added
 * BECAUSE it was dangerous would report as an advisory. `scripts/check-tenant-keys.mjs` holds the two
 * against each other before CI gets this far, and this is the same rule at runtime.
 */
export function deriveReferenceFindings(
  rows: readonly { readonly finding?: unknown; readonly obj?: unknown }[]
): readonly ReferenceFinding[] {
  return rows.map((row) => {
    const kind = String(row.finding ?? '')
    const object = String(row.obj ?? '')
    if (!Object.hasOwn(REFERENCE_FINDING_KINDS, kind)) {
      throw new Error(
        `ISO-17's derivation returned the finding kind "${kind}", which REFERENCE_FINDING_KINDS does not declare. The statement and the vocabulary are one declaration in two halves: a UNION ALL ` +
          ` arm added without its row would be printed as a doctor line whatever it means, so sol ` +
          `refuses instead of guessing that it is advisory.`
      )
    }
    const entry = REFERENCE_FINDING_KINDS[kind as ReferenceFindingKind]
    return {
      kind: kind as ReferenceFindingKind,
      object,
      refuses: entry.refuses,
      reads: entry.reads,
    }
  })
}

/**
 * Where the statement itself lives, which is not this file, and why.
 *
 * ISO-08 gives the catalog field vocabulary ONE declaration and `rls_boot_probe.ts` is it: a literal
 * naming `attnotnull`, `relkind` or `indisunique` anywhere else is a second catalog read, and that
 * gate refuses it by name. So the carried body sits beside ISO-15's axes and ISO-13's plane functions
 * in the module that owns every statement this package issues, and this module keeps the half that is
 * a judgement rather than a reading. `scripts/check-tenant-keys.mjs` holds the body there against the
 * evidence it was carried from, and reads this vocabulary from here.
 */
export const TENANT_KEY_STATEMENT_HOME = 'src/isolation/rls_boot_probe.ts'
// @sol-invariant-end ISO-17
