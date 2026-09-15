/*
 * Probe C, the spellings that DO NOT force a plane, plus the emit hazard they carry.
 *
 * Expected: tsc exit 0 (everything here typechecks), and the runtime report shows
 * `undefined` where the type says `Plane`. That is the R6 shape: absence conflated
 * with a value, and the compiler is the one doing the conflating.
 */
import 'reflect-metadata'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import { compose } from '@adonisjs/core/helpers'
import type { NormalizeConstructor } from '@adonisjs/core/types/helpers'

export type Plane = 'tenant' | 'backoffice' | 'central'

/* Spelling X: a static with a type and no initializer on the base. Not a force. */
export class PlaneBaseUninitialized extends BaseModel {
  static plane: Plane
}
export class ForgotPlaneA extends PlaneBaseUninitialized {
  @column({ isPrimary: true })
  declare id: number
}

/* Spelling Y: a `declare static` on the base. Not a force either. */
export class PlaneBaseDeclared extends BaseModel {
  declare static plane: Plane
}
export class ForgotPlaneB extends PlaneBaseDeclared {
  @column({ isPrimary: true })
  declare id: number
}

/* The emit hazard: a redundant type-only re-declaration WITHOUT `declare` on a subclass
 * of a mixin that set the plane. It shadows 'tenant' with undefined at runtime. */
export class CustomerSchema extends BaseModel {
  static $columns = ['id'] as const
  $columns = CustomerSchema.$columns
  @column({ isPrimary: true })
  declare id: number
}
export function TenantPlane<T extends NormalizeConstructor<typeof BaseModel>>(superclass: T) {
  class TenantPlaned extends superclass {
    static plane = 'tenant' as const
  }
  return TenantPlaned
}
export class CustomerShadowed extends compose(CustomerSchema, TenantPlane) {
  static plane: 'tenant'
}
export class CustomerDeclared extends compose(CustomerSchema, TenantPlane) {
  declare static plane: 'tenant'
}

/* All four typecheck as `Plane`. */
const a: Plane = ForgotPlaneA.plane
const b: Plane = ForgotPlaneB.plane
const c: Plane = CustomerShadowed.plane
const d: Plane = CustomerDeclared.plane
void a
void b
void c
void d

/* ---- runtime report ---- */
console.log('uninit-form: ForgotPlaneA.plane     =', ForgotPlaneA.plane, '(typed Plane, static with no initializer on base)')
console.log('uninit-form: ForgotPlaneB.plane     =', ForgotPlaneB.plane, '(typed Plane, declare static on base)')
console.log('uninit-form: CustomerShadowed.plane =', CustomerShadowed.plane, '(mixin set tenant; subclass re-declared without declare)')
console.log('uninit-form: CustomerDeclared.plane =', CustomerDeclared.plane, '(mixin set tenant; subclass re-declared WITH declare)')
