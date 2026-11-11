import type { MetricCounterStore } from './types.js'

/**
 * A counter store that lives in this process and nowhere else.
 *
 * It has two readers and that is why it is declared rather than being a fixture. The specs
 * use it, and the provider falls back to it when `@adonisjs/redis` is not installed, so a
 * host without the optional peer still has a sink whose behaviour is written down instead of
 * a service that swallows. What it costs is said at the boot that installs it: counters are
 * per process, so they are lost on restart and never aggregated across instances.
 *
 * `capacity` bounds the map, because an unbounded map keyed by tenant, period and metric
 * name is a leak that grows with traffic. Reaching it drops the WRITE rather than evicting a
 * key, so a counter already being accumulated is never silently reset to a partial value.
 */
export class InMemoryCounterStore implements MetricCounterStore {
  readonly #counters = new Map<string, number>()
  readonly #capacity: number
  #dropped = 0

  constructor(options: { capacity?: number } = {}) {
    this.#capacity = options.capacity ?? 10_000
  }

  async increment(key: string, amount: number, _ttlSeconds: number): Promise<void> {
    const current = this.#counters.get(key)
    if (current === undefined && this.#counters.size >= this.#capacity) {
      this.#dropped += 1
      return
    }
    this.#counters.set(key, (current ?? 0) + amount)
  }

  /** The counter's value, or `undefined` for a key nothing has written. */
  read(key: string): number | undefined {
    return this.#counters.get(key)
  }

  /** Every key written, for a spec that asserts the shape of the keyspace. */
  keys(): string[] {
    return [...this.#counters.keys()]
  }

  /**
   * How many writes were refused for want of capacity. A caller that wants to know whether
   * this store is losing data reads this, because `increment` is fail-open by contract and
   * cannot tell it.
   */
  droppedWrites(): number {
    return this.#dropped
  }
}
