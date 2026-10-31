import type { HttpContext } from '@adonisjs/core/http'
import ExtensionRegistry from '../sdk/extension_registry.js'
import type { BootstrapperContext, TenantBootstrapper } from '../types/bootstrapper.js'

export default class BootstrapperRegistry extends ExtensionRegistry<string, TenantBootstrapper> {
  readonly #order: string[] = []

  protected readonly surfaceLabel = 'bootstrapper'

  register(bootstrapper: TenantBootstrapper): this {
    const name = this.assertRegistrable(bootstrapper)
    this.entries.set(name, bootstrapper)
    this.#order.push(name)
    return this
  }

  override unregister(name: string): boolean {
    if (!super.unregister(name)) return false
    const idx = this.#order.indexOf(name)
    if (idx >= 0) this.#order.splice(idx, 1)
    return true
  }

  override clear(): this {
    super.clear()
    this.#order.length = 0
    return this
  }

  list(): readonly string[] {
    return [...this.#order]
  }

  async runEnter(ctx: BootstrapperContext): Promise<void> {
    for (const name of this.#order) {
      const b = this.entries.get(name)
      if (!b) continue
      await b.enter(ctx)
    }
  }

  async runLeave(ctx: BootstrapperContext): Promise<void> {
    await this.#runLeaveUpTo(ctx, this.#order.length)
  }

  /**
   * Run `enter` then `fn` then `leave` atomically. Guarantees that every
   * bootstrapper whose `enter` succeeded gets its matching `leave`, even if
   * `fn` throws or a later `enter` fails.
   */
  async runScoped<T>(ctx: BootstrapperContext, fn: () => T | Promise<T>): Promise<T> {
    let completed = 0
    try {
      for (const name of this.#order) {
        const b = this.entries.get(name)
        if (!b) continue
        await b.enter(ctx)
        completed++
      }
      return await fn()
    } finally {
      await this.#runLeaveUpTo(ctx, completed)
    }
  }

  async #runLeaveUpTo(ctx: BootstrapperContext, count: number): Promise<void> {
    for (let i = Math.min(count, this.#order.length) - 1; i >= 0; i--) {
      const name = this.#order[i]!
      const b = this.entries.get(name)
      if (!b?.leave) continue
      try {
        await b.leave(ctx)
      } catch (error) {
        await this.#logLeaveFailure(name, error)
      }
    }
  }

  async #logLeaveFailure(name: string, error: any): Promise<void> {
    try {
      const { default: logger } = await import('@adonisjs/core/services/logger')
      logger.error(
        { bootstrapper: name, error: error?.message },
        'bootstrapper leave failed; continuing teardown'
      )
    } catch {
      // logger unavailable (e.g. unit tests); fall back to stderr
      console.error(`[multitenancy] bootstrapper leave failed (${name}):`, error?.message)
    }
  }
}
