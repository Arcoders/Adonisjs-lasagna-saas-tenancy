/**
 * Deep imports into the BUILT AI package, by exact file path, for the same reason
 * `micro/internal.ts` does it for core: this tier runs with NO Ignitor, and the
 * package barrels reach modules that top-level-`await` `app.booted(...)`. Importing
 * the two gateway files we measure sidesteps the whole service graph, and the
 * `exports` map blocks subpath imports of the package name anyway.
 *
 * Requires `npm run build --workspace @adonisjs-lasagna/ai` first, like every other
 * tier requires a core build.
 */
export { estimateWorstCaseMicros } from '../../../packages/ai/build/src/gateway/cost_gate.js'
export { createOutputWindow } from '../../../packages/ai/build/src/gateway/output_window.js'
