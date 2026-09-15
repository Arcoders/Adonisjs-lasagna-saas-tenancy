/* Unsuppressed copies of the assertions that c_mixin.ts and a2_erased_statics.ts consume with
 * an expect-error directive, so the exact diagnostic codes are recorded. Expected: tsc exit 2.
 * (A block-comment line that begins with the directive's literal text is itself read as a directive,
 * which is why the word is not spelled out here.) */
import 'reflect-metadata'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { LucidModel, LucidRow } from '@adonisjs/lucid/types/model'

export type Plane = 'tenant' | 'backoffice' | 'central'
export type PlaneDeclaredModel = LucidModel & { readonly plane: Plane }

export class OrderSchema extends BaseModel {
  static $columns = ['id'] as const
  $columns = OrderSchema.$columns
  @column({ isPrimary: true })
  declare id: number
}
export class NoPlane extends OrderSchema {}
export class WithPlane extends OrderSchema {
  static plane = 'tenant' as const
}

// satisfies on a list with a hole
export const modelsWithHole = [WithPlane, NoPlane] satisfies readonly PlaneDeclaredModel[]

// annotated assignment
const noPlaneIsNot: PlaneDeclaredModel = NoPlane
void noPlaneIsNot

// erased static side
export const TenantModelBase = BaseModel as unknown as new () => LucidRow
export class Customer extends TenantModelBase {
  static plane = 'tenant' as const
  @column({ isPrimary: true })
  declare id: number
}
export function calls(): void {
  Customer.query()
  Customer.someStaticLucidAddsNextYear()
  Customer.$columns
}
