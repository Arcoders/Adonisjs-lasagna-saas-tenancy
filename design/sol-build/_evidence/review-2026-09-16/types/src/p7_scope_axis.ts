// P7. ISO-01's registration choke with the two declarations the review adds for a per-tenant
// shared-plane model: what a null tenant column means (audit finding 18), and whether and under which
// grant a platform session may read the relation (ISO-13).
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { LucidModel } from '@adonisjs/lucid/types/model'
import type { PlatformGrant } from './p2_grant_registry.js'
import './p2_satellite_augments.js'

type TenantNull = 'not-null' | 'unattributed' | 'shared-default'
// Exclusive: a declaration carrying both a grant and a denial has no representation, since a
// renderer that tested one member first would otherwise read a relation its author meant to deny.
type PlatformRead =
  | { readonly grant: PlatformGrant; readonly denied?: never }
  | { readonly denied: string; readonly grant?: never }

type ScopeDeclared =
  | {
      readonly scope: 'per-tenant'
      readonly tenantColumn: string
      readonly tenantNull: TenantNull
      readonly platformRead: PlatformRead
    }
  | { readonly scope: 'platform'; readonly reason: string }

type PlaneDeclaredModel =
  | { readonly plane: 'tenant' }
  | { readonly plane: 'central' }
  | ({ readonly plane: 'backoffice' } & ScopeDeclared)

declare function registerModel<T extends LucidModel & PlaneDeclaredModel>(model: T): void

class Metric extends BaseModel {
  static plane = 'backoffice' as const
  static scope = 'per-tenant' as const
  static tenantColumn = 'tenant_id'
  static tenantNull = 'not-null' as const
  static platformRead = { grant: 'reporting:read' } as const
  @column() declare tenantId: string
}

class ProcessedEvent extends BaseModel {
  static plane = 'backoffice' as const
  static scope = 'per-tenant' as const
  static tenantColumn = 'tenant_id'
  static tenantNull = 'unattributed' as const
  static platformRead = { grant: 'shared-plane:read' } as const
  @column() declare tenantId: string | null
}

class SsoConfig extends BaseModel {
  static plane = 'backoffice' as const
  static scope = 'per-tenant' as const
  static tenantColumn = 'tenant_id'
  static tenantNull = 'not-null' as const
  static platformRead = { denied: 'client secrets are never read across tenants' } as const
  @column() declare tenantId: string
}

// A platform-scoped shared-plane relation a satellite owns, which carries no tenant column. The name is
// a stand-in and says nothing about where plan definitions live, which is the quota satellite's call.
class SatelliteCatalog extends BaseModel {
  static plane = 'backoffice' as const
  static scope = 'platform' as const
  static reason = 'a catalogue the satellite owns, carrying no tenant'
}

// Null mutants: all four register.
registerModel(Metric)
registerModel(ProcessedEvent)
registerModel(SsoConfig)
registerModel(SatelliteCatalog)

class NoNullDecl extends BaseModel {
  static plane = 'backoffice' as const
  static scope = 'per-tenant' as const
  static tenantColumn = 'tenant_id'
  static platformRead = { grant: 'reporting:read' } as const
}
// @ts-expect-error expects: Property 'tenantNull' is missing in type 'typeof NoNullDecl'
registerModel(NoNullDecl)

class NoPlatformDecl extends BaseModel {
  static plane = 'backoffice' as const
  static scope = 'per-tenant' as const
  static tenantColumn = 'tenant_id'
  static tenantNull = 'not-null' as const
}
// @ts-expect-error expects: Property 'platformRead' is missing in type 'typeof NoPlatformDecl'
registerModel(NoPlatformDecl)

class TypoGrant extends BaseModel {
  static plane = 'backoffice' as const
  static scope = 'per-tenant' as const
  static tenantColumn = 'tenant_id'
  static tenantNull = 'not-null' as const
  static platformRead = { grant: 'reporting:raed' } as const
}
// With the union exclusive, the compiler reports the typo against the whole union, still by its spelling.
// @ts-expect-error expects: Type '{ readonly grant: "reporting:raed"; }' is not assignable to type 'PlatformRead'
registerModel(TypoGrant)

class WidenedNull extends BaseModel {
  static plane = 'backoffice' as const
  static scope = 'per-tenant' as const
  static tenantColumn = 'tenant_id'
  // Written without `as const`, the literal widens to string and the declaration is refused.
  static tenantNull = 'unattributed'
  static platformRead = { grant: 'reporting:read' } as const
}
// @ts-expect-error expects: Types of property 'tenantNull' are incompatible
registerModel(WidenedNull)

// Mutant (panel 2): a relation declared with both a grant and a denial, the contradiction a union
// without the `never` members accepted.
class BothDeclared extends BaseModel {
  static plane = 'backoffice' as const
  static scope = 'per-tenant' as const
  static tenantColumn = 'tenant_id'
  static tenantNull = 'not-null' as const
  static platformRead = { grant: 'reporting:read', denied: 'client secrets never cross tenants' } as const
}
// @ts-expect-error expects: Type '{ readonly grant: "reporting:read"; readonly denied: "client secrets never cross tenants"; }' is not assignable to type 'PlatformRead'
registerModel(BothDeclared)
