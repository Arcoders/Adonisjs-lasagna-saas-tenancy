import type { Logger } from '@adonisjs/core/logger'

/**
 * The application logger, acquired at CALL time so importing a job does not need an application.
 *
 * ## EGR-06, AND THE REASON THE IMPORT COULD NOT STAY WHERE IT WAS
 *
 * `@adonisjs/core/services/logger` is a module whose top level reads
 * `await app.booted(...)`, and in a process nothing booted `app` is undefined, so merely IMPORTING
 * it throws `TypeError: Cannot read properties of undefined (reading 'booted')`. Three job modules
 * imported it at their own top level, which made `/jobs` one of the two published entries that
 * could not be imported in a bare Node process at all. **Observed** by
 * `scripts/check-entry-bare-import.mjs` on 2026-12-04, over the nineteen keys of sol's `exports`
 * map: `/health` and `/jobs`, and nothing else.
 *
 * ## IT IS A FUNCTION AND NOT A MODULE-LEVEL PROMISE
 *
 * A `const loggerPromise = import(...)` at the top level would start the load at import time, which
 * is the thing being removed, and under a top-level `await` it would reintroduce the same hang one
 * module further out. The dynamic import inside the function body is what EGR-06 calls "invisible
 * here, which is the correct answer": a lazily loaded dependency is exactly the shape that makes an
 * entry bare-safe.
 *
 * ## WHY IT DOES NOT SWALLOW A FAILURE
 *
 * `tenant_scheduler_service.ts`'s own `lazyLogger` catches and answers `null`, and its call sites
 * read `(await lazyLogger())?.warn(...)`, which is right THERE: a scheduler tick that cannot log is
 * still a tick worth running. A job is different. Every call site here is inside `execute` or
 * `failed`, which only ever run under a worker in a booted application, so a logger that cannot be
 * resolved is not a degraded log line, it is a broken process, and an optional chain would turn
 * that into silence. So this rejects, and the one thing it adds over the bare import is WHEN.
 */
export async function jobLogger(): Promise<Logger> {
  const { default: logger } = await import('@adonisjs/core/services/logger')
  return logger
}
