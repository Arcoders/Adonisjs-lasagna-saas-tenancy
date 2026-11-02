import type { Plane } from '../../types/isolation_kind.js'
import type { RowScopeBound } from '../../types/row_scope.js'
import type { ScopedTransaction } from '../../types/scope.js'

/**
 * ISO-09's brand, as the class with the private constructor, and the ONE place a value of it is made.
 *
 * `00-foundation.md`'s third construct is a brand whose provenance is non-structural: the value's
 * type says the setter ran, and nothing but the setter can produce it. A `unique symbol` key in an
 * interface gets most of the way there, because a literal of the right shape is a type error at every
 * call site, and the frozen tree's `sdk/brands.ts` has used exactly that for the identifier brands
 * since before sol existed. What it does not get is a value a reader can construct deliberately
 * without writing a cast, and ISO-09 asks for the stronger spelling by name: "a brand with a private
 * constructor".
 *
 * SO THE CLASS IS HERE AND `/types` PUBLISHES AN INTERFACE, which is the arrangement SCP-05's
 * `PlatformSession` already has and the reasoning is the same one. A host names the TYPE, in its own
 * signatures and in the callback the setter hands it, and resolves no constructor at all: this
 * directory is `unpublished/`, which `24-layout.md` gives no entry and MFT-07's barrel scan therefore
 * never reaches. Outside this package `new RowScopeBound()` is not a thing that can be written down.
 *
 * WHAT A PRIVATE CONSTRUCTOR DOES NOT DO, stated here rather than left for a reader to assume,
 * because ISO-09's own inexpressibility claim was weakened once already for exactly this: a cast
 * fabricates the brand, `{} as RowScopeBound<'backoffice'>` compiles anywhere, and a mint-site scan
 * that counts constructor calls sees none of it. The accurate claim is the narrower one the invariant
 * settled on, that the unbound read has no spelling THAT SURVIVES CI, and what makes that true is
 * the cast scan over the production file set rather than anything in this file.
 *
 * THE FIELDS ARE PUBLIC AND READONLY, AND THE SECRET IS THAT THERE IS NO SECRET. Unlike a session,
 * which holds a value a holder must not read, every fact here is one the holder already has: the
 * plane it asked for, the tenant its scope admits, and the transaction it is about to run queries on.
 * The brand's whole job is to be ABSENT from every object nobody minted, which is why the symbol
 * member is `true` and nothing reads it.
 */
class MintedRowScopeBound<P extends Plane> {
  /**
   * The symbol member the interface declares, written here as a plain property so the class is
   * assignable to it.
   *
   * It cannot be written with the symbol itself, because that key is declared in `types/row_scope.ts`
   * and deliberately not exported, which is the whole mechanism. So the one assertion in this file is
   * what ties the two together, and the assertion is immediately below the constructor that is the
   * only way to reach it.
   */
  private constructor(
    readonly plane: P,
    readonly tenantId: string,
    readonly transaction: ScopedTransaction
  ) {
    Object.freeze(this)
  }

  /**
   * THE ONE MINT. Its caller has already run whatever the plane's row-scope precondition is, on the
   * transaction it passes, and this function is a witness to nothing else: it performs no statement,
   * reads no configuration and asks the engine no question, so a reader looking for the guarantee
   * should read the setter and not this line.
   *
   * It is a static on the class rather than a free function so that the private constructor has a
   * reachable caller at all, which is the one thing a private constructor costs.
   */
  static mint<P extends Plane>(
    plane: P,
    tenantId: string,
    transaction: ScopedTransaction
  ): RowScopeBound<P> {
    return new MintedRowScopeBound(plane, tenantId, transaction) as unknown as RowScopeBound<P>
  }
}

/**
 * Mint ISO-09's brand for `plane`, on a transaction whose row-scope precondition the caller has just
 * established.
 *
 * `isolation/rls.ts` is the only caller and the scan is what holds it there, which is ISO-09's sixth
 * construct: "the setter as the single choke, with `check-rls-scope-choke.mjs` asserting one mint
 * site for each plane's brand". That scan is ISO-13's anchor and lands with it; until then the count
 * is held by `row_scope_bound.spec.ts`, in the shape `active_tenant_scope_mint.spec.ts` already uses
 * for the two brands LIF-02 and SCP-04 mint, so the choke is watched by a spec in this wave rather
 * than by a scan in the next one.
 */
export function mintRowScopeBound<P extends Plane>(
  plane: P,
  tenantId: string,
  transaction: ScopedTransaction
): RowScopeBound<P> {
  return MintedRowScopeBound.mint(plane, tenantId, transaction)
}
