#!/usr/bin/env node
// check-ai-invariant-9: the I9 structural guard for the AI satellite.
//
// I9 (packages/ai/ARCHITECTURE.md): "Every LLM and embedding egress is admitted by the
// provider-health circuit and reports exactly one outcome to it." Core's
// CircuitBreakerService probes the tenant's Postgres and cannot observe a provider at
// all, so without this the satellite keeps dialing a vendor it already knows is failing,
// paying a reservation and a rate-limit hit on every attempt.
//
// The egress set is small and closed, which is what makes a source scan honest here.
// Four things can silently break the property, and each is a rule below: a NEW module
// that dials a provider and nobody notices; an admission that happens after the spend it
// was meant to prevent; a failure arm that forgets to record, so the breaker can never
// trip; and an admission made optional, so "no circuit wired" quietly means "admit
// everything". The last one is why every call site takes the circuit as a REQUIRED
// dependency rather than an optional one.
//
// A fifth rule is about disclosure rather than about the breaker: the credential
// fingerprint must never reach a log, a metric or a span. The circuit is keyed on the
// credential, so a metrics endpoint that leaked those tags would become an inventory of
// the keys this process holds. The opaque `ctok_` token exists for exactly that reason.
//
// Pure auditor exported for a focused unit test; the runner scans the real files via
// git ls-files.

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

const CIRCUIT = 'packages/ai/src/egress/provider_circuit.ts'
const SPINE = 'packages/ai/src/stream/stream_extension.ts'
const CHAT = 'packages/ai/src/chat/ai_chat_controller.ts'
const EXTRACT = 'packages/ai/src/extraction/ai_extract_controller.ts'
const TOOL_LOOP = 'packages/ai/src/tools/tool_loop.ts'
const RETRIEVAL = 'packages/ai/src/retrieval/retrieval_service.ts'
const INGESTION = 'packages/ai/src/retrieval/embedding_ingestion_service.ts'
const ENDPOINT_CHECK = 'packages/ai/src/diagnostics/ai_endpoint_check.ts'
/** R1 (D13-I1): the one module that calls `provider.embed(`. */
const EMBED_DIAL = 'packages/ai/src/retrieval/embed_dial.ts'
/** R1: the one module that settles what a dial reported. */
const LEDGER = 'packages/ai/src/retrieval/token_ledger.ts'

/**
 * The closed egress set: every module allowed to hold a provider dial, and what each one
 * owes. `delegates` modules hand the call to the streaming spine, which gates and observes on
 * their behalf; `diagnostic` is the probe, which must admit nothing and buy nothing.
 *
 * ## `admits` SPLIT INTO `gates` AND `observes`, AND R1's PRESCRIPTION IS WHY IT HAD TO
 *
 * D13-I1 says to add `embed_dial.ts` "with role `admits` while `RETRIEVAL` and `INGESTION` lose
 * it". Measured against this guard, both halves of that are wrong in the direction that makes it
 * weaker, and the run says so:
 *
 *   - `admits` REQUIRES `circuit.admit(` in the module. `embed_dial.ts` does not admit and must
 *     not: the admission has to happen before the RESERVATION, so a refused call costs zero
 *     reserved budget, and a dial module that admitted its own call would admit after the
 *     reserve. Given that role it is red for the reason the role exists.
 *   - A module with NO role keeps nothing. Dropping `RETRIEVAL` and `INGESTION` out of the map
 *     drops them out of rule 2 (`circuit?.` is fail-open permission) and out of the
 *     admit-before-reserve ordering rule, both of which still have a live subject in those two
 *     files, because the admission and the reservation are still theirs.
 *
 * So the one role becomes two, which is what the repair actually did to the code. A `gates`
 * module admits, reserves in that order, and holds no dial; an `observes` module holds the dial
 * and records both arms, and the admission it records against is its caller's. Each of the four
 * roles has at least one member, so none of this vocabulary is decoration.
 */
const EGRESS_ROLES = new Map([
  [CHAT, 'delegates'],
  [EXTRACT, 'delegates'],
  [TOOL_LOOP, 'delegates'],
  [RETRIEVAL, 'gates'],
  [INGESTION, 'gates'],
  [EMBED_DIAL, 'observes'],
  [ENDPOINT_CHECK, 'diagnostic'],
])

/**
 * The modules that may CALL `settleAndRelease(` on a currency hold, and R1's rule (b).
 *
 * TWO, AND THE FIRST DRAFT SAID THREE. `cost_gate.ts` declares and implements it, and
 * `token_ledger.ts` is the one caller left on the embedding paths, which used to be three
 * `finally` blocks each reading a local the dial had not written yet.
 *
 * The third was the streaming spine, on a reading the run refuted: `stream_extension.ts` has a
 * PRIVATE METHOD of its own called `#settleAndRelease`, which settles its currency hold through
 * `money.ts` and never calls this one. It is a name collision rather than a caller, which is why
 * the pattern below refuses a leading `#` instead of matching the bare word: a rule that counted
 * the spine as a caller would have admitted a module that does not do this, and the reverse
 * direction then went red over it, which is how the count was corrected.
 *
 * Held in BOTH directions, so a declared caller that stops calling it is as loud as a third that
 * starts.
 */
const SETTLE_CALLERS = Object.freeze(['packages/ai/src/cost/cost_gate.ts', LEDGER])

/** The plugin's boot file. Not an egress module: pinned so the corpus is provably reaching
 *  outside `src/`, which for most of this guard's life it was not. */
const PLUGIN = 'packages/ai/src/boot/ai_provider.ts'

/** Files that must exist for this guard to mean anything. A move must be loud, not silent. */
const PINNED = [
  CIRCUIT,
  SPINE,
  CHAT,
  EXTRACT,
  TOOL_LOOP,
  RETRIEVAL,
  INGESTION,
  EMBED_DIAL,
  LEDGER,
  ENDPOINT_CHECK,
  PLUGIN,
]

// A raw provider dial. `provider.stream(` / `.embed(` on an injected or resolved
// provider, however it is reached (`this.deps.provider`, `deps.provider`, a local).
const DIAL = /\bprovider\.(?:stream|embed)\s*\(/
// The unpriced dial. A reachability probe generates no token and is deliberately NOT
// admitted by the circuit, which is exactly why it needs its own rule rather than an
// exemption: on a request path it would be one extra dial at the vendor per inbound
// request, an amplifier with no breaker in front of it and nothing metering it.
//
// A CALL, AND THE PARENTHESIS IS NOT DECORATION. This matched any PROPERTY named `probe`, and
// W2's egress verdict carries one: `verdict.probe` is the probe's reason, a pure value, and this
// guard reported the chat adapter as making an unpriced dial because it READ that field. A
// pattern that cannot tell a call from a property read is the same mistake
// `ai_egress_verdict_is_single_sourced.spec.ts` made in the other direction on its own first
// run, where `ctx.response.status(403)` looked like a foreign status being classified.
/** W3's brand declaration, which exactly one module may carry. */
const ADMISSION_BRAND = 'declare const PROVIDER_ADMISSION'

const PROBE = new RegExp(String.raw`\.probe\s*\(`)
// A probe runs somebody else code, so it is bounded by a raced deadline rather than by
// asking an AbortSignal nicely. See runtime/host_deadline.ts.
//
// TWO SPELLINGS SINCE X2, and the second is the only one a new caller can write: `raceDeadline`
// is module-private now, and `runHostCallback` composes the deadline and races it in one call.
// This rule went red over the probe for that reason while the property it names got stronger,
// which is a rule pinning a SPELLING rather than a rule, the class D4 measured in two guards of
// this bundle. The older name is kept because `host_deadline.ts` still races under it internally
// and that module is in no scan's subject here.
const RACED = /\b(?:raceDeadline|runHostCallback)\s*\(/
// A diagnostic check runs inside a registry that is ALSO an HTTP surface:
// `GET /health/report` runs every registered check on every request. Reaching the
// network is therefore something a RUN grants, not something a check decides.
const GRANTED = /\ballowNetworkProbes\b/
const ADMIT = /\bcircuit\.admit\s*\(/
const RECORD = /\bcircuit\.record\s*\(/
const RESERVE = /\bquota\.reserve\s*\(/
// Handing the spine a per-call circuit key is how a delegating module proves it did not
// route around the gate.
const CIRCUIT_KEY = /\bcircuitKey\b/
// The fail-open shape this invariant exists to forbid: an admission that only happens
// when a circuit was passed. Absence must never be permission.
const OPTIONAL_CIRCUIT = /circuit\?\.|if\s*\(\s*(?:this\.)?#?circuit\s*\)/
// Telemetry sinks, paired with the credential tag that must never reach one.
const SINK = /\b(?:logger|log)\.\w+\s*\(|\bemitMetric\s*\(|\bwithSpan\s*\(|\bmetadata\s*:/
const FINGERPRINT = /\bkeyFingerprint\b/

function isComment(line) {
  const t = line.trim()
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')
}

/** Blank comment lines so line ORDER comparisons are not thrown off by prose. */
function stripComments(source) {
  return source
    .split('\n')
    .map((line) => (isComment(line) ? '' : line))
    .join('\n')
}

/** First 0-based line index matching `re`, or -1. Comment lines are blanked first. */
function lineOf(source, re) {
  return stripComments(source)
    .split('\n')
    .findIndex((line) => re.test(line))
}

/**
 * Audit AI source files for I9 violations: an egress that is not admitted by the
 * provider-health circuit, or does not report its outcome, or admits optionally, or
 * leaks the credential fingerprint into telemetry. `files` is a list of
 * `{ path, source }`. Returns problem strings (empty = ok). Pure, so a unit test can
 * drive it without a filesystem.
 */
export function auditEgressAdmission(files) {
  const problems = []
  const seen = new Set(files.map((file) => file.path))

  for (const path of PINNED) {
    if (!seen.has(path)) {
      problems.push(
        `${path}: missing. I9 is enforced here; if it moved, update this guard rather than dropping the rule.`
      )
    }
  }

  for (const { path, source } of files) {
    const code = stripComments(source)
    const role = EGRESS_ROLES.get(path)

    // 1. A new module that dials a provider is a new egress, and it has to say which of
    //    the two shapes it is before it can be trusted.
    if (role === undefined && DIAL.test(code)) {
      problems.push(
        `${path}:${lineOf(source, DIAL) + 1}: a provider dial outside the closed egress set (I9); ` +
          `admit through the provider circuit and add this module to EGRESS_ROLES with its role`
      )
    }

    // 1b. Same rule for the unpriced dial. A probe costs no tokens, which is what makes it
    //     tempting to reach for on a request path; there it is an unmetered, un-breakered
    //     call to the vendor once per inbound request.
    if (role !== 'diagnostic' && PROBE.test(code)) {
      problems.push(
        `${path}:${lineOf(source, PROBE) + 1}: a reachability probe outside the closed egress set (I9); ` +
          `a probe is an operator action, not a request-path call. Add this module to ` +
          `EGRESS_ROLES as 'diagnostic' if it really is one`
      )
    }

    // 1c. What 'diagnostic' owes. It is the one role that must NOT admit: a probe is how an
    //     operator finds out what the circuit is reacting to, so gating it behind an open
    //     circuit answers the question with the question. In exchange it must buy nothing,
    //     and it must be bounded, because it runs host-supplied provider code.
    if (role === 'diagnostic') {
      if (ADMIT.test(code)) {
        problems.push(
          `${path}:${lineOf(source, ADMIT) + 1}: a diagnostic probe must not be admitted by the ` +
            `circuit (I9); an open circuit would suppress the very report that explains it`
        )
      }
      if (RESERVE.test(code)) {
        problems.push(
          `${path}:${lineOf(source, RESERVE) + 1}: a diagnostic probe must not reserve quota (I9); ` +
            `it buys nothing, so it must cost nothing`
        )
      }
      if (!RACED.test(code)) {
        problems.push(
          `${path}: a diagnostic probe must be bounded by raceDeadline (I9); it runs ` +
            `host-supplied provider code, and a signal a provider ignores is not a deadline`
        )
      }
      if (!GRANTED.test(code)) {
        problems.push(
          `${path}: a diagnostic probe must consult ctx.allowNetworkProbes (I9); the check ` +
            `registry is also an HTTP surface, so without it one poll of /health/report ` +
            `becomes one dial per provider, forever, with no breaker in front of it`
        )
      }
    }

    // 2. Absence must never be permission.
    if ((role !== undefined || path === SPINE) && OPTIONAL_CIRCUIT.test(code)) {
      problems.push(
        `${path}:${lineOf(source, OPTIONAL_CIRCUIT) + 1}: the circuit is admitted conditionally (I9); ` +
          `take it as a required dependency, and disable the breaker through config instead`
      )
    }

    // 1d. `gates`: the module that admits and reserves, in that order, and holds no dial.
    //     This was half of `admits` before R1 split the dial out; the half that stayed is the
    //     ORDERING, which is the reason the dial module may not admit its own call.
    if (role === 'gates') {
      const admitAt = lineOf(source, ADMIT)
      const dialAt = lineOf(source, DIAL)
      const reserveAt = lineOf(source, RESERVE)

      if (admitAt === -1) {
        problems.push(
          `${path}: gates an embedding egress and never calls circuit.admit (I9); a gate that ` +
            `admits nothing is a dial with no breaker in front of it`
        )
      }
      if (dialAt !== -1) {
        problems.push(
          `${path}:${dialAt + 1}: a gating module holds a provider dial (I9); the dial lives in ` +
            `${EMBED_DIAL} and nowhere else, so the one frame that knows the provider answered ` +
            `is the one frame that reports what it answered`
        )
      }
      if (admitAt !== -1 && reserveAt !== -1 && admitAt > reserveAt) {
        problems.push(
          `${path}:${admitAt + 1}: the circuit admits AFTER quota.reserve on line ${reserveAt + 1} (I9); ` +
            `a refused call must cost zero reserved budget`
        )
      }
      // The direction that forbids nothing: a gate that cannot reach the dial gates nothing, and
      // rules 1d above are all silent in exactly that state.
      if (!code.includes('embed_dial.js')) {
        problems.push(
          `${path}: never reaches ${EMBED_DIAL} (I9); a module that admits and reserves for a ` +
            `dial it does not perform has to hand the admission to the module that does, or the ` +
            `whole ceremony is paid for and nothing is dialled`
        )
      }
    }

    // 1e. `observes`: the one module that dials, records both arms, and does NOT admit.
    if (role === 'observes') {
      const admitAt = lineOf(source, ADMIT)
      const dialAt = lineOf(source, DIAL)

      if (dialAt === -1) {
        problems.push(
          `${path}: is the declared dial module and holds no provider dial (I9); either the dial ` +
            `moved, in which case EMBED_DIAL moves with it in the same commit, or every rule ` +
            `here about it is judging an empty file`
        )
      }
      if (admitAt !== -1) {
        problems.push(
          `${path}:${admitAt + 1}: the dial module admits its own call (I9); the admission has ` +
            `to precede the RESERVATION, which happens in the caller, so an admission taken ` +
            `here is one taken after the budget was already held`
        )
      }
      if (!RECORD.test(code)) {
        problems.push(`${path}: never records an outcome, so the circuit can never trip (I9)`)
      }
      for (const arm of ['success', 'failure']) {
        if (!code.includes(`kind: '${arm}'`)) {
          problems.push(
            `${path}: records no ${arm} outcome (I9); a breaker that only hears one arm ` +
              `either never trips or never recovers`
          )
        }
      }

      // 6 (R1's rule a). THE STATEMENT AFTER THE DIAL IS THE REPORT. An honest weak mechanism in
      //    the invariant's own words: an adjacency rule over source text and not a type. What it
      //    buys is that the one line still movable cannot move without a red build, in a function
      //    with nothing after it to move past. What it does not buy is protection from a refactor
      //    wrapping the dial in a file-local helper inside this module, which puts a call between
      //    the two statements and makes this read the wrapper's line. Known-uncaught.
      const lines = stripComments(source).split('\n')
      const dialLine = lines.findIndex((line) => DIAL.test(line))
      if (dialLine !== -1) {
        const next = (lines[dialLine + 1] ?? '').trim()
        if (!next.startsWith('ledger.observed(')) {
          problems.push(
            `${path}:${dialLine + 2}: the statement after the provider dial is \`${next}\` and ` +
              `it has to be \`ledger.observed(\` (I9, D13-I1). The shipped shape copied the ` +
              `dial's token count into a local in the CALLER and read it from a \`finally\` that ` +
              `ran before the assignment on every failing path, so a metered embed settled at ` +
              `zero the moment the post-dial work threw. Nothing may come between the provider ` +
              `answering and the report of what it answered.`
          )
        }
      }
    }

    // 3. A delegating module proves it went through the gate by naming the circuit key.
    //    Every delegating module, not one named file: the rule used to check chat alone,
    //    which meant a module added to the set above inherited the exemption of never
    //    having been thought about. The tool loop is the one exception and it is
    //    structural rather than an excuse: it re-enters the provider INSIDE chat's single
    //    pump, so the circuit key it would name is the one chat already handed over.
    if (role === 'delegates' && path !== TOOL_LOOP && !CIRCUIT_KEY.test(code)) {
      problems.push(
        `${path}: hands a provider dial to the streaming spine without a circuitKey (I9)`
      )
    }

    // 4. One observation per LOGICAL call. The tool loop re-enters the provider once per
    //    round inside a single pump, so recording there would multiply one request's
    //    verdict by its round count and the breaker would trip on our own loop.
    if (path === TOOL_LOOP && (RECORD.test(code) || ADMIT.test(code))) {
      problems.push(
        `${path}:${lineOf(source, RECORD.test(code) ? RECORD : ADMIT) + 1}: the tool loop must not ` +
          `admit or record (I9); the spine owns exactly one observation per logical call`
      )
    }

    // 5. The credential tag never reaches telemetry. The circuit token is what does.
    if (role !== undefined || path === SPINE || path === CIRCUIT) {
      source.split('\n').forEach((line, i) => {
        if (isComment(line)) return
        if (SINK.test(line) && FINGERPRINT.test(line)) {
          problems.push(
            `${path}:${i + 1}: a credential fingerprint on a telemetry line (I9); ` +
              `emit circuitToken(key) instead, or an unauthenticated scrape becomes a key inventory`
          )
        }
      })
    }
  }

  // 6. W3: THE ADMISSION BRAND IS DECLARED ONCE, over the corpus rather than per file, because
  //    its subject is a count. A second `declare const PROVIDER_ADMISSION` is a second brand,
  //    and a value carrying it satisfies `record` while proving nothing about admission: the
  //    whole invariant is that an outcome cannot be recorded without the admission that
  //    produced it, and two brands means two kinds of proof, one of which nothing issued.
  //
  //    THE CAST AND THE RETRY-AFTER HALVES ARE NOT HERE and that is deliberate. They live in
  //    `ai_circuit_admission_is_single_sourced.spec.ts` beside each other, because they are one
  //    subject read three ways, and splitting a subject between a guard and a spec is how the
  //    two drift. What belongs here is the count, which this guard already walks the corpus for.
  //    IT REPORTS A SECOND DECLARATION AND NOT A MISSING ONE, which its own first run taught:
  //    the I9 spec drives this auditor with FIXTURE file sets, and a fixture carries no brand,
  //    so a rule asking for exactly one reported sixteen violations about file sets that were
  //    never the package. Zero is somebody else's rule: the boundary spec asks for exactly one
  //    over the real corpus, and the compiler asks a sharper version of the same question,
  //    since a brand that does not exist is a type nothing can name.
  // 7 (R1's rule b). THE CURRENCY SETTLE HAS THREE CALLERS AND THE SET IS HELD BOTH WAYS.
  //    `cost?.settleAndRelease(embeddedTokens)` was written in three `finally` blocks, each
  //    reading a local the dial had not written yet on the paths that mattered. The ledger is the
  //    one caller on those paths now, and this is what stops a fourth appearing: a settle in a
  //    `finally` beside the value it settles is exactly the shape that put a billed embed at zero.
  //
  //    IT IS A SOURCE SCAN AND NOT A TYPE, declared as such. `settleAndRelease` is a method on a
  //    published interface, so nothing in TypeScript limits who may call it; what this buys is
  //    that a new caller is a red build naming the line. The reverse direction is what keeps it
  //    from going quiet: a declared caller that stops calling it means either the hold is settled
  //    somewhere this rule cannot see, or it is not settled at all.
  const SETTLE_CALL = /(?:^|[^#\w])settleAndRelease\s*\(/
  for (const { path, source } of files) {
    const code = stripComments(source)
    const calls = SETTLE_CALL.test(code)
    const admitted = SETTLE_CALLERS.includes(path)
    if (calls && !admitted) {
      problems.push(
        `${path}:${lineOf(source, SETTLE_CALL) + 1}: calls settleAndRelease( outside the declared ` +
          `set (I9, D13-I1); the embedding paths settle through ${LEDGER}, whose settle takes NO ` +
          `argument, and the reason is that three sites used to pass a local the dial had not ` +
          `written yet. If this caller is right, declare it in SETTLE_CALLERS in the same commit ` +
          `with the reason its number cannot be stale`
      )
    }
    if (!calls && admitted) {
      problems.push(
        `${path}: is declared in SETTLE_CALLERS and no longer calls settleAndRelease( (I9, ` +
          `D13-I1); either the currency hold is settled somewhere this rule cannot see, or it is ` +
          `not settled at all and a reservation TTL is doing the work. Both directions are held ` +
          `so a rule that forbids cannot go quiet by losing its subject`
      )
    }
  }

  const declaring = files.filter((file) => file.source.includes(ADMISSION_BRAND))
  if (declaring.length > 1) {
    problems.push(
      `the admission brand ${ADMISSION_BRAND} is declared in ${declaring.length} module(s) ` +
        `(${declaring.map((file) => file.path).join(", ")}); exactly one may, and that one is ` +
        `the circuit. A second declaration is a second kind of proof nothing issues, and a ` +
        `value carrying it satisfies record() while proving nothing about admission`
    )
  }

  return problems
}

/** The two directories that are harness rather than shipped code. */
const NOT_SHIPPED = ['packages/ai/tests/', 'packages/ai/bin/']

/**
 * Which of the package's tracked files this guard reads. Stated by EXCLUSION on purpose,
 * and both halves of that were paid for.
 *
 * `git ls-files 'packages/ai/src/**\/*.ts'` looks exhaustive and is not: a non-magic
 * pathspec matches without FNM_PATHNAME, so the literal slash in `**\/` forces depth >= 2
 * and every file directly under src/ is dropped. That silently excluded routes.ts, where a
 * warmup route would go, and validate_config.ts, where a boot-time probe would go, from
 * BOTH this guard's probe rules and the older provider-dial rule.
 *
 * Naming `src` instead was still an allow-list, and it missed the file most likely to grow
 * a boot-time probe: `src/boot/ai_provider.ts`, the plugin's own boot hook, which lives
 * outside src/ entirely. So the rule is now "everything this package ships", with the two
 * harness directories named as the exceptions. A directory added next year is covered by
 * having been added, rather than by somebody remembering this file.
 *
 * Exported so the corpus itself is testable. The corpus was wrong twice while every rule
 * built on it stayed green, which is the failure a pure auditor cannot see.
 */
export function selectAuditedPaths(lines) {
  return lines
    .map((line) => line.trim())
    .filter((line) => line.endsWith('.ts'))
    .filter((line) => !NOT_SHIPPED.some((prefix) => line.startsWith(prefix)))
}

/**
 * The corpus this guard actually reads, git call included.
 *
 * The git call is INSIDE the tested boundary on purpose. Both times this corpus was
 * wrong, the fault was in the argument handed to git, not in the filter applied
 * afterwards, so a test that drives the filter alone would have passed on both
 * occasions. Narrowing the pathspec here is the shape that has to go red.
 */
export function auditedCorpus() {
  return selectAuditedPaths(
    execFileSync('git', ['ls-files', 'packages/ai'], {
      cwd: repoRoot,
      encoding: 'utf8',
    }).split('\n')
  )
}

function run() {
  const paths = auditedCorpus()

  const files = paths.map((rel) => ({
    path: rel,
    source: readFileSync(join(repoRoot, rel), 'utf8'),
  }))
  const problems = auditEgressAdmission(files)

  if (problems.length > 0) {
    console.error(
      `check-ai-invariant-9: ${problems.length} I9 (provider-circuit egress) violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-invariant-9: OK (${files.length} AI source file(s), every LLM/embedding egress is admitted and reports one outcome).`
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
}
