#!/usr/bin/env node
// check-ai-principal-mac: A7's scheme half, which is the half that has to land FIRST.
//
// A7 of `09-audit-chain.md` (D6-I7): "A principal digest that is not a tenant-scoped keyed MAC is
// not assignable to an audit row." This gate holds the part of it that ships before the algorithm
// does, under the fix-order row the invariant carries: `VectorStoreService.deleteByActor` and
// `countByActor` select rows by the STORED digest and `tenant:ai:purge --principal` re-derives the
// selector at call time, so swapping the derivation first makes every GDPR erasure match zero rows
// and report success. Fail-open, silent, and strictly worse than the correlation defect A7 closes.
//
// WHAT THE TYPES ALREADY DO, so that this gate is not a second copy of them. `PrincipalMac` has no
// inhabitants outside `audit_seam.ts`, so a bare digest is not assignable to `AiAuditRow`,
// `AiAuditEntry`, the six audit events or the action binding; `AiAuditRow.hashVersion` is required,
// so a row built without a deliberate version does not compile; and `purgeUser`, `deleteByActor`
// and `countByActor` take `readonly string[]`, so handing one digest where the selector set
// belongs does not compile either. None of that needs a scan and none of it is repeated here.
//
// WHAT A SCAN IS FOR is the five things the compiler cannot see.
//
//   1. THE CAST, which is the one thing a brand cannot refuse. A7 names it by hand: assign a bare
//      digest in `ai_chat_controller.ts`, and then again with `as PrincipalMac`. Banned outside the
//      minting module for both brands, `as unknown as` included, and held in BOTH directions: a
//      module that mints nothing is not the mint.
//
//   2. THE OLD NAME IS GONE. `hashAuditPrincipal` was the unkeyed, tenant-blind digest, and a
//      reintroduction of it is a second derivation nothing records a version for. Fifteen call
//      sites across eleven files moved; the rule is that none of them comes back.
//
//   3. THE REGISTRY IS TOTAL AND IS THE ONLY DERIVATION. `AI_PRINCIPAL_DERIVATIONS` must carry an
//      entry per member of `AI_PRINCIPAL_HASH_VERSIONS` and the minters must read it rather than
//      spelling a hash of their own. A minter with an inline `createHash` is a derivation no
//      version names, which is exactly the state A7 exists to leave behind.
//
//   4. THE STAMP COMES FROM THE CONSTANT. `hashVersion:` in `src` is either
//      `AI_PRINCIPAL_HASH_VERSION` or a read of what a row STORED. A literal there is how a row
//      ends up claiming a derivation that did not produce its digest, and that is the one
//      disagreement the version scheme cannot survive: an erasure selector derived under the
//      claimed version stops matching the row.
//
//   5. THE SELECTOR IS THE SET. The two user-scoped purge rows must be driven from the selector
//      union's `principalHashes`, never from an array built at the call site: `[currentDigest]`
//      typechecks and erases exactly one generation of rows while reporting the whole erasure
//      done. This is the rule that makes rule 4's column mean something.
//
// WHAT IT CANNOT DO: it reads text with comments stripped, so a derivation reached through a
// dynamic property, or a digest laundered through a function typed `string` and then minted by the
// seam's own `storedPrincipalMac`, is outside it. `storedPrincipalMac` is deliberately open, and
// its docblock says why: `rowFromDb` admits what a table handed back, and normalizing there would
// mask at verify time the divergence the chain exists to catch. What that leaves is a value a
// caller claims came out of a table, which is a narrower lie than a digest a caller computed.
//
// `readFileSync`-based with a NUL-byte case, because `config/constants.ts` carries two literal NULs
// and GNU grep calls such a file binary, printing no lines while a count still answers.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The one module that may mint either brand, and the only home of a derivation. */
export const SEAM_MODULE = 'packages/ai/src/audit/audit_seam.ts'

/** The module that owns the two user-scoped purge rows rule 5 reads. */
export const PURGE_MODULE = 'packages/ai/src/compliance/ai_compliance_service.ts'

/** The two brands, as a cast would spell them. */
export const BRANDS = ['PrincipalMac', 'SourceMac']

/** The name A7 retires. Its return was unkeyed and tenant-blind, and nothing versioned it. */
export const RETIRED_NAME = 'hashAuditPrincipal'

/** The stamp, and the only expression `src` may stamp it from. */
export const STAMP_FIELD = 'hashVersion:'

/** What a stamp may read: the current constant, or what a row stored. */
export const STAMP_SOURCES = ['AI_PRINCIPAL_HASH_VERSION', 'hashVersionFromDb(', 'readHashVersion(']

/** The selector-set calls rule 5 holds, with the argument each one must be given. */
export const SELECTOR_CALLS = ['deleteByActor(', 'purgeUser(', 'countByActor(']

/** A method SIGNATURE rather than a call: it says what a store accepts and hands over nothing. */
export const SIGNATURE = new RegExp(String.raw`\)\s*:\s*Promise<`)

/** Strip block and line comments, so a mention in prose is never a finding. */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/** Every 1-indexed line of `source` carrying `needle`, comments stripped. */
export function linesOf(source, needle) {
  const found = []
  stripComments(source)
    .split('\n')
    .forEach((text, index) => {
      if (text.includes(needle)) found.push(index + 1)
    })
  return found
}

/** The spans rule 3 admits a digest primitive inside, and the primitives it looks for. */
export const DERIVATION_REGISTRY = 'AI_PRINCIPAL_DERIVATIONS'
export const LABEL_MINTER = 'export function auditLabelDigest'
export const KEY_DERIVATION = 'function requirePrincipalMacKey'

/**
 * The two spellings a derivation can have here.
 *
 * `createHmac` joined this list with version 2, and the reason is the rule rather than symmetry:
 * a minter that keys its own HMAC is as much a derivation no version names as one that hashes.
 * `hkdfSync` is deliberately absent: it expands key MATERIAL into a key and produces no digest a
 * row could carry, and the one function that calls it is an admitted span.
 */
export const DIGEST_PRIMITIVES = ["createHash('sha256')", "createHmac('sha256'"]
/**
 * The 1-indexed line span of the braced body that follows `needle`, or null when there is none.
 *
 * A SPAN RATHER THAN A WINDOW, and that is the sharpest thing this gate own self-test taught.
 * Rule 3's first version admitted any digest within eight lines of the registry, so the plant it
 * exists to catch, a minter hashing for itself, landed INSIDE that window and the case went green
 * over the exact defect. A fixed window is the same mistake `check-ai-chain-verify.mjs` made
 * about a comment block, which makes it twice measured in this rail.
 */
export function bracedSpan(source, needle) {
  const lines = stripComments(source).split(String.fromCharCode(10))
  const start = lines.findIndex((text) => text.includes(needle))
  if (start < 0) return null
  let depth = 0
  let opened = false
  for (let index = start; index < lines.length; index += 1) {
    for (const char of lines[index]) {
      if (char === '{') {
        depth += 1
        opened = true
      } else if (char === '}') depth -= 1
    }
    if (opened && depth <= 0) return { from: start + 1, to: index + 1 }
  }
  return opened ? { from: start + 1, to: lines.length } : null
}

/** Whether a 1-indexed line sits inside a span `bracedSpan` returned. */
export function inSpan(line, span) {
  return span !== null && line >= span.from && line <= span.to
}
/** Rule 1: the cast is banned outside the seam, and the seam is the mint. */
export function checkBrandsAreMinted(files) {
  const problems = []
  let mints = 0
  let sawSeam = false
  const patterns = BRANDS.map((brand) => ({
    brand,
    direct: new RegExp(`as\\s+${brand}\\b`),
    laundered: new RegExp(`as\\s+unknown\\s+as\\s+${brand}\\b`),
  }))
  for (const file of files) {
    const isSeam = file.path === SEAM_MODULE
    if (isSeam) sawSeam = true
    stripComments(file.source)
      .split('\n')
      .forEach((text, index) => {
        for (const { brand, direct, laundered } of patterns) {
          if (!direct.test(text) && !laundered.test(text)) continue
          if (isSeam) {
            mints += 1
            continue
          }
          problems.push(
            `${file.path}:${index + 1} casts to ${brand} outside ${SEAM_MODULE}. A7 names this as ` +
              `the cheapest escape from the compile error the brand produces, by hand and in ` +
              `\`ai_chat_controller.ts\`, so the invariant does not exist without this rule`
          )
        }
      })
  }
  if (!sawSeam) {
    problems.push(
      `${SEAM_MODULE} is not among the scanned files, so this rule has no subject and reports ` +
        `nothing rather than nothing being wrong. Either the module moved, in which case ` +
        `SEAM_MODULE moves with it in the same commit, or it is new and unstaged: every gate here ` +
        `reads git ls-files`
    )
    return problems
  }
  if (mints === 0) {
    problems.push(
      `${SEAM_MODULE} never writes either brand, so nothing in this package can hold one and the ` +
        `ban above forbids a shape nothing produces. A choke with nothing going through it is not ` +
        `a choke`
    )
  }
  return problems
}

/** Rule 2: the retired name does not come back. */
export function checkRetiredNameIsGone(files) {
  const problems = []
  for (const file of files) {
    for (const line of linesOf(file.source, RETIRED_NAME)) {
      problems.push(
        `${file.path}:${line} names \`${RETIRED_NAME}\`, which A7 retired. Its digest was unkeyed ` +
          `and tenant-blind, so one person carried one value across every tenant on the box, and ` +
          `nothing recorded which derivation produced it. Use \`auditPrincipalMac(tenantId, ...)\`, ` +
          `or \`auditLabelDigest\` where the subject is the host's own vocabulary rather than a person`
      )
    }
  }
  return problems
}

/** The version members the seam declares, read off `AI_PRINCIPAL_HASH_VERSIONS`. */
export function declaredVersions(seamSource) {
  const found = stripComments(seamSource).match(
    /AI_PRINCIPAL_HASH_VERSIONS\s*=\s*\[([^\]]*)\]\s*as\s+const/
  )
  if (found === null) return null
  return found[1]
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
}

/** The registry keys the seam declares, read off `AI_PRINCIPAL_DERIVATIONS`. */
export function registryKeys(seamSource) {
  const text = stripComments(seamSource)
  const at = text.indexOf('AI_PRINCIPAL_DERIVATIONS')
  if (at < 0) return null
  const open = text.indexOf('{', at)
  if (open < 0) return null
  let depth = 0
  let end = -1
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === '{') depth += 1
    else if (text[index] === '}') {
      depth -= 1
      if (depth === 0) {
        end = index
        break
      }
    }
  }
  if (end < 0) return null
  const body = text.slice(open + 1, end)
  return [...body.matchAll(/(^|\n)\s*(\d+)\s*:/g)].map((hit) => hit[2])
}

/** Rule 3: the registry answers for every version, and the minters read it. */
export function checkRegistryIsTotal(files) {
  const problems = []
  const seam = files.find((file) => file.path === SEAM_MODULE)
  if (seam === undefined) return problems
  const versions = declaredVersions(seam.source)
  const keys = registryKeys(seam.source)
  if (versions === null || versions.length === 0) {
    problems.push(
      `${SEAM_MODULE} declares no \`AI_PRINCIPAL_HASH_VERSIONS\` list this rule can read. The ` +
        `vocabulary is what makes a selector set derivable rather than a list somebody maintains`
    )
    return problems
  }
  if (keys === null) {
    problems.push(
      `${SEAM_MODULE} declares no \`AI_PRINCIPAL_DERIVATIONS\` record this rule can read, so no ` +
        `version names a derivation and the versions above are decoration`
    )
    return problems
  }
  const missing = versions.filter((version) => !keys.includes(version))
  const extra = keys.filter((key) => !versions.includes(key))
  if (missing.length > 0 || extra.length > 0) {
    problems.push(
      `${SEAM_MODULE}: the derivation registry and the version vocabulary disagree. ` +
        `versions=[${versions.join(', ')}] registry=[${keys.join(', ')}]. A version with no ` +
        `derivation is a selector that cannot be derived, and a derivation no version names is a ` +
        `digest no row can be interpreted by`
    )
  }
  const inlineHash = DIGEST_PRIMITIVES.flatMap((primitive) => linesOf(seam.source, primitive))
  const registry = bracedSpan(seam.source, DERIVATION_REGISTRY)
  const label = bracedSpan(seam.source, LABEL_MINTER)
  const keyDerivation = bracedSpan(seam.source, KEY_DERIVATION)
  for (const line of inlineHash) {
    if (inSpan(line, registry) || inSpan(line, label) || inSpan(line, keyDerivation)) continue
    problems.push(
      `${SEAM_MODULE}:${line} spells a digest outside \`AI_PRINCIPAL_DERIVATIONS\` and outside ` +
        `\`auditLabelDigest\`. A minter that hashes for itself is a derivation no version names, ` +
        `which is the state A7 exists to leave behind`
    )
  }
  return problems
}

/**
 * A line that DECLARES the field rather than stamping it: the row type, the export type, a
 * fixture's annotation. Rule 4 skips these, and the distinction is the first thing this gate's own
 * first run taught: three of its four findings were declarations, which say what TYPE the field
 * has and never what VALUE it gets.
 *
 * Plain string tests rather than a pattern, because the four spellings are the four this package
 * has and a reader can check that by eye.
 */
export function isVersionDeclaration(text) {
  return (
    text.includes('readonly hashVersion:') ||
    text.includes('hashVersion: number') ||
    text.includes('hashVersion: AiPrincipalHashVersion') ||
    text.includes('hashVersion: AiAuditRow[')
  )
}

/**
 * A stamp that COPIES what a row already carries, as `rowFromDb` and the export mapper do.
 *
 * Admitted, and the reason is the scheme itself: those are reads of a STORED version, which is the
 * whole thing this commit exists to preserve. Holding them to the current constant would make the
 * export re-label every historical row as today's derivation, which is the exact lie rule 4 is
 * written to prevent, arrived at from the other direction.
 */
export function isStoredVersionCopy(text) {
  return text.includes('.hashVersion')
}

/** Rule 4: the stamp is the constant, or a read of what a row stored. */
export function checkStampComesFromTheConstant(files) {
  const problems = []
  let stamps = 0
  for (const file of files) {
    stripComments(file.source)
      .split('\n')
      .forEach((text, index) => {
        if (!text.includes(STAMP_FIELD)) return
        if (isVersionDeclaration(text)) return
        stamps += 1
        if (STAMP_SOURCES.some((source) => text.includes(source))) return
        if (isStoredVersionCopy(text)) return
        problems.push(
          `${file.path}:${index + 1} stamps \`${STAMP_FIELD}\` from something other than ` +
            `${STAMP_SOURCES.join(' / ')}. A literal here is how a row claims a derivation that ` +
            `did not produce its digest, and an erasure selector derived under the claimed ` +
            `version then matches nothing while reporting success`
        )
      })
  }
  if (stamps === 0) {
    problems.push(
      `no file stamps \`${STAMP_FIELD}\` at all, so either the version stopped travelling with ` +
        `the row or this rule lost its subject. Both readings are findings: the column is NOT ` +
        `NULL and the writer binds it`
    )
  }
  return problems
}

/** Rule 5: the user-scoped purge rows pass the selector SET, derived rather than built. */
export function checkSelectorIsTheSet(files) {
  const problems = []
  const purge = files.find((file) => file.path === PURGE_MODULE)
  if (purge === undefined) {
    problems.push(
      `${PURGE_MODULE} is not among the scanned files, so rule 5 has no subject. The purge store ` +
        `registry is where a selector set becomes a selector, and a rule with no subject reports ` +
        `nothing rather than nothing being wrong`
    )
    return problems
  }
  const lines = stripComments(purge.source).split('\n')
  let passes = 0
  lines.forEach((text, index) => {
    if (!SELECTOR_CALLS.some((call) => text.includes(call))) return
    // A SIGNATURE is not a call, and the gate's own first run reported one as a violation. The
    // seam interface declares `purgeUser(tenantId, principalHashes): Promise<number>` in this
    // very module, which says what a store must accept and hands nothing to anything.
    if (SIGNATURE.test(text)) return
    if (text.includes('principalHashes')) {
      passes += 1
      return
    }
    // The argument may sit on any line up to the call's close, which is where prettier puts it
    // once the expression passes the print width. A ONE-LINE lookahead was the first version and
    // its own case caught it: `deleteByActor(` with `sel.tenant,` beneath it puts the selector
    // two lines down, and the rule reported a correct call as a violation.
    let closed = false
    for (let ahead = index + 1; ahead < lines.length && ahead <= index + 6 && !closed; ahead += 1) {
      const lookahead = lines[ahead] ?? ''
      if (lookahead.includes('principalHashes')) {
        passes += 1
        return
      }
      if (lookahead.includes(')')) closed = true
    }
    if (text.includes('(') && /\bsel\.(tenant|source)\b/.test(text) && !text.includes('Actor')) {
      return
    }
    problems.push(
      `${PURGE_MODULE}:${index + 1} hands a user-scoped erasure something other than the ` +
        `selector's \`principalHashes\`. An array built at the call site typechecks and erases ` +
        `exactly one generation of rows while the summary says ok, which is the fail-open A7's ` +
        `fix-order row is about`
    )
  })
  if (passes === 0) {
    problems.push(
      `${PURGE_MODULE} passes \`principalHashes\` to no erasure at all, so either the per-user ` +
        `rows stopped reaching their stores or the selector union lost the member. The first is ` +
        `the defect T7 closed and the second is the one A7 opened`
    )
  }
  return problems
}

/** The provider, which is the one place that may install key material. */
export const PROVIDER_MODULE = 'packages/ai/src/boot/ai_provider.ts'

/** The call rule 6 looks for inside the boot body. */
export const INSTALLER_CALL = 'installPrincipalMacKey('

/**
 * Rule 6: the material is installed at BOOT and its absence REFUSES, which is A7's fail-closed
 * edge and the one place in the rail where additive was not available.
 *
 * Three things a type cannot see. The installer is CALLED from `boot`, because a keyring nothing
 * installs leaves every digest throwing on a correctly configured host. The absence routes
 * through `failAiConfig`, because a `console.warn` and a continue is how a deployment ends up
 * writing rows under a version whose key it does not have. And the installer is the SEAM
 * function rather than a second one, since `audit_seam.ts`'s keyring is module state and a
 * second writer of it is a second answer to which key this process MACs under.
 */
export function checkBootInstallsTheKey(files) {
  const problems = []
  const provider = files.find((file) => file.path === PROVIDER_MODULE)
  if (provider === undefined) {
    problems.push(
      `${PROVIDER_MODULE} is not among the scanned files, so rule 6 has no subject and reports ` +
        `nothing rather than nothing being wrong`
    )
    return problems
  }
  const source = stripComments(provider.source)
  if (!source.includes('installAiPrincipalMacKeyring(')) {
    problems.push(
      `${PROVIDER_MODULE} never calls \`installAiPrincipalMacKeyring\`, so no process installs ` +
        `key material and every keyed derivation throws on a correctly configured host. The ` +
        `keyring is module state in the seam and the provider is the one writer of it`
    )
  }
  if (!source.includes('failAiConfig(')) {
    problems.push(
      `${PROVIDER_MODULE} does not refuse through \`failAiConfig\`, so an absent key is a ` +
        `warning at most. A7 calls this the one place in the rail where additive is not ` +
        `available: a host that boots without material writes rows nobody can erase under a ` +
        `version whose key it does not have`
    )
  }
  // INSIDE THE BOOT BODY, which is the correction this arm needed: its first version compared
  // line numbers, so `function installPrincipalMacKey(` matched before `async boot(app)` and the
  // installer's own DEFINITION was reported as a call made too early. That is the same
  // declaration-versus-use confusion rule 4 met, in the same gate, which is why both say so.
  const boot = bracedSpan(provider.source, 'async boot(app)')
  const calls = linesOf(provider.source, INSTALLER_CALL).filter((line) => inSpan(line, boot))
  if (boot === null) {
    problems.push(
      `${PROVIDER_MODULE} has no \`async boot(app)\` body this rule can read, so where the key material is installed is not a question it can answer`
    )
  } else if (calls.length === 0) {
    problems.push(
      `${PROVIDER_MODULE} does not call \`${INSTALLER_CALL}\` inside \`boot\`. Installing it anywhere else means a process that resolved a service before boot derives under no material, and the first row written that way is the one nobody can erase later`
    )
  }
  return problems
}
/** Every rule, over one file set. */
export function auditPrincipalMacScheme(files) {
  return [
    ...checkBrandsAreMinted(files),
    ...checkRetiredNameIsGone(files),
    ...checkRegistryIsTotal(files),
    ...checkStampComesFromTheConstant(files),
    ...checkSelectorIsTheSet(files),
    ...checkBootInstallsTheKey(files),
  ]
}

function readTracked() {
  return trackedFiles(repoRoot, {
    subject: 'ai src (A7, the principal MAC scheme)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))
}

function run() {
  const files = readTracked()
  const problems = auditPrincipalMacScheme(files)
  for (const problem of problems) console.log(`VIOLATION  ${problem}`)
  if (problems.length > 0) {
    console.log(`check-ai-principal-mac: ${problems.length} violation(s).`)
    process.exit(1)
  }
  const seam = files.find((file) => file.path === SEAM_MODULE)
  const versions = seam === undefined ? [] : (declaredVersions(seam.source) ?? [])
  console.log(
    `check-ai-principal-mac: OK (${files.length} file(s); ${versions.length} live derivation(s), ` +
      `both brands minted only in the seam, every stamp from the constant, and the erasure asks ` +
      `with the set).`
  )
}

function selfTest() {
  let pass = 0
  let fail = 0
  const check = (what, ok, detail = '') => {
    if (ok) pass += 1
    else fail += 1
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? ` :: ${detail}` : ''}`)
  }
  const one = (problems) => problems.length === 1

  const SEAM_BODY =
    'export const AI_PRINCIPAL_HASH_VERSIONS = [1] as const\n' +
    'export const AI_PRINCIPAL_DERIVATIONS = {\n' +
    "  1: (_tenantId, value) => createHash('sha256').update(value, 'utf8').digest('hex'),\n" +
    '}\n' +
    'export function auditPrincipalMac(tenantId, principal) {\n' +
    '  return AI_PRINCIPAL_DERIVATIONS[AI_PRINCIPAL_HASH_VERSION](tenantId, principal) as PrincipalMac\n' +
    '}\n' +
    'export function auditSourceMac(tenantId, source) {\n' +
    '  return AI_PRINCIPAL_DERIVATIONS[AI_PRINCIPAL_HASH_VERSION](tenantId, source) as SourceMac\n' +
    '}\n'
  const seam = (body) => ({ path: SEAM_MODULE, source: body ?? SEAM_BODY })
  const purge = (body) => ({
    path: PURGE_MODULE,
    source:
      body ??
      '      user: (deps, sel) => deps.actionLedger.purgeUser(sel.tenant.id, sel.principalHashes),\n' +
        '      user: (deps, sel) => deps.vectorStore.deleteByActor(sel.tenant, sel.principalHashes),\n',
  })
  const sink = (body) => ({
    path: 'packages/ai/src/audit/audit_sinks.ts',
    source: body ?? '      hashVersion: AI_PRINCIPAL_HASH_VERSION,\n',
  })
  const controller = (body = '  const principalHash = auditPrincipalMac(tenant.id, principal)\n') => ({
    path: 'packages/ai/src/chat/ai_chat_controller.ts',
    source: body,
  })
  const clean = [seam(), purge(), sink(), controller()]

  // ---- The reader ------------------------------------------------------------------------------
  check('the line reader finds a hit', linesOf('a\nas PrincipalMac\n', 'PrincipalMac')[0] === 2)
  check(
    'a hit inside a line comment is not a finding',
    linesOf('// as PrincipalMac\n', 'PrincipalMac').length === 0
  )
  check(
    'a hit inside a block comment is not a finding',
    linesOf('/*\n as PrincipalMac\n*/\n', 'PrincipalMac').length === 0
  )
  check(
    'a NUL byte does not stop the reader, which a shell grep would',
    linesOf(`const a = 1\u0000\nas PrincipalMac\n`, 'PrincipalMac').length === 1
  )

  // ---- Rule 1 ----------------------------------------------------------------------------------
  check('1 the clean tree passes', checkBrandsAreMinted(clean).length === 0)
  check(
    '1 a cast in the chat controller is a finding, which is the plant A7 names by hand',
    (() => {
      const problems = checkBrandsAreMinted([
        ...clean,
        controller('  const principalHash = digest as PrincipalMac\n'),
      ])
      return one(problems) && problems[0].includes('cheapest escape')
    })()
  )
  check(
    '1 the laundered cast is a finding too',
    one(
      checkBrandsAreMinted([
        ...clean,
        controller('  const h = digest as unknown as PrincipalMac\n'),
      ])
    )
  )
  check(
    '1 a SourceMac cast outside the seam is a finding, because both brands are the row',
    one(checkBrandsAreMinted([...clean, controller('  const s = d as SourceMac\n')]))
  )
  check(
    '1 an ABSENT seam is a finding rather than a clean run, which a plant taught this bundle',
    (() => {
      const problems = checkBrandsAreMinted([purge(), sink(), controller()])
      return one(problems) && problems[0].includes('git ls-files')
    })()
  )
  check(
    '1 a seam that mints NOTHING is a finding, so the ban cannot be satisfied by deletion',
    (() => {
      const problems = checkBrandsAreMinted([
        seam('export const AI_PRINCIPAL_HASH_VERSIONS = [1] as const\n'),
        purge(),
        sink(),
        controller(),
      ])
      return one(problems) && problems[0].includes('not a choke')
    })()
  )

  // ---- Rule 2 ----------------------------------------------------------------------------------
  check('2 the clean tree passes', checkRetiredNameIsGone(clean).length === 0)
  check(
    '2 the retired name coming back is a finding, wherever it comes back',
    (() => {
      const problems = checkRetiredNameIsGone([
        ...clean,
        controller('  const h = hashAuditPrincipal(principal)\n'),
      ])
      return one(problems) && problems[0].includes('tenant-blind')
    })()
  )
  check(
    '2 a mention in a comment is not a finding, so a docblock may still explain the rename',
    checkRetiredNameIsGone([
      ...clean,
      controller('  // hashAuditPrincipal is what this used to call\n'),
    ]).length === 0
  )

  // ---- Rule 3 ----------------------------------------------------------------------------------
  check('3 the clean tree passes', checkRegistryIsTotal(clean).length === 0)
  check('3 the version reader reads the list', declaredVersions(SEAM_BODY)?.join() === '1')
  check('3 the registry reader reads the keys', registryKeys(SEAM_BODY)?.join() === '1')
  check(
    '3 a version with no derivation is a finding',
    (() => {
      const problems = checkRegistryIsTotal([
        seam(SEAM_BODY.replace('[1] as const', '[1, 2] as const')),
        purge(),
        sink(),
        controller(),
      ])
      return one(problems) && problems[0].includes('cannot be derived')
    })()
  )
  check(
    '3 a derivation no version names is a finding too, in the other direction',
    one(
      checkRegistryIsTotal([
        seam(
          SEAM_BODY.replace(
            "  1: (_tenantId, value) => createHash('sha256').update(value, 'utf8').digest('hex'),\n",
            "  1: (_tenantId, value) => createHash('sha256').update(value, 'utf8').digest('hex'),\n  2: (tenantId, value) => mac(tenantId, value),\n"
          )
        ),
        purge(),
        sink(),
        controller(),
      ])
    )
  )
  check(
    '3 a minter that hashes for itself is a finding, since no version names that derivation',
    (() => {
      const problems = checkRegistryIsTotal([
        seam(
          SEAM_BODY.replace(
            '  return AI_PRINCIPAL_DERIVATIONS[AI_PRINCIPAL_HASH_VERSION](tenantId, principal) as PrincipalMac\n',
            "  return createHash('sha256').update(principal).digest('hex') as PrincipalMac\n"
          )
        ),
        purge(),
        sink(),
        controller(),
      ])
      return one(problems) && problems[0].includes('no version names')
    })()
  )
  check(
    '3 a seam with no vocabulary at all is a finding',
    one(
      checkRegistryIsTotal([
        seam('export function auditPrincipalMac() { return x as PrincipalMac }\n'),
        purge(),
        sink(),
        controller(),
      ])
    )
  )

  // ---- Rule 4 ----------------------------------------------------------------------------------
  check('4 the clean tree passes', checkStampComesFromTheConstant(clean).length === 0)
  check(
    '4 a literal stamp is a finding, which is the one disagreement the scheme cannot survive',
    (() => {
      const problems = checkStampComesFromTheConstant([
        seam(),
        purge(),
        sink('      hashVersion: 1,\n'),
        controller(),
      ])
      return one(problems) && problems[0].includes('claims a derivation')
    })()
  )
  check(
    '4 a read of what the row STORED is admitted, because verify recomputes from the row',
    checkStampComesFromTheConstant([
      seam(),
      purge(),
      sink('    hashVersion: hashVersionFromDb(db.hash_version),\n'),
      controller(),
    ]).length === 0
  )
  check(
    '4 nothing stamping at all is a finding rather than a clean run',
    (() => {
      const problems = checkStampComesFromTheConstant([seam(), purge(), controller()])
      return one(problems) && problems[0].includes('NOT NULL')
    })()
  )

  // ---- Rule 5 ----------------------------------------------------------------------------------
  check('5 the clean tree passes', checkSelectorIsTheSet(clean).length === 0)
  check(
    '5 an array built at the call site is a finding, and it is the one that typechecks',
    (() => {
      const problems = checkSelectorIsTheSet([
        seam(),
        purge(
          '      user: (deps, sel) => deps.actionLedger.purgeUser(sel.tenant.id, sel.principalHashes),\n' +
            '      user: (deps, sel) =>\n' +
            '        deps.vectorStore.deleteByActor(sel.tenant, [auditPrincipalMac(sel.tenant.id, sel.rawPrincipal)]),\n'
        ),
        sink(),
        controller(),
      ])
      return one(problems) && problems[0].includes('one generation of rows')
    })()
  )
  check(
    '5 the argument on the NEXT line is admitted, because prettier puts it there',
    checkSelectorIsTheSet([
      seam(),
      purge(
        '      user: (deps, sel) =>\n' +
          '        deps.vectorStore.deleteByActor(\n' +
          '          sel.tenant,\n' +
          '          sel.principalHashes\n' +
          '        ),\n'
      ),
      sink(),
      controller(),
    ]).length === 0
  )
  check(
    '5 no user-scoped erasure at all is a finding, which is the defect T7 closed',
    (() => {
      const problems = checkSelectorIsTheSet([
        seam(),
        purge('      tenant: (deps, sel) => deps.actionLedger.purgeTenant(sel.tenant.id),\n'),
        sink(),
        controller(),
      ])
      return one(problems) && problems[0].includes('T7 closed')
    })()
  )
  check(
    '5 an ABSENT purge module is a finding, not a clean run',
    one(checkSelectorIsTheSet([seam(), sink(), controller()]))
  )

  // ---- Rule 6 ----------------------------------------------------------------------------------
  const providerFile = (body) => ({
    path: PROVIDER_MODULE,
    source:
      body ??
      [
        "function installPrincipalMacKey(config) {",
        "  const material = process.env[AI_AUDIT_PRINCIPAL_MAC_KEY_ENV]",
        "  if (typeof material === 'string' && material.length > 0) {",
        "    installAiPrincipalMacKeyring({ [AI_PRINCIPAL_HASH_VERSION]: material })",
        "    return",
        "  }",
        "  if (config === undefined || config === null) return",
        "  failAiConfig(`[ai] the key is not set`)",
        "}",
        "  async boot(app) {",
        "    installPrincipalMacKey(config?.ai)",
      ].join(String.fromCharCode(10)),
  })
  const cleanWithProvider = [...clean, providerFile()]
  check('6 the clean tree passes', checkBootInstallsTheKey(cleanWithProvider).length === 0)
  check(
    '6 a provider that installs nothing is a finding, since every digest would then throw',
    (() => {
      const problems = checkBootInstallsTheKey([
        ...clean,
        providerFile(["  async boot(app) {", "    failAiConfig(`x`)"].join(String.fromCharCode(10))),
      ])
      // TWO findings, not one, and the case says so rather than asserting a count the rule does
      // not promise: a provider with no installer at all fails the writer arm AND the boot arm.
      return problems.length === 2 && problems.some((p) => p.includes('one writer of it'))
    })()
  )
  check(
    '6 a provider that warns instead of refusing is a finding',
    (() => {
      const problems = checkBootInstallsTheKey([
        ...clean,
        providerFile(
          [
            "  async boot(app) {",
            "    installAiPrincipalMacKeyring({ 2: material })",
            "    logger.warn(`no key`)",
          ].join(String.fromCharCode(10))
        ),
      ])
      return problems.some((p) => p.includes('additive is not'))
    })()
  )
  check(
    '6 an ABSENT provider is a finding, not a clean run',
    one(checkBootInstallsTheKey(clean))
  )
  check(
    '3 a minter that keys its OWN hmac is a finding too, which version 2 made possible',
    (() => {
      const problems = checkRegistryIsTotal([
        seam(
          SEAM_BODY.replace(
            "  return AI_PRINCIPAL_DERIVATIONS[AI_PRINCIPAL_HASH_VERSION](tenantId, principal) as PrincipalMac",
            "  return createHmac('sha256', key).update(principal).digest('hex') as PrincipalMac"
          )
        ),
        purge(),
        sink(),
        controller(),
      ])
      return one(problems) && problems[0].includes('no version names')
    })()
  )
  // ---- The real package ------------------------------------------------------------------------
  check('real: packages/ai/src passes every rule', (() => {
    const problems = auditPrincipalMacScheme(readTracked())
    return problems.length === 0
  })(), `${readTracked().length} file(s)`)

  console.log(`check-ai-principal-mac self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 24 || (major === 24 && (minor ?? 0) < 2)) {
    console.error(
      `check-ai-principal-mac: Node >= 24.2.0 required (import.meta.main); this is ${process.version}`
    )
    process.exit(2)
  }
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
