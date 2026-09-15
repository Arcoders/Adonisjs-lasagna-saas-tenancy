/*
 * Probe A2: the ERASED-STATIC-SIDE spelling of ISO-02.
 *
 * ISO-02 claims "a method Lucid adds in a future version arrives already unavailable".
 * A per-name `declare static X: never` list cannot deliver that: it is an enumeration.
 * This file tests the one spelling that can: the tenant base's TYPE keeps only the
 * construct signature, so no inherited static exists on the type at all, while the
 * VALUE is still BaseModel and the runtime prototype chain is untouched.
 *
 * Expected: tsc exit 0; every @ts-expect-error consumed; runtime chain intact.
 */
import 'reflect-metadata'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { compose } from '@adonisjs/core/helpers'
import type { NormalizeConstructor } from '@adonisjs/core/types/helpers'
import type { LucidModel, LucidRow, ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'

export type Plane = 'tenant' | 'backoffice' | 'central'

/* ---- Spelling E1: a base whose type is only a constructor ---- */

/** The value is BaseModel. The type forgets every static Lucid publishes. */
export const TenantModelBase = BaseModel as unknown as new () => LucidRow

export class Customer extends TenantModelBase {
  static plane = 'tenant' as const

  @column({ isPrimary: true })
  declare id: number

  @column()
  declare email: string
}

export function typeAssertionsNeverCalledE1(): void {
  // @ts-expect-error TS2339: Property 'query' does not exist on type 'typeof Customer'
  Customer.query()

  // @ts-expect-error TS2339: Property 'find' does not exist
  Customer.find(1)

  // @ts-expect-error TS2339: Property 'create' does not exist
  Customer.create({ email: 'a@b.c' })

  // The static Lucid has not written yet. It is unavailable without anybody listing it.
  // @ts-expect-error TS2339: Property 'someStaticLucidAddsNextYear' does not exist
  Customer.someStaticLucidAddsNextYear()
}

/* ---- Spelling E2: the same erasure as a mixin over a generated schema class ---- */

export class OrderSchema extends BaseModel {
  static $columns = ['id', 'total'] as const
  $columns = OrderSchema.$columns
  @column({ isPrimary: true })
  declare id: number
  @column()
  declare total: number
}

/** What a tenant-plane model class looks like from outside: a constructor plus its plane. */
export type TenantModelClass<Row extends LucidRow = LucidRow> = (new () => Row) & { readonly plane: 'tenant' }

export function TenantPlaneErased<T extends NormalizeConstructor<typeof BaseModel>>(superclass: T) {
  class TenantPlaned extends superclass {
    static plane = 'tenant' as const
  }
  return TenantPlaned as unknown as TenantModelClass<InstanceType<T>>
}

export class Order extends compose(OrderSchema, TenantPlaneErased) {}

const orderPlane: 'tenant' = Order.plane
void orderPlane

export function typeAssertionsNeverCalledE2(): void {
  // @ts-expect-error TS2339: Property 'query' does not exist on type 'typeof Order'
  Order.query()

  // @ts-expect-error TS2339: Property 'findOrFail' does not exist
  Order.findOrFail(1)

  // @ts-expect-error TS2339: the schema class's own static is erased too, which is a cost to record
  Order.$columns
}

export function instanceSideIsIntact(o: Order): number {
  // the instance type is still OrderSchema's row: columns are typed
  return o.total + o.id
}

/* ---- the sanctioned route: the adapter takes the erased class and re-widens it inside ---- */

type Scope = { readonly tenantId: string }

function forTenant(scope: Scope) {
  void scope
  return {
    query<Row extends LucidRow>(model: TenantModelClass<Row>): ModelQueryBuilderContract<LucidModel, Row> {
      // One cast, in one place, inside the choke: the value has always been a LucidModel.
      const widened = model as unknown as LucidModel
      return widened.query() as ModelQueryBuilderContract<LucidModel, Row>
    },
  }
}

export function sanctionedRoute(scope: Scope): ModelQueryBuilderContract<LucidModel, Order> {
  return forTenant(scope).query(Order)
}

/* ---- runtime report ---- */

console.log('erased-form: typeof Customer.query =', typeof (Customer as unknown as { query: unknown }).query, '(runtime untouched)')
console.log('erased-form: Customer.plane =', Customer.plane, '| Order.plane =', Order.plane)
console.log('erased-form: Order prototype chain:', Object.getPrototypeOf(Order).name, '->', Object.getPrototypeOf(Object.getPrototypeOf(Order)).name)
console.log('erased-form: Order.$columns at runtime =', JSON.stringify((Order as unknown as { $columns: unknown }).$columns))
