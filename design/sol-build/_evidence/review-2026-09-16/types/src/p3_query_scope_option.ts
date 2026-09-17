// P3. The report's section 2.3 proposal, `TenantMetric.query({ scope: 'own' | 'specific' | 'all' })`,
// compiled against the real BaseModel of @adonisjs/lucid 22.4.2, beside ISO-02's narrowing.
import { BaseModel, column } from '@adonisjs/lucid/orm'
import type { LucidModel, ModelAdapterOptions, ModelQueryBuilderContract } from '@adonisjs/lucid/types/model'

type RequestedScope = 'own' | 'specific' | 'all'

// (a) Lucid as shipped: `scope` is not an adapter option, so the report's call needs an override.
class PlainMetric extends BaseModel {
  static plane = 'backoffice' as const
  @column() declare tenantId: string
}
// @ts-expect-error expects: 'scope' does not exist in type 'ModelAdapterOptions'
PlainMetric.query({ scope: 'all' })

// (b) ISO-02 as decided: the unscoped static is `never`, so the report's call cannot be written at all.
class NarrowedMetric extends BaseModel {
  static plane = 'backoffice' as const
  static scope = 'per-tenant' as const
  declare static query: never
  declare static find: never
  @column() declare tenantId: string
}
// @ts-expect-error expects: This expression is not callable
NarrowedMetric.query({ scope: 'own' })
// @ts-expect-error expects: This expression is not callable
NarrowedMetric.query()

// (c) The report's model: `query` stays callable with a scope option defaulting to 'own'.
class ReportMetric extends BaseModel {
  static plane = 'backoffice' as const
  @column() declare tenantId: string
  // Lucid 22.4.2's own signature for the static, with the report's option added. The body's cast is an
  // implementation detail of the probe; every claim below is about call sites.
  static override query<Model extends LucidModel, Result = InstanceType<Model>>(
    this: Model,
    options?: ModelAdapterOptions & { scope?: RequestedScope; tenantId?: string }
  ): ModelQueryBuilderContract<Model, Result> {
    return (BaseModel.query as unknown as (o: unknown) => ModelQueryBuilderContract<Model, Result>).call(this, options)
  }
}
// OBSERVED IF THIS FILE COMPILES, each with no @ts-expect-error:
// the no-argument spelling ISO-02 removed is back, and resolves scope from ambient state at runtime;
export const unscopedAgain = ReportMetric.query()
// a fleet read compiles with no platform session anywhere in the program, so "legal or it does not
// compile" is false for this spelling: the only check left is the runtime assertCombination;
export const fleet = ReportMetric.query({ scope: 'all' })
// a job names a tenant by a bare string, which is a scope nobody classified under LIF-02;
export const specific = ReportMetric.query({ scope: 'specific', tenantId: 'not-even-a-uuid' })
// and every other static ISO-02 narrows is untouched by the option, so the 45 blind sites of
// 06-isolation.md section 2 stay open: find, create, updateOrCreate take no scope.
export const blindFind = ReportMetric.find(1)
export const blindCreate = ReportMetric.create({ tenantId: 'b' })
