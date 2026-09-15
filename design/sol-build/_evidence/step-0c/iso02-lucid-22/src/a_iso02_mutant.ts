/*
 * Probe A, the MUTANT: the same narrowing WITHOUT `declare`.
 *
 * Expectations:
 *   tsc exit 0 (it typechecks identically; strictPropertyInitialization ignores statics)
 *   emitted JS carries one static field line per narrowed name (useDefineForClassFields is on under ES2022)
 *   at runtime `typeof Customer.query` is 'undefined' and the sanctioned route THROWS
 */
import 'reflect-metadata'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { LucidModel, ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'

export class TenantBackofficeModelMutant extends BaseModel {
  static query: never
  static find: never
  static findOrFail: never
  static create: never
  static all: never
}

export class CustomerMutant extends TenantBackofficeModelMutant {
  @column({ isPrimary: true })
  declare id: number
}

export function typeAssertionsNeverCalled(): void {
  // @ts-expect-error TS2349: Type 'never' has no call signatures
  CustomerMutant.query()

  // @ts-expect-error TS2349: Type 'never' has no call signatures
  CustomerMutant.find(1)
}

type Scope = { readonly tenantId: string }

function forTenant(scope: Scope) {
  void scope
  return {
    query<M extends LucidModel>(model: M): ModelQueryBuilderContract<M, InstanceType<M>> {
      // The runtime seal would do `model.query(...)`; the mutant made that undefined.
      const fn = (model as unknown as { query: unknown }).query
      if (typeof fn !== 'function') {
        throw new TypeError(`model.query is ${typeof fn}: the mutant erased the inherited static`)
      }
      return (fn as (this: M) => ModelQueryBuilderContract<M, InstanceType<M>>).call(model)
    },
  }
}

console.log('mutant-form: typeof CustomerMutant.query =', typeof (CustomerMutant as unknown as { query: unknown }).query)
console.log('mutant-form: typeof CustomerMutant.find  =', typeof (CustomerMutant as unknown as { find: unknown }).find)
console.log('mutant-form: own property "query" on TenantBackofficeModelMutant ?', Object.prototype.hasOwnProperty.call(TenantBackofficeModelMutant, 'query'))
try {
  ;(CustomerMutant as unknown as { query: () => unknown }).query()
  console.log('mutant-form: direct CustomerMutant.query() returned (unexpected)')
} catch (e) {
  console.log('mutant-form: direct CustomerMutant.query() threw:', (e as Error).message)
}
try {
  forTenant({ tenantId: 't1' }).query(CustomerMutant)
  console.log('mutant-form: sanctioned route returned (unexpected)')
} catch (e) {
  console.log('mutant-form: sanctioned route threw:', (e as Error).message)
}
