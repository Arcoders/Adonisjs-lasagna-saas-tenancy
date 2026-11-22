#!/usr/bin/env node
// check-ai-invariant-8: the I8 structural guard for the AI satellite.
//
// I8 (packages/ai/ARCHITECTURE.md): "Output is bounded and the system prompt
// never leaks. Guard: check-ai-invariant-8 asserts an output bound is applied on
// every response path." The only response path is the streaming spine
// (StreamExtensionService.stream, invoked as `<x>.stream.stream(...)`), which
// runs the injected `validateFragment` per fragment and aborts a leaking or
// over-cap fragment before its bytes reach the socket. This guard asserts every
// spine invocation wires a `validateFragment` output bound; the DEPTH of the
// validator (that it actually bounds / rejects) is a behavioral spec, not a
// source scan, matching the "structural only" rule for the invariant guards.
//
// SECOND RULE, added with the output-inspection wave. That wave turned the gate
// the spine is handed from two stages into three:
//
//     bound -> window(detectors -> host redactor) -> bound
//
// "The bound applies first and last" was previously self-evident from six lines
// of code; now it is a property of a composition with a stateful stage in the
// middle, and the ways to break it are ordinary-looking edits. Moving the
// inspection after the second bound, or dropping the re-bound because "the
// window only shrinks text" (masking can grow it, and a host hook can return
// anything), would both leave every test green while an inspector could emit
// past the byte cap. So the composer's shape is asserted structurally: the
// per-fragment closure opens with the bound, closes by returning the bound, and
// has the inspection in between.
//
// Pure auditors exported for a focused unit test; the runner scans the real
// files via git ls-files.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

// The streaming spine call: `<something>.stream.stream(` (a StreamExtensionService
// instance's stream method), distinct from the raw `provider.stream(` producer,
// which does not take an output bound.
const SPINE_CALL = /\.stream\.stream\s*\(/
const VALIDATE_FRAGMENT = /validateFragment\s*:/
// How many lines after the spine call to search for the option (a call spans the
// target, the producer thunk and the options object across several lines).
const WINDOW = 30

function isComment(line) {
  const t = line.trim()
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')
}

/**
 * Audit AI source files for I8 violations: a streaming-spine invocation with no
 * `validateFragment` output bound. `files` is a list of `{ path, source }`.
 * Returns problem strings (empty = ok). Pure, so a unit test can drive it.
 */
export function auditOutputBounds(files) {
  const problems = []
  for (const { path, source } of files) {
    const lines = source.split('\n')
    lines.forEach((line, i) => {
      if (isComment(line)) return
      if (!SPINE_CALL.test(line)) return
      const window = lines.slice(i, i + WINDOW).join('\n')
      if (!VALIDATE_FRAGMENT.test(window)) {
        problems.push(
          `${path}:${i + 1}: a streaming response path with no validateFragment output bound (I8)`
        )
      }
    })
  }
  return problems
}

/** Where the three-stage composition lives. A move has to be loud, never silent. */
const GATE = 'packages/ai/src/extraction/output_gate.ts'
/** The composer whose shape is the property. */
const COMPOSER = 'composeOutputGate'
/**
 * The per-fragment closure the composer returns.
 *
 * THE PARAMETER NAME IS NOT THE PROPERTY, and this rule pinned it. X1 gave the gate a
 * `MeasuredFragment`, because every output control in this package measured `fragment.data` and a
 * `tool_call` frame carries `data: ''`: on the extract path the bound bounded nothing and a
 * detector inspected nothing, while the answer travelled in `toolCall.arguments`. The closure
 * became `return (measured) => {` and this rule went red over code that is strictly stronger than
 * what it was written for, which is a rule pinning a SPELLING rather than a rule, the class D4
 * measured in two guards of this bundle and the third instance D3 has hit.
 *
 * What the rule is actually for survives untouched: the bound-first-and-last shape has to be
 * readable in ONE closure, so a reviewer can see that `bound` runs before the inspectors and again
 * over whatever they rewrote. Both names are admitted and the shape is still required.
 */
const CLOSURE = /return\s*\((?:fragment|measured)\)\s*=>\s*\{/

/** The balanced `{ … }` block starting at `open`, or '' when the source is unbalanced. */
function blockAt(source, open) {
  let depth = 0
  let quote = null
  for (let i = open; i < source.length; i += 1) {
    const ch = source[i]
    if (quote) {
      if (ch === '\\') i += 1
      else if (ch === quote) quote = null
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') quote = ch
    else if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) return source.slice(open, i + 1)
    }
  }
  return ''
}

/**
 * Audit the composed output gate for the bound-first-and-last property. `files`
 * is the same `{ path, source }` list the spine audit takes; the gate file is
 * picked out of it, and its ABSENCE is a violation rather than a pass, because a
 * guard that quietly finds nothing to check reads as a review that happened.
 */
export function auditGateComposition(files) {
  const problems = []
  const gate = files.find((file) => file.path === GATE)
  if (!gate) {
    problems.push(
      `${GATE}: missing. I8's bound-first-and-last rule is enforced here; if the composer moved, ` +
        `update this guard rather than dropping the rule.`
    )
    return problems
  }

  const source = gate.source
    .split('\n')
    .map((line) => (isComment(line) ? '' : line))
    .join('\n')

  if (!new RegExp(`function\\s+${COMPOSER}\\b`).test(source)) {
    problems.push(`${GATE}: no ${COMPOSER} declaration (I8); the composed gate is the bound's home`)
    return problems
  }

  const start = CLOSURE.exec(source)
  if (!start) {
    problems.push(
      `${GATE}: ${COMPOSER} has no readable per-fragment closure (I8); keep it a ` +
        `\`return (fragment) => { … }\` so the bound-first-and-last shape stays reviewable`
    )
    return problems
  }
  const body = blockAt(source, start.index + start[0].length - 1)
  if (!body) {
    problems.push(`${GATE}: the per-fragment closure is unbalanced and cannot be read (I8)`)
    return problems
  }

  const first = body.indexOf('bound(')
  const inspection = body.indexOf('window(')
  const returns = [...body.matchAll(/return\s+([A-Za-z_$][\w$]*)\s*\(/g)]
  const last = returns.at(-1)

  if (first === -1) {
    problems.push(`${GATE}: the per-fragment closure never applies the output bound (I8)`)
    return problems
  }
  if (inspection === -1) {
    problems.push(
      `${GATE}: the per-fragment closure applies the bound but runs no inspection window (I8); ` +
        `a gate that degenerated into bound-then-bound silently stops inspecting output`
    )
  } else if (inspection < first) {
    problems.push(
      `${GATE}: the inspection window runs BEFORE the output bound (I8); the bound is the floor ` +
        `and an inspector must never see an over-bound chunk`
    )
  }
  if (!last || last[1] !== 'bound') {
    problems.push(
      `${GATE}: the per-fragment closure does not RETURN the output bound (I8); the bound applies ` +
        `first and last, so an inspector that expanded a chunk past the cap cannot bypass it`
    )
  } else if (last.index < inspection) {
    problems.push(
      `${GATE}: the last bound is applied before the inspection window (I8); re-bound the ` +
        `inspected text, not the raw fragment`
    )
  }

  return problems
}

function run() {
  const paths = trackedFiles(repoRoot, { subject: 'ai src (I8)', dirs: ['packages/ai/src'] })

  const files = paths.map((rel) => ({
    path: rel,
    source: readFileSync(join(repoRoot, rel), 'utf8'),
  }))
  const problems = [...auditOutputBounds(files), ...auditGateComposition(files)]

  if (problems.length > 0) {
    console.error(
      `check-ai-invariant-8: ${problems.length} I8 (output bound) violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-invariant-8: OK (${files.length} AI source file(s), every streaming path is ` +
      `output-bounded and the composed gate bounds first and last).`
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
}
