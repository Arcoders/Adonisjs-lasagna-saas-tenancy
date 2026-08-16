import type { ApplicationService } from '@adonisjs/core/types'
import ProviderCircuit from '../services/provider_circuit.js'

/**
 * Forget every provider circuit, so a spec starts from a clean process.
 *
 * The breaker is a `Map` held by a container singleton, NOT Redis, and the entry
 * is keyed on the API-key fingerprint. A test double that does not vary its
 * fingerprint therefore shares ONE entry across an entire e2e suite, and whether a
 * circuit opens stops being a property of the spec under test: run alone, a spec
 * that provokes four failures opens it; run after its neighbours, their successes
 * are still in the window and it does not. That is a spec whose result depends on
 * the specs before it, which is the definition of a flake.
 *
 * `ProviderCircuit.reset()` already existed as the seam. What was missing was a way
 * for a host's test suite to REACH it: the class is resolved from the container by
 * constructor identity, and an e2e suite in another package has no honest way to
 * name it. This is that way, and it is exported from `/testing` rather than from
 * the root because it is only ever correct in a test.
 *
 * Call it in `setup` AND in teardown. Teardown matters for a reason that is easy to
 * miss: a spec whose last act closes the circuit with a healthy probe leaves it
 * closed, but one that fails partway leaves it OPEN for whatever runs next.
 */
export async function resetAiProviderCircuit(app: ApplicationService): Promise<void> {
  const circuit = await app.container.make(ProviderCircuit)
  circuit.reset()
}
