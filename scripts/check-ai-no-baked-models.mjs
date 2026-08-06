#!/usr/bin/env node
// check-ai-no-baked-models: the "nothing hardwired" guard for the host-owned model catalog.
//
// `types/model_catalog.ts` and `define_config.ts` both promise, in writing, that "a source
// scan proves no model name crept into the package to be maintained by us". Until this
// file existed that sentence was an intention. The pricing scan next door does NOT cover
// it: that one only fires when a model name shares a line with a money word, so a table
// mapping model ids to capabilities, context windows or accepted formats sailed straight
// past it, and a capability table is the shape this package refuses just as hard as a
// price table. Being wrong about what a model can do decides which vendor gets a tenant's
// document; being wrong about what it costs only decides the bill.
//
// Two rules, and the second one is why the first has an exemption at all:
//
//   1. No vendor model identifier anywhere in packages/ai/src, outside the one file that
//      holds the per-provider defaults.
//   2. In that file, a model identifier may be a default and nothing else. A line that
//      also makes a capability claim about one is a catalog, and the catalog is the host's.
//
// Rule 2 exists because an exemption with no rule of its own is a blank cheque: the file
// that is allowed to name a model is exactly the file where a table of them would be
// written next. Same lesson as the config-surface meta-guard.
//
// Pure auditor exported for a focused unit test; the runner scans the real files via
// git ls-files.

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * The one file allowed to name a model.
 *
 * It holds each built-in provider's `defaultModel`, which is the pre-catalog form of the
 * same declaration and is overridable through `config.ai.<provider>.model`. Those three
 * strings are the entire inventory this package maintains, and the deal is that they stay
 * three: a default answers "what do we dial when nobody said", which is one fact per
 * provider, while a catalog answers "which models exist and what can each one do", which
 * is a table that is wrong the week after it ships.
 */
const PROVIDER_DEFAULTS = 'packages/ai/src/providers/provider_constants.ts'

/**
 * A vendor model identifier: a vendor stem followed by a hyphen and something.
 *
 * The hyphen is what separates a MODEL from a PROVIDER, and the distinction is the whole
 * reason this scan can be strict where the pricing one had to be loose. `claude`,
 * `deepseek` and `kimi` are provider names and appear legitimately all over the package
 * (the allow-list, the registry, the config blocks); `claude-opus-4-8`, `deepseek-chat`
 * and `gpt-4o` are models. Every vendor writes its model ids that way, and the ones that
 * would not (`api.deepseek.com`, `api.moonshot.ai`) are hostnames, which is exactly what
 * requiring the hyphen keeps out.
 */
const VENDOR_MODEL =
  /\b(?:gpt|claude|deepseek|kimi|moonshot|mistral|gemini|llama|qwen|ernie)-[a-z0-9][-\w.]*/i

/**
 * A claim about what a model can do, as opposed to which one is dialed by default.
 *
 * Deliberately broad: this only runs on the one exempt file, where the legitimate content
 * is base URLs, path suffixes, a version header and three default ids. None of those is a
 * capability, so breadth costs nothing here and a narrow list would be the thing a table
 * gets written just outside of.
 */
const CAPABILITY_CLAIM =
  /capabilit|vision|context|maxinput|maxoutput|acceptedformat|supports?\b|tokenlimit|window/i

function isComment(line) {
  const t = line.trim()
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')
}

/**
 * Audit AI source files for a baked model table. `files` is a list of `{ path, source }`.
 * Returns problem strings (empty = ok). Pure, so a unit test can drive it without a
 * filesystem.
 */
export function auditBakedModels(files) {
  const problems = []
  let defaultsSeen = false
  let modelsInDefaults = 0

  for (const { path, source } of files) {
    if (path === PROVIDER_DEFAULTS) defaultsSeen = true

    source.split('\n').forEach((line, i) => {
      if (isComment(line)) return
      if (!VENDOR_MODEL.test(line)) return

      if (path !== PROVIDER_DEFAULTS) {
        problems.push(
          `${path}:${i + 1}: a vendor model identifier in source. Which models exist is the ` +
            `host's answer, resolved through config.ai.models.catalog; a per-provider default ` +
            `belongs in ${PROVIDER_DEFAULTS}.`
        )
        return
      }

      modelsInDefaults += 1
      if (CAPABILITY_CLAIM.test(line)) {
        problems.push(
          `${path}:${i + 1}: a capability claim about a named model. A default answers which ` +
            `model is dialed when nobody said; what a model can do is a catalog entry, and the ` +
            `catalog is the host's.`
        )
      }
    })
  }

  // Anti-inert. If the file that carries the exemption stops carrying models, the exemption
  // is describing a state of the world that no longer holds, and a scan whose only rule has
  // nothing left to apply to reads green forever. Either the defaults moved (and this
  // constant follows them) or they are gone (and the exemption goes with them).
  if (defaultsSeen && modelsInDefaults === 0) {
    problems.push(
      `${PROVIDER_DEFAULTS}: names no model, so the exemption this scan grants it is stale. ` +
        `Point PROVIDER_DEFAULTS at wherever the per-provider defaults moved, or drop the ` +
        `exemption if they are gone.`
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
  const problems = auditBakedModels(files)

  if (problems.length > 0) {
    console.error(
      `check-ai-no-baked-models: ${problems.length} baked-model violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-no-baked-models: OK (${files.length} AI source file(s), no model table in source).`
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
}
