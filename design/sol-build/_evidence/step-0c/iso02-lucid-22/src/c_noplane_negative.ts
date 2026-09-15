/*
 * Probe C, NEGATIVE: a model with no plane reaches the registration choke, unsuppressed.
 * Expected: tsc exit 2 with TS2345 naming the missing `plane`.
 */
import 'reflect-metadata'
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { LucidModel } from '@adonisjs/lucid/types/model'

export type Plane = 'tenant' | 'backoffice' | 'central'
export type PlaneDeclaredModel = LucidModel & { readonly plane: Plane }

export class OrderSchema extends BaseModel {
  static $columns = ['id'] as const
  $columns = OrderSchema.$columns
  @column({ isPrimary: true })
  declare id: number
}

export class NoPlane extends OrderSchema {}

export function registerModel<T extends PlaneDeclaredModel>(model: T): T {
  return model
}

registerModel(NoPlane)
