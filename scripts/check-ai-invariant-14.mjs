#!/usr/bin/env node
// check-ai-invariant-14: the I14 structural guard for the AI satellite.
//
// I14: "AIMessage.content is always the textual projection of AIMessage.parts."
//
// A message carries two representations of the same content, and the only way
// they can disagree is if something builds a message without deriving one from
// the other. So there is exactly ONE constructor that can mint a message with
// parts (`aiMessage()` in src/runtime/content_parts.ts, which derives `content`
// and refuses to be handed one alongside `parts`), and this scan makes an object
// literal carrying a `parts` key anywhere else in the package a red build.
//
// The scan is deliberately narrow. It flags a CONSTRUCTED property (`parts:`),
// not a type declaration (`readonly parts?: ...`), not a property read
// (`message.parts`), and not shorthand (`{ parts }`, which can only be forwarding
// a value the constructor already derived). Comments are ignored.
//
// It also fails when NOTHING calls `aiMessage()`, which is the anti-inert half:
// a guard that only forbids can be satisfied by deleting the feature, and this
// one should go red if the constructor is ever quietly abandoned.
//
// Pure auditor exported for a focused unit test; the runner scans the real files
// via git ls-files.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

// The module that owns the invariant: it is where `parts` is legitimately placed
// onto a message object, so it is the one file exempt from the literal scan.
const CONSTRUCTOR_MODULE = 'packages/ai/src/runtime/content_parts.ts'

// A constructed `parts:` property, as opposed to a place that merely DECLARES a
// field or a parameter of that name. Four declaration shapes are excluded:
// `readonly parts`, `parts?:`, and `parts:` whose value side opens with
// `readonly`, a capitalized identifier, or an OPEN PAREN. The convention that
// falls out is worth stating: a VALUE assigned to a `parts` key must not be a
// capitalized identifier or a parenthesised expression, and no code here has a
// reason to write one.
//
// THE PAREN WAS ADDED BY M1 OF `16-images.md`, AFTER THIS GUARD WENT RED ON A TYPE
// ANNOTATION. `AiMessageOptions.parts` narrows to `readonly (AITextPart |
// AdmittedImagePart)[]`, so a local that holds what the constructor takes is
// annotated `(AITextPart | AdmittedImagePart)[]`, whose value side opens with `(`.
// The filter read that as a construction and reported `extract_turns.ts:46` as an
// I14 violation. That is the class D4 measured twice in two other guards: the rule
// pinned a SPELLING, a capitalized identifier, rather than the thing it means, a
// type annotation, and it stayed quietly right only while every annotation in the
// package happened to be one bare name.
const PARTS_CONSTRUCT = /(?<!\w)parts\s*:/
const PARTS_DECLARATION =
  /(?:readonly\s+parts\b|\bparts\s*\?\s*:|\bparts\s*:\s*(?:readonly\b|[A-Z(]))/

function isComment(line) {
  const t = line.trim()
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')
}

/**
 * Audit AI source files for I14 violations: a message literal that sets `parts`
 * outside the one constructor. `files` is a list of `{ path, source }`. Returns
 * problem strings (empty = ok). Pure, so a unit test can drive it without a
 * filesystem.
 */
export function auditContentProjection(files) {
  const problems = []
  let constructorCalls = 0
  let sawConstructorModule = false

  for (const { path, source } of files) {
    const normalized = path.replace(/\\/g, '/')
    const isConstructorModule = normalized.endsWith('src/runtime/content_parts.ts')
    if (isConstructorModule) sawConstructorModule = true

    source.split('\n').forEach((line, i) => {
      if (isComment(line)) return
      if (!isConstructorModule && PARTS_CONSTRUCT.test(line) && !PARTS_DECLARATION.test(line)) {
        problems.push(
          `${normalized}:${i + 1}: a message literal must not set \`parts\` (I14); ` +
            `build it with aiMessage({ role, parts }) so \`content\` stays the textual projection`
        )
      }
      if (/\baiMessage\s*\(/.test(line) && !isConstructorModule) constructorCalls += 1
    })
  }

  if (!sawConstructorModule) {
    problems.push(
      `${CONSTRUCTOR_MODULE}: missing; I14 has no constructor to enforce it and the scan would pass vacuously`
    )
  } else if (constructorCalls === 0) {
    problems.push(
      `no call to aiMessage() anywhere in packages/ai/src: the I14 constructor is inert, ` +
        `so the scan below forbids a shape nothing produces`
    )
  }

  return problems
}

function run() {
  const paths = trackedFiles(repoRoot, { subject: 'ai src (I14)', dirs: ['packages/ai/src'] })

  const files = paths.map((rel) => ({
    path: rel,
    source: readFileSync(join(repoRoot, rel), 'utf8'),
  }))
  const problems = auditContentProjection(files)

  if (problems.length > 0) {
    console.error(
      `check-ai-invariant-14: ${problems.length} I14 (content projection) violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-invariant-14: OK (${files.length} AI source file(s), every message with parts ` +
      `is minted by aiMessage() and content is its textual projection).`
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
}
