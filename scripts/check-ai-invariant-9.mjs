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

const CIRCUIT = 'packages/ai/src/services/provider_circuit.ts'
const SPINE = 'packages/ai/src/gateway/stream_extension.ts'
const CHAT = 'packages/ai/src/gateway/ai_chat_controller.ts'
const EXTRACT = 'packages/ai/src/gateway/ai_extract_controller.ts'
const TOOL_LOOP = 'packages/ai/src/gateway/tool_loop.ts'
const RETRIEVAL = 'packages/ai/src/services/retrieval_service.ts'
const INGESTION = 'packages/ai/src/services/embedding_ingestion_service.ts'

/**
 * The closed egress set: every module allowed to hold a provider dial, and what each one
 * owes. `admits` modules gate and observe their own call; `delegates` modules hand the
 * call to the streaming spine, which does both on their behalf.
 */
const EGRESS_ROLES = new Map([
  [CHAT, 'delegates'],
  [EXTRACT, 'delegates'],
  [TOOL_LOOP, 'delegates'],
  [RETRIEVAL, 'admits'],
  [INGESTION, 'admits'],
])

/** Files that must exist for this guard to mean anything. A move must be loud, not silent. */
const PINNED = [CIRCUIT, SPINE, CHAT, EXTRACT, TOOL_LOOP, RETRIEVAL, INGESTION]

// A raw provider dial. `provider.stream(` / `.embed(` on an injected or resolved
// provider, however it is reached (`this.deps.provider`, `deps.provider`, a local).
const DIAL = /\bprovider\.(?:stream|embed)\s*\(/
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

    // 2. Absence must never be permission.
    if ((role !== undefined || path === SPINE) && OPTIONAL_CIRCUIT.test(code)) {
      problems.push(
        `${path}:${lineOf(source, OPTIONAL_CIRCUIT) + 1}: the circuit is admitted conditionally (I9); ` +
          `take it as a required dependency, and disable the breaker through config instead`
      )
    }

    if (role === 'admits') {
      const admitAt = lineOf(source, ADMIT)
      const dialAt = lineOf(source, DIAL)
      const reserveAt = lineOf(source, RESERVE)

      if (admitAt === -1) {
        problems.push(`${path}: dials a provider without admitting it through the circuit (I9)`)
      } else if (dialAt !== -1 && admitAt > dialAt) {
        // An admission after the dial admits nothing: the call already went out.
        problems.push(
          `${path}:${admitAt + 1}: the circuit admits AFTER the provider dial on line ${dialAt + 1} (I9)`
        )
      }
      if (admitAt !== -1 && reserveAt !== -1 && admitAt > reserveAt) {
        problems.push(
          `${path}:${admitAt + 1}: the circuit admits AFTER quota.reserve on line ${reserveAt + 1} (I9); ` +
            `a refused call must cost zero reserved budget`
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
