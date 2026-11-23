#!/usr/bin/env node
// check-ai-posture-reading-minted: G1 of design/ai-rebuild/10-compliance-erasure.md.
//
// "A compliance-facing reader never authors a runtime fact, and only the module owning a lookup may
// mint an assertion about it."
//
// The types do most of the work. `DestinationReading`, `ReplicationReading` and `KeyPrefixReading`
// carry a `unique symbol` on their ASSERTING members, so `{ kind: 'none' }` written into a report
// does not compile, `offsiteReplication` is required at construction, and `AiRedisProbe` no longer
// declares `options`, which makes the doctor's two-state prefix read a TS2339. This scan closes the
// holes a brand cannot, and each is a SPELLING rather than a shape, which is why it is a scan:
//
//   1. A CAST. `x as DestinationReading` fabricates the brand, which is a type-level claim the
//      compiler accepts from anybody who asserts it. One module makes that claim, in one helper,
//      and this rule says exactly one file may.
//   2. A SECOND WAY TO READ THE PREFIX. The field is off the probe seam, and a module that
//      declares its own `{ options?: { keyPrefix?: unknown } }` gets it straight back. The read has
//      one home, the sweep's own resolver, and the mint wraps the throw that resolver performs.
//   3. A SECOND ENGAGEMENT PREDICATE. Whether output inspection RUNS decided the gate's composition
//      in one file and the posture's `kind: 'off'` arm in another, and the posture's docblock
//      asserted in prose that the two were the same condition. They are one call now, and a third
//      spelling of `detectors.length` is what this rule refuses.
//   4. A THIRD READER OF `inspectBody`. The flag is the host ASKING for extraction bodies to be
//      inspected, and `extractionBodyInspected` is the report CLAIMING they are. Two modules may
//      read it, the one that wires the gate and the one that attests the posture, and both must:
//      held in one direction this is an allowlist, held in both it is a census.
//   5. AN OPTIONAL PRODUCER. `replicationStanding?: () => Promise<...>` defaulted to `null`, so a
//      caller that did not pass one and a deployment with no sink produced the same posture. That
//      is R6 one level up from the field, and the fix is that both producers are required.
//
// WHAT THIS CANNOT DO, said here rather than implied. Rules 3 and 4 are the honest weak half G1
// declares in those words: a brand forces a value's shape and never its derivation, so nothing here
// proves the owner's predicate is RIGHT, only that there is one owner and that the two readers of
// the flag are the two the census names. The behavioural oracle is
// `behavior_extraction_dlp_posture_capability.spec.ts`, which asserts that the deployment the report
// describes as inspecting is the deployment the gate inspects. Nothing here reaches a host's own
// code, and nothing stops a reading being computed wrongly inside the mint, which is one spec each.
//
// THE SUBJECT IS `packages/ai/src` AND NOT THE TESTS, deliberately. The mutant corpus writes defects
// out as TEXT, so a rule over `tests/` would go red over the row that exists to prove it works,
// which is what `check-ai-no-count-cast.mjs` measured in D9. Unlike that one, every subject here is
// a property of production code: a cast in a spec cannot reach a report, and a spec that computes
// `detectors.length` is reading a fixture rather than deciding a deployment's posture.
//
// THE ANTI-INERT CLAUSE. Every rule asserts it had a SUBJECT. A scan that finds no files, or finds
// the file and no construct to judge, reports that as a failure rather than as a pass, because
// "I examined nothing" and "I examined it and it is clean" are the same green run otherwise, which
// is the R6 shape this bundle is named after.
//
// Run:  node scripts/check-ai-posture-reading-minted.mjs
// Test: node scripts/check-ai-posture-reading-minted.mjs --self-test

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join, dirname, posix } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

const PKG = 'packages/ai'
const SRC = 'src'

/** The one file that may brand a reading. */
export const MINT = 'src/compliance/readings.ts'
/** The one file that may read `options.keyPrefix`: the sweep's resolver, which the mint wraps. */
export const PREFIX_READER = 'src/runtime/redis_keyspace.ts'
/** The seam whose probe slice must not declare `options`. */
export const PROBE_SEAM = 'src/runtime/redis_seam.ts'
/** The one owner of "does output inspection run". */
export const ENGAGEMENT_OWNER = 'src/runtime/dlp_action.ts'
/** The two modules that must call that owner. */
export const ENGAGEMENT_CONSUMERS = ['src/extraction/output_gate.ts', 'src/compliance/posture.ts']
/** Where the generated controls declare their two producers. */
export const GENERATED_CONTROLS = 'src/compliance/generated_controls.ts'

/**
 * Who may read `config.ai.extract.inspectBody`, and why each one.
 *
 * The first two are the field's own home. The last two are the pair rule 4 holds in both
 * directions: one wires the gate with it, the other attests what it means, and the honest posture
 * is the conjunction of the flag with whether anything inspects.
 */
export const INSPECT_BODY_READERS = Object.freeze({
  'src/config/define_config.ts': 'declares the field',
  'src/config/validate_config.ts': 'validates it at boot',
  'src/extraction/ai_extract_controller.ts': 'wires the DLP policy into the gate with it',
  'src/compliance/posture.ts': 'attests what it means, as a conjunction with the engagement',
})

/** The two modules of {@link INSPECT_BODY_READERS} that must actually read it. */
export const INSPECT_BODY_REQUIRED = [
  'src/extraction/ai_extract_controller.ts',
  'src/compliance/posture.ts',
]

/** The reading types a cast may fabricate. */
export const READINGS = ['DestinationReading', 'ReplicationReading', 'KeyPrefixReading']

/** The brand symbol, written in the mint and nowhere else. */
export const BRAND = 'LOOKED_UP'

const PINNED = [
  MINT,
  PREFIX_READER,
  PROBE_SEAM,
  ENGAGEMENT_OWNER,
  GENERATED_CONTROLS,
  ...ENGAGEMENT_CONSUMERS,
  ...INSPECT_BODY_REQUIRED,
]

/**
 * Blank out comments and quoted strings so a rule reads CODE.
 *
 * Without this the docblocks in `readings.ts` explaining why the cast is confined to one file would
 * themselves be read as casts, and `deciders.ts`'s evidence sentences, which name
 * `config.ai.extract.inspectBody` in prose an operator reads, would be read as reads of it. Both are
 * real here rather than hypothetical, and both are the mistake a parser of mine made in D4: it read
 * the comment that explains a defect and reported OK over the defect itself.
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

/** Every `.ts` under `packages/ai/src`, relative to the package. */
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

/** The body of one `interface <name> {` declaration, by brace depth. */
function interfaceBody(code, name) {
  const at = code.search(new RegExp(`\\binterface\\s+${name}\\b`))
  if (at === -1) return null
  const open = code.indexOf('{', at)
  if (open === -1) return null
  let depth = 0
  for (let i = open; i < code.length; i += 1) {
    if (code[i] === '{') depth += 1
    else if (code[i] === '}') {
      depth -= 1
      if (depth === 0) return code.slice(open + 1, i)
    }
  }
  return null
}

/** A member ACCESS of `options.keyPrefix` or `options?.keyPrefix`, never a declaration of it. */
const PREFIX_ACCESS = /\boptions\s*\??\s*\.\s*keyPrefix\b/g

/** A length test on a detector list: the engagement predicate, spelled by hand. */
const DETECTOR_LENGTH = /\bdetectors\s*\??\s*\.\s*length\b/g

/** A read of the extraction flag, however it is reached. */
const INSPECT_BODY = /\binspectBody\b/g

/**
 * @param files map of package-relative path to source text
 */
export function auditPostureReadings(files) {
  const problems = []

  for (const rel of PINNED) {
    if (typeof files[rel] !== 'string') {
      problems.push(
        `${PKG}/${rel} is missing; G1 pins this path, so a move must update this guard rather ` +
          `than silently disable it`
      )
    }
  }
  if (problems.length > 0) return problems

  const code = {}
  for (const [rel, source] of Object.entries(files)) code[rel] = codeOnly(source)

  // Rule 1: the brand and the casts live in one file.
  let claims = 0
  for (const [rel, text] of Object.entries(code)) {
    const casts = READINGS.flatMap((reading) => [
      ...text.matchAll(new RegExp(`\\bas\\s+${reading}\\b`, 'g')),
    ]).length
    const brands = [...text.matchAll(new RegExp(`\\b${BRAND}\\b`, 'g'))].length
    if (rel === MINT) {
      claims += casts + brands
      continue
    }
    if (casts > 0) {
      problems.push(
        `${PKG}/${rel}: casts to a reading type (${casts} site(s)). The brand is a type-level ` +
          `claim and a cast fabricates it, so only ${MINT} may assert it; a reader that cannot ` +
          `look writes { kind: 'unlooked', detail } instead, which needs no mint`
      )
    }
    if (brands > 0) {
      problems.push(
        `${PKG}/${rel}: names the ${BRAND} brand (${brands} site(s)), which makes the ` +
          `sole-mint rule untrue`
      )
    }
  }
  if (claims === 0) {
    problems.push(
      `${PKG}/${MINT}: the mint writes neither a cast nor the brand, so rule 1 judged nothing. ` +
        `A guard that examined no subject reports a failure here rather than a pass`
    )
  }

  // Rule 2: the key prefix has one reader, and the probe seam cannot be one.
  let prefixReads = 0
  for (const [rel, text] of Object.entries(code)) {
    const reads = [...text.matchAll(PREFIX_ACCESS)].length
    if (rel === PREFIX_READER) {
      prefixReads += reads
      continue
    }
    if (reads > 0) {
      problems.push(
        `${PKG}/${rel}: reads options.keyPrefix directly (${reads} site(s)). The two-state read ` +
          `is what folded "no prefix" into "the prefix is unusable", and the second of those is ` +
          `the one case a sweep must refuse on; consume a KeyPrefixReading from ${MINT} instead`
      )
    }
  }
  if (prefixReads === 0) {
    problems.push(
      `${PKG}/${PREFIX_READER}: does not read options.keyPrefix, so rule 2 judged an absence ` +
        `rather than the one permitted reader`
    )
  }
  const probe = interfaceBody(code[PROBE_SEAM], 'AiRedisProbe')
  if (probe === null) {
    problems.push(
      `${PKG}/${PROBE_SEAM}: no AiRedisProbe interface, so rule 2's compile-time half has no ` +
        `subject`
    )
  } else if (/\boptions\b/.test(probe)) {
    problems.push(
      `${PKG}/${PROBE_SEAM}: AiRedisProbe declares options again. The doctor probe reads this ` +
        `seam, and with the field declared redis?.options?.keyPrefix compiles, which is the ` +
        `two-state read rule 2 exists to keep unwritable`
    )
  }

  // Rule 3: one owner for the engagement predicate, and both consumers reach it.
  let owned = 0
  for (const [rel, text] of Object.entries(code)) {
    const tests = [...text.matchAll(DETECTOR_LENGTH)].length
    if (rel === ENGAGEMENT_OWNER) {
      owned += tests
      continue
    }
    if (tests > 0) {
      problems.push(
        `${PKG}/${rel}: tests a detector list's length (${tests} site(s)), which is the ` +
          `engagement predicate spelled a second time. The gate composing an inspector and the ` +
          `posture reporting kind: 'on' are one condition, so they are one call in ` +
          `${ENGAGEMENT_OWNER}; an attestation that decided it separately would be true by ` +
          `coincidence`
      )
    }
  }
  if (owned === 0) {
    problems.push(
      `${PKG}/${ENGAGEMENT_OWNER}: tests no detector list, so the owner of the engagement ` +
        `predicate is gone and rule 3 is an allowlist over nothing`
    )
  }
  for (const rel of ENGAGEMENT_CONSUMERS) {
    if (!code[rel].includes('outputDlpEngaged(')) {
      problems.push(
        `${PKG}/${rel}: does not call outputDlpEngaged(. Rule 3 is held in BOTH directions, ` +
          `because an owner nobody calls is an indirection rather than an owner, and this file ` +
          `deciding engagement another way is the drift the single owner exists to prevent`
      )
    }
  }

  // Rule 4: the extraction flag has exactly the declared readers, and the pair is a census.
  for (const [rel, text] of Object.entries(code)) {
    if (Object.hasOwn(INSPECT_BODY_READERS, rel)) continue
    const reads = [...text.matchAll(INSPECT_BODY)].length
    if (reads > 0) {
      problems.push(
        `${PKG}/${rel}: reads inspectBody (${reads} site(s)) and is not one of the declared ` +
          `readers. The flag is the host ASKING for inspection and says nothing about whether ` +
          `anything inspects, so a third reader is a third answer to a question the report ` +
          `already attests`
      )
    }
  }
  for (const rel of INSPECT_BODY_REQUIRED) {
    if (!INSPECT_BODY.test(code[rel])) {
      problems.push(
        `${PKG}/${rel}: does not read inspectBody, so rule 4 is judging an allowlist rather ` +
          `than the census of readers it declares (${INSPECT_BODY_READERS[rel]})`
      )
    }
    INSPECT_BODY.lastIndex = 0
  }

  // Rule 5: neither producer of a report-only fact is optional.
  const generated = code[GENERATED_CONTROLS]
  for (const field of ['offsiteReplication', 'replication']) {
    if (!new RegExp(`\\breadonly\\s+${field}\\s*:`).test(generated)) {
      problems.push(
        `${PKG}/${GENERATED_CONTROLS}: declares no required ${field} producer, so rule 5 has ` +
          `no subject. Both facts are looked up per report and a control that cites either is ` +
          `generated from whatever this interface admits`
      )
    }
    if (new RegExp(`\\b${field}\\s*\\?\\s*:`).test(generated)) {
      problems.push(
        `${PKG}/${GENERATED_CONTROLS}: declares ${field} as optional. An optional producer is ` +
          `the absence conflated with a value one level up from the field: a caller that passed ` +
          `none and a deployment with no sink produce the same posture, and the first is the ` +
          `case nobody meant`
      )
    }
  }

  return problems
}

function run() {
  const pkgRoot = join(repoRoot, PKG)
  if (!existsSync(join(pkgRoot, SRC))) {
    console.error(`check-ai-posture-reading-minted: ${PKG}/${SRC} does not exist`)
    process.exit(1)
  }
  const files = {}
  for (const rel of sourceFiles(pkgRoot)) files[rel] = readFileSync(join(pkgRoot, rel), 'utf8')
  if (Object.keys(files).length === 0) {
    console.error(
      'check-ai-posture-reading-minted: no source files found, which is a failure here'
    )
    process.exit(1)
  }

  const problems = auditPostureReadings(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-posture-reading-minted: ${problems.length} G1 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-posture-reading-minted: OK (${Object.keys(files).length} AI source file(s); the ` +
      `brand and its cast live in ${MINT}, the key prefix has one reader and the probe seam ` +
      `cannot be a second, the engagement predicate has one owner and ` +
      `${ENGAGEMENT_CONSUMERS.length} declared callers, inspectBody has ` +
      `${INSPECT_BODY_REQUIRED.length} readers, and neither report-only producer is optional).`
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
    [MINT]: 'function looked(r) {\n  return r as DestinationReading\n}\nconst B = LOOKED_UP\n',
    [PREFIX_READER]: 'const prefix = redis?.options?.keyPrefix\n',
    [PROBE_SEAM]: 'export interface AiRedisProbe {\n  ping(): Promise<unknown>\n}\n',
    [ENGAGEMENT_OWNER]:
      'export function outputDlpEngaged(dlp) {\n  return (dlp?.detectors?.length ?? 0) > 0\n}\n',
    'src/extraction/output_gate.ts': 'if (outputDlpEngaged(options.dlp)) {\n}\n',
    'src/compliance/posture.ts':
      'if (!outputDlpEngaged(ai?.outputDlp)) return { kind: 0 }\nconst x = ai?.extract?.inspectBody === true\n',
    'src/extraction/ai_extract_controller.ts': 'const d = ai?.extract?.inspectBody === true\n',
    'src/config/define_config.ts': '  inspectBody?: boolean\n',
    'src/config/validate_config.ts': "  'inspectBody',\n",
    [GENERATED_CONTROLS]:
      '  readonly offsiteReplication: () => Promise<DestinationReading>\n' +
      '  readonly replication: () => Promise<ReplicationReading>\n',
  }
  const only = (list, needle) => list.filter((p) => p.includes(needle))

  check('a clean tree is silent', auditPostureReadings(clean).length === 0)

  // Rule 1.
  for (const reading of READINGS) {
    check(
      `a cast to ${reading} elsewhere is refused`,
      only(
        auditPostureReadings({ ...clean, 'src/x.ts': `const r = raw as ${reading}\n` }),
        'casts to a reading type'
      ).length === 1
    )
  }
  check(
    'the brand named elsewhere is refused',
    only(
      auditPostureReadings({ ...clean, 'src/x.ts': 'const b = LOOKED_UP\n' }),
      'names the LOOKED_UP brand'
    ).length === 1
  )
  check(
    'a cast inside a COMMENT is not a cast',
    auditPostureReadings({ ...clean, 'src/x.ts': '// never write raw as DestinationReading\n' })
      .length === 0
  )
  check(
    'a cast inside a STRING is not a cast',
    auditPostureReadings({
      ...clean,
      'src/x.ts': "const m = 'do not write x as KeyPrefixReading'\n",
    }).length === 0
  )
  check(
    'a mint that asserts nothing is a failure, not a pass',
    only(
      auditPostureReadings({ ...clean, [MINT]: 'function looked(r) {\n  return r\n}\n' }),
      'judged nothing'
    ).length === 1
  )

  // Rule 2.
  check(
    'a second reader of the prefix is refused',
    only(
      auditPostureReadings({
        ...clean,
        'src/diagnostics/ai_compliance_check.ts': 'const p = redis?.options?.keyPrefix\n',
      }),
      'reads options.keyPrefix directly'
    ).length === 1
  )
  check(
    'the non-optional spelling is caught too',
    only(
      auditPostureReadings({ ...clean, 'src/x.ts': 'const p = client.options.keyPrefix\n' }),
      'reads options.keyPrefix directly'
    ).length === 1
  )
  check(
    'a DECLARATION of the field is not a read of it',
    auditPostureReadings({
      ...clean,
      'src/x.ts': 'type S = { readonly options?: { readonly keyPrefix?: unknown } }\n',
    }).length === 0
  )
  check(
    'the permitted reader losing its read is a failure',
    only(
      auditPostureReadings({ ...clean, [PREFIX_READER]: 'const prefix = 1\n' }),
      'judged an absence'
    ).length === 1
  )
  check(
    'the probe seam declaring options again is refused',
    only(
      auditPostureReadings({
        ...clean,
        [PROBE_SEAM]:
          'export interface AiRedisProbe {\n  ping(): Promise<unknown>\n  options?: { keyPrefix?: unknown }\n}\n',
      }),
      'declares options again'
    ).length === 1
  )
  check(
    'another interface declaring options does not implicate the probe',
    auditPostureReadings({
      ...clean,
      [PROBE_SEAM]:
        'export interface RedisKeyspace {\n  options?: { keyPrefix?: unknown }\n}\nexport interface AiRedisProbe {\n  ping(): Promise<unknown>\n}\n',
    }).length === 0
  )
  check(
    'a deleted probe interface is loud',
    only(
      auditPostureReadings({ ...clean, [PROBE_SEAM]: 'export type X = 1\n' }),
      'no AiRedisProbe interface'
    ).length === 1
  )

  // Rule 3.
  check(
    'a second engagement predicate is refused',
    only(
      auditPostureReadings({
        ...clean,
        'src/chat/ai_chat_controller.ts': 'if (dlp.detectors.length > 0) {\n}\n',
      }),
      "tests a detector list's length"
    ).length === 1
  )
  check(
    'the optional-chain spelling is caught too',
    only(
      auditPostureReadings({ ...clean, 'src/x.ts': 'if (dlp?.detectors?.length) {\n}\n' }),
      "tests a detector list's length"
    ).length === 1
  )
  check(
    'the owner losing its predicate is a failure',
    only(
      auditPostureReadings({ ...clean, [ENGAGEMENT_OWNER]: 'export function f() {}\n' }),
      'tests no detector list'
    ).length === 1
  )
  for (const consumer of ENGAGEMENT_CONSUMERS) {
    check(
      `${consumer} not calling the owner is refused`,
      only(
        auditPostureReadings({
          ...clean,
          [consumer]:
            consumer === 'src/compliance/posture.ts'
              ? 'const x = ai?.extract?.inspectBody === true\n'
              : 'const x = 1\n',
        }),
        'does not call outputDlpEngaged('
      ).length === 1
    )
  }

  // Rule 4.
  check(
    'a third reader of inspectBody is refused',
    only(
      auditPostureReadings({
        ...clean,
        'src/compliance/deciders.ts': 'const i = ai.extract.inspectBody\n',
      }),
      'reads inspectBody'
    ).length === 1
  )
  check(
    'inspectBody named in an evidence SENTENCE is not a read',
    auditPostureReadings({
      ...clean,
      'src/compliance/deciders.ts':
        "const e = 'config.ai.extract.inspectBody must be true, and detectors.length must be above 0'\n",
    }).length === 0
  )
  for (const rel of INSPECT_BODY_REQUIRED) {
    check(
      `${rel} losing its read is a failure`,
      only(
        auditPostureReadings({
          ...clean,
          [rel]:
            rel === 'src/compliance/posture.ts'
              ? 'if (!outputDlpEngaged(ai?.outputDlp)) return 1\n'
              : 'const d = 1\n',
        }),
        'does not read inspectBody'
      ).length === 1
    )
  }

  // Rule 5.
  check(
    'an optional destination producer is refused',
    only(
      auditPostureReadings({
        ...clean,
        [GENERATED_CONTROLS]:
          '  readonly offsiteReplication: () => Promise<DestinationReading>\n' +
          '  readonly replication?: () => Promise<ReplicationReading>\n',
      }),
      'declares replication as optional'
    ).length === 1
  )
  check(
    'a deleted producer is a failure rather than a pass',
    only(
      auditPostureReadings({ ...clean, [GENERATED_CONTROLS]: '  readonly now?: () => Date\n' }),
      'declares no required offsiteReplication producer'
    ).length === 1
  )

  // Pins.
  check(
    'a missing mint is loud',
    only(
      auditPostureReadings(Object.fromEntries(Object.entries(clean).filter(([k]) => k !== MINT))),
      'G1 pins this path'
    ).length === 1
  )
  check(
    'a missing engagement owner is loud',
    only(
      auditPostureReadings(
        Object.fromEntries(Object.entries(clean).filter(([k]) => k !== ENGAGEMENT_OWNER))
      ),
      'G1 pins this path'
    ).length === 1
  )

  // The stripper itself.
  check('codeOnly keeps line count', codeOnly('a\n// b\nc\n').split('\n').length === 4)
  check(
    'codeOnly blanks a block comment',
    !codeOnly('/* as DestinationReading */').includes('DestinationReading')
  )
  check(
    'codeOnly blanks a template literal',
    !codeOnly('const x = `as KeyPrefixReading`').includes('KeyPrefixReading')
  )
  check('codeOnly keeps real code', codeOnly('const a = 1').includes('const a = 1'))

  const cases = 31
  if (failed > 0) {
    console.error(`check-ai-posture-reading-minted self-test: ${failed}/${cases} case(s) FAILED`)
    process.exit(1)
  }
  console.log(`check-ai-posture-reading-minted self-test: ${cases}/${cases} cases passed`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
