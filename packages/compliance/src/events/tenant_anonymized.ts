import { BaseEvent } from '@adonisjs/core/events'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'

/**
 * Dispatched after a real anonymization run executes the host anonymizer for a tenant, which
 * is erasure by anonymization under GDPR article 17. Never fired for a dry run, so a listener
 * may treat it as "the personal data was erased" and fan out to the downstream systems that
 * hold copies, such as a warehouse, a search index or a vector store.
 *
 * NOTHING IN THIS TREE DISPATCHES IT YET, AND THAT MATTERS MORE THAN THE CLASS DOES. The
 * command that fires it, `tenant:gdpr:anonymize`, is a `departs` row of `CARRY-MANIFEST.md`
 * naming this package and it is wave 10's. The AI satellite subscribes to this event in its
 * provider and auto-purges a tenant's embeddings when it arrives, so until that command lands
 * here, erasure by ANONYMIZATION does not reach the AI's copies. Erasure by DELETION does,
 * because the AI also subscribes to sol's own `TenantDeleted`, which is dispatched today.
 * That asymmetry is the debt this file carries, written here because this is where a reader
 * looking for the dispatcher will come.
 *
 * `affected` is the row count the host anonymizer reported, when it returned one, so a
 * listener can tell "ran and changed nothing" from "ran and changed a thousand rows".
 */
export default class TenantAnonymized extends BaseEvent {
  constructor(
    readonly tenant: TenantModelContract,
    readonly details: { reason?: string; affected?: number }
  ) {
    super()
  }
}

// The named export beside the default, for the reason MFT-07 gives in the kernel: `export *`
// does not re-export a default binding, so a barrel that carried only the default would
// publish nothing, and the AI imports this name rather than a default.
export { TenantAnonymized }
