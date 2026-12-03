// The integration tier's two decisions, as pure functions, so the runner that makes them is thin
// enough to read and the decisions themselves have witnesses in the UNIT suite.
//
// WHY THE TIER REFUSES INSTEAD OF SKIPPING, which is the user's decision of 2026-12-02 and the
// opposite of what this package carried. `real_pg.ts`, `fault_infra.ts` and `required_run.ts` all
// implement the same arrangement: a spec self-skips when its dependency is missing, and a CI job
// that cares sets an env var to turn the would-be skip into a failure. Their own headers say what
// that costs, in the words "green is not the same as verified", and the cost is paid by DEFAULT: a
// developer run, which is every run that is not CI, reports the tier passing while connecting to
// nothing. This tier inverts it. There is no env var to set and no skip to turn into anything: a
// cluster it cannot reach is `exit 2` with the target named, which is this repository's code for
// "I could not see my subject" and is the distinction `check-traceability.mjs` was repaired to make
// on 2026-11-03, when "I could not read the source" and "I read it and found a gap" were both
// exit 1 and therefore the same answer.
//
// AND A SKIPPED TEST FAILS THE RUN, which is the tier-wide half `fault_infra.ts` describes and
// attributes to a `requireNoSkips` option of a runner this tree does not contain. It needs no
// per-spec wiring and cannot be outgrown by a twelfth file, which is exactly why the per-site
// helpers are not enough on their own: nine files in the frozen tier gated with japa's
// `.skip(() => !ready)` and never called the helper at all.
//
// Boot-safe and database-free: this module reads an env record it is handed and imports nothing.
// `integration_pg.ts` is the only module in this package that imports `pg`.

/** Where the tier looks for a cluster. Every field is resolved, so a reader sees what was tried. */
export interface ClusterTarget {
  readonly host: string
  readonly port: number
  readonly user: string
  /** The maintenance database the harness connects to in order to create its own. */
  readonly database: string
}

/**
 * The throwaway cluster's defaults, which are a MEASUREMENT rather than a convention.
 *
 * Port 55497 with trust auth and the role `postgres` is the cluster every engine probe in
 * `design/sol-build/_evidence/` was run against, from the hardening of 2026-09-17 to wave 8's six
 * probes, and `reference`-level notes outside this repository carry the two commands that create it.
 * It is deliberately NOT 5432: the service on that port is the developer's own, its credential is
 * not known to this repository, and a tier that reached for it would be asking a person for a
 * password to run a test suite.
 */
export const DEFAULT_CLUSTER: ClusterTarget = {
  host: '127.0.0.1',
  port: 55497,
  user: 'postgres',
  database: 'postgres',
}

/**
 * The cluster this run will use, from the standard libpq variables with the defaults above.
 *
 * It takes the environment as an ARGUMENT rather than reading `process.env`, which is what lets the
 * four cases below be tests rather than claims. A `PGPORT` that is not a number is a refusal and not
 * a silent fall back to the default: a typo in a port is the one input here whose wrong value is
 * indistinguishable from the right one afterwards, since both produce a connection failure and only
 * one of them means what the reader thinks.
 */
export function clusterTargetFrom(env: Record<string, string | undefined>): ClusterTarget | string {
  const raw = env.PGPORT
  let port = DEFAULT_CLUSTER.port
  if (raw !== undefined && raw !== '') {
    port = Number(raw)
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return (
        `PGPORT is ${JSON.stringify(raw)}, which is not a TCP port. The integration tier refuses ` +
        `rather than falling back to ${DEFAULT_CLUSTER.port}, because both answers end in a ` +
        `connection failure and only one of them is the one you asked for.`
      )
    }
  }
  return {
    host: env.PGHOST && env.PGHOST !== '' ? env.PGHOST : DEFAULT_CLUSTER.host,
    port,
    user: env.PGUSER && env.PGUSER !== '' ? env.PGUSER : DEFAULT_CLUSTER.user,
    database: env.PGDATABASE && env.PGDATABASE !== '' ? env.PGDATABASE : DEFAULT_CLUSTER.database,
  }
}

/** How a target reads in a refusal, so the message names what was tried and not what was meant. */
export function describeTarget(target: ClusterTarget): string {
  return `postgres://${target.user}@${target.host}:${target.port}/${target.database}`
}

/**
 * The refusal, which is the whole posture in one string.
 *
 * It names the target, the driver's own reason, and the two commands that create the cluster, in
 * that order, because the reader of this message is somebody whose suite just refused to run and
 * the first question is always "which server did it try".
 */
export function clusterRefusal(target: ClusterTarget, detail: string): string {
  return [
    `sol integration harness: no cluster at ${describeTarget(target)}, so this tier has nothing to`,
    `run against: ${detail}`,
    '',
    'It REFUSES rather than skipping, which is the one thing this tier is for. Every spec under',
    'tests/@integration/ drives the renderers and writers sol publishes against a real engine, so a',
    'run with no engine verifies nothing at all, and a tier that reported that as a pass would be',
    'the "green is not the same as verified" shape its own helpers were written to warn about.',
    '',
    'The cluster is a throwaway with trust auth and is created in two commands:',
    '  initdb.exe -D C:/lasagna-pg/data -U postgres --auth=trust --encoding=UTF8 --no-locale',
    '  pg_ctl.exe -D C:/lasagna-pg/data -o "-p 55497" -l C:/lasagna-pg/server.log -w start',
    '',
    'PGHOST, PGPORT, PGUSER and PGDATABASE override the target. Do not point this at a cluster you',
    'care about: the harness creates and DROPS databases and roles named after the spec using them.',
  ].join('\n')
}

/**
 * Lucid's `?` placeholders rewritten as `pg`'s `$1`, or a REFUSAL.
 *
 * IT IS HERE BECAUSE THE TIER'S FIRST RUN FOUND IT, and it is the first thing this tier measured
 * that no unit spec could. Every raw statement sol issues is written for Lucid, which takes `?`:
 * `worm_ledger_writer.ts` asks its tail function `SELECT seq, checksum FROM fn(?)` and
 * `audit_log_service.ts` asks the append function for six. A `pg.Client` does not know that
 * spelling, so the engine answered `42601`, syntax error at or near ")", on the writer's very first
 * statement. The fake every unit claim runs against never looked at the SQL at all, which is the
 * same class of finding as w3's `42804`: the shape of what sol SENDS is not something a fake has an
 * opinion about.
 *
 * A COUNT MISMATCH IS A REFUSAL AND NOT A BEST EFFORT, which is the whole reason this is a function
 * with a return type rather than a `replace` at the call site. A `?` inside a quoted SQL literal is
 * not a placeholder, and a translator that rewrote it would send a syntactically valid query with
 * the wrong text, which is far worse than a loud failure. So quoted strings are skipped, and if the
 * number of placeholders found still disagrees with the number of bindings the caller passed, this
 * says so and names both numbers.
 *
 * WHAT IT DOES NOT HANDLE IS DOLLAR QUOTING, declared rather than left to be found. The DDL sol
 * renders is full of `$sol_audit_append$ ... $sol_audit_append$` bodies, and none of it carries a
 * binding: the renderers return finished statements. So the rule is the narrow one that is safe
 * here, translate only when the caller passed bindings, and a statement that needs both a dollar
 * body and a binding would have to extend this.
 */
export function toPgPlaceholders(sql: string, bindings: number): string {
  if (bindings === 0) return sql
  let out = ''
  let quote: "'" | '"' | null = null
  let found = 0
  let highestDollar = 0
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i] as string
    if (quote !== null) {
      out += ch
      // A doubled quote inside a quoted string is an escaped quote and not the end of it.
      if (ch === quote) {
        if (sql[i + 1] === quote) {
          out += quote
          i++
        } else {
          quote = null
        }
      }
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
      out += ch
      continue
    }
    if (ch === '?') {
      found++
      out += `$${found}`
      continue
    }
    if (ch === '$') {
      const digits = /^\$(\d+)/.exec(sql.slice(i))
      if (digits !== null) highestDollar = Math.max(highestDollar, Number(digits[1]))
    }
    out += ch
  }
  // BOTH SPELLINGS ARE ADMITTED AND NEITHER IS GUESSED AT, which the tier's second run forced. Sol's
  // own statements are Lucid's and carry `?`; a spec in this tier writes `pg`'s own `$1`, because
  // that is what a reader of a spec about PostgreSQL expects to see. The first version translated
  // only `?` and REFUSED every spec in the tier, which is the refusal doing its job on the wrong
  // subject: a statement already in the target dialect is not a statement with a missing
  // placeholder. So a text whose highest `$n` matches the binding count passes through untouched.
  if (found === 0 && highestDollar === bindings) return sql
  if (found !== bindings) {
    throw new Error(
      `the integration client was given ${bindings} binding(s) and found ${found} \`?\` ` +
        `placeholder(s) and a highest \`$n\` of ${highestDollar}, outside quoted strings, in: ${sql}\n` +
        `It refuses rather than sending the statement. A translator that guessed here would either ` +
        `leave a binding unused, which pg reports with a message about the wrong thing, or rewrite ` +
        `a \`?\` that was part of a literal, which is a valid query asking a different question.`
    )
  }
  if (highestDollar > 0) {
    throw new Error(
      `the integration client found ${found} \`?\` placeholder(s) AND a \`$${highestDollar}\` in ` +
        `one statement: ${sql}\n` +
        `Mixing the two dialects in one text cannot be translated, because the numbering of the ` +
        `translated placeholders would collide with the ones already written.`
    )
  }
  return out
}

/** What the exit fold is told about a finished integration run. */
export interface IntegrationRunFacts {
  /** Any `unhandledRejection` or `uncaughtException` the run saw. */
  readonly sawProcessError: boolean
  /** Whether japa reached `runner:end`, which is how a clean end is distinguished from an abort. */
  readonly runnerEnded: boolean
  readonly total: number
  readonly failed: number
  readonly skipped: number
  /** Japa's own exit code at the moment the fold runs. */
  readonly currentExitCode: number
  readonly globs: readonly string[]
  readonly cwd: string
}

/**
 * The exit fold for the INTEGRATION runner, and it has no downgrade branch.
 *
 * `runner_logic.ts`'s `decideUnitExit` describes this function in the present tense and describes it
 * as doing one thing it does not: "the integration fold downgrades japa's exit code to 0 on a clean
 * pass, because on that path a lingering exit 1 can only be the benign Connection terminated
 * teardown race". That sentence is about the runner in the frozen monorepo, which this tree never
 * carried, and the behaviour it describes is declined here. A fold that turns a non-zero code into a
 * pass whenever it cannot see a named failure is the exact instrument this repository is named after:
 * it cannot tell a teardown race from a failure channel the harness does not know about, and the one
 * it would hide is the one worth having. A connection left open is a defect in the helper that opened
 * it, so it is repaired there; `integration_pg.ts` closes every client it hands out in a `finally`.
 *
 * FOUR BRANCHES, and three of them are the reason this tier exists at all. A process-level error is
 * a failure, with no benign class carved out. A run that matched no spec is a failure, because a
 * broken glob is this harness's cheapest way to verify nothing while exiting 0. A run with any
 * SKIPPED test is a failure, whatever the reason, which is the tier-wide `requireNoSkips` property:
 * the per-site helpers only cover sites that call them, and a spec that gates itself with japa's own
 * `.skip` never does. Everything else keeps japa's code.
 */
export function decideIntegrationExit(facts: IntegrationRunFacts): {
  code: number
  reason?: string
} {
  if (facts.sawProcessError) {
    return {
      code: 1,
      reason:
        'sol integration note: the run raised a process-level error. It is NOT excused as a ' +
        'teardown race: the helper closes every client it opens, so an unhandled rejection here is ' +
        'a fact about the run and was printed where it fired.',
    }
  }

  if (facts.runnerEnded && facts.total === 0) {
    return {
      code: 1,
      reason:
        `sol integration note: 0 tests ran. No spec matched ${facts.globs.join(', ')} from ` +
        `${facts.cwd}. A tier that selected nothing and exited 0 is the most expensive green ` +
        `there is, and this one connected to a real engine to report it.`,
    }
  }

  if (facts.skipped > 0) {
    return {
      code: 1,
      reason:
        `sol integration note: ${facts.skipped} test(s) SKIPPED, which this tier counts as a ` +
        `failure whatever the reason. A skip here is a claim about the engine that nothing ` +
        `measured, and it reads in a summary exactly like a claim that held.`,
    }
  }

  return { code: facts.currentExitCode }
}
