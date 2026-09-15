/*
 * Probe C, the mixin form: a plane mixin applied over a generated-looking schema class,
 * plus the constraint spellings that make "no plane declared" a compile error.
 *
 * Expectations: tsc exit 0; every @ts-expect-error below is consumed.
 */
import 'reflect-metadata'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { compose } from '@adonisjs/core/helpers'
import type { NormalizeConstructor } from '@adonisjs/core/types/helpers'
import type { LucidModel } from '@adonisjs/lucid/types/model'

export type Plane = 'tenant' | 'backoffice' | 'central'

/* ---- generated-looking schema classes, shaped exactly like builder.js emits them ---- */

export class CustomerSchema extends BaseModel {
  static $columns = ['email', 'id'] as const
  $columns = CustomerSchema.$columns
  @column()
  declare email: string
  @column({ isPrimary: true })
  declare id: number
}

export class OrderSchema extends BaseModel {
  static $columns = ['id', 'total'] as const
  $columns = OrderSchema.$columns
  @column({ isPrimary: true })
  declare id: number
  @column()
  declare total: number
}

export class PlanSchema extends BaseModel {
  static $columns = ['id', 'name'] as const
  $columns = PlanSchema.$columns
  @column({ isPrimary: true })
  declare id: number
  @column()
  declare name: string
}

/* ---- the plane mixins ---- */

export function TenantPlane<T extends NormalizeConstructor<typeof BaseModel>>(superclass: T) {
  class TenantPlaned extends superclass {
    static plane = 'tenant' as const
    declare static query: never
    declare static find: never
    declare static findOrFail: never
    declare static findBy: never
    declare static first: never
    declare static all: never
    declare static create: never
    declare static createMany: never
    declare static updateOrCreate: never
  }
  return TenantPlaned
}

export function CentralPlane<T extends NormalizeConstructor<typeof BaseModel>>(superclass: T) {
  class CentralPlaned extends superclass {
    static plane = 'central' as const
  }
  return CentralPlaned
}

/* ---- models written the Lucid 22 way: extend the generated class, add the plane ---- */

export class Customer extends compose(CustomerSchema, TenantPlane) {}
export class Plan extends compose(PlanSchema, CentralPlane) {}

/** A model that forgot its plane. It compiles on its own; only a choke can refuse it. */
export class NoPlane extends OrderSchema {}

/* ---- assertions on the composed class ---- */

const planeOfCustomer: 'tenant' = Customer.plane
const planeOfPlan: 'central' = Plan.plane
void planeOfCustomer
void planeOfPlan

export function typeAssertionsNeverCalled(): void {
  // @ts-expect-error TS2349: the narrowing survives compose(); query is never
  Customer.query()

  // @ts-expect-error TS2349: find is never
  Customer.find(1)
}

export async function centralComposedStillQueries(): Promise<Plan | null> {
  return Plan.find(1)
}

/* ---- Spelling 1: a generic constraint at the registration choke ---- */

export type PlaneDeclaredModel = LucidModel & { readonly plane: Plane }

export function registerModel<T extends PlaneDeclaredModel>(model: T): T {
  return model
}

registerModel(Customer)
registerModel(Plan)

// @ts-expect-error TS2345: Property 'plane' is missing in type 'typeof NoPlane'
registerModel(NoPlane)

/* ---- Spelling 2: a `satisfies` on the registration list ---- */

export const models = [Customer, Plan] satisfies readonly PlaneDeclaredModel[]

// @ts-expect-error TS1360: 'typeof NoPlane' does not satisfy PlaneDeclaredModel
export const modelsWithHole = [Customer, NoPlane] satisfies readonly PlaneDeclaredModel[]

/* ---- Spelling 3: an annotated assignment (same force as spelling 1, per model) ---- */

const _customerIsDeclared: PlaneDeclaredModel = Customer
void _customerIsDeclared

// @ts-expect-error TS2741: Property 'plane' is missing
const _noPlaneIsNot: PlaneDeclaredModel = NoPlane
void _noPlaneIsNot

/* ---- runtime report ---- */

console.log('mixin-form: Customer.plane =', Customer.plane, '| Plan.plane =', Plan.plane)
console.log('mixin-form: NoPlane.plane  =', (NoPlane as unknown as { plane: unknown }).plane)
console.log('mixin-form: typeof Customer.query =', typeof (Customer as unknown as { query: unknown }).query, '(declare form leaves the inherited function in place)')
console.log('mixin-form: Customer instanceof chain:', Object.getPrototypeOf(Customer).name, '->', Object.getPrototypeOf(Object.getPrototypeOf(Customer)).name)
console.log('mixin-form: Customer.$columns =', JSON.stringify(Customer.$columns))
