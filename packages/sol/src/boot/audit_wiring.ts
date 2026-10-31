import AuditLogService from '../audit/audit_log_service.js'
import AuditLogDestinationRegistry from '../audit/audit_log_destination_registry.js'
import type { InstallerContext, ProviderInstaller } from './installer.js'

/**
 * Audit plane. Register-only: the audit log service and its host-populated
 * destination registry (a Map, so it must be a singleton for a host's
 * registrations to be visible to the writers). The impersonation service left with
 * its package, which wires itself through the plugin platform.
 */
export const auditWiring: ProviderInstaller = {
  name: 'audit',

  register(ctx: InstallerContext): void {
    ctx.app.container.singleton(AuditLogService, () => new AuditLogService())
    ctx.app.container.singleton(
      AuditLogDestinationRegistry,
      () => new AuditLogDestinationRegistry()
    )
  },
}
