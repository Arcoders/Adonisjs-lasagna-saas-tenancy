import app from '@adonisjs/core/services/app'
import type { Logger } from '@adonisjs/core/logger'

/**
 * The application logger, asked of the container at CALL time.
 *
 * ## EGR-06, AND THE REASON THE IMPORT COULD NOT STAY WHERE IT WAS
 *
 * `@adonisjs/core/services/logger` is a module whose top level reads `await app.booted(...)`, and in
 * a process nothing booted `app` is undefined, so merely IMPORTING it throws. Three job modules
 * imported it at their own top level, which made `/jobs` one of the two published entries that could
 * not be imported in a bare Node process at all. **Observed** by
 * `scripts/check-entry-bare-import.mjs` on 2026-12-04, over the nineteen keys of sol's `exports` map.
 * `@adonisjs/core/services/app` has no such body: it imports cleanly with no application, which is
 * why the import above is allowed to be static and why the three jobs already carry it.
 *
 * ## AND WHY MOVING THAT IMPORT INSIDE THE FUNCTION WAS ONLY HALF OF THE REPAIR
 *
 * Wave 9 wrote this body as `await import('@adonisjs/core/services/logger')`, and described one
 * outcome of it. **Observed** on 2026-12-23, driving that import against an application in each of its
 * states, there are three:
 *
 * - a booted application answers its logger, which is the one the docblock described;
 * - no application rejects, and an ES module that throws while evaluating stays in that state for the
 *   life of the process, so every later call rejects again even once an application exists;
 * - an application that exists and has not booted RESOLVES, with `undefined`, because `app.booted(fn)`
 *   stores the callback and returns. The signature says `Logger`, so the caller's `logger.error(...)`
 *   throws a `TypeError` of its own, and inside `failed()` that is the error an operator reads in
 *   place of the one that failed the job.
 *
 * The container has neither of the last two. It answers the logger or it rejects, it rejects by
 * naming what is missing, and it caches no failure.
 *
 * ## WHY IT DOES NOT SWALLOW A FAILURE
 *
 * `tenant_scheduler_service.ts`'s own `lazyLogger` answers `null` and its call sites read
 * `(await lazyLogger())?.warn(...)`, which is right THERE: a scheduler tick that cannot log is still a
 * tick worth running. A job is different. Every call site here is inside `execute` or `failed`, which
 * only ever run under a worker in a booted application, so a logger that cannot be resolved is a
 * broken process rather than a degraded log line.
 */
export async function jobLogger(): Promise<Logger> {
  // `app` is typed as always present and is undefined until something builds an application, and its
  // container does not exist until `init()`, so both absences are read here rather than assumed away.
  const container = (app as typeof app | undefined)?.container
  if (container === undefined) {
    throw new Error(
      'A tenant job asked for the application logger and this process has no initiated ' +
        'application. Jobs run under a queue worker started by `node ace`.'
    )
  }
  return container.make('logger')
}
