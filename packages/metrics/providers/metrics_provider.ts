import { definePlugin } from '@adonisjs-lasagna/sol/plugin'
import { MetricsService } from '../src/metrics_service.js'
import { InMemoryCounterStore } from '../src/in_memory_counter_store.js'

/**
 * The metrics satellite's provider.
 *
 * THE ABI ASSERTION IS NOT WRITTEN HERE AND THAT IS THE POINT. `definePlugin` runs both
 * backstops, the Satellite ABI and the facade contract, at the head of its own `boot()`, so
 * a satellite cannot ship a provider that forgets them. The two integers below are the
 * literals those backstops compare, and they MIRROR
 * `package.json#lasagnaSatellite.satelliteApi` and `.pluginApiVersion`. A mirror that
 * nothing checks drifts, which is what `check-abi-boot-assertion.mjs` is for.
 *
 * Nothing in this module's body imports a service that touches `app.booted`. The redis
 * adapter is reached from inside the container factory, which runs on resolution rather than
 * at import, so this file can be imported by a process that has not booted an app.
 */
export default definePlugin({
  name: 'metrics',
  satelliteApi: 1,
  pluginApiVersion: 1,
  packageName: '@adonisjs-lasagna/metrics',

  bind: (app) => {
    app.container.singleton(MetricsService, async () => {
      const { createRedisCounterStore } = await import('../src/adapters/redis_counter_store.js')
      const store = await createRedisCounterStore()

      if (store !== undefined) return new MetricsService({ store })

      // ANNOUNCED ONCE, HERE, rather than per metric. The sink keeps working because every
      // caller in this tree emits best-effort off the reject path and a throw here would
      // break a request to report a counter. What the host loses is said plainly, because
      // "metrics are on" and "metrics are on, in this process only, until it restarts" are
      // different enough that an operator reading a flat dashboard deserves to know which
      // one they have.
      console.warn(
        '[metrics] @adonisjs/redis is not installed, so counters are kept in this process ' +
          'only: they are lost on restart and never aggregated across instances. Install the ' +
          'peer to get a shared store.'
      )
      return new MetricsService({ store: new InMemoryCounterStore() })
    })
  },
})
