import type { HttpRequest } from '@adonisjs/core/http'
import type { MacroName } from '../sdk/brands.js'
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
  readonly resolve: (request: HttpRequest) => T | Promise<T>
  readonly requireTenant?: boolean
}
