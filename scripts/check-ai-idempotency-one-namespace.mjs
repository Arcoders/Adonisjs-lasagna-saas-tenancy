#!/usr/bin/env node
// check-ai-idempotency-one-namespace: D9-I1's scannable half, which is who may ask the shared tier.
//
// D9-I1 (N1): "One store, one keyspace, one envelope, and the shared tier is a verdict the seam
// returns rather than a throw the wired cache cannot produce."
//
// WHAT THE TYPES ALREADY DO, so this guard does not claim it. `setShared` and `getShared` are
// REQUIRED members of `AiIdempotencyStore`, so a store built without a deliberate shared-tier answer
// does not compile at any of the thirty-four doubles or the one production adapter, and the verdicts
// are consumed through a total `Record` over a closed array, so a fail-closed write whose only
// detector is a throw has no expression. Neither of those needs a scan.
//
// WHAT NO TYPE REACHES, and it is the part this file is for. Nothing in TypeScript stops a fourth
// caller reaching the shared tier from somewhere that has no business asking, and nothing stops a
// second cache namespace growing beside the first. Both were real: the whole reason D9-I1 rejected
// splitting the keyspace by durability is that `ai_extract_controller` writes an entry with `save`
// and reads the same entry with `lookupDurable`, so two namespaces make every keyed retry a
// permanent miss and a second paid extraction. The guard's subject is therefore the two things the
// invariant's own `Guard` field names.
//
// Three rules:
//
//   1. ONE NAMESPACE RESOLVER. `cacheFor(` appears in `boot/ai_provider.ts` exactly once and only as
//      the sole argument to `bentoIdempotencyStore(`. A second call there is a second namespace, and
//      a bare `cacheFor(tenantId).write(...)` anywhere in `packages/ai/src` is a write that skipped
//      the seam entirely.
//   2. THE SHARED TIER HAS FOUR CALLERS BY NAME. `.setShared(` and `.getShared(` appear in
//      `async/idempotency.ts` only inside `#writeEntry`'s writer `Record`, `#currentEpoch`'s reader
//      `Record`, `#judgeSharedWrite`'s callers and `bumpEpoch`. A fifth caller is a fail-closed
//      promise resting on a detector nobody checked it had.
//   3. THE ADAPTER IS OBTAINABLE. `bentoIdempotencyStore` is an exported function in
//      `async/idempotency_store.ts`, because D9-I1's mutant needs the PRODUCTION adapter over a dead
//      shared layer and an anonymous object literal inside a container factory cannot be obtained by
//      any spec. That was the real reason the first design judged this rail's mutant unrunnable, so
//      a guard that let the adapter slide back inside the closure would let the mutant become
//      unrunnable again with every other gate green.
//
// WHAT THIS CANNOT DO. It constrains CONSTRUCTION and never behaviour, which is the known price of
// the `check-ai-invariant-14` idiom: the adapter is hand written, and an author who makes
// `setShared` answer `{tier: 'shared'}` from a body that wrote nothing passes every rule here. That
// lie now lives in one extracted, spec-reachable function instead of at eleven call sites, which is
// an honest weak mechanism in `00-foundation.md`'s words, and the behavioural half is the
// fault-injection spec plus the mutant corpus.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The three modules this guard reasons about. */
export const PROVIDER_MODULE = 'packages/ai/src/boot/ai_provider.ts'
export const SEAM_MODULE = 'packages/ai/src/async/idempotency.ts'
export const ADAPTER_MODULE = 'packages/ai/src/async/idempotency_store.ts'

/** The adapter factory the provider must go through. */
export const ADAPTER_FACTORY = 'bentoIdempotencyStore'

/**
 * The members of `async/idempotency.ts` admitted to the shared tier, each with its reason.
 *
 * ANCHORED ON THE ENCLOSING MEMBER AND NOT ON A LINE NUMBER, which is the lesson the AI anchor
 * census paid for: sixty of its 183 rows had drifted off their code before anybody looked, so a rule
 * keyed on a line is a rule about a file that has not been edited yet.
 */
export const SHARED_TIER_CALLERS = Object.freeze({
  '#writerFor': "the fail-closed arm of the writer `Record`, which is the whole of D9-I1's repair",
  '#readerFor': "the fail-closed arm of the reader `Record`, so `'0'` means a confirmed absence",
  bumpEpoch: 'the purge seam: it writes the rotation and then asks whether the tier serves it',
})

/** Strip block and line comments, so a mention in prose is never a finding. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/**
 * Which member of a class body a character offset sits in.
 *
 * It reads member openers rather than balancing braces, because a brace counter over a file with
 * template literals and object literals in default arguments is a parser, and a parser that is
 * slightly wrong reports a caller as admitted. Member openers in this file are
 * `  name(`, `  async name(`, `  #name(` and `  async #name(` at exactly two spaces of indent,
 * which is what the class body uses throughout.
 */
export function memberAt(source, offset) {
  const openers = [...source.matchAll(/^ {2}(?:async )?(#?[A-Za-z_][\w]*)\s*(?:<[^>\n]*>)?\(/gm)]
  let found = null
  for (const opener of openers) {
    if (opener.index > offset) break
    found = opener[1]
  }
  return found
}

/** Rule 1: one namespace resolver, reached only through the adapter factory. */
export function checkOneNamespace(files) {
  const problems = []
  const provider = files.find((file) => file.path === PROVIDER_MODULE)
  if (provider === undefined) {
    problems.push(
      `${PROVIDER_MODULE} is not in the scanned set, so this guard would report OK having ` +
        'examined nothing.'
    )
    return problems
  }
  const bare = stripComments(provider.source)
  // MENTIONS AND NOT CALLS, and the first version of this rule counted calls and was wrong in the
  // direction that reports nothing: the resolver is PASSED to the adapter now rather than invoked
  // here, so `cacheFor(` appears zero times in the repaired file and a rule wanting exactly one
  // call was red over the very state it exists to require. Caught by this file's own self-test
  // before it ever ran against the tree, which is the whole reason a guard carries one.
  const mentions = [...bare.matchAll(/\bcacheFor\b/g)]
  const imported = /import\s*\{[^}]*\bcacheFor\b/.test(bare) ? 1 : 0
  const uses = mentions.length - imported
  const throughFactory = [...bare.matchAll(new RegExp(`\\b${ADAPTER_FACTORY}\\(cacheFor\\)`, 'g'))]
  // EVERY USE BOUND TO THE FACTORY, AND NOT A COUNT OF USES, which is the second time this rule has
  // had to stop counting. It admitted exactly one use, and the closing round of 2026-11-20 added a
  // legitimate second one: the `ai_idempotency_shared_tier` doctor check asks the seam's own
  // shared-tier question through the same adapter, so that the check cannot drift from what the seam
  // will see. That is one resolver reached twice through one factory, which is the property this
  // rule is about, where a count said it was two keyspaces. A count is not a rule, and the number
  // that matters is how many uses escape the factory.
  if (uses === 0) {
    problems.push(
      `${PROVIDER_MODULE}: \`cacheFor\` is not used at all, so the idempotency store is built over ` +
        'something else or over nothing, and this rule would report OK over a seam that no longer ' +
        'exists.'
    )
  } else if (throughFactory.length !== uses) {
    problems.push(
      `${PROVIDER_MODULE}: \`cacheFor\` is used ${uses} time(s) and only ${throughFactory.length} ` +
        `of those is \`${ADAPTER_FACTORY}(cacheFor)\`. Every use is handed to the adapter; a site ` +
        'that reaches a namespace directly is a write or a read that skipped the seam, and two ' +
        'resolvers in one process are two keyspaces whose entries cannot see each other.'
    )
  }
  for (const file of files) {
    if (file.path === PROVIDER_MODULE) continue
    if (/\bcacheFor\b/.test(stripComments(file.source))) {
      problems.push(
        `${file.path}: calls \`cacheFor(\`, and the one sanctioned call site is ` +
          `${PROVIDER_MODULE}. The eager kernel barrel is imported there and nowhere else in this ` +
          'package, and a second namespace built elsewhere is outside the one keyspace D9-I1 is about.'
      )
    }
  }
  return problems
}

/** Rule 2: the shared tier has four callers and they are named. */
export function checkSharedTierCallers(files) {
  const problems = []
  const seam = files.find((file) => file.path === SEAM_MODULE)
  if (seam === undefined) {
    problems.push(
      `${SEAM_MODULE} is not in the scanned set, so this guard would report OK having examined ` +
        'nothing.'
    )
    return problems
  }
  const bare = stripComments(seam.source)
  const admitted = Object.keys(SHARED_TIER_CALLERS)
  const seen = new Set()
  for (const hit of bare.matchAll(/\.(setShared|getShared)\(/g)) {
    const member = memberAt(bare, hit.index)
    if (member === null) {
      problems.push(
        `${SEAM_MODULE}: \`.${hit[1]}(\` is called outside any class member, so no rule here can ` +
          'say who may do it. D9-I1 admits four members by name.'
      )
      continue
    }
    if (!admitted.includes(member)) {
      problems.push(
        `${SEAM_MODULE}: \`${member}\` calls \`.${hit[1]}(\` and is not one of the admitted ` +
          `members (${admitted.join(', ')}). A fail-closed promise made anywhere else rests on a ` +
          'detector nobody has checked it has; if this member really owns one, add it here with ' +
          'its reason rather than widening the rule.'
      )
    }
    seen.add(member)
  }
  // Both directions. An admitted member that stopped calling is the shape every census in this
  // repository has been caught by: a rule that only forbids goes green when its subject leaves.
  for (const member of admitted) {
    if (!seen.has(member)) {
      problems.push(
        `${SEAM_MODULE}: \`${member}\` is admitted to the shared tier and calls neither ` +
          '`.setShared(` nor `.getShared(`. Either the repair moved and this row moves with it, ' +
          `or the detector is gone and the promise is not: ${SHARED_TIER_CALLERS[member]}.`
      )
    }
  }
  return problems
}

/** Rule 3: the production adapter is an exported function a spec can obtain. */
export function checkAdapterIsObtainable(files) {
  const problems = []
  const adapter = files.find((file) => file.path === ADAPTER_MODULE)
  if (adapter === undefined) {
    problems.push(
      `${ADAPTER_MODULE} is missing. D9-I1's mutant needs the PRODUCTION adapter over a dead ` +
        'shared layer, and an anonymous object literal inside a container factory cannot be ' +
        'obtained by any spec, which is why the first design judged that mutant unrunnable.'
    )
    return problems
  }
  const bare = stripComments(adapter.source)
  if (!new RegExp(`export function ${ADAPTER_FACTORY}\\(`).test(bare)) {
    problems.push(
      `${ADAPTER_MODULE}: no \`export function ${ADAPTER_FACTORY}(\`. The adapter has to be ` +
        'obtainable by name or the fault-injection spec is testing a fake of the seam it exists ' +
        'to measure.'
    )
  }
  for (const method of ['setShared', 'getShared']) {
    if (!new RegExp(`${method}\\(`).test(bare)) {
      problems.push(
        `${ADAPTER_MODULE}: does not implement \`${method}\`. This file is the one place the ` +
          "kernel's cache vocabulary is mapped into this package's, so a missing half is a tier " +
          'that cannot be reported.'
      )
    }
  }
  return problems
}

/** All three rules over one corpus. */
export function auditOneNamespace(files) {
  return [
    ...checkOneNamespace(files),
    ...checkSharedTierCallers(files),
    ...checkAdapterIsObtainable(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D9-I1)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditOneNamespace(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-idempotency-one-namespace: ${problems.length} D9-I1 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-idempotency-one-namespace: OK (${files.length} AI source file(s); one namespace ` +
      `resolver through ${ADAPTER_FACTORY}, ${Object.keys(SHARED_TIER_CALLERS).length} admitted ` +
      'shared-tier callers held in both directions, adapter obtainable).'
  )
}

function selfTest() {
  let pass = 0
  let fail = 0
  const check = (label, ok) => {
    if (ok) pass++
    else {
      fail++
      console.error(`  FAIL ${label}`)
    }
  }

  const provider = (body) => ({ path: PROVIDER_MODULE, source: body })
  const seam = (body) => ({ path: SEAM_MODULE, source: body })
  const adapter = (body) => ({ path: ADAPTER_MODULE, source: body })

  const goodProvider = provider(
    'const store: AiIdempotencyStore = bentoIdempotencyStore(cacheFor)\n'
  )
  const goodSeam = seam(
    'class S {\n' +
      '  #writerFor(policy) {\n    return store.setShared(t, k, v, ttl)\n  }\n' +
      '  #readerFor(policy) {\n    return store.getShared(t, k)\n  }\n' +
      '  async bumpEpoch(t) {\n' +
      '    await this.#store.setShared(t, K, e, ttl)\n' +
      '    await this.#store.getShared(t, K)\n  }\n' +
      '}\n'
  )
  const goodAdapter = adapter(
    `export function ${ADAPTER_FACTORY}(namespaceFor) {\n` +
      '  return { async getShared() {}, async setShared() {} }\n}\n'
  )
  const clean = [goodProvider, goodSeam, goodAdapter]

  check('the clean corpus passes every rule', auditOneNamespace(clean).length === 0)

  // Rule 1.
  check(
    '1 a second cacheFor OUTSIDE the factory fails',
    checkOneNamespace([
      provider('bentoIdempotencyStore(cacheFor)\nconst other = cacheFor(id).write(k, v)\n'),
    ]).some((p) => p.includes('only 1 of those'))
  )
  check(
    '1 A SECOND USE THROUGH THE FACTORY PASSES, which a count refused',
    checkOneNamespace([
      provider(
        'const store = bentoIdempotencyStore(cacheFor)\n' +
          'doctor.register(check(() => bentoIdempotencyStore(cacheFor).hasSharedTier(id)))\n'
      ),
    ]).length === 0
  )
  check(
    '1 ANTI-INERT: no use at all fails rather than passing over nothing',
    checkOneNamespace([provider('const store = somethingElse()\n')]).some((p) =>
      p.includes('not used at all')
    )
  )
  check(
    '1 cacheFor NOT handed to the factory fails',
    checkOneNamespace([provider('const store = { get: (t) => cacheFor(t).read(k) }\n')]).some((p) =>
      p.includes('only 0 of those')
    )
  )
  check(
    '1 cacheFor in another module fails',
    checkOneNamespace([
      goodProvider,
      { path: 'packages/ai/src/chat/x.ts', source: 'await cacheFor(t).write(k, v)\n' },
    ]).some((p) => p.includes('one sanctioned call site'))
  )
  check(
    '1 ANTI-INERT: the provider missing from the set fails rather than passing over nothing',
    checkOneNamespace([goodSeam]).some((p) => p.includes('examined nothing'))
  )
  check(
    '1 a cacheFor inside a COMMENT is not a call',
    checkOneNamespace([
      provider('bentoIdempotencyStore(cacheFor)\n// cacheFor(id) used to be called here\n'),
    ]).length === 0
  )

  // Rule 2.
  check('2 the four admitted members pass', checkSharedTierCallers([goodSeam]).length === 0)
  check(
    '2 A FIFTH CALLER FAILS, which is the rule that matters',
    checkSharedTierCallers([
      seam(
        goodSeam.source.replace(
          '  async bumpEpoch(t) {',
          '  async saveDurable(t) {\n    await this.#store.setShared(t, k, v, ttl)\n  }\n' +
            '  async bumpEpoch(t) {'
        )
      ),
    ]).some((p) => p.includes('saveDurable'))
  )
  check(
    '2 BOTH DIRECTIONS: an admitted member that stopped calling fails',
    checkSharedTierCallers([
      seam(
        goodSeam.source
          .replace('    await this.#store.setShared(t, K, e, ttl)\n', '')
          .replace('    await this.#store.getShared(t, K)\n', '')
      ),
    ]).some((p) => p.includes('bumpEpoch') && p.includes('calls neither'))
  )
  check(
    '2 a call in a COMMENT is not a call',
    checkSharedTierCallers([
      seam(goodSeam.source.replace('}\n', '  async other() {\n    // .setShared( is named here\n  }\n}\n')),
    ]).length === 0
  )
  check(
    '2 ANTI-INERT: the seam missing from the set fails',
    checkSharedTierCallers([goodProvider]).some((p) => p.includes('examined nothing'))
  )

  // Rule 3.
  check('3 an exported factory passes', checkAdapterIsObtainable([goodAdapter]).length === 0)
  check(
    '3 THE ADAPTER BACK INSIDE THE FACTORY FAILS, which is the mutant going unrunnable again',
    checkAdapterIsObtainable([goodProvider]).some((p) => p.includes('unrunnable'))
  )
  check(
    '3 a factory that is not exported fails',
    checkAdapterIsObtainable([
      adapter(`function ${ADAPTER_FACTORY}(n) {\n  return { getShared() {}, setShared() {} }\n}\n`),
    ]).some((p) => p.includes('obtainable by name'))
  )
  check(
    '3 an adapter missing setShared fails',
    checkAdapterIsObtainable([
      adapter(`export function ${ADAPTER_FACTORY}(n) {\n  return { async getShared() {} }\n}\n`),
    ]).some((p) => p.includes('setShared'))
  )
  check(
    '3 an export inside a COMMENT is not an export',
    checkAdapterIsObtainable([
      adapter(`// export function ${ADAPTER_FACTORY}(n) {}\nconst x = 1\n`),
    ]).some((p) => p.includes('obtainable by name'))
  )

  // memberAt, which every rule-2 finding rests on.
  check(
    'memberAt attributes an offset to the member it sits in',
    memberAt(goodSeam.source, goodSeam.source.indexOf('getShared(t, K)')) === 'bumpEpoch'
  )
  check(
    'memberAt answers null before the first member',
    memberAt(goodSeam.source, 0) === null
  )

  check(
    'the rules report together',
    // THREE: the missing provider, the missing seam and the missing adapter, one per rule, which
    // is the count derived rather than guessed.
    auditOneNamespace([]).length === 3
  )

  console.log(`check-ai-idempotency-one-namespace self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
