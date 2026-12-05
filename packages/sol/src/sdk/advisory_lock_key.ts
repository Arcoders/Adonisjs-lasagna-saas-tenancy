/**
 * The advisory lock key space, allocated rather than agreed.
 *
 * ## WHAT EGR-07 IS ABOUT, AND IT IS NOT THE COLLISION EVERYBODY EXPECTS
 *
 * Two distinct scopes hashing to one key over-serialize, which is a latency event and a deadlock
 * risk, and `15-egress.md` is explicit that this is never a correctness failure on its own. The
 * dangerous shape is the INVERSE: two writers that must share a key deriving different ones,
 * through a typo in a prefix, a renumbering half-deployed, or a lock silently changing duration,
 * which leaves a critical section unguarded while both sides believe it is held. A convention cannot
 * tell those apart. A partition can, because under it the first is confined to one owner and the
 * second is a compile error.
 *
 * ## THE PARTITION IS ARITHMETIC AND NOT PROBABILISTIC
 *
 * Two owners differ in `classid`, so no pair of scopes under different owners can reach one lock,
 * whatever `hashtext` does to them. That two owners differ is a boot refusal over the allocation
 * table, not a property of the `Record` below, which forces only that every owner HAS a class.
 *
 * ## WHAT THIS MODULE DOES NOT DO
 *
 * It takes no lock. A symbol that takes a database client belongs beside the driver seam and not on
 * a bare-safe subpath, which is `03-abi.md`'s reason for the split: the acquiring half is
 * `isolation/advisory_lock.ts`. Neither half adds a key to the `exports` map, so ABI-01 keeps its
 * subject.
 */

/**
 * The scopes sol itself takes locks for.
 *
 * MEASURED AND NOT DESIGNED. These are the two owners sol's own source needs, read off the three
 * statements this package had before the allocator landed: the audit chain's serialisation in
 * `audit/unpublished/chain_core.ts`, and the ledger reconcile doctor's per-tenant lock in
 * `health/unpublished/tenant_ledger_reconcile.ts`. A third name added here with no caller would be
 * a row resolved, documented and read by nobody, which is the shape this bundle is named after.
 */
export const ADVISORY_LOCK_OWNERS = ['audit_chain', 'ledger_reconcile'] as const

/** An owner of part of the advisory key space, as the element type of the array above. */
export type AdvisoryOwner = (typeof ADVISORY_LOCK_OWNERS)[number]

/**
 * The band sol's own classes live in, and the band a satellite may register into.
 *
 * DISJOINT BY CONSTRUCTION, which is what makes the boot assertion's job small: it has to check
 * injectivity, and the two bands not overlapping is a property of these four numbers rather than of
 * any row. The numbers themselves are arbitrary and say so; what is not arbitrary is that they are
 * far from zero and far from each other, because `0` and `1` are what somebody writing a lock by
 * hand reaches for, and Lucid's own migration lock IS `1` in the single-key space.
 */
export const SOL_ADVISORY_CLASS_BAND = { min: 0x4c41_0000, max: 0x4c41_ffff } as const

/** The band a satellite registers into, so a new satellite's first lock needs no sol release. */
export const SATELLITE_ADVISORY_CLASS_BAND = { min: 0x4c42_0000, max: 0x4c42_ffff } as const

/**
 * Each owner's 32-bit class, total over the array.
 *
 * `00-foundation.md`'s discipline rule 12: a new owner without a class does not compile. What this
 * does NOT force is that two owners differ, which is why the boot assertion exists and why its
 * absence would leave this table looking stronger than it is.
 *
 * `ledger_reconcile`'s number is the one that MOVED. It was `RECONCILE_LOCK_CLASS = 0x4c41`, which
 * is outside both bands, so every deployment taking that lock changes key when this lands: that is
 * the breaking half EGR-07's verdict names and the reason section 4 carries a transition.
 */
export const ADVISORY_CLASSES: Record<AdvisoryOwner, number> = {
  audit_chain: SOL_ADVISORY_CLASS_BAND.min + 0x01,
  ledger_reconcile: SOL_ADVISORY_CLASS_BAND.min + 0x02,
}

/** The brand's key, declared here and never exported, so this module is the only mint. */
declare const ADVISORY_LOCK_KEY: unique symbol

/**
 * A key whose provenance is an allocated owner.
 *
 * It carries the scope TEXT rather than a hashed number, because `hashtext` is PostgreSQL's and the
 * emitted statement binds it: computing a hash here would be a second implementation of a function
 * whose cross-major compatibility nothing in the platform pins, which is a weakness EGR-07's
 * honesty bound already declares rather than one worth adding to.
 */
export interface AdvisoryLockKey {
  readonly [ADVISORY_LOCK_KEY]: true
  /** Which allocation this key belongs to, carried so a `contended` outcome can name it. */
  readonly owner: string
  /** The scope within that owner, as text the statement hashes. */
  readonly scope: string
  /** The 32-bit class the statement's first argument carries. */
  readonly classId: number
}

/** Satellite owners registered at boot, keyed by owner name. */
const satelliteOwners = new Map<string, number>()

/**
 * Register a satellite's owner and class, which is the answer to section 7's decision 6.
 *
 * A reserved band with a boot-time injectivity assertion, rather than a row per known satellite in
 * sol's own array: the alternative couples every new satellite's first lock to a sol release, and
 * this design's whole argument against a shared prefix convention is that a shared space needs an
 * ALLOCATOR and not one gatekeeper. It is fail-early and it is weaker than a compile error, which
 * EGR-07's honesty bound says in those words.
 */
export function registerSatelliteAdvisoryOwner(owner: string, classId: number): void {
  satelliteOwners.set(owner, classId)
}

/** Test-only reset, so a spec can drive the assertion's arms in one process. */
export function __resetSatelliteAdvisoryOwnersForTests(): void {
  satelliteOwners.clear()
}

/** Every allocation this process knows about, sol's and the satellites' together. */
export function advisoryAllocations(): ReadonlyArray<{ owner: string; classId: number }> {
  return [
    ...ADVISORY_LOCK_OWNERS.map((owner) => ({
      owner: String(owner),
      classId: ADVISORY_CLASSES[owner],
    })),
    ...[...satelliteOwners].map(([owner, classId]) => ({ owner, classId })),
  ]
}

/**
 * The boot assertion: no two owners share a class, and no satellite sits outside its band.
 *
 * IT IS AN ASSERTION AND NOT A CONSTRUCT, which EGR-07 names explicitly, because what it holds is a
 * property of a union assembled at runtime from two sources. Its message names BOTH rows on a
 * duplicate, because the one thing an operator cannot do with "duplicate class" is find the other
 * one.
 */
export function assertAdvisoryOwnersDisjoint(): void {
  const byClass = new Map<number, string>()
  for (const { owner, classId } of advisoryAllocations()) {
    const already = byClass.get(classId)
    if (already !== undefined) {
      throw new Error(
        `advisory lock allocation: owners "${already}" and "${owner}" both claim class ` +
          `0x${classId.toString(16)}, so their scopes share one lock space and a collision between ` +
          `them is a silent over-serialisation rather than a refusal`
      )
    }
    byClass.set(classId, owner)
  }
  for (const [owner, classId] of satelliteOwners) {
    const inBand =
      classId >= SATELLITE_ADVISORY_CLASS_BAND.min && classId <= SATELLITE_ADVISORY_CLASS_BAND.max
    if (!inBand) {
      throw new Error(
        `advisory lock allocation: satellite owner "${owner}" claims class ` +
          `0x${classId.toString(16)}, which is outside the satellite band ` +
          `0x${SATELLITE_ADVISORY_CLASS_BAND.min.toString(16)} to ` +
          `0x${SATELLITE_ADVISORY_CLASS_BAND.max.toString(16)}. The bands are what make the ` +
          `partition arithmetic, so a class outside them can collide with sol's own`
      )
    }
  }
}

/**
 * The only mint. A key minted here carries an allocated owner by construction.
 *
 * An unknown owner throws rather than inventing a class, because the alternative is a key in a
 * space nobody allocated, which is the state this whole module exists to make unreachable.
 */
export function advisoryLockKey(owner: string, scope: string): AdvisoryLockKey {
  const known = advisoryAllocations().find((a) => a.owner === owner)
  if (known === undefined) {
    throw new Error(
      `advisory lock allocation: "${owner}" is not an allocated owner. Sol's owners are ` +
        `${ADVISORY_LOCK_OWNERS.join(', ')}; a satellite registers its own through ` +
        `registerSatelliteAdvisoryOwner before taking a lock`
    )
  }
  // THE ONE SANCTIONED ASSERTION on this surface, and it is reached only after the owner has been
  // found in the allocation table. It is the same footing `sdk/brands.ts`'s `mint` stands on.
  return {
    owner: known.owner,
    scope,
    classId: known.classId,
  } as AdvisoryLockKey
}

/**
 * The keys sol does NOT own, declared so meeting one on purpose is a different call.
 *
 * EGR-08. Each row carries, as a discriminant, the space it lives in, and the exact statement that
 * meets it. Lucid's global migration lock is the first row and it is a SINGLE-KEY row: the ledger
 * anchors it as `pg_try_advisory_xact_lock(1)`, one argument, which PostgreSQL records with
 * `objsubid = 1`.
 */
export const ADVISORY_FOREIGN_KEYS = {
  lucidMigration: {
    space: 'single',
    owner: 'lucid',
    why: 'the global migration lock Lucid takes while it runs migrations',
    statement: 'SELECT pg_try_advisory_xact_lock(1) AS ok',
  },
} as const satisfies Record<
  string,
  { space: 'single' | 'two'; owner: string; why: string; statement: string }
>

/** A foreign key row, as the value type of {@link ADVISORY_FOREIGN_KEYS}. */
export type AdvisoryForeignKey = (typeof ADVISORY_FOREIGN_KEYS)[keyof typeof ADVISORY_FOREIGN_KEYS]

/** The brand for a key that is being RETIRED, which only the transition may spell. */
declare const LEGACY_ADVISORY_KEY: unique symbol

/**
 * A key sol used to take and will stop taking, spellable for exactly one release.
 *
 * It is a SECOND brand with its own mint rather than a value of {@link AdvisoryLockKey}, which is
 * section 4's own argument: the old WORM key is in the single-key space, so making it spellable as
 * an allocated key would open a hole in the allocation for every caller, for ever, in order to serve
 * one release.
 */
export type LegacyAdvisoryKey =
  | {
      readonly [LEGACY_ADVISORY_KEY]: true
      readonly space: 'single'
      readonly text: string
    }
  | {
      readonly [LEGACY_ADVISORY_KEY]: true
      readonly space: 'two'
      readonly text: string
      /**
       * Present exactly on the two-key arm, which is a `classId: number | undefined` refused.
       *
       * The first version carried it on both arms as optional, and the compiler caught what that
       * costs at the acquisition: a two-key statement needs the class, so the emitting branch had
       * an `undefined` to handle and the only honest handling was a throw for a state the TABLE
       * should have made unreachable. Discriminating on `space` moves the same fact into the type,
       * which is this bundle's own preference over a runtime check.
       */
      readonly classId: number
    }

/**
 * The table of retiring keys, which is what makes each one spellable and names the release it goes.
 *
 * The table, the brand and the `legacy` argument are deleted TOGETHER in the release after, and that
 * deletion is what closes the window rather than a note in a changelog.
 */
export const RETIRING_ADVISORY_KEYS = {
  auditChainSingleKey: {
    space: 'single',
    // The old spelling is DESCRIBED and not quoted, because `check-advisory-lock-choke.mjs` admits
    // a lock function's name in this file only inside a declared foreign row's `statement:`
    // property, and a retiring row is not one: it names a key sol used to take, and the statement
    // that takes it comes from the carrier in the choke module. Quoting it here would be the one
    // spelling this gate cannot tell from an emission.
    why: 'the chain writer own single-key spelling, over hashtext of the prefix and the chain key, taken until the allocator landed in wave 9',
    retiresAfter: 'the release that follows the one EGR-07 lands in',
  },
  ledgerReconcileOldClass: {
    space: 'two',
    classId: 0x4c41,
    why: 'the reconcile doctor two-key lock under RECONCILE_LOCK_CLASS = 0x4c41, which is outside both bands',
    retiresAfter: 'the release that follows the one EGR-07 lands in',
  },
} as const

/** The one mint for a retiring key, over a row of the table above. */
export function legacyAdvisoryKey(
  row: keyof typeof RETIRING_ADVISORY_KEYS,
  text: string
): LegacyAdvisoryKey {
  const declared = RETIRING_ADVISORY_KEYS[row]
  if (declared.space === 'two') {
    return { space: 'two', text, classId: declared.classId } as LegacyAdvisoryKey
  }
  return { space: 'single', text } as LegacyAdvisoryKey
}

/**
 * What a caller says about the key it used to take, and it is REQUIRED.
 *
 * `exactOptionalPropertyTypes` cannot supply this: an absent optional field spells "this owner has
 * no legacy key" and "somebody forgot to say" identically, and the second of those is the one that
 * leaves a rolling deploy's critical section unguarded. With the field required, a call site that
 * never learned about the transition does not compile.
 */
export type AdvisoryLegacy = { kind: 'none' } | { kind: 'key'; value: LegacyAdvisoryKey }
