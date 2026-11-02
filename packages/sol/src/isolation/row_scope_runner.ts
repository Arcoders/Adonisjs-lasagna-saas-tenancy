/**
 * Anything exposing Lucid's `rawQuery`: a `QueryClient` or a `TransactionClient`.
 *
 * IT IS ONE DECLARATION NOW AND IT WAS TWO, which is discipline rule 3 and the reason this module is
 * three lines long. `isolation/rls.ts` published `RlsQueryRunner` and
 * `isolation/unpublished/row_scope_guc.ts` declared `RowScopeRunner` with a byte-identical body, one
 * published and one not, since ISO-02 landed the setter beside the carried helpers. Nothing noticed,
 * because two structurally identical interfaces are mutually assignable, so every call site compiled
 * whichever one it named.
 *
 * ISO-05 IS WHAT MADE IT LOAD-BEARING, and ABI-08 is what reported it. `PLANE_ROW_SCOPE`'s `set`
 * member is a published signature, so the runner type it names has to be nameable from an entry of
 * the exports map, and the unpublished one is not: the gate's words were that `RowScopeRunner` is
 * "reachable from the published signatures of ./isolation and nameable from no entry". Typing the
 * published member with one of two interchangeable names would have left the duplication in place and
 * made it matter, so the pair collapses to the published name instead.
 *
 * IT IMPORTS NOTHING, deliberately. The obvious repair was to have `row_scope_guc.ts` import the type
 * from `rls.ts`, and that makes a cycle: `rls.ts` reads `PLANE_ROW_SCOPE`, which reads the setter,
 * which would read `rls.ts`. It would be a type-only cycle and TypeScript erases those, so it would
 * work and would be a thing a reader has to verify every time. A module with no imports cannot be in
 * a cycle at all.
 */
export interface RlsQueryRunner {
  rawQuery(sql: string, bindings?: any[]): Promise<unknown>
}
