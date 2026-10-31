import type { TenantModelContract } from '../types/contracts.js'
import type { BackupMetadata, CloneResult } from '../types/backup.js'
import type { DeclarativeHooks } from '../types/hooks.js'

export type TenantLifecyclePhase = 'before' | 'after'

export type TenantLifecycleEvent =
  | 'provision'
  | 'destroy'
  | 'backup'
  | 'restore'
  | 'clone'
  | 'migrate'

export type TenantLifecycleHook<C = TenantHookContext> = (ctx: C) => void | Promise<void>

export interface TenantHookContext {
  tenant: TenantModelContract
}

export interface TenantBackupHookContext extends TenantHookContext {
  metadata?: BackupMetadata
}

export interface TenantRestoreHookContext extends TenantHookContext {
  fileName: string
}

export interface TenantCloneHookContext {
  source: TenantModelContract
  destination: TenantModelContract
  result?: CloneResult
}

export interface TenantMigrateHookContext extends TenantHookContext {
  direction: 'up' | 'down'
}

export interface HookContextByEvent {
  provision: TenantHookContext
  destroy: TenantHookContext
  backup: TenantBackupHookContext
  restore: TenantRestoreHookContext
  clone: TenantCloneHookContext
  migrate: TenantMigrateHookContext
}

type HookKey = `${TenantLifecyclePhase}:${TenantLifecycleEvent}`

const PHASE_EVENTS: Array<[TenantLifecyclePhase, TenantLifecycleEvent]> = [
  ['before', 'provision'],
  ['after', 'provision'],
  ['before', 'destroy'],
  ['after', 'destroy'],
  ['before', 'backup'],
  ['after', 'backup'],
  ['before', 'restore'],
  ['after', 'restore'],
  ['before', 'clone'],
  ['after', 'clone'],
  ['before', 'migrate'],
  ['after', 'migrate'],
]

/**
 * The declarative key of one phase and event, `beforeProvision` and its eleven siblings.
 *
 * `Capitalize<E>` is what makes it a type rather than a cast. The frozen body read `event[0]`,
 * which `noUncheckedIndexedAccess` types as `string | undefined` on a string, asserted it away
 * with a `!` and then cast the whole template to `keyof DeclarativeHooks`. `charAt(0)` is total
 * where `[0]` is not, and the template literal type says which key comes out, so the cast is a
 * narrowing of `string` to the exact capitalisation rather than a claim about the key space.
 */
function declarativeKey<P extends TenantLifecyclePhase, E extends TenantLifecycleEvent>(
  phase: P,
  event: E
): `${P}${Capitalize<E>}` {
  const cap = (event.charAt(0).toUpperCase() + event.slice(1)) as Capitalize<E>
  return `${phase}${cap}`
}

export default class HookRegistry {
  /**
   * Every event's hooks in one store, which is why the value type is `never` in the parameter
   * position: a hook of ANY context is assignable to `TenantLifecycleHook<never>`, because a
   * function's parameter is contravariant and `never` is assignable to every context. So writing
   * needs no cast at all, and reading is the one place the key proves which context these hooks
   * take. The frozen body wrote `TenantLifecycleHook<any>` here and in three other places, which
   * made every hook in the registry callable with anything, the registry's own `run` included.
   */
  readonly #hooks = new Map<HookKey, TenantLifecycleHook<never>[]>()

  before<E extends TenantLifecycleEvent>(
    event: E,
    hook: TenantLifecycleHook<HookContextByEvent[E]>
  ): this {
    return this.#register('before', event, hook)
  }

  after<E extends TenantLifecycleEvent>(
    event: E,
    hook: TenantLifecycleHook<HookContextByEvent[E]>
  ): this {
    return this.#register('after', event, hook)
  }

  loadDeclarative(hooks: DeclarativeHooks | undefined): this {
    if (!hooks) return this
    for (const [phase, event] of PHASE_EVENTS) {
      const hook = hooks[declarativeKey(phase, event)]
      if (hook) this.#register(phase, event, hook)
    }
    return this
  }

  async run<E extends TenantLifecycleEvent>(
    phase: TenantLifecyclePhase,
    event: E,
    ctx: HookContextByEvent[E]
  ): Promise<void> {
    // The read is where the key proves the context, so this is the registry's one cast and it
    // widens exactly one thing, the hook's parameter, from `never` to the context `E` names. The
    // key and the context come from the same `E`, so there is no pair of them that can disagree.
    const hooks = this.#hooks.get(`${phase}:${event}`) as
      | TenantLifecycleHook<HookContextByEvent[E]>[]
      | undefined
    if (!hooks || hooks.length === 0) return

    for (const hook of hooks) {
      try {
        await hook(ctx)
      } catch (error) {
        if (phase === 'before') throw error
        await this.#logAfterFailure(phase, event, error)
      }
    }
  }

  async #logAfterFailure(
    phase: TenantLifecyclePhase,
    event: TenantLifecycleEvent,
    error: unknown
  ): Promise<void> {
    // `unknown` rather than `any`, and the message is read once rather than at each call site.
    // The frozen body read `error?.message` off an `any`, which is `undefined` for everything a
    // hook can throw that is not an Error, so a thrown string logged an after-hook failure with
    // no reason in it at all. A throw is not required to be an Error and this corpus has code
    // that throws strings.
    const message = error instanceof Error ? error.message : String(error)
    try {
      const { default: logger } = await import('@adonisjs/core/services/logger')
      logger.error({ phase, event, error: message }, 'after-hook failed; continuing')
    } catch {
      // logger unavailable (e.g. unit tests without booted app); fall back to stderr
      console.error(`[multitenancy] after-hook failed (${phase}:${event}):`, message)
    }
  }

  clear(): this {
    this.#hooks.clear()
    return this
  }

  #register(
    phase: TenantLifecyclePhase,
    event: TenantLifecycleEvent,
    hook: TenantLifecycleHook<never>
  ): this {
    const key: HookKey = `${phase}:${event}`
    const existing = this.#hooks.get(key)
    if (existing) existing.push(hook)
    else this.#hooks.set(key, [hook])
    return this
  }
}

export { HookRegistry }
