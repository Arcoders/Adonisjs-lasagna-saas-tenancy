#!/usr/bin/env node
/**
 * WRM-05's choke scan: a query reading `pg_trigger` is written in the reader's own module and nowhere
 * else in sol, so no consumer can assemble its own projection and report satisfied from a trigger's
 * presence.
 *
 * WHAT IT HOLDS, four rules over `packages/sol/src`:
 *
 *   1. Outside the reader's module, no file names `pg_trigger`, `tgenabled`, `tgtype` or `tgqual`.
 *   2. The reader's module names all four, which is the ratchet in the other direction: a choke that
 *      has stopped being one is red rather than vacuously green.
 *   3. The scan's SUBJECT is held in both directions: the four identifiers are the whole of it, and
 *      `pg_class`, `pg_constraint`, `pg_namespace`, `pg_policies` and `information_schema.` are NOT,
 *      which is checked against a witness file that reads them.
 *   4. Nowhere in sol is the enablement vocabulary written as a literal union, which is the one
 *      spelling that would make WRM-05's own discipline-rule-12 argument true.
 *   5. The boot wiring calls the shape check, so the refusal has a production caller.
 *
 * RULE 5 EXISTS BECAUSE A MUTANT SURVIVED, which is the only reason worth adding a rule for. Deleting
 * the call to `checkImmutabilityTriggerShape` from `boot/audit_wiring.ts` left every test in this
 * package green: the verdict and its three report arms are pure functions with witnesses of their
 * own, so a host would boot with a mutable audit chain and nothing anywhere would say so. That is the
 * R4 shape this repository counts 75 instances of, and this invariant had already produced it twice
 * in its own wave, which is why WRM-09's boot check gained a `ready` phase in `c0c40d3` and why the
 * reader's doctor consumer landed in the same commit as the reader. A spec cannot close it here:
 * `auditWiring.ready` resolves `Database` from the container and reads `getConfig()`, so driving it
 * needs a booted application, which is the tier this wave does not have. So the caller is held by a
 * text rule, which is weaker and is what is available, and it is held in BOTH directions: the wiring
 * must name the check and the check's own module must exist.
 *
 * RULE 4 IS NOT THE RULE THIS GATE FIRST HAD, and the first one is worth recording because it is the
 * mistake the AI rebuild's tools rail measured from the other side. It banned any chain-table trigger
 * NAME anywhere in sol outside the reader, on WRM-05's statement that there is no trigger name in the
 * output, and its first run over the real tree reported four violations in
 * `isolation/plane_migration.ts`: `sol_platform_designated_no_delete`, which is SCP-05's append-only
 * guard on the designated-roles relation, is not a chain table, is not this invariant's subject, and
 * is correct where it stands. A name-shaped ban also cannot tell the generator that MUST render those
 * names from a consumer that must not, so it would have had to be widened by the very next step of
 * this wave. Two guards pinning a spelling rather than a rule is what D4 of the AI rebuild measured;
 * widening a subject until the repair is a violation is the same mistake from the other side, which
 * is what `check-ai-entrykey-no-joiner.mjs` records. The property the first version was reaching for
 * is the PUBLISHED TYPE's, and the compiler holds it totally: `TriggerObservation` has no name field,
 * so there is no name for a consumer to test and no scan is needed to say so.
 *
 * WHAT RULE 4 HOLDS INSTEAD IS A CLAIM OF WRM-05's THAT TURNED OUT TO BE FALSE. The Mechanism field
 * says publishing `TRIGGER_ENABLEMENTS` beside its type is what makes a consumer's
 * `Record<..., Verdict>` a compile error when a member joins, where a `Record` over "an open exported
 * union would accept a missing `'R'` in silence". Compiled in both forms with one arm removed, both
 * give `TS2741`, because the type is DERIVED from the array and is the identical closed union. The
 * claim is true only of a hand-written union that can drift from the array, so rule 4 forbids exactly
 * that spelling: the four letters appear as literals in the array and nowhere else in sol. That turns
 * an overclaim into a rule, which is the cheapest honest repair available.
 *
 * RULE 3 IS THE ONE THAT IS NOT OBVIOUS AND IT IS WRM-05's OWN ACCEPTANCE LINE. That line reads
 * "`check-no-trigger-catalog-query-outside-reader.mjs` is green with WRM-09's boot check present,
 * which is the assertion that the two scans in this document do not fight", and `13-audit-worm.md`
 * records the near-collision twice: an earlier draft scoped this scan over `pg_trigger`, `pg_class`,
 * `pg_constraint` and `information_schema.`, and WRM-09's boot check reads `pg_constraint` from sol
 * legitimately, so the two invariants of one document would have made each other red on the day the
 * second one landed, with a hand-maintained allowlist as the only repair. A property that is only
 * true by nobody having widened the subject is not held by anything, so rule 3 holds it: it asserts
 * that `chain_constraint_read.ts` reads at least one of the five legitimate relations AND that this
 * gate reports nothing about it. Widening the subject to any of them turns rule 3 red in the same
 * run, which is the whole point, and so does deleting WRM-09's catalog read, which would leave the
 * assertion standing over nothing.
 *
 * COMMENTS ARE STRIPPED AND STRINGS ARE KEPT, which is the ordinary direction here and is load-bearing
 * on this gate's FIRST run rather than in theory. The subject is SQL inside a template literal, so a
 * scan that dropped strings would see nothing at all; and `audit/worm_canonical.ts:264` names
 * `tgenabled` in a docblock, comparing its own format parser's boundary to this one's, which is a true
 * sentence in the right place and the only hit in sol outside the reader. A gate that read comments
 * would have opened with one declared row on a correct file, which is the allowlist-on-day-one shape
 * this bundle punishes and which this document records avoiding once already.
 *
 * THE SUBJECT IS `src` AND NOT THE TESTS, declared here rather than left to be discovered. The
 * reader's own specs hand it fake catalog rows whose keys are `tgenabled`, `tgtype` and `tgqual`,
 * because those are the column aliases the projection returns, so a rule over the test tree would
 * redden the witnesses this invariant exists to have. That is the same decision
 * `check-worm-writer-scope-seam.mjs` records for the same reason one invariant over, and the opposite
 * of `check-ai-no-count-cast.mjs`, which includes its tests because a fixture there can launder the
 * value the rule is about. The difference is which way the witness points: a fake catalog row is not a
 * catalog query, and a laundered cast is a cast.
 *
 * WHAT IT CANNOT DO, in WRM-05's own words. The subject is sol's tree, so a satellite that issues its
 * own catalog query is outside it and has to run the equivalent scan in its own package, which the
 * compliance bundle must adopt in wave 10 and which nothing here forces it to. And the rules are
 * name-shaped, so a query assembled from string fragments, `'pg_' + 'trigger'`, passes every one of
 * them.
 *
 *   node scripts/check-no-trigger-catalog-query-outside-reader.mjs
 *   node scripts/check-no-trigger-catalog-query-outside-reader.mjs --self-test
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 24 || (major === 24 && minor < 2)) {
  console.error(
    `check-no-trigger-catalog-query-outside-reader: Node ${process.versions.node} is below the ` +
      `24.2.0 floor this repository declares. 33 guards test \`import.meta.main\`, which begins to ` +
      `exist in 24.2.0, so below it a guard exits 0 having examined nothing. Refusing rather than ` +
      `passing.`
  )
  process.exit(2)
}

const ROOT = process.cwd()
const SUBJECT = join('packages', 'sol', 'src')

/** The reader: the one module in sol where a trigger-catalog identifier may be written. */
const HOME = 'packages/sol/src/audit/immutability_triggers.ts'

/**
 * The four identifiers this reader owns, and the whole of this gate's subject.
 *
 * `pg_trigger` is the relation; `tgenabled`, `tgtype` and `tgqual` are the three columns the
 * invariant's own extensions name, which are enablement, shape and condition. They are listed rather
 * than derived because there is nothing to derive them from: the engine's catalog is not a file in
 * this repository.
 */
const OWNED = ['pg_trigger', 'tgenabled', 'tgtype', 'tgqual']

/**
 * The catalog relations this gate deliberately does NOT own, with the file that reads one.
 *
 * Every one of these is read legitimately somewhere in sol: WRM-09's boot check reads
 * `pg_constraint`, and the RLS boot probe reads `pg_class`, `pg_namespace` and the `pg_policies`
 * view, which demands 18, 55 and 56 ask sol to publish and widen rather than delete.
 */
const NOT_OWNED = ['pg_class', 'pg_constraint', 'pg_namespace', 'pg_policies', 'information_schema.']

/** The witness rule 3 holds, which is WRM-09's own catalog read. */
const WITNESS = 'packages/sol/src/audit/unpublished/chain_constraint_read.ts'

/** Rule 5's subject: the production caller of the boot refusal, and the module it must call. */
const BOOT_WIRING = 'packages/sol/src/boot/audit_wiring.ts'
const BOOT_CHECK = 'packages/sol/src/audit/unpublished/immutability_trigger_boot.ts'
const BOOT_CALL = 'checkImmutabilityTriggerShape'

/** Comments out, strings in: the subject IS SQL inside a template literal. */
export function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1')
}

const isHome = (path) => path === HOME

/**
 * A union of two or more of the four enablement letters written as LITERALS, which is rule 4's
 * subject: the hand-written type that can drift from the array it is supposed to mirror.
 *
 * It needs two of them joined by a `|` rather than one letter on its own, because a single `'O'` is a
 * character literal that could be anything and a union is the construct the rule is about. The
 * array's own declaration separates its members with commas, so it does not match and the `isHome`
 * exemption is deliberately NOT extended to this rule.
 */
const LITERAL_UNION = /'[ODRA]'\s*\|\s*'[ODRA]'/g

/** Judge one file's source, as a pure function, so the self-test needs no filesystem. */
export function violationsIn(path, source) {
  const code = stripComments(source)
  const out = []
  if (!isHome(path)) {
    for (const name of OWNED) {
      const re = new RegExp(name.replace('.', '\\.'), 'g')
      let m
      while ((m = re.exec(code)) !== null) {
        out.push(
          `${path}: rule 1, names \`${name}\`, which only ${HOME} may. A consumer handed the catalog ` +
            `can report satisfied from a trigger's presence, which is the defect WRM-05 removes.`
        )
      }
    }
  }
  // RULE 4 APPLIES TO THE READER TOO, and there especially: the array is the single source the type
  // is derived from, so a literal union written beside it is the drift this rule exists to forbid.
  //
  // IT REPORTS ONCE PER FILE AND NOT ONCE PER PAIR, which is a decision the self-test forced. A
  // global scan over `'O' | 'D' | 'R' | 'A'` matches twice, `'O' | 'D'` and then `'R' | 'A'`, so a
  // four-member union counted as two violations and the number said nothing about how many unions
  // there were. The property is the FILE's, since that is what a reader repairs, so the first match
  // names the spelling and the count counts files.
  LITERAL_UNION.lastIndex = 0
  const union = LITERAL_UNION.exec(code)
  if (union !== null) {
    out.push(
      `${path}: rule 4, writes the trigger-enablement vocabulary as the literal union ` +
        `\`${union[0].replace(/\s+/g, ' ')}\`, which can drift from TRIGGER_ENABLEMENTS. Derive the ` +
        `type from the array with \`(typeof TRIGGER_ENABLEMENTS)[number]\`; a hand-written union is ` +
        `the one spelling that makes WRM-05's own compile-error argument false.`
    )
  }
  return out
}

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, acc)
    else if (name.endsWith('.ts')) acc.push(full)
  }
  return acc
}

/** Rule 2: the choke exists, which is the direction a scan over everybody else cannot check. */
function homeRule() {
  let source
  try {
    source = stripComments(readFileSync(join(ROOT, HOME.split('/').join(sep)), 'utf8'))
  } catch {
    return [
      `rule 2, ${HOME} does not exist, so this gate's rule 1 is exempting a file that is not there ` +
        `and every other file in sol passes for want of a choke to point at.`,
    ]
  }
  const missing = OWNED.filter((name) => !source.includes(name))
  return missing.length === 0
    ? []
    : [
        `rule 2, ${HOME} no longer names ${missing.join(', ')}, so the reader has stopped reading ` +
          `what WRM-05 says it reads and rule 1 is holding an exemption over nothing.`,
      ]
}

/** Rule 3: the subject's own boundary, held against a file that reads the other relations. */
function subjectRule(reported) {
  const out = []
  const overlap = OWNED.filter((name) => NOT_OWNED.includes(name))
  if (overlap.length > 0) {
    out.push(
      `rule 3, ${overlap.join(', ')} is in both OWNED and NOT_OWNED, so this gate's own subject ` +
        `declaration contradicts itself.`
    )
  }
  let witness
  try {
    witness = stripComments(readFileSync(join(ROOT, WITNESS.split('/').join(sep)), 'utf8'))
  } catch {
    out.push(
      `rule 3, the witness ${WITNESS} does not exist, so nothing holds this scan to its narrow ` +
        `subject and a later widening to pg_class or pg_constraint would pass. WRM-05's acceptance ` +
        `line is that this gate stays green WITH WRM-09's boot check present; with the boot check ` +
        `gone there is no such assertion to make.`
    )
    return out
  }
  const reads = NOT_OWNED.filter((name) => witness.includes(name))
  if (reads.length === 0) {
    out.push(
      `rule 3, the witness ${WITNESS} no longer reads any of ${NOT_OWNED.join(', ')}, so the ` +
        `assertion that the two scans of 13-audit-worm.md do not fight is standing over nothing.`
    )
  }
  const against = reported.filter((line) => line.startsWith(`${WITNESS}:`))
  if (against.length > 0) {
    out.push(
      `rule 3, this gate reported ${against.length} violation(s) against ${WITNESS}, which reads ` +
        `${reads.join(', ')} legitimately. That is the collision 13-audit-worm.md's fix order ` +
        `records avoiding: WRM-09's boot check and WRM-05's choke would make each other red, and the ` +
        `only repair available would be a hand-maintained allowlist.`
    )
  }
  return out
}

/**
 * Whether a source CALLS the boot check, as opposed to merely naming it.
 *
 * IT IS A FUNCTION OF ITS OWN SO THE SELF-TEST CAN DRIVE IT, and the reason is a defect this rule
 * shipped with for one run. Written as `wiring.includes(BOOT_CALL)`, rule 5 passed over a wiring
 * whose CALL had been deleted, because the import at the top of the file still carried the
 * identifier: a grep that finds a symbol proves it exists and not that anything uses it, which is
 * the lesson this repository already records about verifying a symbol is used. So the subject is the
 * name followed by `(`, with import statements removed first, since
 * `import { checkImmutabilityTriggerShape } from '...'` has no parenthesis while a dynamic
 * `import(...)` would.
 */
export function callsBootCheck(source) {
  const callable = stripComments(source).replace(/^\s*import[\s\S]*?from\s*'[^']*'/gm, ' ')
  return new RegExp(`\\b${BOOT_CALL}\\s*\\(`).test(callable)
}

/**
 * Rule 5: the refusal has a caller, held in both directions.
 *
 * A text rule and not a spec, because `auditWiring.ready` resolves `Database` from the container and
 * reads `getConfig()`, so driving it needs a booted application. The comment strip matters here as
 * everywhere else: the wiring's own prose explains what the check is for, so a substring test over
 * raw source would pass on a file whose call had been deleted and whose comment survived.
 */
function bootCallerRule() {
  const out = []
  let wiring
  try {
    wiring = stripComments(readFileSync(join(ROOT, BOOT_WIRING.split('/').join(sep)), 'utf8'))
  } catch {
    out.push(
      `rule 5, ${BOOT_WIRING} does not exist, so WRM-05's boot refusal has no production caller and ` +
        `a host would boot with a mutable audit chain in silence.`
    )
    return out
  }
  if (!callsBootCheck(wiring)) {
    out.push(
      `rule 5, ${BOOT_WIRING} does not CALL ${BOOT_CALL}, so WRM-05's shape refusal is a pure ` +
        `function nothing enters: every verdict arm keeps its own witness and no host is ever ` +
        `refused. That is the R4 shape this repository is named after, and it is the mutant this ` +
        `rule was added for after it survived the whole suite.`
    )
  }
  if (!existsSync(join(ROOT, BOOT_CHECK.split('/').join(sep)))) {
    out.push(
      `rule 5, ${BOOT_CHECK} does not exist, so the name rule 5 looks for in the wiring resolves to ` +
        `nothing and this rule would pass over a call to a deleted module.`
    )
  }
  return out
}

const CASES = [
  ['a bare pg_trigger read fails', 'const sql = `SELECT * FROM pg_trigger`', 1],
  ['a tgenabled projection fails', 'const sql = `SELECT t.tgenabled FROM x`', 1],
  ['a tgtype read fails', 'const sql = `SELECT tgtype FROM x`', 1],
  ['a tgqual read fails', 'const sql = `SELECT tgqual IS NOT NULL FROM x`', 1],
  ['two of them in one file are two violations', 'const s = `SELECT tgenabled FROM pg_trigger`', 2],
  ['the same text in the reader passes', 'const sql = `SELECT tgenabled FROM pg_trigger`', 0, HOME],
  [
    'a line comment naming tgenabled is stripped, which is the hit worm_canonical.ts really carries',
    '// the same treatment `tgenabled` gets, for the same reason',
    0,
  ],
  ['a block comment naming pg_trigger is stripped too', '/* SELECT * FROM pg_trigger */', 0],
  [
    'a docblock naming all four is stripped, so this gate cannot redden its own documentation',
    '/** pg_trigger, tgenabled, tgtype and tgqual */',
    0,
  ],
  ['pg_constraint passes, which is WRM-09s boot check', 'const sql = `SELECT conkey FROM pg_constraint`', 0],
  ['pg_class passes, which is the RLS boot probe', 'const sql = `SELECT relname FROM pg_class`', 0],
  ['pg_namespace passes', 'const sql = `SELECT nspname FROM pg_namespace`', 0],
  ['pg_policies passes', 'const sql = `SELECT * FROM pg_policies`', 0],
  ['information_schema passes', 'const s = `SELECT * FROM information_schema.tables`', 0],
  ['a literal enablement union fails rule 4', "type T = 'O' | 'D' | 'R' | 'A'", 1],
  [
    'and a four-member one is ONE violation and not two, which is why rule 4 counts files',
    "type T = 'O' | 'D' | 'R' | 'A'\ntype U = 'R' | 'A'",
    1,
  ],
  ['it fails in the reader too, where the array lives', "type T = 'O' | 'D'", 1, HOME],
  [
    'the array itself passes, because its separators are commas',
    "const E = ['O', 'D', 'R', 'A'] as const",
    0,
    HOME,
  ],
  ['the derived type passes', 'type T = (typeof TRIGGER_ENABLEMENTS)[number]', 0],
  ['a literal union in a comment is stripped', "// the vocabulary is 'O' | 'D' | 'R' | 'A'", 0],
  ['one letter on its own passes, since a character literal could be anything', "const x = 'O'", 0],
  ['an unrelated two-letter union passes', "type T = 'a' | 'b'", 0],
  [
    'SCP-05s own append-only trigger name passes, which the first version of rule 4 reddened',
    'const t = `CREATE TRIGGER sol_platform_designated_no_delete`',
    0,
  ],
  [
    'and so does the chain stubs own trigger name, which the next step renders',
    "const t = 'tenant_audit_logs_no_update'",
    0,
  ],
  ['an unrelated identifier passes', 'const x = readImmutabilityTriggers', 0],
  ['the word trigger on its own passes', 'const x = `ALTER TABLE t DISABLE TRIGGER x`', 0],
  ['a URL with a double slash is not read as a comment', 'const u = `https://x/pg_class`', 0],
]

function selfTest() {
  let failures = 0
  for (const [name, source, expected, path = 'packages/sol/src/x.ts'] of CASES) {
    const got = violationsIn(path, source).length
    const ok = got === expected
    if (!ok) failures++
    console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}  (violaciones: ${got}, esperadas: ${expected})`)
  }

  // THE STRUCTURAL RULES GET CASES OF THEIR OWN, because `violationsIn` cannot express them: rule 2
  // is about a file EXISTING and rule 3 about this gate's own subject declaration, and a self-test
  // that only drove the per-file judge would have left both of them unwatched. Rule 3's third arm is
  // the one that matters, since it is the acceptance line, and it is driven with a fabricated report
  // naming the witness.
  const structural = [
    ['rule 2 passes against the real reader', () => homeRule().length, 0],
    ['rule 3 passes against the real witness and a clean report', () => subjectRule([]).length, 0],
    [
      'rule 3 fails when this gate reports against the witness, which is the widening it forbids',
      () => subjectRule([`${WITNESS}: rule 1, names \`pg_constraint\``]).length,
      1,
    ],
    ['rule 5 passes against the real boot wiring', () => bootCallerRule().length, 0],
    // THE CALL-VERSUS-NAME DISTINCTION, which is the defect rule 5 shipped with for one run and the
    // reason `callsBootCheck` is a function rather than a line. The second case is the mutant: the
    // call deleted and the import left, which the first version of this rule read as a pass.
    [
      'rule 5 sees a call',
      () => (callsBootCheck(`const x = await ${BOOT_CALL}(db, schema, false)`) ? 0 : 1),
      0,
    ],
    [
      'rule 5 does NOT see an import as a call, which is the mutant it was added for',
      () => (callsBootCheck(`import { ${BOOT_CALL} } from '../audit/x.js'`) ? 1 : 0),
      0,
    ],
    [
      'nor a bare mention of the name',
      () => (callsBootCheck(`const names = [${BOOT_CALL}]`) ? 1 : 0),
      0,
    ],
    [
      'nor the name inside a comment',
      () => (callsBootCheck(`// ${BOOT_CALL}(db, schema, false) used to run here`) ? 1 : 0),
      0,
    ],
  ]
  for (const [name, run, expected] of structural) {
    const got = run()
    const ok = got === expected
    if (!ok) failures++
    console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}  (violaciones: ${got}, esperadas: ${expected})`)
  }

  const total = CASES.length + structural.length
  console.log(
    `\ncheck-no-trigger-catalog-query-outside-reader --self-test: ${total} caso(s), ${failures} fallo(s)`
  )
  process.exit(failures === 0 ? 0 : 1)
}

if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  const files = walk(join(ROOT, SUBJECT))
  const violations = []
  for (const file of files) {
    const path = relative(ROOT, file).split(sep).join('/')
    violations.push(...violationsIn(path, readFileSync(file, 'utf8')))
  }
  violations.push(...homeRule())
  violations.push(...subjectRule(violations))
  violations.push(...bootCallerRule())
  for (const v of violations) console.log(`VIOLACION  ${v}`)
  console.log(
    `check-no-trigger-catalog-query-outside-reader: ${files.length} fichero(s) de ${SUBJECT}, ` +
      `${violations.length} violacion(es). El unico sitio donde se lee ${OWNED.join(', ')} es ${HOME}.`
  )
  process.exit(violations.length === 0 ? 0 : 1)
}
