import { BaseModel, CamelCaseNamingStrategy } from '@adonisjs/lucid/orm'
import type { LucidModel } from '@adonisjs/lucid/types/model'
import { getConfig } from '../config.js'

export class CentralNamingStrategy extends CamelCaseNamingStrategy {
  tableName(model: LucidModel): string {
    return `${getConfig().centralSchemaName}.${super.tableName(model)}`
  }
}

export class CentralBaseModel extends BaseModel {
  static connection = 'public'
  static namingStrategy = new CentralNamingStrategy()
  /** Routed to the central/default connection by the unified adapter. */
  static plane = 'central' as const
}
