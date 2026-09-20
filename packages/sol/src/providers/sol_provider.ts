import type { ApplicationService } from '@adonisjs/core/types'
import { assertSingleKernel, resolverFor } from '../boot/single_kernel.js'

/**
 * Sol's provider.
 *
 * At `0.0.0` it binds nothing, and it is published anyway. The reason is
 * `DECISION-2026-09-19-greenfield-execution.md` section H: core publishes
 * `./providers/multitenancy_provider` and writes that exact string into the host's own
 * `adonisrc.ts`, while `03-abi.md`'s designed set had eighteen entries and none of them was a
 * provider, so the rule `20-execution.md` calls more important than the waves lived inside a module
 * no host could load. Running the line a host runs after the rename gave
 * `ERR_PACKAGE_PATH_NOT_EXPORTED`. This entry is what makes the assertion reachable, and it lands
 * before wave 2's goldens freeze the map.
 *
 * `register()` and not `boot()`: the race this refuses is a race between two providers' container
 * bindings, so the refusal has to happen before any binding, including sol's own.
 *
 * The application is what the resolver is built from, and that is the whole of what
 * `single_kernel.ts` learned from the closing round of 2026-09-20: resolving from this module's own
 * URL asks whether SOL's directory can reach the legacy package, which is a different question with
 * a different answer under pnpm and yarn.
 *
 * @public
 * @publishedFor host-facing: a host registers this provider by string from its own `adonisrc.ts`,
 * so no workspace ever imports it and `03-abi.md`'s ABI-04 demand scan will always see zero
 * consumers for it. That is the first of the three reasons that invariant accepts.
 */
export default class SolProvider {
  constructor(protected app: ApplicationService) {}

  register(): void {
    assertSingleKernel(resolverFor(this.app.appRoot))
  }
}
