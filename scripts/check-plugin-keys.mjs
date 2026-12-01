#!/usr/bin/env node
/**
 * The plugin platform's scheduler identifiers have one home, and the producer and the consumer
 * compute the same one.
 *
 * THIS GUARD IS NAMED IN THE PRESENT TENSE BY THE MODULE IT POLICES, which is the whole reason its
 * awaited row was worth closing. `jobs/unpublished/plugin_keys.ts` opens with: "Both are
 * `lasagna.`-namespaced, so the `check-plugin-keys` guard fails the build if either literal is
 * constructed anywhere else." No such guard existed. That sentence is `01-diagnosis.md` section 7's
 * habit exactly: a load-bearing claim in a docblock, naming a control by filename, with nothing
 * behind it. The register carried the row AWAITED with `wave: 5` and a one-line reason, "every
 * scheduler identifier that must stay coherent", and no document in this bundle names the guard at
 * all, so what it holds was decided by measuring the tree.
 *
 * WHY THE IDENTIFIERS MATTER, in the module's own words: "Idempotent upsert and dispatch depend on
 * the producer (the scheduler service) and the consumer (the worker firing the tick) computing the
 * SAME id." Two things go wrong if they drift. A schedule id that is not deterministic makes
 * `start()` CREATE a row per pod and per redeploy instead of upserting one, so a schedule fires once
 * per pod. A tick job name the worker does not recognise makes the schedule point at nothing, so it
 * fires nowhere, which is the quieter failure and the worse one.
 *
 * RULE 1: EACH NAMESPACED LITERAL IS WRITTEN IN `plugin_keys.ts` AND NOWHERE ELSE, in both
 * directions. A literal absent from its own home is as red as a second copy, because a rule that
 * passes over an empty subject is `check-isthmus-pillar.mjs`'s failure mode. Comments are stripped
 * first and strings are NOT, which is the opposite of what most scans here do and is forced by the
 * subject: the thing being counted IS a string literal, while `plugin_keys.ts`'s own docblock names
 * both of them in prose. Reading raw source would find two of each in the home file and call a real
 * second copy elsewhere the third.
 *
 * RULE 2: THE TICK JOB'S `static options.name` IS THE CONSTANT AND NOT A LITERAL. This is the
 * producer-consumer agreement, and it is the half rule 1 cannot see: a tick job whose name is
 * `'lasagna.TenantSchedulerTick2'` passes rule 1 cleanly, because the literal rule 1 polices is
 * absent from it, and the schedule then points at a job no worker has registered. Read off the parse
 * tree, so the comment above that line claiming it is single-sourced is not the evidence.
 *
 * RULE 3: EVERY BUILDER TAKES THE BRAND. The module says "a raw string can never reach a schedule id
 * or a job id here", and that holds because each builder's parameter is a `ScheduleName`. Widening it
 * to `string` compiles everywhere and silently admits an unminted name, which is the one way that
 * sentence becomes false without a call site changing.
 *
 * RULE 4: EACH POLICED BUILDER IS CALLED FROM EXACTLY THE DECLARED SET. A second producer of a native
 * schedule id is a second thing `start()` upserts.
 *
 * RULE 5: THE POLICED AND UNPOLICED SETS PARTITION THE MODULE'S EXPORTS, totally. `schedulerJobId` is
 * deliberately NOT policed, and the module says why: it carries no namespace and is best-effort,
 * because BullMQ retains a completed id only for `removeOnComplete` jobs, so the real correctness for
 * critical work is a reconciling schedule and not that id. An exemption with a reason is usable; an
 * exemption nobody wrote down is how a builder joins the module and is policed by nothing. So a NEW
 * export of `plugin_keys.ts` is red until it is in one list or the other.
 *
 * Run:  node scripts/check-plugin-keys.mjs
 *       node scripts/check-plugin-keys.mjs --self-test
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ts from 'typescript'

const ROOT = resolve(import.meta.dirname, '..')
const SOL = 'packages/sol'
const KEYS = 'packages/sol/src/jobs/unpublished/plugin_keys.ts'
const TICK = 'packages/sol/src/jobs/unpublished/tenant_scheduler_tick_job.ts'

/** The constant the tick job's name must be, rather than a literal of the same value. */
export const TICK_NAME_CONST = 'SCHEDULER_TICK_JOB_NAME'

/**
 * The namespaced literals rule 1 holds to one home.
 *
 * Both begin `lasagna.` because a host app's own job of the same purpose would otherwise collide on
 * the shared `@adonisjs/queue` Locator singleton, which is the reason the module gives for the
 * namespace and the reason a second copy anywhere is worth failing a build over.
 */
export const NAMESPACED = ['lasagna.TenantSchedulerTick', 'lasagna.scheduler.']

/** The brand every builder's name parameter must carry, so an unminted string cannot reach an id. */
export const NAME_BRAND = 'ScheduleName'

/**
 * The builders rule 4 polices, with the files allowed to call each.
 *
 * `schedulerScheduleId` has one caller and it is the arming seam. A second caller would be a second
 * thing `start()` upserts against the boringnode adapter, which keys its upsert on this id.
 */
export const POLICED = {
  schedulerScheduleId: ['src/jobs/unpublished/tenant_scheduler_service.ts'],
}

/**
 * The builders rule 5 admits as unpoliced, each with the reason its absence is a decision.
 *
 * Quoted from `plugin_keys.ts` rather than paraphrased, because the module is where the argument
 * belongs and a second wording here is a second claim that can drift from it.
 */
export const UNPOLICED = {
  schedulerJobId:
    'it carries no namespace and is deliberately best-effort: BullMQ retains a completed id only for ' +
    '`removeOnComplete` jobs, so the real correctness for critical work is a reconciling schedule and ' +
    'not this id. Policing its callers would read as a guarantee the id does not make.',
}

function read(relative) {
  const abs = join(ROOT, relative)
  return existsSync(abs) ? readFileSync(abs, 'utf8') : null
}

/**
 * Blank every comment, keeping offsets and keeping string literals.
 *
 * The inverse of what most scans in this repository do, and the subject forces it: rule 1 counts
 * STRING LITERALS, while the home module's docblock names both of them in prose. A raw read finds two
 * of each at home, and a strip that blanked strings as well would find none anywhere.
 */
export function stripComments(source) {
  let out = ''
  let i = 0
  const n = source.length
  const blank = (text) => text.replace(/[^\n]/g, ' ')
  while (i < n) {
    const two = source.slice(i, i + 2)
    if (two === '//') {
      const end = source.indexOf('\n', i)
      const stop = end === -1 ? n : end
      out += blank(source.slice(i, stop))
      i = stop
    } else if (two === '/*') {
      const end = source.indexOf('*/', i + 2)
      const stop = end === -1 ? n : end + 2
      out += blank(source.slice(i, stop))
      i = stop
    } else if (source[i] === "'" || source[i] === '"' || source[i] === '`') {
      const quote = source[i]
      let j = i + 1
      while (j < n && source[j] !== quote) {
        if (source[j] === '\\') j += 1
        j += 1
      }
      out += source.slice(i, Math.min(j + 1, n))
      i = Math.min(j + 1, n)
    } else {
      out += source[i]
      i += 1
    }
  }
  return out
}

/** Every `.ts` under a package directory, as a package-relative path. */
function sources(packageDir) {
  const base = join(ROOT, packageDir)
  const out = []
  const walk = (current, prefix) => {
    if (!existsSync(current)) return
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const next = join(current, entry.name)
      const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === 'build') continue
        walk(next, rel)
      } else if (entry.name.endsWith('.ts')) out.push(rel)
    }
  }
  walk(join(base, 'src'), 'src')
  walk(join(base, 'tests'), 'tests')
  return out
}

/* ------------------------------------------------------------------------------------- the rules */

/** Rule 1. */
export function checkOneHome(hits, home = KEYS, literals = NAMESPACED) {
  const v = []
  for (const literal of literals) {
    const where = hits[literal] ?? {}
    const files = Object.keys(where)
    if (!files.includes(home)) {
      v.push(
        `\`${literal}\` is not written in ${home}, which is its declared home. A rule whose subject ` +
          'is empty passes over everything, so an absent literal is as red as a second copy'
      )
    }
    for (const file of files) {
      if (file === home) continue
      v.push(
        `${file}: writes \`${literal}\`, which ${home} is the single source of. The producer and the ` +
          'consumer have to compute the same id: a second copy is how a schedule comes to point at a ' +
          'job no worker registered, or how `start()` upserts two rows instead of one'
      )
    }
  }
  return v
}

/** Rule 2. The tick job's declared name, read off the parse tree. */
export function tickJobName(source) {
  const file = ts.createSourceFile('tick.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  let found = null
  const walk = (node) => {
    if (
      ts.isPropertyDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'options' &&
      node.initializer !== undefined &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      for (const prop of node.initializer.properties) {
        if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue
        if (prop.name.text !== 'name') continue
        found = ts.isIdentifier(prop.initializer)
          ? { kind: 'identifier', text: prop.initializer.text }
          : { kind: 'other', text: prop.initializer.getText() }
      }
    }
    ts.forEachChild(node, walk)
  }
  walk(file)
  return found
}

export function checkTickName(name, expected = TICK_NAME_CONST) {
  if (name === null) {
    return [
      `${TICK}: no \`static options\` with a \`name\` was found. The tick job's name is what the ` +
        'schedule points at, so a scan that cannot read it is reporting on nothing',
    ]
  }
  if (name.kind !== 'identifier' || name.text !== expected) {
    return [
      `${TICK}: \`static options.name\` is ${JSON.stringify(name.text)} rather than the constant ` +
        `\`${expected}\`. This is the half rule 1 cannot see: a name that is not the policed literal ` +
        'passes that rule cleanly and leaves the schedule pointing at a job no worker has registered',
    ]
  }
  return []
}

/** Rule 3. Each exported builder's first parameter type, read off the parse tree. */
export function builderParams(source) {
  const file = ts.createSourceFile('keys.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const out = {}
  const walk = (node) => {
    if (
      ts.isFunctionDeclaration(node) &&
      node.name !== undefined &&
      node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    ) {
      const first = node.parameters[0]
      out[node.name.text] = first?.type === undefined ? null : first.type.getText()
    }
    ts.forEachChild(node, walk)
  }
  walk(file)
  return out
}

export function checkBrand(params, brand = NAME_BRAND) {
  const v = []
  for (const [builder, type] of Object.entries(params)) {
    if (type === brand) continue
    v.push(
      `${builder}: its name parameter is ${type === null ? 'untyped' : `\`${type}\``} rather than ` +
        `\`${brand}\`. The module claims "a raw string can never reach a schedule id or a job id ` +
        'here", and the brand on the parameter is the whole of that claim: widening it compiles ' +
        'everywhere and admits an unminted name with no call site changing'
    )
  }
  return v
}

/** Rule 4. */
export function checkCallers(callers, policed = POLICED) {
  const v = []
  for (const [builder, allowed] of Object.entries(policed)) {
    const found = callers[builder] ?? []
    for (const file of found) {
      if (allowed.includes(file)) continue
      v.push(
        `${file}: calls \`${builder}\`, which is policed to ${allowed.join(', ')}. A second producer ` +
          'of a native schedule id is a second row `start()` upserts, so a schedule fires once per ' +
          'producer rather than once'
      )
    }
    for (const file of allowed) {
      if (found.includes(file)) continue
      v.push(
        `${file}: is listed as a caller of \`${builder}\` and does not call it. A stale entry widens ` +
          'the allowed set for free'
      )
    }
  }
  return v
}

/** Rule 5. */
export function checkPartition(exported, policed = POLICED, unpoliced = UNPOLICED) {
  const v = []
  for (const builder of exported) {
    const inPoliced = Object.hasOwn(policed, builder)
    const inUnpoliced = Object.hasOwn(unpoliced, builder)
    if (inPoliced && inUnpoliced) {
      v.push(`${builder}: is both policed and declared unpoliced, which decides nothing`)
    } else if (!inPoliced && !inUnpoliced) {
      v.push(
        `${builder}: is exported by ${KEYS} and is neither policed by rule 4 nor declared unpoliced ` +
          'with a reason. An exemption with a reason is usable; one nobody wrote down is how a ' +
          'builder joins this module and is held by nothing'
      )
    }
  }
  for (const builder of [...Object.keys(policed), ...Object.keys(unpoliced)]) {
    if (!exported.includes(builder)) {
      v.push(`${builder}: is listed here and ${KEYS} does not export it. A stale row holds nothing`)
    }
  }
  for (const [builder, reason] of Object.entries(unpoliced)) {
    if (typeof reason !== 'string' || reason.length < 40) {
      v.push(`${builder}: is declared unpoliced with no reason worth reading`)
    }
  }
  return v
}

function main(argv) {
  if (argv.includes('--self-test')) return selfTest()

  const keysSource = read(KEYS)
  if (keysSource === null) {
    console.error(`check-plugin-keys: ${KEYS} does not exist`)
    return 2
  }
  const tickSource = read(TICK)
  if (tickSource === null) {
    console.error(`check-plugin-keys: ${TICK} does not exist`)
    return 2
  }

  const files = sources(SOL)
  const hits = {}
  const callers = {}
  for (const relative of files) {
    const stripped = stripComments(read(`${SOL}/${relative}`) ?? '')
    for (const literal of NAMESPACED) {
      if (stripped.includes(literal)) {
        hits[literal] ??= {}
        hits[literal][`${SOL}/${relative}`] = true
      }
    }
    for (const builder of [...Object.keys(POLICED), ...Object.keys(UNPOLICED)]) {
      if (new RegExp(`\\b${builder}\\s*\\(`).test(stripped)) {
        callers[builder] ??= []
        callers[builder].push(relative)
      }
    }
  }
  // The home module defines each builder and does not call it, so the definition is not a call site.
  for (const builder of Object.keys(callers)) {
    callers[builder] = callers[builder].filter(
      (relative) => `${SOL}/${relative}` !== KEYS && !relative.startsWith('tests/')
    )
  }

  const params = builderParams(keysSource)
  const failures = [
    ...checkOneHome(hits),
    ...checkTickName(tickJobName(tickSource)),
    ...checkBrand(params),
    ...checkCallers(callers),
    ...checkPartition(Object.keys(params)),
  ]

  console.log(
    `check-plugin-keys: ${NAMESPACED.length} namespaced literal(s) over ${files.length} source(s), ` +
      `${Object.keys(params).length} builder(s) (${Object.keys(POLICED).length} policed, ` +
      `${Object.keys(UNPOLICED).length} declared unpoliced), tick job name from the parse tree`
  )

  if (failures.length > 0) {
    console.error(`check-plugin-keys: ${failures.length} violation(s)`)
    for (const failure of failures) console.error(`  - ${failure}`)
    return 1
  }
  console.log(
    'check-plugin-keys: OK, each identifier has one home, the tick job reads the constant, every ' +
      'builder takes the brand, and the exports partition'
  )
  return 0
}

/* ------------------------------------------------------------------------------------ self-test */

function selfTest() {
  let ran = 0
  let failed = 0
  const ok = (name, condition) => {
    ran += 1
    if (!condition) {
      failed += 1
      console.error(`  FAIL ${name}`)
    }
  }
  const red = (name, violations, needle) => {
    ran += 1
    if (!violations.some((v) => v.includes(needle))) {
      failed += 1
      console.error(
        `  FAIL ${name} (expected one naming ${JSON.stringify(needle)}, got ${JSON.stringify(violations)})`
      )
    }
  }

  // --- stripComments, and the direction that makes this guard different ----------------------
  ok(
    'stripComments blanks a line comment',
    !stripComments("// 'lasagna.scheduler.'\nconst a = 1\n").includes('lasagna')
  )
  ok(
    'stripComments blanks a block comment, which is where the home docblock names both literals',
    !stripComments('/* lasagna.TenantSchedulerTick */\nconst a = 1\n').includes('lasagna')
  )
  ok(
    'stripComments KEEPS a string literal, which is the subject',
    stripComments("const a = 'lasagna.TenantSchedulerTick'\n").includes('lasagna.TenantSchedulerTick')
  )
  ok(
    'stripComments keeps offsets one for one',
    stripComments('/* a\nb */\nx\n').length === '/* a\nb */\nx\n'.length
  )
  ok(
    'a comment INSIDE a string is not a comment',
    stripComments("const a = 'http://x/lasagna.scheduler.'\n").includes('lasagna.scheduler.')
  )
  // THE MISTAKE THIS WAVE MADE FOUR TIMES, from the other side. A guard that blanked strings as well
  // as comments would find no occurrence of either literal anywhere, and rule 1's home check is what
  // turns that into a red run rather than a silent pass.
  red(
    'rule 1 reds a literal missing from its own home',
    checkOneHome({}),
    'is not written in packages/sol/src/jobs/unpublished/plugin_keys.ts'
  )

  // --- rule 1 --------------------------------------------------------------------------------
  const homeOnly = {
    'lasagna.TenantSchedulerTick': { [KEYS]: true },
    'lasagna.scheduler.': { [KEYS]: true },
  }
  ok('rule 1 passes with both literals at home only', checkOneHome(homeOnly).length === 0)
  red(
    'rule 1 reds a second copy elsewhere',
    checkOneHome({
      ...homeOnly,
      'lasagna.TenantSchedulerTick': { [KEYS]: true, 'packages/sol/src/other.ts': true },
    }),
    'packages/sol/src/other.ts: writes `lasagna.TenantSchedulerTick`'
  )
  red(
    'rule 1 reds a copy of the prefix, which is how a schedule id gets built by hand',
    checkOneHome({
      ...homeOnly,
      'lasagna.scheduler.': { [KEYS]: true, 'packages/sol/src/jobs/other.ts': true },
    }),
    'packages/sol/src/jobs/other.ts: writes `lasagna.scheduler.`'
  )

  // --- rule 2 --------------------------------------------------------------------------------
  const TICK_OK =
    'export default class TenantSchedulerTickJob extends Job {\n' +
    '  static options = { name: SCHEDULER_TICK_JOB_NAME, maxRetries: 3 }\n}\n'
  ok(
    'tickJobName reads the identifier',
    tickJobName(TICK_OK)?.kind === 'identifier' && tickJobName(TICK_OK)?.text === TICK_NAME_CONST
  )
  ok('rule 2 passes on the real shape', checkTickName(tickJobName(TICK_OK)).length === 0)
  // THE HALF RULE 1 CANNOT SEE, and the reason this rule exists at all.
  red(
    'rule 2 reds a name that is a literal of a DIFFERENT value, which rule 1 never sees',
    checkTickName(tickJobName(TICK_OK.replace(TICK_NAME_CONST, "'lasagna.TenantSchedulerTick2'"))),
    'rather than the constant'
  )
  red(
    'rule 2 reds a name that is the right literal rather than the constant',
    checkTickName(tickJobName(TICK_OK.replace(TICK_NAME_CONST, "'lasagna.TenantSchedulerTick'"))),
    'rather than the constant'
  )
  red(
    'rule 2 reds a tick job with no options at all',
    checkTickName(tickJobName('export default class X extends Job {}\n')),
    'no `static options` with a `name` was found'
  )
  // A COMMENT CLAIMING THE SINGLE SOURCING IS NOT THE EVIDENCE, which is the real file's own shape:
  // the line above `static options` says it is single-sourced with the arming code.
  ok(
    'a constant named only in a comment is not the declared name',
    checkTickName(
      tickJobName(
        'export default class X extends Job {\n' +
          `  // Single-sourced with ${TICK_NAME_CONST} so they cannot disagree.\n` +
          "  static options = { name: 'other', maxRetries: 3 }\n}\n"
      )
    ).length === 1
  )

  // --- rule 3 --------------------------------------------------------------------------------
  const KEYS_OK =
    'export function schedulerScheduleId(name: ScheduleName): string {\n  return `x${name}`\n}\n' +
    'export function schedulerJobId(name: ScheduleName, tenantId: string, period: number): string {\n' +
    '  return `${name}:${tenantId}:${period}`\n}\n'
  ok(
    'builderParams reads both builders and their brands',
    JSON.stringify(builderParams(KEYS_OK)) ===
      JSON.stringify({ schedulerScheduleId: 'ScheduleName', schedulerJobId: 'ScheduleName' })
  )
  ok('rule 3 passes on the real shape', checkBrand(builderParams(KEYS_OK)).length === 0)
  red(
    'rule 3 reds a parameter widened to string',
    checkBrand(builderParams(KEYS_OK.replace('name: ScheduleName): string', 'name: string): string'))),
    'its name parameter is `string` rather than `ScheduleName`'
  )
  red(
    'rule 3 reds an untyped parameter',
    checkBrand(builderParams('export function schedulerScheduleId(name): string {\n  return name\n}\n')),
    'its name parameter is untyped'
  )
  ok(
    'builderParams ignores a non-exported helper',
    builderParams('function local(name: string) {}\n' + KEYS_OK).local === undefined
  )

  // --- rule 4 --------------------------------------------------------------------------------
  const ARM = 'src/jobs/unpublished/tenant_scheduler_service.ts'
  ok('rule 4 passes with the one declared caller', checkCallers({ schedulerScheduleId: [ARM] }).length === 0)
  red(
    'rule 4 reds a second producer of a schedule id',
    checkCallers({ schedulerScheduleId: [ARM, 'src/jobs/other.ts'] }),
    'src/jobs/other.ts: calls `schedulerScheduleId`'
  )
  red(
    'rule 4 reds a stale entry in the allowed set',
    checkCallers({ schedulerScheduleId: [] }),
    'is listed as a caller of `schedulerScheduleId` and does not call it'
  )

  // --- rule 5 --------------------------------------------------------------------------------
  const exported = ['schedulerScheduleId', 'schedulerJobId']
  ok('rule 5 passes on the real partition', checkPartition(exported).length === 0)
  red(
    'rule 5 reds a new builder in neither list',
    checkPartition([...exported, 'schedulerClaimKey']),
    'schedulerClaimKey: is exported by'
  )
  red(
    'rule 5 reds a row naming an export that is gone',
    checkPartition(['schedulerScheduleId']),
    'schedulerJobId: is listed here and'
  )
  red(
    'rule 5 reds a builder in both lists',
    checkPartition(exported, { schedulerJobId: ['x'] }, { schedulerJobId: UNPOLICED.schedulerJobId }),
    'is both policed and declared unpoliced'
  )
  red(
    'rule 5 reds an unpoliced row with no reason worth reading',
    checkPartition(['schedulerJobId'], {}, { schedulerJobId: 'because' }),
    'declared unpoliced with no reason worth reading'
  )

  // --- the real tree, which is the case that can find something ------------------------------
  const realKeys = read(KEYS)
  const realTick = read(TICK)
  ok('the real plugin_keys.ts is there', realKeys !== null)
  ok('the real tick job is there', realTick !== null)
  ok(
    'the real tick job reads the constant',
    realTick !== null && checkTickName(tickJobName(realTick)).length === 0
  )
  ok(
    'both real builders carry the brand',
    realKeys !== null && checkBrand(builderParams(realKeys)).length === 0
  )
  ok(
    'the real exports partition',
    realKeys !== null && checkPartition(Object.keys(builderParams(realKeys))).length === 0
  )
  ok(
    'the home docblock names both literals in prose and the strip does not count them',
    realKeys !== null &&
      NAMESPACED.every((literal) => {
        const raw = realKeys.split(literal).length - 1
        const clean = stripComments(realKeys).split(literal).length - 1
        return raw > clean && clean === 1
      })
  )

  console.log(`check-plugin-keys self-test: ${ran} case(s), ${failed} failure(s)`)
  return failed === 0 ? 0 : 1
}

// The Node floor, tested by the property that makes it matter rather than by parsing
// `process.version`: `import.meta.main` does not exist before 24.2.0, in which case this guard would
// exit 0 having examined nothing.
if (import.meta.main === undefined) {
  console.error(
    `check-plugin-keys: Node ${process.versions.node} does not have import.meta.main, so this guard ` +
      'would exit 0 having examined nothing. Use Node >= 24.2.0 (see .nvmrc).'
  )
  process.exit(2)
}

if (import.meta.main) process.exit(main(process.argv.slice(2)))
