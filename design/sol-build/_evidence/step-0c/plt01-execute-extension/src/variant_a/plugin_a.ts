/** A plugin author under variant A, importing only the plugin barrel. */
import { authorizerV2 } from '../shared/plugin_surface.js'

export const entry = authorizerV2({
  name: 'owner-check',
  authorize: async (_ctx, tenant, caps) => {
    // The object is what the plugin may do. An untrusted plugin's db has no `insert`.
    const rows = await caps.db.select(`select 1 from members where tenant_id = '${tenant.id}'`, caps.signal)
    if (caps.db.mode === 'read-write') {
      await caps.db.insert('insert into audit_touch values (1)', caps.signal)
    }
    return rows.length > 0 ? { allow: true } : { allow: false, reason: 'not a member' }
  },
})
