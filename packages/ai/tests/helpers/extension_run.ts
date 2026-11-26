import type { ExtensionRun, ExtensionResult } from '@adonisjs-lasagna/sol/sdk'

/**
 * A fake `ExtensionRun` for the unit tier, and the one place in this package that lies about the
 * extension seam's brand.
 *
 * WHY A CAST IS UNAVOIDABLE HERE, which is worth saying rather than hiding behind the word `as`.
 * Wave 6 changed the seam so the body receives an `ExtensionRun` and has to return
 * `run.complete(value)`. Both types carry a branded symbol key, `EXTENSION_RUN` and
 * `EXTENSION_RESULT`, and sol exports neither, so neither type is constructible outside the kernel.
 * That is the point of the brand: only the mint can say that a body ran to completion rather than
 * threw, so a caller cannot forge the one fact `executeExtension` exists to establish.
 *
 * A unit double has two ways past it. It can run the REAL `executeExtension`, which means a real
 * timeout controller and a real rate-limit path in specs written to be instant and deterministic; or
 * it can lie about the brand. This file is that lie, made ONCE and named, because the alternative was
 * five separate casts in five doubles, which is five places to keep in step the day the seam moves
 * again. `complete` is the identity function, which is what it has to be for the double's caller to
 * get its value back out.
 *
 * IT CARRIES `caps` SINCE WAVE 5, and the value is the CONTAINED posture rather than a convenient
 * one. PLT-01 put a capability object on every run, and every seam this package fills passes no
 * plugin name to sol's invoker, so what the real `executeExtension` hands these bodies is the
 * contained object under `12-contracts.md` section 8's fourth decision. A fake that left the member
 * `undefined` would have typechecked, because the cast below admits anything, and the first AI body
 * to read `run.caps` would have read `undefined` against a type that says it cannot be. This is the
 * "day the seam moves again" the paragraph above was written for.
 *
 * It is a TEST helper and it never ships: `tsconfig.build.json` builds `src/` and `providers/`.
 */
export function fakeExtensionRun(signal: AbortSignal): ExtensionRun {
  return {
    signal,
    caps: {
      plugin: undefined,
      tenantPlane: 'read-only',
      hostSingletons: 'denied',
      sensitiveCapabilities: 'denied',
    },
    complete: <T>(value: T) => value,
  } as unknown as ExtensionRun
}

/** Unwraps what a body completed, which is the step the real mint takes inside `executeExtension`. */
export function completedValue<T>(result: ExtensionResult<T>): T {
  return result as unknown as T
}
