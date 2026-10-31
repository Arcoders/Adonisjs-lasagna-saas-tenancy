import type {
  TenantBackupHookContext,
  TenantCloneHookContext,
  TenantHookContext,
  TenantLifecycleHook,
  TenantMigrateHookContext,
  TenantRestoreHookContext,
} from '../sdk/hook_registry.js'

/**
 * The hooks a host declares in `config.hooks`. They sit in `/types` because `MultitenancyConfig` names
 * them and `CROSSWALK.md` places `DeclarativeHooks` there, while the registry that loads them is
 * `/sdk`'s: the frozen `hook_registry.ts` declared both, and a module keeps one entry (`24-layout.md`
 * rule 4).
 */
export interface DeclarativeHooks {
  beforeProvision?: TenantLifecycleHook<TenantHookContext>
  afterProvision?: TenantLifecycleHook<TenantHookContext>
  beforeDestroy?: TenantLifecycleHook<TenantHookContext>
  afterDestroy?: TenantLifecycleHook<TenantHookContext>
  beforeBackup?: TenantLifecycleHook<TenantBackupHookContext>
  afterBackup?: TenantLifecycleHook<TenantBackupHookContext>
  beforeRestore?: TenantLifecycleHook<TenantRestoreHookContext>
  afterRestore?: TenantLifecycleHook<TenantRestoreHookContext>
  beforeClone?: TenantLifecycleHook<TenantCloneHookContext>
  afterClone?: TenantLifecycleHook<TenantCloneHookContext>
  beforeMigrate?: TenantLifecycleHook<TenantMigrateHookContext>
  afterMigrate?: TenantLifecycleHook<TenantMigrateHookContext>
}
