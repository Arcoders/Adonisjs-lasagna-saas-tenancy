#!/usr/bin/env node
/**
 * BGD-04's guard: `bullmq` is named by one module, type-only at the top, and loaded on demand.
 *
 * ## WHY THIS EXISTS AT ALL, WHEN BGD-04 IS A DEFERRAL
 *
 * BGD-04 is one of the bundle's three deferrals: it writes `*Mechanism.* See <doc>` and is
 * therefore not guard debt. Its mechanism defers to `12-contracts.md`'s CTR-02 for the structural
 * half and then says, in its own words, that "the existing spec stays as the direct assertion",
 * naming `jobs_lazy_import_queue.spec.ts`. **That spec does not exist anywhere in this tree and
 * was never carried**, measured on 2026-12-05, which is the same shape HLT-01 found a week earlier
 * and the second time in this wave that a block rested on a named spec that is not here. A
 * deferral may defer a mechanism; it cannot defer to a witness that does not exist, so the direct
 * assertion is this gate.
 *
 * The statement itself is TRUE of the tree, which is why nothing is being repaired:
 * `adapters/queue_bullmq.ts` is the only module in the package that names the library, its
 * top-level import is `import type`, which the compiler erases, and the constructor is reached
 * through a memoized `import('bullmq').then((m) => m.Queue ?? null).catch(() => null)`. What has no
 * mechanism is that it STAYS that way, and the ways it stops are all one-token edits that compile:
 * dropping `type` from the import, adding a second importer, or letting the contract module name
 * the library.
 *
 * ## WHY THE LAZINESS IS LOAD-BEARING AND NOT A PREFERENCE
 *
 * `bullmq` is an OPTIONAL peer. A host that dispatches no per-tenant jobs does not install it, and
 * an eager import would make `import` of the published queue binding throw on that host, which is
 * EGR-06's class: a module that cannot be imported in a process that has not installed a peer takes
 * its whole published entry with it. The adapter's `.catch(() => null)` is what turns a missing peer
 * into a refusal at the first `dispatch()` instead of a boot failure, which is CTR-02's one
 * fail-closed contract of four.
 *
 * ## THE RULES
 *
 *   1. Exactly ONE module under `packages/sol/src` names `bullmq` in code, and it is the adapter.
 *      A second importer is how an optional peer becomes required by accident.
 *   2. Every top-level `from 'bullmq'` in that module is an `import type`. A value import at the
 *      top is the defect, and it is a one-token edit away from the current text.
 *   3. The runtime access is a dynamic `import('bullmq')`. Rule 2 alone would pass over a module
 *      that stopped reaching the library at all, which is a different defect but not a clean one.
 *   4. The contract module names no library at all, which is CTR-02's two-file split: a contract
 *      whose import graph is empty is what lets a host typecheck against the queue without the
 *      peer.
 *   5. Anti-inert: the adapter and the contract were both found, and the adapter still names the
 *      library somewhere, so a rename reports a violation rather than passing over nothing.
 *
 * WHAT IT CANNOT DO. It reads import syntax, so a host's own eager import of `bullmq` is outside
 * its subject, as it should be. It also cannot prove the dynamic import is never awaited at module
 * scope, which would be eager in effect while lazy in syntax; what makes that visible instead is
 * `check-bare-entry-imports.mjs`, EGR-06's gate, which imports every published entry in a process
 * with no application.
 *
 * Run:        node scripts/check-queue-stays-lazy.mjs
 * Self-test:  node scripts/check-queue-stays-lazy.mjs --self-test
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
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
const SRC = join(ROOT, 'packages', 'sol', 'src')

export const LIBRARY = 'bullmq'
export const ADAPTER = 'adapters/queue_bullmq.ts'
export const CONTRACT = 'contracts/queue.ts'

/**
 * A module NAMES the library when it carries the bare specifier, in any of the three forms that
 * load a package. **Not when its text contains the string, which was this gate's first version and
 * which the real package refuted on the first run.** `observability/queue.ts` imports
 * `'../adapters/queue_bullmq.js'`, sol's own module, whose FILENAME contains the library's name, so
 * a substring test reported the one legitimate consumer of the adapter as a second importer of the
 * peer. That is the spelling-instead-of-a-rule class two of D4's guards were measured on, arriving
 * from the direction where the spelling is a path: the quotes are what make this exact, since
 * `from '../adapters/queue_bullmq.js'` cannot match `from 'bullmq'`.
 */
export const NAMES_LIBRARY = /from\s+'bullmq'|import\s*\(\s*'bullmq'\s*\)|require\s*\(\s*'bullmq'\s*\)/

/** Comments blanked, strings kept: the specifier IS a string, which is the whole subject. */
export function stripComments(text) {
  let out = ''
  let i = 0
  while (i < text.length) {
    if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2)
      const stop = end === -1 ? text.length : end + 2
      for (let j = i; j < stop; j += 1) out += text[j] === '\n' ? '\n' : ' '
      i = stop
      continue
    }
    if (text.startsWith('//', i)) {
      const end = text.indexOf('\n', i)
      const stop = end === -1 ? text.length : end
      for (let j = i; j < stop; j += 1) out += ' '
      i = stop
      continue
    }
    out += text[i]
    i += 1
  }
  return out
}

/** Every `.ts` file under `packages/sol/src`, as paths relative to it. */
function sources(at = SRC, prefix = '') {
  const out = []
  for (const name of readdirSync(at)) {
    const full = join(at, name)
    if (statSync(full).isDirectory()) {
      out.push(...sources(full, prefix ? `${prefix}/${name}` : name))
      continue
    }
    if (name.endsWith('.ts')) out.push(prefix ? `${prefix}/${name}` : name)
  }
  return out
}

export function validate(corpus) {
  const v = []
  const namers = []
  let typeOnly = 0
  let valueImports = []
  let dynamic = 0

  for (const [rel, raw] of Object.entries(corpus)) {
    const text = stripComments(raw)
    if (!NAMES_LIBRARY.test(text)) continue
    namers.push(rel)
    for (const m of text.matchAll(/import\s+(type\s+)?\{[^}]*\}\s+from\s+'bullmq'/g)) {
      if (m[1]) typeOnly += 1
      else valueImports.push(rel)
    }
    for (const m of text.matchAll(/import\s+(type\s+)?\w+\s+from\s+'bullmq'/g)) {
      if (m[1]) typeOnly += 1
      else valueImports.push(rel)
    }
    if (/import\s*\(\s*'bullmq'\s*\)/.test(text)) dynamic += 1
  }

  // Rule 5: anti-inert, first.
  if (namers.length === 0) {
    v.push(
      `no module under packages/sol/src names ${LIBRARY} in code, so every rule here examined nothing: the adapter was renamed, moved, or the library swapped`
    )
    return { violations: v, namers, typeOnly, dynamic }
  }
  if (!(ADAPTER in corpus)) {
    v.push(`${ADAPTER} is missing from the corpus, so rules 1 to 3 examined nothing`)
  }
  if (!(CONTRACT in corpus)) {
    v.push(`${CONTRACT} is missing from the corpus, so rule 4 examined nothing`)
  }

  // Rule 1.
  const strangers = namers.filter((rel) => rel !== ADAPTER)
  if (strangers.length > 0) {
    v.push(
      `${strangers.length} module(s) besides the adapter name ${LIBRARY} (${strangers.join(', ')}). It is an OPTIONAL peer, so a second namer is how a host that dispatches no jobs starts needing it installed; CTR-02's split exists so the adapter is the only importer`
    )
  }

  // Rule 2.
  if (valueImports.length > 0) {
    v.push(
      `${LIBRARY} is imported as a VALUE at the top of ${[...new Set(valueImports)].join(', ')}. A top-level value import loads the library when the module loads, so a host without the peer fails at import rather than at the first dispatch() call, which is EGR-06's class and takes the whole published entry with it. Dropping the word "type" is the entire defect`
    )
  }
  if (ADAPTER in corpus && typeOnly === 0 && dynamic === 0) {
    v.push(
      `the adapter neither type-imports nor dynamically imports ${LIBRARY}, so rule 2 passed over a module that no longer reaches the library at all`
    )
  }

  // Rule 3.
  if (ADAPTER in corpus && dynamic === 0) {
    v.push(
      `no dynamic import('${LIBRARY}') exists. The constructor is reached on demand and memoized, with a .catch(() => null) that turns a missing peer into a refusal at the first dispatch(); without the dynamic import either the library is eager or the adapter is dead`
    )
  }

  // Rule 4.
  if (CONTRACT in corpus) {
    const text = stripComments(corpus[CONTRACT])
    if (/from\s+'[^']+'/.test(text)) {
      const specifiers = [...text.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1])
      v.push(
        `${CONTRACT} imports ${specifiers.join(', ')}. CTR-02's two-file split puts sol's own queue contract in front of the library precisely so this module's import graph is EMPTY, which is what lets a host typecheck against the queue with no peer installed`
      )
    }
  }

  return { violations: v, namers, typeOnly, dynamic }
}

function realCorpus() {
  const corpus = {}
  for (const rel of sources()) {
    corpus[rel] = readFileSync(join(SRC, rel)).toString('utf8')
  }
  return corpus
}

function selfTest() {
  let cases = 0
  let failures = 0
  const say = (name, ok) => {
    cases += 1
    if (!ok) failures += 1
    console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}`)
  }

  const clean = {
    [ADAPTER]: `import type { JobsOptions, Queue } from 'bullmq'\nlet p\nconst load = () => (p ??= import('bullmq').then((m) => m.Queue ?? null).catch(() => null))\n`,
    [CONTRACT]: `export interface TenantQueue {\n  dispatch(id: string): Promise<void>\n}\n`,
    'jobs/unpublished/tenant_job.ts': `import type { TenantQueue } from '../../contracts/queue.js'\n`,
  }

  say('the clean corpus is clean', validate(clean).violations.length === 0)
  say('it finds exactly one namer', validate(clean).namers.length === 1)

  say(
    'a VALUE import of the library at the top is red',
    validate({
      ...clean,
      [ADAPTER]: clean[ADAPTER].replace("import type { JobsOptions, Queue }", 'import { JobsOptions, Queue }'),
    }).violations.some((x) => x.includes('imported as a VALUE'))
  )
  say(
    'a default value import is red too, which the braces rule alone would miss',
    validate({
      ...clean,
      [ADAPTER]: `import Bull from 'bullmq'\n${clean[ADAPTER]}`,
    }).violations.some((x) => x.includes('imported as a VALUE'))
  )
  say(
    'a default TYPE import is admitted',
    validate({
      ...clean,
      [ADAPTER]: `import type Bull from 'bullmq'\n${clean[ADAPTER]}`,
    }).violations.length === 0
  )
  say(
    'a SECOND module naming the library is red',
    validate({
      ...clean,
      'jobs/unpublished/tenant_job.ts': `import type { Queue } from 'bullmq'\n`,
    }).violations.some((x) => x.includes('besides the adapter name'))
  )
  say(
    'the library named only in a COMMENT is not a namer',
    validate({
      ...clean,
      'jobs/unpublished/tenant_job.ts': `// the bullmq adapter owns this\nexport const x = 1\n`,
    }).violations.length === 0
  )
  say(
    "importing sol's OWN adapter module is not naming the library, which the real package refuted first",
    validate({
      ...clean,
      'observability/queue.ts': `import { createQueue } from '../adapters/queue_bullmq.js'\nexport const queue = createQueue()\n`,
    }).violations.length === 0
  )
  say(
    'losing the dynamic import is red',
    validate({
      ...clean,
      [ADAPTER]: `import type { Queue } from 'bullmq'\nexport const q = null\n`,
    }).violations.some((x) => x.includes("no dynamic import('bullmq')"))
  )
  say(
    'an import in the CONTRACT module is red, which is CTR-02s empty graph',
    validate({
      ...clean,
      [CONTRACT]: `import type { JobsOptions } from 'bullmq'\n${clean[CONTRACT]}`,
    }).violations.some((x) => x.includes('two-file split'))
  )
  say(
    'the contract importing anything AT ALL is red, not only the library',
    validate({
      ...clean,
      [CONTRACT]: `import type { Tenant } from '../types/contracts.js'\n${clean[CONTRACT]}`,
    }).violations.some((x) => x.includes('two-file split'))
  )
  say(
    'a corpus naming the library nowhere is red, which is anti-inert',
    validate({ [ADAPTER]: 'export const q = null\n', [CONTRACT]: clean[CONTRACT] }).violations.some(
      (x) => x.includes('names bullmq in code')
    )
  )
  say(
    'a renamed adapter is red rather than silently clean',
    validate({
      'adapters/queue_other.ts': clean[ADAPTER],
      [CONTRACT]: clean[CONTRACT],
    }).violations.some((x) => x.includes('besides the adapter name'))
  )

  const real = validate(realCorpus())
  say('the real package is clean', real.violations.length === 0)
  for (const line of real.violations) console.log(`      ${line}`)
  say('the real package has exactly one namer, which is the adapter', real.namers.length === 1 && real.namers[0] === ADAPTER)

  console.log(`check-queue-stays-lazy --self-test: ${cases} case(s), ${failures} failure(s)`)
  return failures === 0
}

if (import.meta.main) {
  if (process.argv.includes('--self-test')) {
    process.exit(selfTest() ? 0 : 1)
  }
  const out = validate(realCorpus())
  for (const line of out.violations) console.error(`VIOLACION  ${line}`)
  if (out.violations.length === 0) {
    console.log(
      `check-queue-stays-lazy: ${LIBRARY} named by ${out.namers.length} module(s) [${out.namers.join(', ')}], ${out.typeOnly} type-only import(s), ${out.dynamic} dynamic import(s)`
    )
    console.log(
      `check-queue-stays-lazy: the contract's import graph is empty, so a host typechecks against the queue with no peer installed`
    )
  }
  process.exit(out.violations.length === 0 ? 0 : 1)
}
