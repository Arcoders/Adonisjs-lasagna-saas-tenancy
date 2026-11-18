#!/usr/bin/env node
// check-ai-purge-intent-minted: G6 of design/ai-rebuild/10-compliance-erasure.md.
//
// "The erasure command parses its inputs once into a minted intent." The type does most
// of the work: `PurgeIntent` carries a `unique symbol` property, so the only way to get
// one is `parsePurgeIntent`, and the three service methods that used to take a bare
// string are one method that takes an intent. This scan closes the two holes a brand
// cannot:
//
//   1. A CAST. `x as PurgeIntent` fabricates the brand, and a brand is a type-level claim
//      the compiler will accept from anybody who asserts it. One module has to make that
//      claim once, which is `mint()` inside `purge_intent.ts`, and this rule says exactly
//      one file may.
//   2. A SECOND RESOLUTION PATH. `findByIdOrFail` inside the purge command is how the
//      tenant used to be resolved WITHOUT `includeDeleted`, so an erasure for an account
//      that had already been soft-deleted could not find its target. The resolution has
//      one home now, `#resolveErasureTarget`, and a bare call outside it is a red build.
//
// WHY A SCAN AND NOT A TYPE, said plainly: both of these are spellings rather than
// shapes. A cast has no shape the compiler objects to, and `includeDeleted` is optional
// in core's own contract (`packages/core/src/types/contracts.ts`), so nothing types this
// package's call site into passing `true`. `10-compliance-erasure.md` G6 calls that an
// honest weak mechanism in those words, and what the scan buys is that the weak half is
// at least loud.
//
// THE ANTI-INERT CLAUSE. Every rule below asserts it had a SUBJECT. A scan that finds no
// files, or finds the file and no construct to judge, reports that as a failure rather
// than as a pass, because "I examined nothing" and "I examined it and it is clean" are
// the same green run otherwise, which is the R6 shape this bundle is named after.
//
// Run:  node scripts/check-ai-purge-intent-minted.mjs
// Test: node scripts/check-ai-purge-intent-minted.mjs --self-test

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join, dirname, posix } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

const PKG = 'packages/ai'
const SRC = 'src'
/** The one file that may write the brand. */
const MINT = 'src/compliance/commands/purge_intent.ts'
/** The command whose tenant resolution has one home. */
const COMMAND = 'src/compliance/commands/tenant_ai_purge.ts'
/** The service whose three scope methods collapsed into one. */
const SERVICE = 'src/compliance/ai_compliance_service.ts'
/** The method that home is called. A bare repository call outside it is the defect. */
const RESOLVER = '#resolveErasureTarget'

const PINNED = [MINT, COMMAND, SERVICE]

/**
 * Blank out comments and template/quoted strings so a rule reads CODE.
 *
 * Without this the docblocks in `purge_intent.ts` that explain why the cast is confined
 * to one file would themselves be read as casts, which is the exact mistake a parser of
 * mine made in D4: it read the comment that explains why a cell is null and reported OK
 * over the defect it exists to catch.
 */
export function codeOnly(source) {
  let out = ''
  let i = 0
  const n = source.length
  while (i < n) {
    const two = source.slice(i, i + 2)
    if (two === '//') {
      while (i < n && source[i] !== '\n') i += 1
      continue
    }
    if (two === '/*') {
      const end = source.indexOf('*/', i + 2)
      const stop = end === -1 ? n : end + 2
      for (let k = i; k < stop; k += 1) out += source[k] === '\n' ? '\n' : ' '
      i = stop
      continue
    }
    const ch = source[i]
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch
      out += ' '
      i += 1
      while (i < n) {
        if (source[i] === '\\') {
          out += '  '
          i += 2
          continue
        }
        if (source[i] === quote) {
          out += ' '
          i += 1
          break
        }
        out += source[i] === '\n' ? '\n' : ' '
        i += 1
      }
      continue
    }
    out += ch
    i += 1
  }
  return out
}

/** Every tracked-looking `.ts` under `packages/ai/src`, relative to the package. */
function sourceFiles(root) {
  const out = []
  const walk = (dir) => {
    for (const entry of readdirSync(join(root, dir))) {
      const rel = posix.join(dir, entry)
      if (statSync(join(root, rel)).isDirectory()) walk(rel)
      else if (entry.endsWith('.ts')) out.push(rel)
    }
  }
  walk(SRC)
  return out
}

/**
 * @param files map of package-relative path to source text
 */
export function auditPurgeIntent(files) {
  const problems = []

  for (const rel of PINNED) {
    if (typeof files[rel] !== 'string') {
      problems.push(
        `${PKG}/${rel} is missing; G6 pins this path, so a move must update this guard rather ` +
          `than silently disable it`
      )
    }
  }
  if (problems.length > 0) return problems

  // Rule 1: the brand and the cast live in one file.
  let castSites = 0
  for (const [rel, source] of Object.entries(files)) {
    const code = codeOnly(source)
    const casts = [...code.matchAll(/\bas\s+PurgeIntent\b/g)].length
    const brands = [...code.matchAll(/\[\s*PURGE_INTENT\s*\]/g)].length
    if (rel === MINT) {
      castSites += casts + brands
      continue
    }
    if (casts > 0) {
      problems.push(
        `${PKG}/${rel}: casts to PurgeIntent (${casts} site(s)). The brand is a type-level claim ` +
          `and a cast fabricates it, so only ${MINT} may assert it; everything else must call ` +
          `parsePurgeIntent and handle its refusal`
      )
    }
    if (brands > 0) {
      problems.push(
        `${PKG}/${rel}: writes the PURGE_INTENT brand directly (${brands} site(s)), which makes ` +
          `the sole-constructor rule untrue`
      )
    }
  }
  if (castSites === 0) {
    problems.push(
      `${PKG}/${MINT}: the mint writes neither a cast nor the brand, so this rule judged nothing. ` +
        `A guard that examined no subject reports a failure here rather than a pass`
    )
  }

  // Rule 2: the command resolves its tenant in one place.
  const command = codeOnly(files[COMMAND])
  if (!command.includes(RESOLVER)) {
    problems.push(
      `${PKG}/${COMMAND}: no ${RESOLVER}, so the one home for the tenant resolution is gone and ` +
        `rule 2 has nothing to hold calls against`
    )
  } else {
    const at = command.indexOf(RESOLVER)
    // Every repository lookup in the file, and the ones that may legally appear are the
    // ones inside the resolver's own body, which begins at its declaration.
    const declaration = command.indexOf(`async ${RESOLVER}`)
    for (const match of command.matchAll(/\bfindById(OrFail)?\s*\(/g)) {
      const inResolver = declaration !== -1 && match.index > declaration
      if (!inResolver) {
        problems.push(
          `${PKG}/${COMMAND}: calls findById/findByIdOrFail outside ${RESOLVER} (offset ` +
            `${match.index}). The resolution has one home so that includeDeleted is passed once; ` +
            `a second call site is how an erasure for an already-deleted tenant failed to find it`
        )
      }
    }
    if (at === -1) problems.push(`${PKG}/${COMMAND}: ${RESOLVER} is named but not reachable`)
  }
  // The resolver has to actually pass includeDeleted. A home that resolves the same wrong
  // way as before is a rename.
  if (!/findByIdOrFail\s*\(\s*id\s*,\s*true\s*\)/.test(command)) {
    problems.push(
      `${PKG}/${COMMAND}: ${RESOLVER} does not call findByIdOrFail(id, true), so the one thing ` +
        `moving the resolution was for, passing includeDeleted, is not done`
    )
  }

  // Rule 3: the compliance service's three scope methods are gone, so nothing can reach a
  // wider erasure by picking the wrong one.
  //
  // SCOPED TO ONE FILE, and the first run of this rule is why. Written over every source
  // file it reported `vector_store_service.ts`, which has its own
  // `purgeTenant(tenant: TenantModelContract)`: that is a STORE seam reached through
  // `PurgeRuns`, one of the deletes the plan performs, and G6 collapsed the SERVICE's
  // three entry points rather than every method in the package that erases something. A
  // rule that cannot tell the entry point from the store it calls would have made the
  // store rename itself to satisfy a guard about the command.
  const serviceSource = files[SERVICE]
  if (typeof serviceSource !== 'string') {
    problems.push(
      `${PKG}/${SERVICE} is missing, so rule 3 has no subject and reports that rather than passing`
    )
  } else {
    const service = codeOnly(serviceSource)
    for (const gone of ['purgeTenant', 'purgeUser', 'purgeSource']) {
      if (new RegExp(`\\basync\\s+${gone}\\s*\\(`).test(service)) {
        problems.push(
          `${PKG}/${SERVICE}: declares ${gone}(), which G6 collapsed into purge(tenant, intent). ` +
            `Three entry points taking three different second arguments is what made the command ` +
            `decide the scope itself, which is where the widening ternary lived`
        )
      }
    }
    if (!/\basync\s+purge\s*\(/.test(service)) {
      problems.push(
        `${PKG}/${SERVICE}: has no purge(), so rule 3 judged an absence rather than the collapse`
      )
    }
  }

  return problems
}

function run() {
  const pkgRoot = join(repoRoot, PKG)
  if (!existsSync(join(pkgRoot, SRC))) {
    console.error(`check-ai-purge-intent-minted: ${PKG}/${SRC} does not exist`)
    process.exit(1)
  }
  const files = {}
  for (const rel of sourceFiles(pkgRoot)) files[rel] = readFileSync(join(pkgRoot, rel), 'utf8')
  if (Object.keys(files).length === 0) {
    console.error('check-ai-purge-intent-minted: no source files found, which is a failure here')
    process.exit(1)
  }

  const problems = auditPurgeIntent(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-purge-intent-minted: ${problems.length} G6 violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-purge-intent-minted: OK (${Object.keys(files).length} AI source file(s); the brand is ` +
      `written in one file, the tenant resolution has one home that passes includeDeleted, and the ` +
      `three scope methods are collapsed).`
  )
}

function selfTest() {
  let failed = 0
  const check = (name, condition) => {
    if (!condition) {
      failed += 1
      console.error(`  FAIL ${name}`)
    }
  }
  const clean = {
    [MINT]:
      'function mint(shape) {\n  return shape as PurgeIntent\n}\nconst x = { [PURGE_INTENT]: true }\n',
    [COMMAND]:
      'async #resolveErasureTarget(id: string) {\n  const t = await repo.findByIdOrFail(id, true)\n  return t\n}\n',
    [SERVICE]: 'async purge(tenant, intent) {\n  return 1\n}\n',
  }
  const only = (list, needle) => list.filter((p) => p.includes(needle))

  check('a clean pair is silent', auditPurgeIntent(clean).length === 0)

  // Rule 1.
  check(
    'a cast elsewhere is refused',
    only(
      auditPurgeIntent({ ...clean, 'src/x.ts': 'const i = raw as PurgeIntent\n' }),
      'casts to PurgeIntent'
    ).length === 1
  )
  check(
    'the brand written elsewhere is refused',
    only(
      auditPurgeIntent({ ...clean, 'src/x.ts': 'const i = { [PURGE_INTENT]: true }\n' }),
      'writes the PURGE_INTENT brand'
    ).length === 1
  )
  check(
    'a cast inside a COMMENT is not a cast',
    auditPurgeIntent({ ...clean, 'src/x.ts': '// never write raw as PurgeIntent here\n' }).length === 0
  )
  check(
    'a cast inside a STRING is not a cast',
    auditPurgeIntent({ ...clean, 'src/x.ts': "const msg = 'do not write x as PurgeIntent'\n" })
      .length === 0
  )
  check(
    'a mint that asserts nothing is a failure, not a pass',
    only(
      auditPurgeIntent({ ...clean, [MINT]: 'function mint(shape) {\n  return shape\n}\n' }),
      'judged nothing'
    ).length === 1
  )

  // Rule 2.
  check(
    'a bare findByIdOrFail outside the resolver is refused',
    only(
      auditPurgeIntent({
        ...clean,
        [COMMAND]:
          'const t = await repo.findByIdOrFail(this.tenant)\n' +
          'async #resolveErasureTarget(id: string) {\n  return await repo.findByIdOrFail(id, true)\n}\n',
      }),
      'outside #resolveErasureTarget'
    ).length === 1
  )
  check(
    'a resolver that drops includeDeleted is refused',
    only(
      auditPurgeIntent({
        ...clean,
        [COMMAND]: 'async #resolveErasureTarget(id: string) {\n  return repo.findByIdOrFail(id)\n}\n',
      }),
      'does not call findByIdOrFail(id, true)'
    ).length === 1
  )
  check(
    'a deleted resolver is refused',
    only(
      auditPurgeIntent({ ...clean, [COMMAND]: 'const t = 1\n' }),
      `no ${RESOLVER}`
    ).length === 1
  )

  // Rule 3.
  check(
    'a reinstated scope method is refused',
    only(
      auditPurgeIntent({
        ...clean,
        [SERVICE]: 'async purge(t, i) {}\nasync purgeUser(tenant, p) {\n  return 1\n}\n',
      }),
      'collapsed'
    ).length === 1
  )
  check(
    "a STORE's own purgeTenant is not the service's entry point",
    auditPurgeIntent({
      ...clean,
      'src/retrieval/vector_store_service.ts':
        'async purgeTenant(tenant: TenantModelContract) {\n  return 1\n}\n',
    }).length === 0
  )
  check(
    'a service with no purge() at all is a failure',
    only(auditPurgeIntent({ ...clean, [SERVICE]: 'const x = 1\n' }), 'judged an absence').length ===
      1
  )

  // Pins.
  check(
    'a missing mint is loud',
    only(
      auditPurgeIntent({ [COMMAND]: clean[COMMAND], [SERVICE]: clean[SERVICE] }),
      'G6 pins this path'
    ).length === 1
  )
  check(
    'a missing command is loud',
    only(
      auditPurgeIntent({ [MINT]: clean[MINT], [SERVICE]: clean[SERVICE] }),
      'G6 pins this path'
    ).length === 1
  )
  check(
    'a missing service is loud too, and names itself',
    only(
      auditPurgeIntent({ [MINT]: clean[MINT], [COMMAND]: clean[COMMAND] }),
      'G6 pins this path'
    ).length === 1
  )

  // The stripper itself.
  check('codeOnly keeps line count', codeOnly('a\n// b\nc\n').split('\n').length === 4)
  check('codeOnly blanks a block comment', !codeOnly('/* as PurgeIntent */').includes('PurgeIntent'))
  check(
    'codeOnly blanks a template literal',
    !codeOnly('const x = `as PurgeIntent`').includes('PurgeIntent')
  )
  check('codeOnly keeps real code', codeOnly('const a = 1').includes('const a = 1'))

  const cases = 19
  if (failed > 0) {
    console.error(`check-ai-purge-intent-minted self-test: ${failed}/${cases} case(s) FAILED`)
    process.exit(1)
  }
  console.log(`check-ai-purge-intent-minted self-test: ${cases}/${cases} cases passed`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
