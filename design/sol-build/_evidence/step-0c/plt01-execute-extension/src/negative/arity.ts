/**
 * NEGATIVE OBSERVATION, expected to compile GREEN. TypeScript's arity rule lets a
 * callback with FEWER parameters fill a slot declaring MORE. So under PLT-01 alone, a
 * plugin author's `(ctx, tenant) => decision` IS assignable to `authorize(ctx, tenant, caps)`.
 * PLT-01's signature forces the INVOKER to mint (mutants.ts M1); it does not force the
 * AUTHOR to receive. The fail posture still holds (the body holds nothing to call), but
 * the phrase "a callback with no capability parameter does not type" is false here.
 * Variant C shows what makes it true.
 */
import { authorizerV2, type TenantAuthorizerV2 } from '../shared/plugin_surface.js'

export const twoParams: TenantAuthorizerV2 = (_ctx, _tenant) => ({ allow: true })

export const entryIgnoringCaps = authorizerV2({
  name: 'ignores-caps',
  authorize: async (_ctx, tenant) => ({ allow: tenant.id !== '' }),
})
