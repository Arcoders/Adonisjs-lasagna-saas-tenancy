/*
 * Probe A, the DECLARE form of the ISO-02 narrowing, against the real
 * @adonisjs/lucid 22.4.2 BaseModel (which is `declare const BaseModel: LucidModel`).
 *
 * Expectations:
 *   tsc exit 0
 *   emitted JS carries no static field line at all for TenantBackofficeModel
 *   at runtime `typeof Customer.query` is still 'function' (the narrowing is type-level only)
 */
import 'reflect-metadata'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { LucidModel, ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'

/**
 * The narrowed base: every static entry point that would reach the adapter
 * without a scope is declared `never`. `declare` keeps it out of the emit.
 */
export class TenantBackofficeModel extends BaseModel {
  declare static query: never
  declare static find: never
  declare static findOrFail: never
  declare static findBy: never
  declare static findByOrFail: never
  declare static findMany: never
  declare static findManyBy: never
  declare static first: never
  declare static firstOrFail: never
  declare static all: never
  declare static create: never
  declare static createMany: never
  declare static firstOrNew: never
  declare static firstOrCreate: never
  declare static updateOrCreate: never
  declare static updateOrCreateMany: never
  declare static fetchOrCreateMany: never
  declare static truncate: never
}

export class Customer extends TenantBackofficeModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare email: string
}

/**
 * The control: a plain central model keeps the whole static surface.
 */
export class CentralModel extends BaseModel {}

export class Plan extends CentralModel {
  @column({ isPrimary: true })
  declare id: number

  @column()
  declare name: string
}

/* ---- assertions: the tenant model's static entry points are closed ----
 * Inside a function that is never called, so the compiler sees them and the runtime does not. */

export function typeAssertionsNeverCalled(): void {
  // @ts-expect-error TS2349: Type 'never' has no call signatures
  Customer.query()

  // @ts-expect-error TS2349: Type 'never' has no call signatures
  Customer.find(1)

  // @ts-expect-error TS2349: Type 'never' has no call signatures
  Customer.findOrFail(1)

  // @ts-expect-error TS2349: Type 'never' has no call signatures
  Customer.create({ email: 'a@b.c' })

  // @ts-expect-error TS2349: Type 'never' has no call signatures
  Customer.all()

  // @ts-expect-error TS2349: Type 'never' has no call signatures
  Customer.findBy('email', 'a@b.c')

  // @ts-expect-error TS2349: Type 'never' has no call signatures
  Customer.first()

  // @ts-expect-error TS2349: Type 'never' has no call signatures
  Customer.updateOrCreate({ id: 1 }, { email: 'x@y.z' })
}

/* ---- assertions: the central model is untouched and fully typed ---- */

export async function centralStillWorks(): Promise<void> {
  const q: ModelQueryBuilderContract<typeof Plan, Plan> = Plan.query()
  const one: Plan | null = await Plan.find(1)
  const many: Plan[] = await Plan.all()
  const made: Plan = await Plan.create({ name: 'free' })
  void q
  void one
  void many
  void made
}

/* ---- the sanctioned route still typechecks: a narrowed model is still a LucidModel ---- */

type Scope = { readonly tenantId: string }

/**
 * A stand-in for sol's `forTenant(scope)`: it takes the model class as a value and
 * calls the BaseModel's own `query` with the model as `this`, which the `never`
 * narrowing on the subclass does not remove at runtime.
 */
function forTenant(scope: Scope) {
  void scope
  return {
    query<M extends LucidModel>(model: M): ModelQueryBuilderContract<M, InstanceType<M>> {
      return BaseModel.query.call(model) as ModelQueryBuilderContract<M, InstanceType<M>>
    },
  }
}

export function sanctionedRouteTypechecks(scope: Scope): ModelQueryBuilderContract<typeof Customer, Customer> {
  return forTenant(scope).query(Customer)
}

/* ---- what the narrowing does NOT cover: the instance path ---- */

export async function instancePathIsNotNarrowed(c: Customer): Promise<void> {
  // compiles: save(), delete(), refresh() live on the instance and reach the adapter
  // through Customer.$adapter, not through the narrowed statics.
  await c.save()
  await c.delete()
}

/* ---- runtime report ---- */

console.log('declare-form: typeof Customer.query =', typeof (Customer as unknown as { query: unknown }).query)
console.log('declare-form: typeof Customer.find  =', typeof (Customer as unknown as { find: unknown }).find)
console.log('declare-form: typeof Plan.query     =', typeof Plan.query)
console.log('declare-form: Customer.query === BaseModel.query ?', (Customer as unknown as { query: unknown }).query === BaseModel.query)
