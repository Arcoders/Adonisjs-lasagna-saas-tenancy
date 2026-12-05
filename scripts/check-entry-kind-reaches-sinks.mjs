#!/usr/bin/env node
/**
 * BGD-01's guard: the scope entry kind reaches all three sinks an operator reads.
 *
 * ## WHAT THE COMPILER ALREADY HOLDS, AND WHAT IT CANNOT
 *
 * `ScopeEntryOptions.entry` is a REQUIRED field typed `ScopeEntryKind` over the closed
 * `SCOPE_ENTRY_KINDS`, so a scope cannot be opened without saying what opened it and a fifth kind
 * added to the array is a compile error wherever a `Record` maps a disposition. That is the
 * invariant's own mechanism and this gate does not duplicate it.
 *
 * What the compiler cannot see is a sink that stops READING the field. The kind being required at
 * the entry function says nothing about whether it still appears in the refusal event, in the span
 * or in the log bindings, and all three are plain object literals: deleting a key from one is a
 * clean compile and a silent loss. **This is not hypothetical. The span was the one of the three
 * that had never carried it**, measured on 2026-12-05, with `options.entry` two statements below the
 * call: a trace said which tenant was active and not which of the four doors opened it, which is
 * exactly the "four callers looking identical to everything downstream" the invariant replaces.
 *
 * ## THE RULES, ONE PER SINK PLUS THE VOCABULARY
 *
 *   1. The vocabulary is a closed `as const` array of exactly the four kinds, and `ScopeEntryKind`
 *      is derived from it rather than written out. A hand-written union is the drift this bundle
 *      punishes, and it would also silently admit a fifth kind no `Record` covers.
 *   2. The SPAN: the `tenancy.run` span's attribute literal names `options.entry`. Read as the
 *      argument to that specific `withSpan` call, so moving the attribute to another span does not
 *      pass.
 *   3. The REFUSAL EVENT: the `guard.background_refused` emission's `metadata` carries `entry`.
 *   4. The LOG CONTEXT: the bindings literal carries the scope's entry under some key.
 *   5. Anti-inert, per sink: each rule found its construct at all. A renamed span channel, a
 *      renamed event id or a moved log-bindings literal reports a violation rather than passing
 *      over nothing, which is the half that would otherwise go quiet through an ordinary refactor.
 *
 * WHAT IT CANNOT DO. It reads three named constructs, so a FOURTH sink that an operator reads and
 * that forgets the kind is invisible here, and no scan can enumerate the sinks somebody has not
 * written yet. It also cannot tell whether a subscriber of the event or the span actually surfaces
 * the attribute; what it holds is that sol publishes it.
 *
 * Run:        node scripts/check-entry-kind-reaches-sinks.mjs
 * Self-test:  node scripts/check-entry-kind-reaches-sinks.mjs --self-test
 */
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'

if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const F = {
  vocabulary: 'packages/sol/src/types/scope.ts',
  span: 'packages/sol/src/tenancy.ts',
  refusal: 'packages/sol/src/scope/active_tenant_scope.ts',
  log: 'packages/sol/src/observability/tenant_log_context.ts',
}

export const KINDS = ['request', 'job', 'command', 'tick']

/** Comments blanked, strings kept: every subject here is an identifier or a string literal. */
export function stripComments(text) {
  let out = ''
  let i = 0
  while (i < text.length) {
    if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2)
      const stop = end === -1 ? text.length : end + 2
      out += text.slice(i, stop).replace(/[^\n]/g, ' ')
      i = stop
      continue
    }
    if (text.startsWith('//', i)) {
      let end = text.indexOf('\n', i)
      if (end === -1) end = text.length
      out += ' '.repeat(end - i)
      i = end
      continue
    }
    out += text[i]
    i += 1
  }
  return out
}

/** The balanced-paren span of a call whose opening text is `needle`, or null. */
export function callArguments(text, needle) {
  const at = text.indexOf(needle)
  if (at === -1) return null
  const open = at + needle.length - 1
  let depth = 0
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1
    else if (text[i] === ')') {
      depth -= 1
      if (depth === 0) return text.slice(open + 1, i)
    }
  }
  return null
}

export function validate({ vocabulary, span, refusal, log }) {
  const v = []
  const cleanVocab = stripComments(vocabulary)
  const cleanSpan = stripComments(span)
  const cleanRefusal = stripComments(refusal)
  const cleanLog = stripComments(log)

  // Rule 1: the vocabulary is closed and the type is derived from it.
  const array = /export const SCOPE_ENTRY_KINDS = \[([^\]]*)\] as const/.exec(cleanVocab)
  if (!array) {
    v.push(
      'SCOPE_ENTRY_KINDS is not an `as const` array literal, so the entry vocabulary is not closed and rule 1 examined nothing'
    )
  } else {
    const members = [...array[1].matchAll(/'([a-z-]+)'/g)].map((m) => m[1])
    const missing = KINDS.filter((k) => !members.includes(k))
    const extra = members.filter((m) => !KINDS.includes(m))
    if (missing.length > 0) {
      v.push(`SCOPE_ENTRY_KINDS is missing ${missing.join(', ')}, which BGD-01's statement names`)
    }
    if (extra.length > 0) {
      v.push(
        `SCOPE_ENTRY_KINDS carries ${extra.join(', ')} beyond the four BGD-01 names: a kind added here needs a row wherever a transport maps a disposition, and this gate is where that is noticed`
      )
    }
  }
  if (!/export type ScopeEntryKind = \(typeof SCOPE_ENTRY_KINDS\)\[number\]/.test(cleanVocab)) {
    v.push(
      'ScopeEntryKind is not derived from SCOPE_ENTRY_KINDS, so the type and the array can drift apart and a hand-written union would admit a kind no Record covers'
    )
  }

  // Rule 2: the span.
  const spanArgs = callArguments(cleanSpan, 'tracer.withSpan(')
  if (spanArgs === null || !spanArgs.includes("'tenancy.run'")) {
    v.push(
      'the `tenancy.run` span could not be found in tenancy.ts, so rule 2 examined nothing: the channel was probably renamed'
    )
  } else if (!/entry/.test(spanArgs.split('async')[0] ?? '')) {
    v.push(
      "the `tenancy.run` span's attributes do not name the entry kind, so a trace says which tenant was active and not which of the four doors opened it. THIS IS THE STATE THE INVARIANT FOUND on 2026-12-05"
    )
  }

  // Rule 3: the refusal event.
  const eventArgs = callArguments(cleanRefusal, 'emitIsthmusEvent(')
  if (eventArgs === null || !eventArgs.includes("'guard.background_refused'")) {
    v.push(
      'the `guard.background_refused` emission could not be found, so rule 3 examined nothing: the event id was probably renamed'
    )
  } else {
    const metadata = /metadata:\s*\{([\s\S]*?)\n {6}\}/.exec(eventArgs)
    const body = metadata ? metadata[1] : eventArgs
    if (!/\bentry\b/.test(body)) {
      v.push(
        "LIF-04's refusal event does not carry the entry kind, so an operator reading a refusal cannot tell which of the four it was, which is BGD-01's statement in the place it matters most"
      )
    }
  }

  // Rule 4: the log context.
  const bindings = /const bindings = \{([\s\S]*?)\}/.exec(cleanLog)
  if (!bindings) {
    v.push(
      'the log bindings literal could not be found in tenant_log_context.ts, so rule 4 examined nothing: it was probably moved or renamed'
    )
  } else if (!/entry/i.test(bindings[1])) {
    v.push(
      'the tenant log bindings do not carry the entry kind, so every log line of a job and of a request read the same'
    )
  }

  return { violations: v, kinds: array ? array[1].split(',').length : 0 }
}

function readAll() {
  const out = {}
  for (const [key, rel] of Object.entries(F)) {
    out[key] = readFileSync(join(ROOT, rel)).toString('utf8')
  }
  return out
}

function selfTest() {
  const base = readAll()
  let cases = 0
  let bad = 0
  const say = (name, ok, detail = '') => {
    cases += 1
    if (!ok) bad += 1
    console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}${detail ? '  ' + detail : ''}`)
  }
  const run = (patch) => validate({ ...base, ...patch })

  say('the real tree is clean', run({}).violations.length === 0, JSON.stringify(run({}).violations))

  // Rule 1.
  say(
    'a hand-written ScopeEntryKind union is red',
    run({
      vocabulary: base.vocabulary.replace(
        'export type ScopeEntryKind = (typeof SCOPE_ENTRY_KINDS)[number]',
        () => "export type ScopeEntryKind = 'request' | 'job' | 'command' | 'tick'"
      ),
    }).violations.some((x) => x.includes('not derived from SCOPE_ENTRY_KINDS'))
  )
  say(
    'a dropped kind is red',
    run({
      vocabulary: base.vocabulary.replace(
        "['request', 'job', 'command', 'tick'] as const",
        () => "['request', 'job', 'command'] as const"
      ),
    }).violations.some((x) => x.includes('missing tick'))
  )
  say(
    'a FIFTH kind is red, because it needs a row wherever a Record maps a disposition',
    run({
      vocabulary: base.vocabulary.replace(
        "['request', 'job', 'command', 'tick'] as const",
        () => "['request', 'job', 'command', 'tick', 'webhook'] as const"
      ),
    }).violations.some((x) => x.includes('beyond the four'))
  )
  say(
    'a vocabulary that is not an as const array is red rather than vacuously clean',
    run({
      vocabulary: base.vocabulary.replace(
        'export const SCOPE_ENTRY_KINDS = ',
        () => 'export const SCOPE_ENTRY_KINDS: string[] = '
      ),
    }).violations.some((x) => x.includes('rule 1 examined nothing'))
  )

  // Rule 2, which is the sink that was actually missing.
  say(
    'THE STATE THE INVARIANT FOUND: the span without the entry kind is red',
    run({
      span: base.span.replace(
        "{ 'tenant.id': tenant.id, 'tenant.entry': options.entry }",
        () => "{ 'tenant.id': tenant.id }"
      ),
    }).violations.some((x) => x.includes('do not name the entry kind'))
  )
  say(
    'a renamed span channel is red rather than vacuously clean',
    run({ span: base.span.replace("'tenancy.run'", () => "'tenancy.activate'") }).violations.some(
      (x) => x.includes('rule 2 examined nothing')
    )
  )

  // Rule 3.
  say(
    'the refusal event without the entry kind is red',
    run({
      refusal: base.refusal.replace(/\n {8}entry,/, () => '\n        '),
    }).violations.some((x) => x.includes('refusal event does not carry'))
  )
  say(
    'a renamed event id is red rather than vacuously clean',
    run({
      refusal: base.refusal.replace(
        "'guard.background_refused'",
        () => "'guard.background_declined'"
      ),
    }).violations.some((x) => x.includes('rule 3 examined nothing'))
  )

  // Rule 4.
  say(
    'the log bindings without the entry kind is red',
    run({
      log: base.log.replace(/\n {6}tenantEntry: scope\.entry,/, () => ''),
    }).violations.some((x) => x.includes('log bindings do not carry'))
  )
  say(
    'a moved log-bindings literal is red rather than vacuously clean',
    run({ log: base.log.replace('const bindings = {', () => 'const toLog = {') }).violations.some(
      (x) => x.includes('rule 4 examined nothing')
    )
  )

  // The comment stripper, which is what stops a docblock satisfying a rule.
  say(
    'the entry kind named only in a COMMENT does not satisfy the span rule',
    run({
      span: base.span.replace(
        "{ 'tenant.id': tenant.id, 'tenant.entry': options.entry }",
        () => "{ 'tenant.id': tenant.id /* options.entry goes here one day */ }"
      ),
    }).violations.some((x) => x.includes('do not name the entry kind'))
  )

  console.log(`check-entry-kind-reaches-sinks --self-test: ${cases} case(s), ${bad} failure(s)`)
  return bad === 0 ? 0 : 1
}

function main() {
  if (process.argv.includes('--self-test')) return selfTest()
  const out = validate(readAll())
  console.log(
    `check-entry-kind-reaches-sinks: ${out.kinds} entry kind(s), three sinks held (span, refusal event, log context)`
  )
  for (const line of out.violations) console.error(`VIOLACION  ${line}`)
  if (out.violations.length === 0) {
    console.log(
      'check-entry-kind-reaches-sinks: the kind is closed, derived, and reaches all three sinks'
    )
  }
  return out.violations.length === 0 ? 0 : 1
}

if (import.meta.main) process.exit(main())
