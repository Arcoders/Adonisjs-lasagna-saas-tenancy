/**
 * Where a model's rows live, a closed vocabulary `03-abi.md` section 3's `/types` row publishes.
 *
 * It left `src/models/unpublished/isolation_kind.ts` under `24-layout.md`'s rule 9, because
 * `/audit` and `/models` both name it in a published signature while the reader beside it,
 * `resolveIsolationKind`, is nobody's to call.
 */

/**
 * Where a model's rows live, declared on the model rather than inferred from
 * which base class it extends:
 *   - `tenant`:     per-tenant storage, routed by the active `IsolationDriver`
 *   - `backoffice`: the shared backoffice schema (satellite / cross-tenant data)
 *   - `central`:    the central/default connection (the tenants registry itself)
 *
 * `TenantBaseModel` / `BackofficeBaseModel` / `CentralBaseModel` are thin shims
 * that just set `static isolation` to one of these; the unified `TenantAdapter`
 * reads it. A host model can declare the marker directly instead of being locked
 * into the inheritance hierarchy.
 */
export type IsolationKind = 'tenant' | 'backoffice' | 'central'
