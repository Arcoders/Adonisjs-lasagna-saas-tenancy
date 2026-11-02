import { BaseModel } from '@adonisjs/lucid/orm'

/**
 * The shared backoffice schema, with the scope axis left to the model, exactly as the
 * `BackofficePlane` mixin leaves it. A model extending this one writes `static scope = 'platform'`
 * with its reason, or extends `TenantBackofficeModel` for the per-tenant form. There is no default
 * axis, because the shared plane is the one place where the axis is the whole question.
 */
export class BackofficeBaseModel extends BaseModel {
  static connection = 'backoffice'
  /** Routed to the shared backoffice schema by the unified adapter. */
  static plane = 'backoffice' as const
}
