#!/usr/bin/env node
// check-ai-host-seam: W4's scan, the half the type system cannot reach.
//
// W4 of `design/ai-rebuild/05-egress.md` (D1-I4): "A host callback is not a callable value."
//
// THE TYPE DOES MOST OF THE WORK AND THIS SCAN DOES NOT REPEAT IT. `HostSeam<A, R>` is a union
// whose arms are not all callable, so `await resolver(tenant)` is a compile error at every site and
// the compiler enumerated all eleven when the field changed. What a compiler cannot say is where a
// seam is RUN, how a scope is built, and which of this package's abort controllers are legitimate,
// and those three are what this file holds. The enumeration of host callbacks is NOT here either:
// `check-ai-host-seams-raced.mjs` derives it from the config types for Q6, and a guard holding what
// another guard already holds is the redundant device this bundle punishes.
//
// FOUR RULES.
//
//   1. A SEAM HAS EXACTLY ONE INVOCATION SITE. `invokeSeam` is declared once, in
//      `runtime/host_seam.ts`, is not exported, and is called once. It is four lines and it is the
//      only code in the package that applies a host hook, so "the hook was run without a deadline"
//      has one place it could be written and that place races.
//
//   2. EVERY SEAM-TYPED FIELD HAS A READER AND EVERY READER GOES THROUGH THE DOOR. The subject is
//      DERIVED: a field of any exported interface in `define_config.ts` whose type resolves,
//      transitively, to `HostSeam`. For each one, every read in the package must sit in a brace
//      span that reaches `callHostSeam(`, directly or through a function declared in the same file
//      that does. Both directions: a seam field no code reads is reported too, because a hook that
//      is declared, documented, boot-validated and never called is the R4 shape this whole rebuild
//      is named after.
//
//      SPAN AND NOT A WINDOW, for a measured reason that is not this rail's: rule 3 of
//      `check-ai-principal-mac.mjs` read a fixed eight lines after its subject and the plant it
//      exists to catch landed on the ninth. `check-ai-chain-verify.mjs` made the same mistake with
//      a comment block. Twice measured, so this one reads braces.
//
//   3. EVERY `new AbortController()` IS DECLARED, WITH A REASON. W4 as designed asked for a
//      "pinned two-entry allow-list". Measured against this tree there are eighteen, and most are
//      correct: a liveness watcher, a streaming byte budget, a tool round, a doctor probe with no
//      request to disconnect from. So the rule is a census rather than a ban, held in both
//      directions, and the one site W4's own review accepted as a violation carries its ticket here
//      rather than being quietly allowed.
//
//   4. A SCOPE IS MINTED ONLY WHERE A REQUEST OR A JOB BEGINS. `hostSeamScopeFor` and
//      `jobHostSeamScope` are callable from anywhere, which the invariant admits in those words:
//      the brand says a scope came from a mint, never that the mint was handed a live request. The
//      census is what makes a new producer visible, in both directions.
//
// WHAT THIS CANNOT DO, in those words. It cannot tell whether a host honours the signal it is
// handed, which nothing inside this process can: racing frees the request, the connection and the
// handle, and the abandoned work finishes into nothing. It cannot see a seam a host passes by some
// route other than `config.ai`. Rule 2 is one hop deep inside a file, so a reader that hands its
// seam to a helper in ANOTHER module is reported as not reaching the door even if it does; that is
// the safe direction and there is no such reader today. And rule 3 says nothing about whether a
// declared controller is the right one, only that somebody wrote down why it is there.
//
// Run:  node scripts/check-ai-host-seam.mjs
//       node scripts/check-ai-host-seam.mjs --self-test

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import { interfaceFields, stripComments } from './check-ai-host-seams-raced.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Where the host-facing seam vocabulary is declared. */
export const CONFIG_MODULE = 'packages/ai/src/config/define_config.ts'

/** The one module that may run a seam, build a scope, or compose a seam deadline. */
export const SEAM_MODULE = 'packages/ai/src/runtime/host_seam.ts'

/**
 * Every `new AbortController()` in the package, and why it is there.
 *
 * `ticket` instead of `why` marks a site W4's review accepted as a real violation: a signal minted
 * because the caller had none, where the right answer is the request's. A row with neither is red.
 */
export const ABORT_CONTROLLERS = Object.freeze({
  'packages/ai/src/access/tenant_liveness_watcher.ts': {
    why: 'This IS the source of the liveness signal every downstream stage shares. A controller here is the thing being provided, not a stand-in for one that was missing.',
  },
  'packages/ai/src/companion/companion_stream.ts': {
    why: "The companion attach deadline, a stream that waits for a phone and has its own clock. It composes nothing because there is no shorter-lived parent: the wait IS the request.",
  },
  'packages/ai/src/diagnostics/ai_endpoint_check.ts': {
    why: "A doctor probe has no HTTP request to disconnect from, so a fresh controller is the correct base and the deadline composed onto it is real. W4's review rebutted the finding that named this site, with the line.",
  },
  'packages/ai/src/runtime/host_deadline.ts': {
    why: 'The composition primitive itself. Every deadline in the package is a child of some parent signal and this is where the child is made.',
  },
  'packages/ai/src/stream/stream_extension.ts': {
    why: "D1-I1's byte budget: the controller the wire budget aborts the stream with when a response outgrows its ceiling. A budget is a reason to stop that the request does not have.",
  },
  'packages/ai/src/tools/tool_executor.ts': {
    why: "The tool round's own abort, which D4 needed so a handler can be cancelled by the round as well as by the request. It is composed with the request's signal rather than replacing it.",
  },
  'packages/ai/src/testing/conformance.ts': {
    why: 'The published conformance harness, which drives a host\u2019s own seams outside any request. There is nothing to disconnect from and the signals are inputs to the thing under test.',
  },
  'packages/ai/src/stream/one_shot.ts': {
    why: "The documented default of an optional `disconnect` parameter, whose own docblock says a unit spec passes nothing and gets a signal that never fires. The request path always passes a real one, which W4's review rebutted the finding about, with the line.",
  },
  'packages/ai/src/diagnostics/ai_model_sunset_check.ts': {
    why: "W8's sunset check reads a host catalog from a doctor run, which has no HTTP request to disconnect from, so a fresh controller is the correct base for the job-shaped scope it mints. Same judgement as the endpoint probe one file over, and the catalog's own `resolverTimeoutMs` is what bounds the read.",
  },
  'packages/ai/src/egress/reroute_consent.ts': {
    ticket:
      "ACCEPTED AS A VIOLATION by W4's review and NOT closed by W4. `signal ?? new AbortController().signal` is a dead signal substituted for an absent one, so the consent seam's deadline is real and its disconnect is not. Closing it means the consent resolver taking the request's scope, which is `17-chat-retrieval.md`'s re-route work and not this rail's: the only caller that passes no signal is the chat re-route path, which now HAS a scope to pass.",
  },
})

/** The files that may mint a seam scope, and what they own. */
export const SCOPE_PRODUCERS = Object.freeze({
  'packages/ai/src/access/gate_chain.ts': {
    why: 'The one ordered chain every priced JSON operation runs through. It builds the scope onto `AiGateBase` and releases the latch in the `finally` it already had for the liveness handle.',
  },
  'packages/ai/src/chat/ai_chat_controller.ts': {
    why: "Chat is not on the gate chain, which that module's own docblock states and argues, so it builds and releases its own. It is also the one path that asks a seam three times, which is what the memo collapses.",
  },
  'packages/ai/src/async/ai_ingestion_job.ts': {
    why: "A job has no request, so it mints from the abort it already holds, which is the tenant-liveness watcher's. This is the mint the invariant's honesty bound is about.",
  },
  'packages/ai/src/access/access_gate.ts': {
    why: "The three access authorizers ask from here, through one helper, and all three have only a request to go on. It mints rather than taking a scope because two of its three callers are controllers that have no chain base to read one off.",
  },
  'packages/ai/src/diagnostics/ai_model_sunset_check.ts': {
    why: "A doctor run is not a request and not a job, and it still has to run one host seam: the catalog resolver. It mints a job-shaped scope per tenant it reads, which is right rather than regrettable here, because each tenant’s catalog is a different question and sharing one memo across them would answer the second tenant with the first tenant’s models.",
  },
  'packages/ai/src/async/ai_batch_job.ts': {
    why: 'The same, for the batch job. Both re-gate residency before the fetch, so both need a scope before anything is embedded.',
  },
  'packages/ai/src/access/injection_gate.ts': {
    why: "B4 of `13-config-boot.md` (D10-I4) made the injection classifier a seam, and it mints for the reason `access_gate.ts` one row above does: it is handed a `ctx` and not a chain base, because the chat controller calls it directly at two points rather than through a stage. `hostSeamScopeFor` memoizes the scope on the HttpContext, so minting here and minting in the controller yield the same scope for the same request and the memo is not split. WHAT THIS ROW HAS TO SAY THAT THE OTHERS DO NOT is the memo key: this is the only seam in the package asked SEVERAL TIMES per request with a DIFFERENT question each time, once per classifiable input and again for the retrieved block, so the key is the origin and the text rather than a position. An index-keyed memo would hand the second call the first call's verdict, and an unclassified injection reading as allowed is the one failure this gate must not have.",
  },
})

/**
 * Identifiers that carry a field of the same name as a host seam and are not one.
 *
 * `stages.residency` is the gate chain’s own stage, a closure the operation supplies, and it
 * shares its name with the config seam because both are the same step of the same request seen
 * from two sides. A text rule cannot tell the two receivers apart, so the collision is declared
 * rather than guessed, and a second one is a red run until somebody says which it is.
 */
export const COLLIDING_RECEIVERS = Object.freeze({
  stages:
    'The gate chain\u2019s `AiGateStages.residency`, the closure an operation supplies for that step. It is not the host\u2019s hook: it is the code that CALLS the gate which calls the hook.',
})

/**
 * Blank the contents of every string and template literal, keeping the file’s shape.
 *
 * Rule 2 needs it and found out the hard way: `mount_gate.ts` refuses a boot with a message
 * that reads "Set config.ai.authorizeAIAccess (false/throw => 403)", and a rule looking for a
 * field name followed by a parenthesis read that sentence as a call. A guard that reports its
 * own error message as the defect is the shape this bundle keeps measuring.
 */
export function stripStrings(text) {
  return text.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g, (hit) =>
    hit[0] + ' '.repeat(Math.max(0, hit.length - 2)) + hit[0]
  )
}

/** Source files of the package, in a stable order. */
export function aiSources(root = repoRoot) {
  const base = join(root, 'packages', 'ai', 'src')
  const out = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir).sort()) {
      const path = join(dir, entry)
      if (statSync(path).isDirectory()) walk(path)
      else if (entry.endsWith('.ts')) out.push(relative(root, path).split('\\').join('/'))
    }
  }
  if (existsSync(base)) walk(base)
  return out
}

/**
 * The fields whose type reaches `HostSeam`, derived from the config module rather than listed.
 *
 * The alias walk is transitive because W4's own vocabulary is three deep: a field says
 * `ResidencySeam`, which is `HostSeam<...>`, which is a union of two aliases, and only the
 * innermost carries an arrow. A one-level read saw none of them, which is exactly how Q6's own
 * corpus lost four fields the day this landed.
 */
export function seamFields(configSource) {
  const bare = stripComments(configSource)
  const aliases = new Map()
  const lines = bare.split('\n')
  let at = 0
  while (at < lines.length) {
    const head = /^export type (\w+)(?:<.*>)?\s*=(.*)$/.exec(lines[at])
    if (head === null) {
      at += 1
      continue
    }
    const body = [head[2]]
    let next = at + 1
    while (next < lines.length && !/^(export |declare )/.test(lines[next])) {
      body.push(lines[next])
      next += 1
    }
    aliases.set(head[1], body.join(' '))
    at = next
  }
  const reaches = new Set(['HostSeam'])
  let grew = true
  while (grew) {
    grew = false
    for (const [name, body] of aliases) {
      if (reaches.has(name)) continue
      for (const token of body.matchAll(/\b([A-Z]\w*)\b/g)) {
        if (reaches.has(token[1])) {
          reaches.add(name)
          grew = true
          break
        }
      }
    }
  }
  const fields = []
  for (const row of interfaceFields(configSource)) {
    const base2 = row.type.replace(/[|?\s,<].*$/, '')
    if (reaches.has(base2)) fields.push({ iface: row.iface, field: row.field })
  }
  return fields
}

/**
 * The brace span containing an offset: from the opening `{` of the innermost enclosing block that
 * is not the file itself, to its matching `}`.
 *
 * A span rather than a line window, which is the fix two other guards in this directory paid for.
 */
export function enclosingSpan(source, offset) {
  const opens = []
  for (let i = 0; i < source.length; i += 1) {
    if (source[i] === '{') opens.push(i)
    else if (source[i] === '}') {
      const start = opens.pop()
      if (start !== undefined && start <= offset && i >= offset) {
        return source.slice(start, i + 1)
      }
    }
  }
  return source
}

/**
 * The same span, with where it starts, so a finding inside it can still name its real line.
 *
 * Rule 2's local tracking needs it: searching the WHOLE file for uses of a local named `hook`
 * reported `resolveRetrievalScope`'s own `hook`, which is bound from `retrievalFilter` and is Q6's
 * seam rather than W4's. Three findings over one correct line, because a short local name is reused
 * across a file. Third time in this directory that a rule had to learn to read braces.
 */
export function enclosingSpanRange(source, offset) {
  const opens = []
  for (let i = 0; i < source.length; i += 1) {
    if (source[i] === '{') opens.push(i)
    else if (source[i] === '}') {
      const start = opens.pop()
      if (start !== undefined && start <= offset && i >= offset) {
        return { start, text: source.slice(start, i + 1) }
      }
    }
  }
  return { start: 0, text: source }
}

/** Rule 1: one declaration, not exported, one call. */
export function checkOneInvocationSite(sources, read) {
  const problems = []
  let declarations = 0
  for (const path of sources) {
    const bare = stripComments(read(path))
    const declared = (bare.match(/function invokeSeam\b/g) ?? []).length
    const exported = /export\s+function invokeSeam\b/.test(bare)
    // NOT "every mention minus the declarations". The declaration here is generic,
    // `function invokeSeam<A, R>(`, so it never matched the call pattern, and subtracting it
    // reported zero calls over the file that has exactly one. A lookbehind reads the two
    // apart instead of arithmetic that assumes they look alike.
    const calls = (bare.match(/(?<!function\s)\binvokeSeam\s*\(/g) ?? []).length
    declarations += declared
    if (declared > 0 && path !== SEAM_MODULE) {
      problems.push(
        `${path}: declares \`invokeSeam\`. The one place a host hook is applied lives in ` +
          `${SEAM_MODULE}, where it is raced; a second one is a second contract.`
      )
    }
    if (exported) {
      problems.push(
        `${path}: exports \`invokeSeam\`. Exported, it is a door past the deadline and the memo, ` +
          'which is the whole of what `callHostSeam` adds.'
      )
    }
    if (declared === 0 && calls > 0) {
      problems.push(
        `${path}: calls \`invokeSeam\` and does not declare it, so it reached past ` +
          '`callHostSeam`.'
      )
    }
    if (path === SEAM_MODULE && calls !== 1) {
      problems.push(
        `${SEAM_MODULE}: \`invokeSeam\` is called ${calls} time(s) and must be called exactly ` +
          'once, inside the function that composes the deadline and races the wait.'
      )
    }
  }
  if (declarations !== 1) {
    problems.push(
      `\`invokeSeam\` is declared ${declarations} time(s) across the package and must be declared ` +
        'exactly once. Zero means a seam is being run somewhere this scan cannot see.'
    )
  }
  return problems
}

/**
 * Rule 2: every seam field is RUN somewhere, through the door, and applied nowhere else.
 *
 * TWO HALVES, AND THE FIRST DRAFT OF THIS RULE HAD ONLY ONE AND WAS WRONG. It required every
 * textual read of a seam field to sit in a span reaching `callHostSeam(`, and reported nineteen
 * violations over the real tree: the mount gate asks whether the hook EXISTS, the compliance
 * posture reports whether residency is configured, boot validates its type, and a doctor check
 * counts it. None of those runs anything. That is the same confusion four readers of mine made in
 * one session, recorded in `project_ai_d1_w2_w3_done`: a declaration or a presence test is not a
 * use. A presence test is in fact the opposite of the defect, since it is what makes the absent
 * hook a decision.
 *
 * So the first half is EXISTENCE: each seam field must be read at least once inside a span that
 * reaches the door. That is the R4 half, and it is red both when nothing reads a hook and when
 * everything that reads it bypasses `callHostSeam`.
 *
 * The second half is APPLICATION: nowhere in the package may a seam field be applied directly,
 * `ai.residency(tenant)`, nor run by hand, `ai.residency.run(tenant)`. The type already refuses the
 * first with TS2349, so what this catches is the cast that gets around it, which is the one route
 * left and the one a later author takes when the compiler says no.
 */
export function checkReadersGoThroughTheDoor(configSource, sources, read) {
  const problems = []
  const fields = seamFields(configSource)
  if (fields.length === 0) {
    problems.push(
      `${CONFIG_MODULE}: no field resolves to \`HostSeam\`, so this rule has no subject. A scan ` +
        'green over nothing is the shape this bundle punishes; the derivation is broken or the ' +
        'seam type is gone.'
    )
    return problems
  }
  const throughTheDoor = new Map(fields.map((row) => [row.field, 0]))
  for (const path of sources) {
    if (path === CONFIG_MODULE || path === SEAM_MODULE) continue
    const bare = stripStrings(stripComments(read(path)))
    // Functions in THIS file that reach the door, so a reader may hand its seam to a local helper
    // without that helper being an allowlist entry: it is derived from the file.
    const doors = new Set()
    for (const hit of bare.matchAll(/function (\w+)\s*\(/g)) {
      if (enclosingSpan(bare, hit.index).includes('callHostSeam(')) doors.add(hit[1])
    }
    for (const row of fields) {
      const applied = new RegExp(
        '(\\w+)[?!]*\\.' + row.field + '\\b\\s*[!?]*\\s*(\\(|\\.run\\s*\\()',
        'g'
      )
      for (const hit of bare.matchAll(applied)) {
        if (Object.hasOwn(COLLIDING_RECEIVERS, hit[1])) continue
        const line = bare.slice(0, hit.index).split('\n').length
        problems.push(
          `${path}:${line}: applies the seam field \`${row.iface}.${row.field}\` directly. The ` +
            'type refuses this, so reaching it took a cast, and what the cast skips is the ' +
            'deadline, the composed signal and the memo.'
        )
      }
      for (const hit of bare.matchAll(new RegExp('\\.' + row.field + '\\b', 'g'))) {
        const span = enclosingSpan(bare, hit.index)
        const reachesDoor =
          span.includes('callHostSeam(') || [...doors].some((name) => span.includes(name + '('))
        if (reachesDoor) throughTheDoor.set(row.field, (throughTheDoor.get(row.field) ?? 0) + 1)
      }
      // THE LOCAL, WHICH IS WHERE THE PLANT WENT. The first version of this rule watched
      // `ai.residency(` and nothing else, so planting the shipped defect back as
      // `await (resolver as (t: unknown) => unknown)(tenant)` LEFT THE GUARD GREEN: every reader
      // here binds the hook to a local first, which is the shape the defect had in the first place.
      // So a local bound to a seam field is tracked, and two things are refused of it: being
      // applied, and being cast. The cast is not a nicety to forbid, it is the only route the type
      // leaves open, since `HostSeam` is a union whose arms are not all callable.
      const binding = new RegExp(
        '(?:const|let|var)\\s+(\\w+)\\s*(?::[^=]*)?=\\s*[^=;\\n]*\\.' + row.field + '\\b',
        'g'
      )
      for (const bound of bare.matchAll(binding)) {
        const local = bound[1]
        // The binding's own span, not the file: a local called `hook` is bound from a different
        // seam three functions down, and reading the file reported that correct line three times.
        const span = enclosingSpanRange(bare, bound.index)
        const lineOf = (offset) => bare.slice(0, span.start + offset).split('\n').length
        for (const use of span.text.matchAll(new RegExp('\\b' + local + '\\s*[!?]*\\s*\\(', 'g'))) {
          problems.push(
            `${path}:${lineOf(use.index)}: applies \`${local}\`, which is bound to the seam ` +
              `field \`${row.iface}.${row.field}\`. Running a seam outside \`callHostSeam\` is ` +
              'running it with no deadline, no composed signal and no memo.'
          )
        }
        for (const cast of span.text.matchAll(new RegExp('\\b' + local + '\\s+as\\b', 'g'))) {
          problems.push(
            `${path}:${lineOf(cast.index)}: casts \`${local}\`, which is bound to the seam field ` +
              `\`${row.iface}.${row.field}\`. The seam type is a union whose arms are not all ` +
              'callable, so a cast is the one way to call it anyway, which is why the cast itself ' +
              'is the finding.'
          )
        }
      }
    }
  }
  for (const [field, count] of throughTheDoor) {
    if (count === 0) {
      problems.push(
        `${CONFIG_MODULE}: the seam field \`${field}\` is never read anywhere that reaches ` +
          '`callHostSeam(`. Either nothing runs it, which is the R4 shape this rebuild is named ' +
          'after, or whatever runs it is not going through the door.'
      )
    }
  }
  return problems
}

/** Rule 3: the abort-controller census, both directions. */
export function checkAbortControllersAreDeclared(sources, read, table = ABORT_CONTROLLERS) {
  const problems = []
  const seen = new Set()
  for (const path of sources) {
    const bare = stripComments(read(path))
    if (!/new AbortController\s*\(/.test(bare)) continue
    seen.add(path)
    const row = Object.hasOwn(table, path) ? table[path] : undefined
    if (row === undefined) {
      problems.push(
        `${path}: mints an \`AbortController\` with no row in ABORT_CONTROLLERS. Most of the ` +
          'eighteen in this package are correct and the point of the census is that the next one ' +
          'is a sentence somebody had to write, not a silent nineteenth.'
      )
      continue
    }
    const reason = typeof row.ticket === 'string' ? row.ticket : row.why
    if (typeof reason !== 'string' || reason.trim().length < 40) {
      problems.push(
        `ABORT_CONTROLLERS['${path}'] has no readable reason. "I could not think of one" and ` +
          '"there is a good one" must not look the same.'
      )
    }
  }
  for (const path of Object.keys(table)) {
    if (!seen.has(path)) {
      problems.push(
        `ABORT_CONTROLLERS names ${path}, which mints no \`AbortController\`. Either the site is ` +
          'gone, in which case delete the row, or the file is, in which case the row is describing ' +
          'a package that no longer exists.'
      )
    }
  }
  return problems
}

/** Rule 4: the scope-mint census, both directions. */
export function checkScopeMintsAreDeclared(sources, read, table = SCOPE_PRODUCERS) {
  const problems = []
  const mints = /\b(hostSeamScopeFor|jobHostSeamScope)\s*\(/
  const seen = new Set()
  for (const path of sources) {
    if (path === SEAM_MODULE) continue
    const bare = stripComments(read(path))
    if (!mints.test(bare)) continue
    seen.add(path)
    const row = Object.hasOwn(table, path) ? table[path] : undefined
    if (row === undefined) {
      problems.push(
        `${path}: mints a host-seam scope with no row in SCOPE_PRODUCERS. A scope is a request's ` +
          'identity here: the memo is keyed on it, so a second scope inside one request is a ' +
          'second answer to one host question, which is what W4 exists to make unreachable.'
      )
      continue
    }
    if (typeof row.why !== 'string' || row.why.trim().length < 40) {
      problems.push(`SCOPE_PRODUCERS['${path}'] has no readable \`why\`.`)
    }
  }
  for (const path of Object.keys(table)) {
    if (!seen.has(path)) {
      problems.push(
        `SCOPE_PRODUCERS names ${path}, which mints no scope. A producer that stopped producing ` +
          'means some other file is building one now, and that file needs the row.'
      )
    }
  }
  return problems
}

/** Every rule. */
export function auditHostSeam(configSource, sources, read) {
  return [
    ...checkOneInvocationSite(sources, read),
    ...checkReadersGoThroughTheDoor(configSource, sources, read),
    ...checkAbortControllersAreDeclared(sources, read),
    ...checkScopeMintsAreDeclared(sources, read),
  ]
}

function run() {
  const configPath = join(repoRoot, CONFIG_MODULE)
  if (!existsSync(configPath)) {
    console.error(`check-ai-host-seam: ${CONFIG_MODULE} is missing, so this scan has no subject.`)
    process.exit(1)
  }
  const sources = aiSources()
  const read = (path) => readFileSync(join(repoRoot, path), 'utf8')
  const configSource = readFileSync(configPath, 'utf8')
  const fields = seamFields(configSource)
  const problems = auditHostSeam(configSource, sources, read)
  console.log(
    `check-ai-host-seam: ${sources.length} AI source file(s), ${fields.length} seam-typed config ` +
      `field(s), ${Object.keys(ABORT_CONTROLLERS).length} declared abort controller(s), ` +
      `${Object.keys(SCOPE_PRODUCERS).length} declared scope producer(s).`
  )
  if (problems.length > 0) {
    console.error(
      `check-ai-host-seam: ${problems.length} W4 violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    'check-ai-host-seam: OK (one invocation site, every seam read reaching the door, and both ' +
      'censuses agreeing with the tree in both directions).'
  )
}

function selfTest() {
  let pass = 0
  let fail = 0
  const check = (name, ok) => {
    if (ok) pass += 1
    else {
      fail += 1
      console.error(`  FAIL ${name}`)
    }
  }
  const fileSet = (map) => ({
    sources: Object.keys(map),
    read: (path) => map[path] ?? '',
  })

  // --- the derivation --------------------------------------------------------------------------
  const config =
    'export type HostSeam<A extends readonly unknown[], R> =\n' +
    '  | HostSeamRunner<A, R>\n' +
    '  | HostSeamFunction<A, R>\n' +
    'export type ResidencySeam = HostSeam<[Tenant], Posture>\n' +
    'export interface AiConfig {\n' +
    '  residency?: ResidencySeam\n' +
    '  maxTokens?: number\n' +
    '}\n'
  check(
    'derivation: a field three aliases away from HostSeam is a seam field',
    seamFields(config).some((row) => row.field === 'residency')
  )
  check(
    'derivation: a numeric field is not',
    !seamFields(config).some((row) => row.field === 'maxTokens')
  )
  check(
    'derivation: a generic alias head is read, which a `(\\w+)\\s*=` pattern cannot',
    seamFields('export type HostSeam<A, R> = (a: A) => R\nexport interface C {\n  h?: HostSeam<[], 1>\n}\n').length === 1
  )

  // --- rule 1 ----------------------------------------------------------------------------------
  const seamOk =
    'function invokeSeam(seam, args) {\n  return typeof seam === "function" ? seam(...args) : seam.run(...args)\n}\n' +
    'async function runSeamOnce(call) {\n  return await raceDeadline(async () => invokeSeam(call.seam, []), s, n)\n}\n'
  check(
    'rule 1: one declaration and one call is clean',
    checkOneInvocationSite(...Object.values(fileSet({ [SEAM_MODULE]: seamOk }))).length === 0
  )
  check(
    'rule 1: a second declaration elsewhere is red',
    checkOneInvocationSite(
      ...Object.values(
        fileSet({
          [SEAM_MODULE]: seamOk,
          'packages/ai/src/egress/residency_gate.ts': 'function invokeSeam(s, a) {\n  return s(...a)\n}\n',
        })
      )
    ).some((problem) => problem.includes('declares `invokeSeam`'))
  )
  check(
    'rule 1: exporting it is red',
    checkOneInvocationSite(
      ...Object.values(fileSet({ [SEAM_MODULE]: 'export ' + seamOk + 'invokeSeam(a, b)\n' }))
    ).some((problem) => problem.includes('exports'))
  )
  check(
    'rule 1: calling it from another module is red',
    checkOneInvocationSite(
      ...Object.values(
        fileSet({
          [SEAM_MODULE]: seamOk,
          'packages/ai/src/egress/residency_gate.ts': 'const r = invokeSeam(hook, [tenant])\n',
        })
      )
    ).some((problem) => problem.includes('calls `invokeSeam`'))
  )
  check(
    'rule 1: two calls inside the seam module is red, because the second is a second posture',
    checkOneInvocationSite(
      ...Object.values(fileSet({ [SEAM_MODULE]: seamOk + 'const x = invokeSeam(s, [])\n' }))
    ).some((problem) => problem.includes('exactly'))
  )
  check(
    'rule 1: no declaration at all is red',
    checkOneInvocationSite(...Object.values(fileSet({ [SEAM_MODULE]: '' }))).some((problem) =>
      problem.includes('declared 0 time(s)')
    )
  )

  // --- rule 2 ----------------------------------------------------------------------------------
  const goodReader =
    'export async function resolve(scope, tenant, ai) {\n' +
    '  const resolver = ai?.residency\n' +
    '  if (resolver === undefined) return undefined\n' +
    '  return await callHostSeam({ scope, name: "residency", seam: resolver, args: [tenant] })\n' +
    '}\n'
  check(
    'rule 2: a read inside a span that reaches the door is clean',
    checkReadersGoThroughTheDoor(
      config,
      ...Object.values(fileSet({ 'packages/ai/src/egress/residency_gate.ts': goodReader }))
    ).length === 0
  )
  check(
    'rule 2: a bare application of the seam is red twice, as an application and as no door',
    (() => {
      const problems = checkReadersGoThroughTheDoor(
        config,
        ...Object.values(
          fileSet({
            'packages/ai/src/egress/residency_gate.ts':
              'export async function resolve(tenant, ai) {\n  return await ai?.residency(tenant)\n}\n',
          })
        )
      )
      return (
        problems.some((problem) => problem.includes('applies the seam field')) &&
        problems.some((problem) => problem.includes('never read anywhere'))
      )
    })()
  )
  check(
    'rule 2: running it by hand through `.run(` is red too',
    checkReadersGoThroughTheDoor(
      config,
      ...Object.values(
        fileSet({
          'packages/ai/src/egress/residency_gate.ts': goodReader + 'const x = ai.residency.run(t)\n',
        })
      )
    ).some((problem) => problem.includes('applies the seam field'))
  )
  check(
    'rule 2: a PRESENCE test is not an application, which the first draft of this rule got wrong',
    checkReadersGoThroughTheDoor(
      config,
      ...Object.values(
        fileSet({
          'packages/ai/src/egress/residency_gate.ts': goodReader,
          'packages/ai/src/boot/mount_gate.ts':
            'export function mounted(ai) {\n  if (ai?.residency === undefined) return false\n  return true\n}\n',
        })
      )
    ).length === 0
  )
  check(
    'rule 2: a read handed to a helper declared in the same file is clean, no allowlist',
    checkReadersGoThroughTheDoor(
      config,
      ...Object.values(
        fileSet({
          'packages/ai/src/access/access_gate.ts':
            'function askAuthorizer(ctx, ai, name, seam) {\n' +
            '  return callHostSeam({ scope: hostSeamScopeFor(ctx), name, seam, args: [ctx] })\n' +
            '}\n' +
            'export async function authorize(ctx, ai) {\n' +
            '  const hook = ai?.residency\n' +
            '  if (!hook) return\n' +
            '  return await askAuthorizer(ctx, ai, "residency", hook)\n' +
            '}\n',
        })
      )
    ).length === 0
  )
  check(
    'rule 2: a seam field nothing runs is red',
    checkReadersGoThroughTheDoor(config, ...Object.values(fileSet({}))).some((problem) =>
      problem.includes('never read anywhere')
    )
  )
  check(
    'rule 2: a field name inside an error message is not a call, which mount_gate measured',
    checkReadersGoThroughTheDoor(
      config,
      ...Object.values(
        fileSet({
          'packages/ai/src/egress/residency_gate.ts': goodReader,
          'packages/ai/src/boot/mount_gate.ts':
            'throw new Error("Set config.ai.residency (false/throw => 403) or acknowledge it")\n',
        })
      )
    ).length === 0
  )
  check(
    'rule 2: a declared colliding receiver is not the seam',
    checkReadersGoThroughTheDoor(
      config,
      ...Object.values(
        fileSet({
          'packages/ai/src/egress/residency_gate.ts': goodReader,
          'packages/ai/src/access/gate_chain.ts': 'if (stages.residency) await stages.residency(selected)\n',
        })
      )
    ).length === 0
  )
  check(
    'rule 2: an UNdeclared receiver with the same field name is still red',
    checkReadersGoThroughTheDoor(
      config,
      ...Object.values(
        fileSet({
          'packages/ai/src/egress/residency_gate.ts': goodReader,
          'packages/ai/src/chat/x.ts': 'await somethingElse.residency(tenant)\n',
        })
      )
    ).some((problem) => problem.includes('applies the seam field'))
  )
  check(
    'strings: the blinder keeps the shape and loses the contents',
    stripStrings('const a = "x.residency("\n').includes('"') &&
      !stripStrings('const a = "x.residency("\n').includes('residency')  )
  check(
    'rule 2: a config with no seam field at all is red rather than green over nothing',
    checkReadersGoThroughTheDoor(
      'export interface AiConfig {\n  maxTokens?: number\n}\n',
      ...Object.values(fileSet({}))
    ).some((problem) => problem.includes('no subject'))
  )
  check(
    'rule 2: a comment mentioning the field is not a read',
    checkReadersGoThroughTheDoor(
      config,
      ...Object.values(
        fileSet({
          'packages/ai/src/egress/residency_gate.ts': goodReader,
          'packages/ai/src/chat/ai_chat_controller.ts': '// ai.residency is fail-closed for the whole request\n',
        })
      )
    ).length === 0
  )

  // --- rule 3 ----------------------------------------------------------------------------------
  const longWhy = 'A reason long enough to be a reason rather than a shrug, which is the floor.'
  check(
    'rule 3: a declared controller is clean',
    checkAbortControllersAreDeclared(
      ...Object.values(fileSet({ 'a.ts': 'const c = new AbortController()\n' })),
      { 'a.ts': { why: longWhy } }
    ).length === 0
  )
  check(
    'rule 3: an undeclared one is red',
    checkAbortControllersAreDeclared(
      ...Object.values(fileSet({ 'a.ts': 'const c = new AbortController()\n' })),
      {}
    ).some((problem) => problem.includes('no row in ABORT_CONTROLLERS'))
  )
  check(
    'rule 3: a row for a file that mints none is red',
    checkAbortControllersAreDeclared(...Object.values(fileSet({ 'a.ts': 'const c = 1\n' })), {
      'a.ts': { why: longWhy },
    }).some((problem) => problem.includes('mints no'))
  )
  check(
    'rule 3: a short reason is red',
    checkAbortControllersAreDeclared(
      ...Object.values(fileSet({ 'a.ts': 'const c = new AbortController()\n' })),
      { 'a.ts': { why: 'because' } }
    ).some((problem) => problem.includes('no readable reason'))
  )
  check(
    'rule 3: a ticket counts as a reason, which is how the one accepted violation is recorded',
    checkAbortControllersAreDeclared(
      ...Object.values(fileSet({ 'a.ts': 'const c = new AbortController()\n' })),
      { 'a.ts': { ticket: longWhy } }
    ).length === 0
  )
  check(
    'rule 3: a controller named only in a comment is not a site',
    checkAbortControllersAreDeclared(
      ...Object.values(fileSet({ 'a.ts': '// do NOT new AbortController() here\n' })),
      {}
    ).length === 0
  )

  // --- rule 4 ----------------------------------------------------------------------------------
  check(
    'rule 4: a declared producer is clean',
    checkScopeMintsAreDeclared(
      ...Object.values(fileSet({ 'a.ts': 'const s = hostSeamScopeFor(ctx)\n' })),
      { 'a.ts': { why: longWhy } }
    ).length === 0
  )
  check(
    'rule 4: an undeclared producer is red',
    checkScopeMintsAreDeclared(
      ...Object.values(fileSet({ 'a.ts': 'const s = jobHostSeamScope(signal)\n' })),
      {}
    ).some((problem) => problem.includes('no row in SCOPE_PRODUCERS'))
  )
  check(
    'rule 4: a row for a file that mints none is red',
    checkScopeMintsAreDeclared(...Object.values(fileSet({ 'a.ts': 'const s = 1\n' })), {
      'a.ts': { why: longWhy },
    }).some((problem) => problem.includes('mints no scope'))
  )
  check(
    'rule 4: the seam module itself is not a producer row',
    checkScopeMintsAreDeclared(
      ...Object.values(fileSet({ [SEAM_MODULE]: 'export function hostSeamScopeFor(ctx) {}\n' })),
      {}
    ).length === 0
  )

  // --- the span reader -------------------------------------------------------------------------
  check(
    'span: the innermost enclosing block is what is read, not a line window',
    enclosingSpan('function a() {\n  const x = 1\n}\nfunction b() {\n  const y = 2\n}\n', 20).includes(
      'const x'
    )
  )
  check(
    'span: a sibling block is not in the span',
    !enclosingSpan('function a() {\n  const x = 1\n}\nfunction b() {\n  const y = 2\n}\n', 20).includes(
      'const y'
    )
  )

  console.log(`check-ai-host-seam self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
