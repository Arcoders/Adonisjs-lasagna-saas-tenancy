#!/usr/bin/env node
// check-ai-provider-prompt-cache: the provider prompt-cache SHAPE guard (WS-AI-8, H2).
//
// A provider-side prompt cache (Anthropic `cache_control`, OpenAI `prompt_cache_key`)
// is a cross-tenant leak vector when the cached prefix can contain a tenant's data:
// tenant A's cached prefix would serve tenant B. So this guard used to forbid the
// directives outright, and that was the right answer while nothing in the package
// wanted them.
//
// Extraction is what changes the economics. Its preamble is the host's own standing
// instructions plus the compiled schema, both static, both identical for every tenant
// of the deployment, and both re-sent on every extraction AND on every re-ask. That
// prefix is exactly what a prompt cache is for, and it carries no tenant data by
// construction rather than by care.
//
// So the guard NARROWS rather than lifts. It stops forbidding the directives and
// starts REQUIRING the only shape that is safe:
//
//   1. A directive may appear in exactly one module, the seam below. Every serializer
//      is still refused, unchanged, because a serializer holds the whole request and
//      would be marking whatever block it happened to be looking at.
//   2. The seam must declare the BRAND (`TenantFreePrefix`). A directive in a module
//      that cannot say what it is allowed to mark is the old un-namespaced cache with
//      a new home.
//   3. The brand may be minted in exactly one place. A cast (`as TenantFreePrefix`)
//      anywhere else is the forgery this whole shape exists to prevent: it is how a
//      tenant's document would be handed to the marker wearing the prefix's name.
//   4. A seam that declares the brand and marks nothing is decoration, and is refused
//      too. A guard whose subject can be inert stops being a guard the day it is.
//
// The order matters and is deliberate: the shape is enforced BEFORE anything is
// cached. Today no directive exists anywhere, so rules 1-4 are vacuous and the guard
// reports that honestly; the day the saving is wired, the shape is already law.
//
// Comments are ignored. Pure auditors exported for a focused unit test; the runner
// scans the real files via git ls-files.

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * The one module allowed to mark a cache boundary, and the wider set the brand may
 * not be forged in. The seam sits under `wire/` with the other dialect modules,
 * because where a request is cut is a property of the dialect.
 */
export const PROMPT_CACHE_SEAM = 'packages/ai/src/providers/wire/prompt_cache.ts'

// Rule 1 scans the request builders; rule 3 scans everything, because a forged brand
// is just as dangerous minted in a gateway module and handed down.
const PROVIDER_GLOBS = ['packages/ai/src/providers/**/*.ts']
const ALL_GLOBS = ['packages/ai/src/**/*.ts']

/** Provider prompt-cache directives, by SDK. Each decides what a provider retains. */
const CACHE_DIRECTIVES = [
  /\bcache_control\b/,
  /\bcacheControl\b/,
  /\bprompt_cache_key\b/,
  /\bpromptCacheKey\b/,
  /\bcache_creation\b/,
  /\bno-cache\b/,
]

/**
 * The brand a block must carry to be markable. Declared in the seam, minted from
 * config, and impossible to obtain any other way without the cast rule 3 refuses.
 */
const BRAND = 'TenantFreePrefix'
const BRAND_DECLARATION = new RegExp(`\\b(?:type|interface)\\s+${BRAND}\\b`)
const BRAND_FORGERY = new RegExp(`\\bas\\s+${BRAND}\\b`)

function isComment(line) {
  const t = line.trim()
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')
}

/** Lines of `source` that are code (not comments), as `[lineNumber, text]` pairs. */
function codeLines(source) {
  return source
    .split('\n')
    .map((text, i) => [i + 1, text])
    .filter(([, text]) => !isComment(text))
}

/**
 * Audit the model-provider files for a prompt-cache directive outside the seam, and
 * the seam itself for the shape that makes one safe. `files` is a list of
 * `{ path, source }`. Returns problem strings (empty = ok). Pure, so a unit test can
 * drive it without a filesystem.
 */
export function auditProviderPromptCache(files) {
  const problems = []
  for (const { path, source } of files) {
    const lines = codeLines(source)
    const directives = lines.filter(([, text]) => CACHE_DIRECTIVES.some((d) => d.test(text)))

    if (path !== PROMPT_CACHE_SEAM) {
      for (const [line, text] of directives) {
        const hit = CACHE_DIRECTIVES.find((d) => d.test(text))
        problems.push(
          `${path}:${line}: a provider prompt-cache directive (${hit.source}) may only be written in ` +
            `${PROMPT_CACHE_SEAM}, over a prefix branded ${BRAND} (H2). A serializer holds the whole ` +
            `request, so a marker written here marks whatever block it is looking at, and a cached ` +
            `prefix containing a tenant's document is served to the next tenant`
        )
      }
      continue
    }

    // The seam itself. Both directions are checked: what it may mark, and that it
    // marks something.
    const declaresBrand = lines.some(([, text]) => BRAND_DECLARATION.test(text))
    if (directives.length > 0 && !declaresBrand) {
      problems.push(
        `${path}: marks a cache boundary without declaring the ${BRAND} brand. The brand is what ` +
          `says which blocks may be cached at all; without it this module is the un-namespaced ` +
          `provider cache the guard exists to refuse, in its sanctioned location`
      )
    }
    if (declaresBrand && directives.length === 0) {
      problems.push(
        `${path}: declares the ${BRAND} brand and marks no cache boundary. An inert seam reads as ` +
          `a control that is live; delete it or wire it`
      )
    }
  }
  return problems
}

/**
 * Audit every AI source file for a forged brand. Separate from the shape audit
 * because the forgery is dangerous wherever it is written, not only in a serializer:
 * a cast in a gateway module produces the same value and hands it down.
 */
export function auditPrefixBrandForgery(files) {
  const problems = []
  for (const { path, source } of files) {
    if (path === PROMPT_CACHE_SEAM) continue
    for (const [line, text] of codeLines(source)) {
      if (!BRAND_FORGERY.test(text)) continue
      problems.push(
        `${path}:${line}: casting to ${BRAND} outside ${PROMPT_CACHE_SEAM} forges the one fact the ` +
          `prompt cache rests on. The brand is minted from static config; a cast is how a tenant's ` +
          `document would be marked cacheable while wearing the prefix's name`
      )
    }
  }
  return problems
}

function expandGlobs(globs) {
  return execFileSync('git', ['ls-files', ...globs], { cwd: repoRoot, encoding: 'utf8' })
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

function read(paths) {
  return paths.map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))
}

function run() {
  const providerFiles = read(expandGlobs(PROVIDER_GLOBS))
  const allFiles = read(expandGlobs(ALL_GLOBS))
  const problems = [
    ...auditProviderPromptCache(providerFiles),
    ...auditPrefixBrandForgery(allFiles),
  ]

  if (problems.length > 0) {
    console.error(
      `check-ai-no-provider-prompt-cache: ${problems.length} prompt-cache shape violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  const seamed = providerFiles.some(({ path }) => path === PROMPT_CACHE_SEAM)
  console.log(
    `check-ai-no-provider-prompt-cache: OK (${providerFiles.length} model-provider file(s); ` +
      `${seamed ? `every cache boundary is marked in ${PROMPT_CACHE_SEAM} over a branded prefix` : 'no prompt-cache directive is wired yet, and the shape that admits one is already enforced'}).`
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
}
