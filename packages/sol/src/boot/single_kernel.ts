import { createRequire } from 'node:module'

/**
 * Sol and the kernel it replaces may never both be loaded in one process.
 *
 * `20-execution.md` section 2 calls this the rule that matters more than the waves, and the reason
 * is not that two providers conflict: it is that they do not. Both bind container singletons, wire
 * the three base-model connections and attach adapters to base classes, so two of them registering
 * in one process is a race in which the second registration wins for some singletons and the first
 * wins for others, decided by provider order. The symptom is intermittent cross-tenant routing,
 * which is the single worst failure this platform can have, and nothing throws.
 *
 * The assertion is ONE-SIDED, and `20-execution.md` says so rather than promising a mirror it
 * cannot land: the only core is the frozen tree at `e861abd`, which receives no commit, so the
 * case this cannot name is a host that installs that package into an application already running
 * sol and never boots sol again. Sol's own assertion is evaluated on every boot whatever the
 * install order.
 *
 * THE SUBJECT IS THE HOST APPLICATION, AND THE FIRST VERSION GOT THAT WRONG IN THE WORST
 * DIRECTION. It resolved with `import.meta.resolve` from inside this very module, and module
 * resolution walks up from the CALLING FILE. Under npm's hoisted layout sol sits at
 * `<app>/node_modules/@adonisjs-lasagna/sol`, the walk reaches `<app>/node_modules`, and the legacy
 * package is found; under pnpm or yarn's isolated layout sol sits in a store outside the
 * application's tree, the walk never reaches the application's `node_modules`, and the legacy
 * package is invisible. Measured, in the closing round of 2026-09-20: a host that had already
 * IMPORTED the legacy kernel in the same process registered sol clean, exit 0, with both kernels
 * live. So the check was fail-open in exactly the condition it names, and it was fail-open in the
 * layout a reader cannot see from the source. The resolver is now built from the application root
 * the provider already holds, which is the question worth asking: can THIS APPLICATION reach the
 * package sol replaces.
 *
 * WHY IT STILL TAKES ITS RESOLVER AS AN ARGUMENT. A resolver reached through a framework object
 * cannot be stubbed either, so an assertion written directly against one has a failing branch no
 * test can enter, and `00-foundation.md`'s discipline is that a guard nobody has watched fail is
 * not a guard. The resolver is a parameter, the provider builds the real one from the application
 * root, and the specs drive every branch.
 */

/** The package sol replaces. Named once, and the message prints it, per section 2's fail posture. */
export const LEGACY_KERNEL = '@adonisjs-lasagna/saas-tenancy'

/** The slice of a resolver this needs: a specifier in, a location out, or a throw. */
export type ModuleResolver = (specifier: string) => string

/**
 * What a resolver's failure MEANS, as a closed vocabulary.
 *
 * Folding every failure into "not installed" would be `01-diagnosis.md`'s R6 with a fail-open
 * ending: the boot would pass because the check broke. Each code below is here because it answers
 * a different question, and an unknown code is deliberately not one of them.
 */
type Presence = { present: false } | { present: true; at: string | undefined }

/** The codes that mean the package is genuinely not installed. */
const ABSENT = new Set(['ERR_MODULE_NOT_FOUND', 'MODULE_NOT_FOUND'])

/**
 * The code that means the OPPOSITE of absence: a package has to be installed for its own exports
 * map to refuse a subpath. It answers present with no location, which is enough to refuse.
 */
const PRESENT_WITHOUT_LOCATION = 'ERR_PACKAGE_PATH_NOT_EXPORTED'

/** Whether `specifier` is reachable, or a rethrow when the resolver failed for a reason nobody read. */
export function locate(resolve: ModuleResolver, specifier: string): Presence {
  try {
    return { present: true, at: resolve(specifier) }
  } catch (error: unknown) {
    const code = (error as { code?: unknown } | null)?.code
    if (typeof code === 'string' && ABSENT.has(code)) return { present: false }
    if (code === PRESENT_WITHOUT_LOCATION) return { present: true, at: undefined }
    throw error
  }
}

/**
 * A resolver that answers for the host application rather than for sol's own directory.
 *
 * `createRequire` anchored at the application's own `package.json` makes the walk start where the
 * application is, so it finds what the application can import under every layout, which is the
 * subject the rule above actually has.
 */
export function resolverFor(appRoot: URL): ModuleResolver {
  const base = appRoot.href.endsWith('/') ? appRoot : new URL(`${appRoot.href}/`)
  const require = createRequire(new URL('package.json', base))
  return (specifier) => require.resolve(specifier)
}

/**
 * Refuse a process that can reach both kernels.
 *
 * Fail-closed, loudly, with the package name in the message. Reachable rather than resolvable would
 * be the narrower subject, and it is not available at `register()`: a module the host imports later
 * in its own boot is not loaded yet when this runs, so the check would pass and the race would
 * still happen.
 */
export function assertSingleKernel(resolve: ModuleResolver): void {
  const found = locate(resolve, LEGACY_KERNEL)
  if (!found.present) return
  throw new Error(
    `sol refuses to boot: ${LEGACY_KERNEL} is installed in this application, and it is the kernel ` +
      `sol replaces. Both register a provider that binds the same container singletons and attaches ` +
      `adapters to the same base classes, so running them together is not a conflict that throws, it ` +
      `is a race whose symptom is intermittent cross-tenant routing. Uninstall ${LEGACY_KERNEL} and ` +
      `re-point its imports at @adonisjs-lasagna/sol.` +
      (found.at === undefined ? '' : ` Resolved from ${found.at}.`)
  )
}
