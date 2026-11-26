import type { HttpRequest } from '@adonisjs/core/http'
import type { MacroName } from '../sdk/brands.js'
import type { ExtensionRun } from '../sdk/execute_extension.js'
// The `HttpRequest` augmentation, imported with no clause: `/plugin` reached `request.tenant()`
// through the module that declares this type in the frozen tree and under the committed rows, and
// without this import a program importing only `/plugin` loses the member. ABI-09 holds it.
import '../http_augmentations.js'

/**
 * A `request.<name>()` macro a plugin registers.
 *
 * It lives here, in a directory `/plugin` owns, because a plugin author's registration is typed by
 * it and `request_macros.ts` must not be published: `24-layout.md`'s rule 9, through the `seam-types`
 * reason its row carries.
 */

/**
 * A plugin-registered `request.<name>()` macro. Discriminated by `kind`. `name`
 * is branded (minted via `macroName()`). `resolve` computes the value from the
 * request; `requireTenant` fails closed if no tenant is resolved. Versioned under
 * the umbrella ABI (no per-surface contract constant).
 */
export interface TenantRequestMacroSpec<T = unknown> {
  readonly kind: 'requestMacro'
  readonly name: MacroName
  /**
   * Compute the value from the request.
   *
   * THE SECOND PARAMETER IS F81'S, on the same footing as PLT-01's third on `TenantAuthorizer` and
   * F26's second on `TenantLifecycleHook`: it binds the invoker, which cannot call a macro with
   * nothing, and not the author, whose one-parameter resolver stays assignable under TypeScript's
   * arity rule. `run.signal` is the deadline's, so a resolver that threads it into a `fetch`
   * unwinds; `run.caps` is the capability this invocation holds.
   *
   * There is deliberately no deadline on this interface. A field here is published, so an author
   * would be declaring their own budget, and the facade threads sol's instead:
   * `REQUEST_MACRO_DEADLINE_MS`, overridable at the registration.
   */
  readonly resolve: (request: HttpRequest, run: ExtensionRun) => T | Promise<T>
  readonly requireTenant?: boolean
}
