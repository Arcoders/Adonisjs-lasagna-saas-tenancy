// P5. The cross-tenant read route proposed as ISO-13, against Lucid 22.4.2's real transaction type.
// Claims under test: a sweep takes a platform read transaction as an ARGUMENT, so "a fleet read with
// no session" has no spelling a compiler accepts without a cast; a raw transaction, a tenant-scoped
// transaction, the unattributed write transaction, the session itself, and a raw transaction with the
// session attached at runtime are all refused. The two transactions are type aliases carrying a
// unique-symbol brand, not classes: no value outside the mint's module can name the symbol, so no
// object built elsewhere has the property, and only a cast spells the type.
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'
import type { PlatformSession, PlatformGrant } from './p2_grant_registry.js'
import './p2_satellite_augments.js'

declare const readBrand: unique symbol
declare const unattributedBrand: unique symbol
declare const scopedBrand: unique symbol

export type PlatformReadTransaction = TransactionClientContract & {
  readonly [readBrand]: true
  readonly session: PlatformSession
}
export type UnattributedWriteTransaction = TransactionClientContract & {
  readonly [unattributedBrand]: true
  readonly session: PlatformSession
}
export type ScopedTransaction = TransactionClientContract & {
  readonly [scopedBrand]: true
  readonly scope: { readonly tenantId: string; readonly expiresAt: number }
}

// The mints live on the session and nowhere else.
export declare function readTransaction<T>(
  session: PlatformSession,
  fn: (trx: PlatformReadTransaction) => Promise<T>
): Promise<T>
export declare function unattributedTransaction<T>(
  session: PlatformSession,
  fn: (trx: UnattributedWriteTransaction) => Promise<T>
): Promise<T>

// ISO-03 amended: the sweep names its transaction and its reason.
export declare function acrossTenants<M extends typeof BaseModel>(
  model: M,
  trx: PlatformReadTransaction,
  reason: string
): ModelQueryBuilderContract<M, InstanceType<M>>

// ISO-12 amended: one choke, two clients, two different builders.
export declare const backoffice: {
  table(trx: ScopedTransaction, relation: string): { readonly filteredTo: string }
  table(trx: PlatformReadTransaction, relation: string): { readonly unfiltered: true }
}

class TenantMetric extends BaseModel {
  static plane = 'backoffice' as const
  static scope = 'per-tenant' as const
  static tenantColumn = 'tenant_id'
  static platformRead = { grant: 'reporting:read' } as const satisfies { grant: PlatformGrant }
  @column() declare tenantId: string
}

declare const session: PlatformSession
declare const raw: TransactionClientContract
declare const scoped: ScopedTransaction
declare const unattributed: UnattributedWriteTransaction

// Null mutant: the sanctioned route compiles with no cast.
export const ok = readTransaction(session, async (trx) => {
  const rows = await acrossTenants(TenantMetric, trx, 'monthly usage report')
  const table = backoffice.table(trx, 'tenant_metrics')
  return { rows, unfiltered: table.unfiltered }
})

// Mutant: a raw transaction is not a platform read transaction.
// @ts-expect-error expects: Argument of type 'TransactionClientContract' is not assignable to parameter of type 'PlatformReadTransaction'
acrossTenants(TenantMetric, raw, 'r')

// Mutant: a tenant-scoped transaction cannot carry a fleet read.
// @ts-expect-error expects: Argument of type 'ScopedTransaction' is not assignable to parameter of type 'PlatformReadTransaction'
acrossTenants(TenantMetric, scoped, 'r')

// Mutant: the unattributed write transaction is not the read transaction, so a sweep never runs in a
// transaction that can write.
// @ts-expect-error expects: Argument of type 'UnattributedWriteTransaction' is not assignable to parameter of type 'PlatformReadTransaction'
acrossTenants(TenantMetric, unattributed, 'r')

// Mutant: the reason is required.
// @ts-expect-error expects: Expected 3 arguments, but got 2
readTransaction(session, async (trx) => acrossTenants(TenantMetric, trx))

// Mutant: the session itself is not a transaction, so "I hold a session" does not read anything.
// @ts-expect-error expects: Argument of type 'PlatformSession' is not assignable to parameter of type 'PlatformReadTransaction'
acrossTenants(TenantMetric, session, 'r')

// Mutant: attaching the session to a raw transaction at runtime does not produce the brand.
// @ts-expect-error expects: Property '[readBrand]' is missing
acrossTenants(TenantMetric, Object.assign(raw, { session }), 'r')

// The overload resolves by client: the scoped client gets the filtered builder and not the other.
export const filtered = backoffice.table(scoped, 'tenant_metrics').filteredTo
// @ts-expect-error expects: Property 'unfiltered' does not exist on type '{ readonly filteredTo: string; }'
export const leak = backoffice.table(scoped, 'tenant_metrics').unfiltered

// The choke has no overload for any other client (panel 2): a raw transaction, the unattributed write
// transaction, the session, and a raw transaction with the session attached are each refused.
// @ts-expect-error expects: No overload matches this call
backoffice.table(raw, 'tenant_metrics')
// @ts-expect-error expects: No overload matches this call
backoffice.table(unattributed, 'tenant_metrics')
// @ts-expect-error expects: No overload matches this call
backoffice.table(session, 'tenant_metrics')
// @ts-expect-error expects: No overload matches this call
backoffice.table(Object.assign(raw, { session }), 'tenant_metrics')

// Honest limit, OBSERVED IF THIS FILE COMPILES: a double cast fabricates the brand.
export const fabricated = acrossTenants(TenantMetric, raw as unknown as PlatformReadTransaction, 'r')
