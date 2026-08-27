#!/usr/bin/env node
// check-ai-invariant-13: the I13 structural guard for the AI satellite.
//
// I13: "Every structured answer is validated against its schema before it
// leaves the gateway."
//
// The rule this scan turns into a build failure: inside the gateway, JSON that
// came from OUTSIDE (a model's answer, a tool call's arguments) is either
// validated against a schema in the same module, or it is one of the envelopes
// this package wrote itself and can therefore trust. There is no third case, and
// the third case is exactly what a future operation would add by hand-rolling a
// `JSON.parse` on a model answer and returning the object.
//
// It is a file-level rule rather than an expression-level one on purpose. A scan
// that tried to follow a parsed value to its validator would be a type checker
// with regular expressions; a scan that asks "does this module validate at all"
// is decidable, and the allowlist makes each exception a sentence somebody had
// to write.
//
// The anti-inert half is the other direction: `validateAgainstSchema` must be
// reached from at least two modules. It was generalised out of the tool seam
// precisely so the output side could share it, and one caller means the sharing
// was quietly undone, which would leave this scan forbidding a shape nothing
// produces.
//
// Pure auditor exported for a focused unit test; the runner scans the real files
// via git ls-files.

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

// Gateway modules that parse JSON this package itself wrote. Each one is an
// envelope with a version and a MAC or a derivation of our own, so "validate it
// against a schema" is the wrong question: what protects them is the envelope
// rule (an unknown version is a clean miss, never a partial reading).
const SELF_WRITTEN = [
  {
    path: 'packages/ai/src/gateway/idempotency.ts',
    why: 'the cached-response envelope is written by this package, versioned, and a version it does not recognise is a clean cache miss rather than a partial reading',
  },
  {
    path: 'packages/ai/src/gateway/companion_envelope.ts',
    why: 'the companion session record is written by this package, versioned, and read through one total parser in which every violation is a plain null; nothing a model produced passes through it. The bytes a PHONE supplied are not parsed here at all: they are inspected as bytes by the image gate before they are ever serialized into this envelope',
  },
  {
    path: 'packages/ai/src/gateway/output_dlp.ts',
    why: 'the detector decodes a base64url segment to decide whether it looks like a JWT; the parse is the DETECTION, and its result is counted, never handed to a host',
  },
  {
    path: 'packages/ai/src/gateway/ai_extract_controller.ts',
    why: 'the only parse here reads back an answer this package serialized itself, after validating it against the very schema this invariant is about: a replay re-sends bytes that already passed validateStructuredOutput, under a MAC that proves they answer the same ask. Re-validating them would check our own output against the schema it was accepted by, and would refuse a cached answer for a schema the host has since edited, which is a cache miss dressed as a model failure. The MODEL\'s output is parsed in structured_output.ts, where it is validated',
  },
]

const PARSE = /\bJSON\.parse\s*\(/
const VALIDATES = /\b(validateAgainstSchema|auditExactness)\s*\(/
const CALLS_VALIDATOR = /\bvalidateAgainstSchema\s*\(/
const VALIDATOR_MODULE = 'packages/ai/src/gateway/schema_check.ts'

function isComment(line) {
  const t = line.trim()
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')
}

/** Whether a source text contains a real (non-comment) match of `pattern`. */
function has(source, pattern) {
  return source.split('\n').some((line) => !isComment(line) && pattern.test(line))
}

/**
 * Audit AI source files for I13 violations. `files` is a list of
 * `{ path, source }`. Returns problem strings (empty = ok). Pure, so a unit test
 * can drive it without a filesystem.
 */
export function auditOutputValidation(files) {
  const problems = []
  const allowed = new Map(SELF_WRITTEN.map((entry) => [entry.path, entry.why]))
  const allowlistSeen = new Set()
  let sawValidatorModule = false
  const callerModules = new Set()

  for (const { path, source } of files) {
    const normalized = path.replace(/\\/g, '/')
    if (normalized.endsWith('src/gateway/schema_check.ts')) sawValidatorModule = true
    if (has(source, CALLS_VALIDATOR) && !normalized.endsWith('src/gateway/schema_check.ts')) {
      callerModules.add(normalized)
    }

    if (!normalized.includes('/src/gateway/')) continue
    if (!has(source, PARSE)) continue
    if (allowed.has(normalized)) {
      allowlistSeen.add(normalized)
      continue
    }
    if (has(source, VALIDATES)) continue

    problems.push(
      `${normalized}: parses JSON in the gateway without validating it against a schema (I13); ` +
        `run it through validateAgainstSchema, or add the file to SELF_WRITTEN in this scan ` +
        `with the reason the bytes are ours`
    )
  }

  // A stale allowlist is a silent hole: the entry stops describing anything and
  // the next module to take that path inherits an exemption nobody granted.
  for (const { path } of SELF_WRITTEN) {
    if (!allowlistSeen.has(path)) {
      problems.push(`${path}: allowlisted by this scan but no longer parses JSON in the gateway`)
    }
  }

  if (!sawValidatorModule) {
    problems.push(
      `${VALIDATOR_MODULE}: missing; I13 has no validator to enforce it and the scan would pass vacuously`
    )
  } else if (callerModules.size < 2) {
    problems.push(
      `validateAgainstSchema is called from ${callerModules.size} module(s) in packages/ai/src: ` +
        `it was generalised out of the tool seam so the output side could share it, and fewer ` +
        `than two callers means that sharing was undone`
    )
  }

  return problems
}

function run() {
  const paths = execFileSync('git', ['ls-files', 'packages/ai/src/**/*.ts'], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

  const files = paths.map((rel) => ({
    path: rel,
    source: readFileSync(join(repoRoot, rel), 'utf8'),
  }))
  const problems = auditOutputValidation(files)

  if (problems.length > 0) {
    console.error(
      `check-ai-invariant-13: ${problems.length} I13 (output validation) violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-invariant-13: OK (${files.length} AI source file(s), every gateway JSON.parse is ` +
      `schema-validated or a self-written envelope).`
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
}
