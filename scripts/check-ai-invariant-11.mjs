#!/usr/bin/env node
// check-ai-invariant-11: the I11 structural guard for the AI satellite.
//
// I11 (packages/ai/ARCHITECTURE.md): "Telemetry is content-free. A span attribute, a
// metric name and a metric label are drawn from closed vocabularies declared in this
// package; no prompt, completion, retrieved document or tool argument reaches any of
// them."
//
// This wave is precisely the one that makes violating that easy. Before it there was a
// single span with three attributes; now there is a phase taxonomy with an attribute bag
// at every phase, and each of those bags sits a few characters away from the variable
// holding the user's prompt. Attaching one would look like an improvement in a diff, it
// would pass every test, and it would quietly ship prompt text into whatever tracing
// backend the operator runs, which is usually a third party with a different retention
// policy from the one the tenant agreed to.
//
// Four rules, each closing a different way in:
//
//   1. Span names come from AI_SPAN. A literal name is how a taxonomy grows a second,
//      undocumented member that no dashboard knows about.
//   2. Span attribute KEYS come from a closed vocabulary. Adding one means editing this
//      file, which is the point: the friction is the control.
//   3. Span attribute VALUES may not mention the content vocabulary. A key called
//      `model` holding `body.messages[0].content` passes rule 2 and fails here.
//   4. Prometheus labels are minted in exactly one module, and no metric name is built
//      by interpolation. A label built from request input is a cardinality bomb; a
//      metric name built from it is the same bomb with a longer fuse.
//
// Pure auditor exported for a focused unit test; the runner scans the real files via
// git ls-files.

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

const CONSTANTS = 'packages/ai/src/config/constants.ts'
const COUNTERS = 'packages/ai/src/guards/ai_metric_counters.ts'
const SPINE = 'packages/ai/src/gateway/stream_extension.ts'
const CHAT = 'packages/ai/src/gateway/ai_chat_controller.ts'

/** Files that must exist for this guard to mean anything. A move must be loud, not silent. */
const PINNED = [CONSTANTS, COUNTERS, SPINE, CHAT]

/**
 * The closed span-attribute vocabulary. Every entry is an id, a count, an outcome or a
 * boolean posture: things whose cardinality is bounded and whose disclosure is nothing.
 * Adding a key here is a deliberate act, and the question to ask of a candidate is not
 * "is it useful" but "what does it read like in an exported trace a tenant never saw".
 */
const ALLOWED_SPAN_ATTRS = new Set([
  'tenant.id',
  'op',
  'phase',
  'provider',
  'model',
  'outcome',
  'reason',
  'requested',
  'matches',
  'fragments',
  'tokens',
  'rounds',
  'tools',
  'redactions',
  // How many DISTINCT built-in detectors matched during a stream, never which
  // spans they matched. A count of five possible values, whose disclosure is
  // that output inspection did something.
  'dlp_matches',
  'guard',
  'detector',
  'circuit',
  'latency_ms',
  'cost_micros',
  'error.code',
])

/**
 * The content vocabulary. A bare occurrence of one of these words in a span attribute
 * value is a violation. Word boundaries do the exempting for free: `promptChars`,
 * `fragment_count` and `messageCount` are all derived COUNTS, and none of them matches,
 * because the character after the word is still a word character.
 */
const CONTENT_WORDS =
  /\b(prompt|prompts|message|messages|content|contents|text|answer|completion|fragment|delta|query|body|input|output|payload|document|documents|args)\b/

/**
 * Span seams. `#auditSpan` is a wrapper over `#span`, so its own call site is checked.
 * `addEvent` / `addEventOnActive` are included because they take an attribute bag too:
 * a span event is telemetry with exactly the same disclosure surface as a span
 * attribute, and leaving them out would mean the guard watched one door of two.
 */
const SPAN_CALL = /(?:\bwithSpan|#span|\baddEventOnActive|\baddEvent)\s*\(/g

/**
 * A hardcoded span name. Checked at the CALL SITE rather than file-wide, because
 * `'ai.purge'` is also a perfectly good kernel audit-action name and a file-wide scan
 * reported that as a span. Backtick included: a template literal is still a name the
 * taxonomy never declared, and it can additionally interpolate.
 */
const SPAN_LITERAL = /^['"`]/

/** Metric emit seams whose arguments must carry no interpolation. */
const METRIC_CALL = /(?:\bemitMetric\??\.?|\bcountAiMetric|#metric)\s*\(/g

function isComment(line) {
  const t = line.trim()
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')
}

/** Blank comment lines so prose about prompts is not read as code handling them. */
function stripComments(source) {
  return source
    .split('\n')
    .map((line) => (isComment(line) ? '' : line))
    .join('\n')
}

/** 1-based line number of a character offset. */
function lineAt(code, index) {
  return code.slice(0, index).split('\n').length
}

/**
 * Split a call's arguments, starting at the index of its opening paren. Tracks nesting
 * and quoting so a comma inside an object, an array or a string does not split. Returns
 * null when the source is unbalanced (a parse we do not trust, so we say nothing).
 */
function callArgs(code, openIndex) {
  const args = []
  let depth = 0
  let current = ''
  let quote = null
  for (let i = openIndex; i < code.length; i += 1) {
    const ch = code[i]
    if (quote) {
      current += ch
      if (ch === '\\') {
        current += code[i + 1] ?? ''
        i += 1
      } else if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch
      current += ch
      continue
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      depth += 1
      if (depth === 1 && ch === '(') continue
      current += ch
      continue
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      depth -= 1
      if (depth === 0 && ch === ')') {
        args.push(current.trim())
        return args
      }
      current += ch
      continue
    }
    if (ch === ',' && depth === 1) {
      args.push(current.trim())
      current = ''
      continue
    }
    current += ch
  }
  return null
}

/**
 * Top-level entries of an object literal, as `{ key, value }` pairs. A computed key
 * yields the key `[computed]`, which is never in the allow-list, so it fails by
 * construction: an attribute key chosen at runtime cannot be reviewed.
 */
function objectEntries(text) {
  const entries = []
  let depth = 0
  let current = ''
  let quote = null
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quote) {
      current += ch
      if (ch === '\\') {
        current += text[i + 1] ?? ''
        i += 1
      } else if (ch === quote) quote = null
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch
      current += ch
      continue
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      depth += 1
      if (depth === 1 && ch === '{') continue
      current += ch
      continue
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      depth -= 1
      if (depth === 0 && ch === '}') break
      current += ch
      continue
    }
    if (ch === ',' && depth === 1) {
      if (current.trim()) entries.push(splitEntry(current))
      current = ''
      continue
    }
    current += ch
  }
  if (current.trim()) entries.push(splitEntry(current))
  return entries
}

function splitEntry(raw) {
  const text = raw.trim()
  if (text.startsWith('[')) return { key: '[computed]', value: text }
  if (text.startsWith('...')) return { key: '[spread]', value: text }
  const at = indexOfTopLevelColon(text)
  if (at === -1) return { key: unquote(text), value: text }
  return { key: unquote(text.slice(0, at).trim()), value: text.slice(at + 1).trim() }
}

function indexOfTopLevelColon(text) {
  let depth = 0
  let quote = null
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quote) {
      if (ch === '\\') i += 1
      else if (ch === quote) quote = null
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') quote = ch
    else if (ch === '(' || ch === '[' || ch === '{') depth += 1
    else if (ch === ')' || ch === ']' || ch === '}') depth -= 1
    else if (ch === ':' && depth === 0) return i
  }
  return -1
}

function unquote(text) {
  return text.replace(/^['"`]|['"`]$/g, '')
}

/** Balanced object literal starting at `open` (the index of its `{`), or ''. */
function objectLiteralAt(code, open) {
  let depth = 0
  let quote = null
  for (let i = open; i < code.length; i += 1) {
    const ch = code[i]
    if (quote) {
      if (ch === '\\') i += 1
      else if (ch === quote) quote = null
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') quote = ch
    else if (ch === '{' || ch === '(' || ch === '[') depth += 1
    else if (ch === '}' || ch === ')' || ch === ']') {
      depth -= 1
      if (depth === 0) return code.slice(open, i + 1)
    }
  }
  return ''
}

/**
 * The attribute entries a span call passes, whether it hands over a literal or builds a
 * bag first. The built form is what the spine does (it adds provider/model only when it
 * has them), so refusing it would have forced a rewrite for the guard's convenience.
 *
 * Returns null when the bag cannot be read at all, and the caller treats that as a
 * violation rather than a pass. The first version of this guard skipped an unreadable
 * bag, and the initializer regex was line-bounded, so writing the SAME object across
 * two lines silently turned all three span rules off. An unreadable bag has to be loud:
 * a telemetry guard that quietly declines to look is worse than no guard, because the
 * green check is read as a review.
 */
function attrEntries(code, arg) {
  if (arg.startsWith('{')) return objectEntries(arg)
  if (!/^[A-Za-z_$][\w$]*$/.test(arg)) return null

  const entries = []
  let found = false
  // The declaration, matched only up to the `=` so a multi-line literal is picked up
  // whole by the balanced reader rather than clipped at the newline.
  const declaration = new RegExp(
    `\\b(?:const|let|var)\\s+${escapeForRegex(arg)}\\b[^=]*=\\s*\\{`
  ).exec(code)
  if (declaration) {
    const literal = objectLiteralAt(code, declaration.index + declaration[0].length - 1)
    if (literal) {
      entries.push(...objectEntries(literal))
      found = true
    }
  }
  const assign = new RegExp(`\\b${escapeForRegex(arg)}\\.([\\w.]+)\\s*=\\s*([^\\n]+)`, 'g')
  for (const match of code.matchAll(assign)) {
    entries.push({ key: match[1], value: match[2] })
    found = true
  }
  const computed = new RegExp(`\\b${escapeForRegex(arg)}\\[`, 'g')
  for (const _ of code.matchAll(computed)) {
    entries.push({ key: '[computed]', value: arg })
    found = true
  }
  return found ? entries : null
}

/** `$` is legal in an identifier and an anchor in a regex, so identifiers get escaped. */
function escapeForRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Whether this call FORWARDS a span somebody else opened rather than opening one.
 *
 * Two of these exist and both are legitimate: the route's adapter
 * (`(name, attrs, fn) => TelemetryService.withSpan(name, attrs, fn)`) and the
 * controller's own `#span` helper, which takes `(name, attrs, fn)` as parameters. Neither
 * can be checked here because neither built the bag; the call that DID build it is
 * checked at its own site.
 *
 * The test is deliberately two-part: the span name has to be a bare identifier (an
 * emitter always names its phase `AI_SPAN.x`, so this alone separates the two shapes),
 * AND nothing in the file declares or assigns the bag. If a bag IS built locally and
 * then passed by name, that is an emitter and it gets checked.
 */
function forwardsSomeoneElsesSpan(code, args) {
  const [name, attrs] = args
  if (!/^[A-Za-z_$][\w$]*$/.test(name ?? '')) return false
  if (!/^[A-Za-z_$][\w$]*$/.test(attrs ?? '')) return false
  return attrEntries(code, attrs) === null
}

/**
 * Audit AI source files for I11 violations. `files` is a list of `{ path, source }`.
 * Returns problem strings (empty = ok). Pure, so a unit test can drive it without a
 * filesystem.
 */
export function auditContentFreeTelemetry(files) {
  const problems = []
  const seen = new Set(files.map((file) => file.path))

  for (const path of PINNED) {
    if (!seen.has(path)) {
      problems.push(
        `${path}: missing. I11 is enforced here; if it moved, update this guard rather than dropping the rule.`
      )
    }
  }

  for (const { path, source } of files) {
    const code = stripComments(source)

    // 1 + 2 + 3. Every span call: a name from the taxonomy, closed attribute keys,
    //            content-free attribute values.
    for (const match of code.matchAll(SPAN_CALL)) {
      const open = match.index + match[0].length - 1
      const args = callArgs(code, open)
      if (!args || args.length < 2) continue
      const line = lineAt(code, match.index)
      if (SPAN_LITERAL.test(args[0])) {
        problems.push(
          `${path}:${line}: hardcoded span name ${args[0]} (I11); use an AI_SPAN member so ` +
            `the taxonomy stays single-sourced`
        )
      }
      if (forwardsSomeoneElsesSpan(code, args)) continue
      const attrs = args[1]
      const entries = attrEntries(code, attrs)
      if (entries === null) {
        problems.push(
          `${path}:${line}: span attributes come from an expression this guard cannot read (I11); ` +
            `pass an object literal or a bag built in the same function`
        )
        continue
      }
      for (const { key, value } of entries) {
        if (!ALLOWED_SPAN_ATTRS.has(key)) {
          problems.push(
            `${path}:${line}: span attribute "${key}" is not in the I11 vocabulary; add it to ` +
              `check-ai-invariant-11.mjs if it is genuinely an id, a count or an outcome`
          )
          continue
        }
        if (CONTENT_WORDS.test(value)) {
          problems.push(
            `${path}:${line}: span attribute "${key}" is built from request or response ` +
              `content (I11); attach a count or an id instead`
          )
        }
      }
    }

    // 4a. No interpolated metric name. A name built at runtime is a metric family per
    //     input value, which is the same failure as an unbounded label.
    for (const match of code.matchAll(METRIC_CALL)) {
      const args = callArgs(code, match.index + match[0].length - 1)
      if (!args) continue
      if (args.some((arg) => arg.includes('`'))) {
        problems.push(
          `${path}:${lineAt(code, match.index)}: metric call interpolates one of its arguments ` +
            `(I11); metric names are constants declared in constants.ts`
        )
      }
    }

    // 4b. One label mint. Prometheus labels are declared in the counters module's table
    //     and nowhere else, so their cardinality is a property of the source, not of
    //     what a caller happened to pass.
    if (path !== COUNTERS && path.startsWith('packages/ai/') && /\blabels\s*:/.test(code)) {
      problems.push(
        `${path}:${lineAt(code, code.search(/\blabels\s*:/))}: mints Prometheus labels outside ` +
          `ai_metric_counters.ts (I11); add a binding to its table instead`
      )
    }
  }

  return problems
}

function run() {
  const paths = execFileSync('git', ['ls-files', 'packages/ai/src', 'packages/ai/providers'], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.endsWith('.ts'))

  const files = paths.map((rel) => ({
    path: rel,
    source: readFileSync(join(repoRoot, rel), 'utf8'),
  }))
  const problems = auditContentFreeTelemetry(files)

  if (problems.length > 0) {
    console.error(
      `check-ai-invariant-11: ${problems.length} I11 (content-free telemetry) violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-invariant-11: OK (${files.length} AI source file(s), every span attribute and metric label is from a closed vocabulary).`
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
}
