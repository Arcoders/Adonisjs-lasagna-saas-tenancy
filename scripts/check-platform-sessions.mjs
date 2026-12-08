#!/usr/bin/env node
/**
 * SCP-05's scan. `08-scope.md` names `check-platform-sessions.mjs` as the sixth of its seven
 * constructs, "the mint as a single choke with a scan", and until this file that name appeared in a
 * committed document and nowhere on disk.
 *
 * WHAT IT IS FOR, and it is three different jobs that happen to share a reader. The session's brand
 * makes a literal a type error and its private constructor refuses `new`; neither reaches code that
 * goes around the mint entirely, by calling the ledger's own SQL functions or by writing its
 * relations directly. Nor does the type system have anything to say about a SYSTEM source, whose
 * grants and reason are chosen by the code that opens it rather than granted by a host: the compiler
 * checks that the grants are spelled correctly and has no opinion about whether anybody approved
 * them. And nothing in the type system refuses `new HttpContextFactory()`, which is the construction
 * the request brand cannot see.
 *
 * THE FIVE RULES, and the second half of each is what a reviewer should read.
 *   1. THE LEDGER'S FUNCTIONS, BY SHAPE AND NOT BY A ROW. `sol_platform_session_open` and
 *      `sol_platform_session_close` may be named by `src/scope/platform_session.ts` and by nothing
 *      else, and the permission is in THIS source rather than in the ledger, because a choke
 *      declared in a data file can be moved by editing data. `sol_platform_session_is_open` is NOT
 *      restricted here: it answers a question and opens nothing, and ISO-13's policies and the
 *      adapter's per-statement check are both meant to call it.
 *   2. THE LEDGER'S RELATIONS, BY A ROW. A module naming `sol_platform_sessions`,
 *      `sol_platform_session_closures` or `sol_platform_roster` is either implementing the
 *      definer-function arrangement or going around it, and the scan cannot tell which, so a row in
 *      `platform-sessions.ledger.json` is a reviewer saying which. A row binds to the RELATIONS it
 *      names, so a module declared for one relation that starts naming another is red.
 *   3. A SYSTEM SOURCE IS A LITERAL WITH A LEDGER LINE. Every `runAsPlatform` call whose first
 *      argument is an object literal carrying a `system` key must spell `name` as a string literal
 *      that has a row. A first argument that is NOT an object literal is red too, which is the half
 *      that matters: the invariant's words are "a source held in a variable or built at runtime is a
 *      scan hit rather than an unledgered session", and without that half rule 3 would be one
 *      variable away from nothing.
 *   4. NO FABRICATED CONTEXT. `HttpContextFactory` and `new HttpContext(` in a production module are
 *      red. The request brand refuses a context the framework's factory built, at compile time, with
 *      no cast; what this rule reaches is the cast, and sol's own code having no reason to build a
 *      context outside a test is what makes the rule cheap.
 *   5. EVERY ROW BINDS BOTH WAYS, AND `wave` SAYS WHICH DIRECTION. A row with no `wave` must have
 *      its call site or its file HERE, so a row cannot outlive what it was written for. A row with a
 *      `wave` must NOT, so the day that wave lands the row goes red until somebody deletes the
 *      `wave` and reads what it now excuses. Three of the five relation rows carry a wave today,
 *      because ISO-13's policy renderer, the doctor's line and ISO-15's owner read all land in wave
 *      4, and `20-execution.md`'s eleventh ordering is why they are later rather than missing.
 *
 * WHY THE READER IS A PARSE, which is the same answer `check-no-raw-transaction.mjs` gives and for a
 * sharper reason here. The subjects of rules 1 and 2 are SQL identifiers, so they live in STRING
 * literals, and a text scan over this repository would match them in prose: this docblock alone names
 * every one of them, `platform_session.ts` names two relations in its own comments, and
 * `08-scope.md`'s block names all three. A parse counts a string and not a sentence, which is the
 * lesson this repository has now recorded four times.
 *
 * WHAT IT CANNOT TELL, in the words `00-foundation.md` asks for.
 *   - It reads a relation or function name only where that name appears WHOLE in one string literal
 *     or in one template's literal spans. `'sol_platform_' + 'sessions'` and a template with a
 *     substitution splitting the name are both invisible to it. That is a real hole and it is not
 *     closable by a reader of this kind; what stands behind it is that the runtime role holds no
 *     privilege on the relations, so a concatenated name reaches a permission error rather than a
 *     row.
 *   - Rule 3 judges the SPELLING of a system source and never its grants. A ledgered call site that
 *     asks for `shared-plane:write-unattributed` when its row says `shared-plane:read` is not red
 *     here; the roster is what refuses it at runtime, by intersection, and the `refused` audit row is
 *     what makes the difference visible. Holding the two against each other would need the scan to
 *     resolve the `grants` argument, which is a variable at most real call sites.
 *   - It knows nothing about whether a module that names a relation uses it the way its row says.
 *   - Its subject is a package's `src/` and, since 2026-12-09, its `providers/`. Anything else a
 *     package ships is invisible: `bin/`, a `configure.ts` at the package root and a stub are all
 *     outside, and a session opened from one of those is unjudged. The two directories are the ones
 *     every package in this tree keeps TypeScript in, and widening it to "every tracked `.ts`" would
 *     put the tests in the subject, where a fixture opening a fake session is the correct thing to
 *     write.
 *
 * Run:   node scripts/check-platform-sessions.mjs [--package <dir>]
 * Test:  node scripts/check-platform-sessions.mjs --self-test
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { subjects } from './check-api-entry-coverage.mjs'

const SELF = fileURLToPath(import.meta.url)
const ROOT = resolve(dirname(SELF), '..')

/** The ledger, beside the `src/` it declares against. */
export const LEDGER = 'platform-sessions.ledger.json'

/**
 * The two functions that OPEN and CLOSE a session, which rule 1 holds to the mint.
 *
 * `sol_platform_session_is_open` is deliberately not here. It answers a question and changes nothing,
 * and the two callers it is written for, ISO-13's policies and the adapter's per-statement check, are
 * both outside the mint by design.
 */
export const LEDGER_FUNCTIONS = ['sol_platform_session_open', 'sol_platform_session_close']

/** The relations rule 2 holds to a declared row. */
export const LEDGER_RELATIONS = [
  'sol_platform_sessions',
  'sol_platform_session_closures',
  'sol_platform_roster',
  // ISO-13's designated set, added 2026-11-03 with the clause that reads it. It is held by this rule
  // and not by a rule of its own because the arrangement is identical: the provisioning connection
  // alone writes it, neither the runtime role nor a designated role holds any privilege on it, and a
  // module naming it is either implementing that or going around it.
  'sol_platform_designated_roles',
]

/**
 * The one module permitted the two functions by shape.
 *
 * It is a constant in this file and not a row in the ledger, for the reason rule 1 states. SCP-05's
 * own words are that `runAsPlatform` is the only caller of the ledger's open and close functions in
 * sol, and this is where that sentence is enforced.
 */
export const MINT = 'src/scope/platform_session.ts'

/** The mint is also where a system source may be assembled, because it is the function that takes one. */
export const CONTEXT_FABRICATIONS = ['HttpContextFactory', 'HttpContext']

/** One path spelling, so a row from the ledger and a path from the disk compare. */
const norm = (p) => posix.normalize(String(p).replace(/\\/g, '/')).replace(/^\.\//, '')

// ---------------------------------------------------------------------------------------------
// The reader. A parse, for the reason the docblock gives.
// ---------------------------------------------------------------------------------------------

/**
 * Every SQL identifier of interest named in a STRING of one module, as `{ name, line }`.
 *
 * It reads string literals, no-substitution templates, and the literal SPANS of a template with
 * substitutions, which is where every one of this package's SQL statements lives. It does not read
 * comments, and that is the whole reason it exists: the file it is scanning names all five of these
 * identifiers in prose, and so does the mint.
 */
export function sqlNamesIn(source, names, fileName = 'module.ts') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS)
  const found = []
  const at = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1

  const look = (text, node) => {
    for (const name of names) {
      // A word boundary on both sides, so `sol_platform_sessions` is not found inside
      // `sol_platform_sessions_system_shape`, which is a CONSTRAINT name the migration writes and
      // not the relation. Without it the constraint would make every migration a hit for a relation
      // it only names in passing.
      const re = new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9_])`)
      if (re.test(text)) found.push({ name, line: at(node) })
    }
  }

  const visit = (node) => {
    if (ts.isStringLiteralLike(node)) look(node.text, node)
    else if (ts.isTemplateExpression(node)) {
      look(node.head.text, node)
      for (const span of node.templateSpans) look(span.literal.text, node)
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return found
}

/**
 * Every `runAsPlatform` call in one module, with what the scan can tell about its first argument.
 *
 * Three verdicts and they are not the same finding. `operator` is a source the host authorizes at
 * runtime and is nothing to do with this ledger. `system` carries the `name` when it is a string
 * literal and `undefined` when it is not, which is rule 3's second half. `unreadable` is a first
 * argument that is not an object literal at all, which is the shape the invariant calls "held in a
 * variable or built at runtime".
 */
export function platformCallsIn(source, fileName = 'module.ts') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS)
  const found = []
  const at = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1

  const visit = (node) => {
    if (ts.isCallExpression(node) && calleeName(node.expression) === 'runAsPlatform') {
      found.push({ ...readSource(node.arguments[0]), line: at(node) })
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return found
}

/** `runAsPlatform(...)`, `tenancy.runAsPlatform(...)` and `x['runAsPlatform'](...)` all read alike. */
function calleeName(callee) {
  if (ts.isIdentifier(callee)) return callee.text
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text
  if (
    ts.isElementAccessExpression(callee) &&
    callee.argumentExpression &&
    ts.isStringLiteralLike(callee.argumentExpression)
  ) {
    return callee.argumentExpression.text
  }
  return undefined
}

/** What the first argument of a `runAsPlatform` call says about itself. */
function readSource(arg) {
  if (!arg || !ts.isObjectLiteralExpression(arg)) return { kind: 'unreadable' }

  const prop = arg.properties.find(
    (p) =>
      (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) &&
      p.name &&
      ts.isIdentifier(p.name) &&
      p.name.text === 'system'
  )
  if (!prop) return { kind: 'operator' }

  // A shorthand `{ system }` is an object literal whose system VALUE is a variable, which rule 3
  // refuses for the same reason it refuses a non-literal first argument.
  if (!ts.isPropertyAssignment(prop) || !ts.isObjectLiteralExpression(prop.initializer)) {
    return { kind: 'system', name: undefined }
  }

  const nameProp = prop.initializer.properties.find(
    (p) => ts.isPropertyAssignment(p) && p.name && ts.isIdentifier(p.name) && p.name.text === 'name'
  )
  if (!nameProp || !ts.isPropertyAssignment(nameProp)) return { kind: 'system', name: undefined }
  if (!ts.isStringLiteralLike(nameProp.initializer)) return { kind: 'system', name: undefined }
  return { kind: 'system', name: nameProp.initializer.text }
}

/** Every identifier NAMED in code (not in a string or a comment) in one module, as a Set. */
export function identifiersIn(source, fileName = 'module.ts') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS)
  const out = new Set()
  const visit = (node) => {
    if (ts.isIdentifier(node)) out.add(node.text)
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return out
}

/**
 * Every `.ts` module under a directory, as PACKAGE-relative POSIX paths carrying the `src/` prefix.
 *
 * The prefix is kept because every other ledger in this repository keys on `src/...`, which
 * `check-no-raw-transaction.mjs` records in the same words: a reviewer reading one beside another
 * should not have to translate a path in their head.
 */
function modulesUnder(dir, prefix = 'src') {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...modulesUnder(join(dir, entry.name), rel))
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) out.push(rel)
  }
  return out.sort()
}

// ---------------------------------------------------------------------------------------------
// The ledger.
// ---------------------------------------------------------------------------------------------

/**
 * Read and SHAPE-CHECK the ledger.
 *
 * A malformed row is a refusal with exit 2 and never a row the gate skips, which is
 * `check-no-raw-transaction.mjs`'s rule and the reason is the same: a row the reader cannot
 * understand is a declaration nobody is holding, and the file would then excuse whatever it failed to
 * parse. The `_` key is prose and is read past; anything else at the top level is a refusal, so a
 * field nobody reads cannot sit here looking like a control.
 */
export function readLedger(text, where = LEDGER) {
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    return { error: `${where} is not valid JSON: ${error.message}` }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { error: `${where} must be a JSON object` }
  }

  const known = ['_', 'systemSources', 'relationExclusions']
  for (const key of Object.keys(parsed)) {
    if (!known.includes(key)) {
      return { error: `${where} carries an unknown top-level key "${key}"; known: ${known.join(', ')}` }
    }
  }

  const sources = parsed.systemSources ?? {}
  const exclusions = parsed.relationExclusions ?? {}
  if (sources === null || typeof sources !== 'object' || Array.isArray(sources)) {
    return { error: `${where}: systemSources must be an object` }
  }
  if (exclusions === null || typeof exclusions !== 'object' || Array.isArray(exclusions)) {
    return { error: `${where}: relationExclusions must be an object` }
  }

  for (const [name, row] of Object.entries(sources)) {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) {
      return { error: `${where}: systemSources["${name}"] must be an object` }
    }
    if (!Array.isArray(row.grants) || row.grants.length === 0) {
      return { error: `${where}: systemSources["${name}"] needs a non-empty grants array` }
    }
    if (typeof row.reason !== 'string' || row.reason.trim() === '') {
      return { error: `${where}: systemSources["${name}"] needs a non-empty reason` }
    }
    if (typeof row.review !== 'string' || row.review.trim() === '') {
      return { error: `${where}: systemSources["${name}"] needs a review reference` }
    }
    if (row.wave !== undefined && !Number.isInteger(row.wave)) {
      return { error: `${where}: systemSources["${name}"].wave must be an integer wave number` }
    }
  }

  for (const [file, row] of Object.entries(exclusions)) {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) {
      return { error: `${where}: relationExclusions["${file}"] must be an object` }
    }
    if (!Array.isArray(row.relations) || row.relations.length === 0) {
      return { error: `${where}: relationExclusions["${file}"] needs a non-empty relations array` }
    }
    for (const relation of row.relations) {
      if (!LEDGER_RELATIONS.includes(relation)) {
        return {
          error: `${where}: relationExclusions["${file}"] names "${relation}", which is not one of ${LEDGER_RELATIONS.join(', ')}`,
        }
      }
    }
    if (typeof row.why !== 'string' || row.why.trim() === '') {
      return { error: `${where}: relationExclusions["${file}"] needs a non-empty why` }
    }
    if (row.wave !== undefined && !Number.isInteger(row.wave)) {
      return { error: `${where}: relationExclusions["${file}"].wave must be an integer wave number` }
    }
  }

  return { sources, exclusions }
}

// ---------------------------------------------------------------------------------------------
// The judgement.
// ---------------------------------------------------------------------------------------------

/** Read one package into the state the judgement needs, or say why it cannot be judged. */
export function readPackage(dir) {
  const label = packageLabel(dir)
  const srcDir = join(dir, 'src')
  if (!existsSync(srcDir)) return { skip: `${label}: has no src/, so SCP-05 is not judged here` }

  const ledgerPath = join(dir, LEDGER)
  if (!existsSync(ledgerPath)) {
    return { error: `${label}: commits no ${LEDGER}, so no system source and no relation name is declared and SCP-05 cannot be judged` }
  }

  const ledger = readLedger(readFileSync(ledgerPath, 'utf8'), `${label}/${LEDGER}`)
  if (ledger.error) return { error: ledger.error }

  const modules = {}
  for (const rel of modulesUnder(srcDir)) {
    modules[rel] = readFileSync(join(dir, rel), 'utf8')
  }
  // AND `providers/`, WHICH THIS SCAN WAS BLIND TO UNTIL 2026-12-09 AND WHICH IS WHERE A SATELLITE
  // KEEPS THE ONE MODULE A HOST LOADS FIRST. sol's provider lives at `src/providers/sol_provider.ts`
  // and was judged all along; every satellite in this tree keeps its provider in a SIBLING of `src/`,
  // so the five rules stopped at a directory boundary that only sol happens to be on the right side
  // of. Nothing was hiding there before this widening, measured by grep over the four satellites'
  // providers, which is the honest version of "no defect was found": the subject became reachable in
  // the commit that first put a session in one, the metrics rollup's fleet read, and the alternative
  // was moving that call into `src/` to satisfy a scan rather than a reader. That is the shape wave 9
  // and wave 10 have each paid for once, a rule inert over exactly the files it was written about.
  const providersDir = join(dir, 'providers')
  if (existsSync(providersDir)) {
    for (const rel of modulesUnder(providersDir, 'providers')) {
      modules[rel] = readFileSync(join(dir, rel), 'utf8')
    }
  }

  return { label, modules, sources: ledger.sources, exclusions: ledger.exclusions }
}

function packageLabel(dir) {
  const manifest = join(dir, 'package.json')
  if (existsSync(manifest)) {
    try {
      const name = JSON.parse(readFileSync(manifest, 'utf8')).name
      if (typeof name === 'string' && name) return name
    } catch {
      // A package.json this gate cannot parse is not this gate's finding; fall back to the path.
    }
  }
  return norm(dir)
}

/** Judge one package. Returns the violations and the counts a run prints. */
// @sol-invariant SCP-05 scan
// The five rules, which is where this gate is a control rather than a reader. The readers above are
// held by the self-test; what a rewrite of THIS span could do silently is excuse a module the ledger
// never declared.
export function judge(state) {
  const v = []
  const { modules, sources, exclusions } = state
  const files = Object.keys(modules)

  let systemCalls = 0
  const calledNames = new Set()
  const neededExclusions = new Map()

  for (const [rel, source] of Object.entries(modules)) {
    // ---- Rule 1: the two ledger functions, by shape. ----
    for (const hit of sqlNamesIn(source, LEDGER_FUNCTIONS, rel)) {
      if (rel !== MINT) {
        v.push(
          `rule 1: ${rel} names ${hit.name} at line ${hit.line}, and only ${MINT} may. ` +
            `Opening or closing a session outside the mint is a session with no audit row and no ` +
            `horizon anybody chose: route it through tenancy.runAsPlatform`
        )
      }
    }

    // ---- Rule 2: the three relations, by a row. ----
    const named = new Set(sqlNamesIn(source, LEDGER_RELATIONS, rel).map((h) => h.name))
    if (named.size > 0) {
      const row = exclusions[rel]
      if (!row) {
        v.push(
          `rule 2: ${rel} names ${[...named].sort().join(', ')} and ${LEDGER} declares nothing for it. ` +
            `The runtime role holds no privilege on these relations and they are written only through ` +
            `SECURITY DEFINER functions, so a module naming one is either implementing that or going ` +
            `around it: declare it with its relations and its reason`
        )
      } else {
        neededExclusions.set(rel, named)
        for (const relation of named) {
          if (!row.relations.includes(relation)) {
            v.push(
              `rule 2: ${rel} names ${relation} and its ${LEDGER} row declares only ` +
                `${row.relations.join(', ')}. A row binds to the relations it names, so a module that ` +
                `starts reaching a second one says so`
            )
          }
        }
      }
    }

    // ---- Rule 3: a system source is a literal with a ledger line. ----
    for (const call of platformCallsIn(source, rel)) {
      if (call.kind === 'operator') continue

      if (call.kind === 'unreadable') {
        v.push(
          `rule 3: ${rel} calls runAsPlatform at line ${call.line} with a source this scan cannot ` +
            `read, because the first argument is not an object literal. A source held in a variable ` +
            `or built at runtime is how an unledgered system session gets opened: spell it at the ` +
            `call site`
        )
        continue
      }

      systemCalls++
      if (call.name === undefined) {
        v.push(
          `rule 3: ${rel} opens a system session at line ${call.line} whose name is not a string ` +
            `literal, so no row in ${LEDGER} can be held against it. A system session's grants and ` +
            `reason are chosen by the code that opens it, and its ledger line is the only review it gets`
        )
        continue
      }

      calledNames.add(call.name)
      if (!sources[call.name]) {
        v.push(
          `rule 3: ${rel} opens a system session named "${call.name}" at line ${call.line} and ` +
            `${LEDGER} has no row for it. Add one with its grants, its reason and a review reference`
        )
      }
    }

    // ---- Rule 4: no fabricated context. ----
    const identifiers = identifiersIn(source, rel)
    for (const name of CONTEXT_FABRICATIONS) {
      // `HttpContext` is a legitimate TYPE in a production module and an illegitimate CONSTRUCTION, so
      // the subject is `new HttpContext(` and the bare identifier is not a finding. `HttpContextFactory`
      // has no legitimate use at all here: it exists to build a context nothing dispatched.
      const offends =
        name === 'HttpContextFactory'
          ? identifiers.has(name)
          : newExpressionsIn(source, rel).includes(name)
      if (offends) {
        v.push(
          `rule 4: ${rel} ${name === 'HttpContextFactory' ? `names ${name}` : `writes new ${name}(`}, ` +
            `which builds a context sol's middleware never dispatched. The request brand refuses such ` +
            `a context at compile time with no cast; this rule is what reaches the cast`
        )
      }
    }
  }

  // ---- Rule 5: every row binds both ways, and `wave` says which direction. ----
  let debt = 0
  for (const [name, row] of Object.entries(sources)) {
    const called = calledNames.has(name)
    if (row.wave === undefined && !called) {
      v.push(
        `rule 5: ${LEDGER} declares the system source "${name}" and no module opens it. A row with ` +
          `no wave is a call site that EXISTS: give it a wave if it is owed, or delete it`
      )
    }
    if (row.wave !== undefined) {
      debt++
      if (called) {
        v.push(
          `rule 5: ${LEDGER} declares the system source "${name}" as owed to wave ${row.wave}, and a ` +
            `module opens it now. Delete the wave and read what the row excuses`
        )
      }
    }
  }

  // AN EXCLUSION'S BOTH-WAYS TEST IS WHETHER IT DOES ANY WORK, and not whether its file exists. The
  // first version of this rule asked the second question and the gate's own run over the real package
  // refuted it in two rows: `src/isolation/rls.ts` and `src/isolation/rls_boot_probe.ts` were carried
  // by wave 2 and are both HERE, while the code inside them that names these relations is ISO-13's
  // and ISO-15's and lands in wave 4. So a row owed to a wave would have been red on arrival for
  // every module that already existed, which is the same mistake `anchor-debt.json`'s own header
  // records being made once already: a debt row says "not built yet" and not "no file yet".
  for (const [file, row] of Object.entries(exclusions)) {
    const needed = neededExclusions.has(file)
    if (row.wave === undefined) {
      if (!files.includes(file)) {
        v.push(
          `rule 5: ${LEDGER} declares the relation exclusion ${file} and the package has no such ` +
            `module. A renamed module leaves its exemption behind pointing at nothing, and the next ` +
            `module to take that path inherits it: give it a wave if it is owed, or delete it`
        )
      } else if (!needed) {
        v.push(
          `rule 5: ${LEDGER} declares the relation exclusion ${file} and that module names none of ` +
            `${row.relations.join(', ')}. The row holds nothing open: delete it`
        )
      }
    } else {
      debt++
      if (needed) {
        v.push(
          `rule 5: ${LEDGER} declares the relation exclusion ${file} as owed to wave ${row.wave}, and ` +
            `that module names a declared relation NOW. Delete the wave and read what the row excuses`
        )
      }
    }
  }

  return {
    violations: v,
    counts: {
      modules: files.length,
      systemCalls,
      sources: Object.keys(sources).length,
      exclusions: Object.keys(exclusions).length,
      debt,
    },
  }
}
// @sol-invariant-end SCP-05

/** The constructor names of every `new X(...)` in one module. */
export function newExpressionsIn(source, fileName = 'module.ts') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS)
  const out = []
  const visit = (node) => {
    if (ts.isNewExpression(node)) {
      const name = calleeName(node.expression)
      if (name) out.push(name)
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return out
}

export function main(argv) {
  const chosen = subjects(argv, ROOT)
  if (chosen.error) {
    console.error(`check-platform-sessions: ${chosen.error}`)
    process.exit(2)
  }

  const violations = []
  const skipped = []
  let judged = 0
  for (const dir of chosen.dirs) {
    const state = readPackage(dir)
    if (state.error) {
      console.error(`check-platform-sessions: ${state.error}`)
      process.exit(2)
    }
    if (state.skip) {
      skipped.push(state.skip)
      continue
    }
    judged++
    const { violations: found, counts } = judge(state)
    violations.push(...found)
    console.log(
      `${state.label}: ${counts.systemCalls} system session call site(s) over ${counts.modules} module(s), ` +
        `${counts.sources} ledgered source(s) and ${counts.exclusions} relation exclusion(s), of which ` +
        `${counts.debt} ${counts.debt === 1 ? 'is' : 'are'} owed to a named wave`
    )
  }

  for (const s of skipped) console.log(`not judged: ${s}`)
  if (judged === 0) {
    console.error(
      `check-platform-sessions: judged no package, so this run reports nothing about SCP-05. ` +
        `${chosen.dirs.length} director${chosen.dirs.length === 1 ? 'y was' : 'ies were'} read and none has a src/`
    )
    process.exit(1)
  }
  if (violations.length > 0) {
    for (const line of violations) console.error(`SCP-05 ${line}`)
    console.error(`check-platform-sessions: ${violations.length} violation(s) over ${judged} package(s)`)
    process.exit(1)
  }
  console.log(`check-platform-sessions: SCP-05's choke holds over ${judged} package(s)`)
}

// ---------------------------------------------------------------------------------------------
// The self-test. Every rule is planted against a fixture package and watched going red, and every
// case that reaches an exit code SPAWNS this script, because the exit codes live in the run block and
// a case that calls `judge` directly cannot see them.
// ---------------------------------------------------------------------------------------------

/** Build a fixture package: `src/` modules plus a ledger, as given. */
function fixture(root, name, { modules = {}, ledger = {} } = {}) {
  const dir = join(root, name)
  mkdirSync(join(dir, 'src'), { recursive: true })
  for (const [rel, text] of Object.entries(modules)) {
    const full = join(dir, rel)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, text)
  }
  if (ledger !== null) writeFileSync(join(dir, LEDGER), JSON.stringify(ledger, null, 2))
  return dir
}

/** The mint, written as the real one is, so every fixture satisfies rule 1 without saying so. */
const MINT_SOURCE =
  "const open = 'SELECT granted FROM sol_platform_session_open(?)'\n" +
  "const close = 'SELECT sol_platform_session_close(?, ?, ?)'\n" +
  'export const q = [open, close]\n'

const withMint = (modules) => ({ [MINT]: MINT_SOURCE, ...modules })

function spawnSelf(args) {
  try {
    const out = execFileSync(process.execPath, [SELF, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { code: 0, out }
  } catch (error) {
    return { code: error.status ?? 1, out: `${error.stdout ?? ''}${error.stderr ?? ''}` }
  }
}

function selfTest() {
  const failures = []
  // COUNTED, and the count is PRINTED, because the register holds a floor against it: an exit code is
  // not a suite, and a suite that lost cases is a weaker guard that still exits 0.
  let cases = 0
  const say = (label, ok, detail = '') => {
    cases++
    if (!ok) failures.push(`${label}${detail ? `: ${detail}` : ''}`)
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok || !detail ? '' : ` (${detail})`}`)
  }

  const scratch = mkdtempSync(join(tmpdir(), 'check-platform-sessions-'))
  try {
    // ---- The readers, over the forms a line-wise scan is wrong about. ----
    say(
      'sqlNamesIn reads a name in a single-quoted string',
      sqlNamesIn("const q = 'SELECT 1 FROM sol_platform_sessions'", LEDGER_RELATIONS).length === 1
    )
    say(
      'sqlNamesIn reads a name in a template with substitutions',
      sqlNamesIn('const q = `SELECT ${cols} FROM sol_platform_roster`', LEDGER_RELATIONS).length === 1
    )
    say(
      'sqlNamesIn reads a name in a LATER span of a template',
      sqlNamesIn('const q = `SELECT ${a} FROM t JOIN sol_platform_sessions s`', LEDGER_RELATIONS)
        .length === 1
    )
    say(
      'sqlNamesIn does NOT read a name in a line comment, which is why this gate parses',
      sqlNamesIn('// reads sol_platform_sessions one day\nconst a = 1', LEDGER_RELATIONS).length === 0
    )
    say(
      'sqlNamesIn does NOT read a name in a block comment',
      sqlNamesIn('/** sol_platform_roster is the roster */\nconst a = 1', LEDGER_RELATIONS).length === 0
    )
    say(
      'sqlNamesIn does not match a relation inside a longer identifier, which is the constraint name',
      sqlNamesIn("const q = 'CONSTRAINT sol_platform_sessions_system_shape CHECK (x)'", LEDGER_RELATIONS)
        .length === 0
    )
    say(
      'sqlNamesIn reads the two functions apart from the is-open one',
      sqlNamesIn("const a = 'sol_platform_session_is_open(?)'", LEDGER_FUNCTIONS).length === 0
    )
    say(
      'sqlNamesIn reports the line of the string',
      sqlNamesIn("const a = 1\nconst q = 'sol_platform_roster'", LEDGER_RELATIONS)[0].line === 2
    )

    say(
      'platformCallsIn reads an operator source',
      platformCallsIn('runAsPlatform({ operator: { request } }, o, fn)')[0].kind === 'operator'
    )
    say(
      'platformCallsIn reads a system source name',
      platformCallsIn("runAsPlatform({ system: { entry: 'job', name: 'sweep' } }, o, fn)")[0].name ===
        'sweep'
    )
    say(
      'platformCallsIn reads a call through the tenancy facade',
      platformCallsIn("tenancy.runAsPlatform({ system: { entry: 'job', name: 's' } }, o, fn)")[0]
        .name === 's'
    )
    say(
      'platformCallsIn reports a first argument held in a variable as unreadable',
      platformCallsIn('runAsPlatform(source, o, fn)')[0].kind === 'unreadable'
    )
    say(
      'platformCallsIn reports a shorthand system property as a nameless system source',
      platformCallsIn('runAsPlatform({ system }, o, fn)')[0].name === undefined
    )
    say(
      'platformCallsIn reports a computed system name as nameless',
      platformCallsIn("runAsPlatform({ system: { entry: 'job', name: n } }, o, fn)")[0].name ===
        undefined
    )
    say(
      'platformCallsIn does not read a call of another name',
      platformCallsIn("runAsTenant({ system: { name: 'x' } })").length === 0
    )
    say(
      'platformCallsIn does not read runAsPlatform in a comment',
      platformCallsIn("// runAsPlatform({ system: { name: 'x' } })\nconst a = 1").length === 0
    )

    say('newExpressionsIn reads a constructor name', newExpressionsIn('new HttpContext(a)')[0] === 'HttpContext')
    say(
      'newExpressionsIn does not read a bare type reference',
      newExpressionsIn('let c: HttpContext\n').length === 0
    )

    // ---- The ledger's shape. ----
    say('readLedger accepts an empty ledger', readLedger('{}').error === undefined)
    say('readLedger refuses malformed JSON', readLedger('{').error !== undefined)
    say('readLedger refuses an array', readLedger('[]').error !== undefined)
    say(
      'readLedger refuses an unknown top-level key, so a field nobody reads cannot look like a control',
      readLedger('{"somethingElse":{}}').error !== undefined
    )
    say(
      'readLedger refuses a system source with no grants',
      readLedger('{"systemSources":{"s":{"grants":[],"reason":"r","review":"v"}}}').error !== undefined
    )
    say(
      'readLedger refuses a system source with no reason',
      readLedger('{"systemSources":{"s":{"grants":["tenant:enter"],"reason":" ","review":"v"}}}')
        .error !== undefined
    )
    say(
      'readLedger refuses a system source with no review reference',
      readLedger('{"systemSources":{"s":{"grants":["tenant:enter"],"reason":"r"}}}').error !== undefined
    )
    say(
      'readLedger refuses an exclusion naming a relation that is not one',
      readLedger('{"relationExclusions":{"src/a.ts":{"relations":["tenants"],"why":"w"}}}').error !==
        undefined
    )
    say(
      'readLedger refuses an exclusion with no why',
      readLedger('{"relationExclusions":{"src/a.ts":{"relations":["sol_platform_roster"],"why":""}}}')
        .error !== undefined
    )
    say(
      'readLedger refuses a non-integer wave',
      readLedger(
        '{"relationExclusions":{"src/a.ts":{"relations":["sol_platform_roster"],"why":"w","wave":"soon"}}}'
      ).error !== undefined
    )

    // ---- Rule 1, planted. ----
    {
      const dir = fixture(scratch, 'rule1', {
        modules: withMint({ 'src/sneak.ts': "const q = 'SELECT sol_platform_session_open(?)'\n" }),
      })
      const { violations } = judge(readPackage(dir))
      say(
        'rule 1: opening a session outside the mint is red',
        violations.some((x) => x.startsWith('rule 1') && x.includes('src/sneak.ts'))
      )
    }
    {
      const dir = fixture(scratch, 'rule1-null', { modules: withMint({}) })
      say('rule 1 null mutant: the mint alone is green', judge(readPackage(dir)).violations.length === 0)
    }
    {
      const dir = fixture(scratch, 'rule1-isopen', {
        modules: withMint({ 'src/policy.ts': "const q = 'sol_platform_session_is_open(?)'\n" }),
      })
      say(
        'rule 1: the is-open function is NOT held to the mint, because it opens nothing',
        judge(readPackage(dir)).violations.length === 0
      )
    }

    // ---- Rule 2, planted. ----
    {
      const dir = fixture(scratch, 'rule2', {
        modules: withMint({ 'src/raw.ts': "const q = 'INSERT INTO sol_platform_sessions VALUES (1)'\n" }),
      })
      const { violations } = judge(readPackage(dir))
      say(
        'rule 2: naming a relation with no row is red',
        violations.some((x) => x.startsWith('rule 2') && x.includes('src/raw.ts'))
      )
    }
    {
      const dir = fixture(scratch, 'rule2-declared', {
        modules: withMint({ 'src/raw.ts': "const q = 'SELECT 1 FROM sol_platform_sessions'\n" }),
        ledger: {
          relationExclusions: {
            'src/raw.ts': { relations: ['sol_platform_sessions'], why: 'the reviewer said so' },
          },
        },
      })
      say(
        'rule 2 null mutant: a declared relation is green',
        judge(readPackage(dir)).violations.length === 0
      )
    }
    {
      const dir = fixture(scratch, 'rule2-second', {
        modules: withMint({
          'src/raw.ts':
            "const a = 'SELECT 1 FROM sol_platform_sessions'\nconst b = 'SELECT 1 FROM sol_platform_roster'\n",
        }),
        ledger: {
          relationExclusions: {
            'src/raw.ts': { relations: ['sol_platform_sessions'], why: 'only the one' },
          },
        },
      })
      const { violations } = judge(readPackage(dir))
      say(
        'rule 2: a declared module reaching a SECOND relation is red',
        violations.some((x) => x.startsWith('rule 2') && x.includes('sol_platform_roster'))
      )
    }

    // ---- Rule 3, planted. ----
    {
      const dir = fixture(scratch, 'rule3-unledgered', {
        modules: withMint({
          'src/sweep.ts': "runAsPlatform({ system: { entry: 'tick', name: 'nightly' } }, o, fn)\n",
        }),
      })
      const { violations } = judge(readPackage(dir))
      say(
        'rule 3: a system session with no ledger row is red',
        violations.some((x) => x.startsWith('rule 3') && x.includes('nightly'))
      )
    }
    {
      const dir = fixture(scratch, 'rule3-ledgered', {
        modules: withMint({
          'src/sweep.ts': "runAsPlatform({ system: { entry: 'tick', name: 'nightly' } }, o, fn)\n",
        }),
        ledger: {
          systemSources: {
            nightly: { grants: ['shared-plane:read'], reason: 'the nightly sweep', review: 'a record' },
          },
        },
      })
      say(
        'rule 3 null mutant: a ledgered system session is green',
        judge(readPackage(dir)).violations.length === 0
      )
    }
    // THE SUBJECT, WHICH IS A DIFFERENT CLAIM FROM THE PREDICATE AND THE ONE THIS GATE WAS WRONG
    // ABOUT. Until 2026-12-09 `readPackage` read `src/` alone, and every satellite in this tree
    // keeps its provider in a sibling directory, so these two cases are the whole of what the
    // widening bought: a session opened from a provider is judged, and one with a row is not.
    {
      const dir = fixture(scratch, 'providers-unledgered', {
        modules: withMint({
          'providers/thing_provider.ts':
            "runAsPlatform({ system: { entry: 'command', name: 'drain' } }, o, fn)\n",
        }),
      })
      const { violations } = judge(readPackage(dir))
      say(
        'rule 3: an unledgered session in a satellite provider is red, which is the subject widening',
        violations.some((x) => x.startsWith('rule 3') && x.includes('providers/thing_provider.ts'))
      )
    }
    {
      const dir = fixture(scratch, 'providers-ledgered', {
        modules: withMint({
          'providers/thing_provider.ts':
            "runAsPlatform({ system: { entry: 'command', name: 'drain' } }, o, fn)\n",
        }),
        ledger: {
          systemSources: {
            drain: { grants: ['shared-plane:read'], reason: 'the drain', review: 'a record' },
          },
        },
      })
      say(
        'providers null mutant: a ledgered session in a provider is green',
        judge(readPackage(dir)).violations.length === 0
      )
    }
    {
      // AND RULE 5 BINDS THE OTHER WAY OVER THE SAME DIRECTORY, which is the half that went red on
      // the real tree the hour the widening was written: the row existed and the call site was in a
      // directory nothing read, so the gate reported a declaration nobody was holding.
      const dir = fixture(scratch, 'providers-rule5', {
        modules: withMint({ 'src/quiet.ts': 'export const a = 1\n' }),
        ledger: {
          systemSources: {
            drain: { grants: ['shared-plane:read'], reason: 'the drain', review: 'a record' },
          },
        },
      })
      const { violations } = judge(readPackage(dir))
      say(
        'rule 5: a row whose only call site would be in providers/ is red when that file is absent',
        violations.some((x) => x.startsWith('rule 5') && x.includes('drain'))
      )
    }
    {
      const dir = fixture(scratch, 'rule3-variable', {
        modules: withMint({ 'src/sweep.ts': 'runAsPlatform(source, o, fn)\n' }),
      })
      const { violations } = judge(readPackage(dir))
      say(
        'rule 3: a source held in a VARIABLE is red, which is the half the invariant names',
        violations.some((x) => x.startsWith('rule 3') && x.includes('not an object literal'))
      )
    }
    {
      const dir = fixture(scratch, 'rule3-computed', {
        modules: withMint({
          'src/sweep.ts': "runAsPlatform({ system: { entry: 'tick', name: pick() } }, o, fn)\n",
        }),
      })
      const { violations } = judge(readPackage(dir))
      say(
        'rule 3: a system name built at runtime is red',
        violations.some((x) => x.startsWith('rule 3') && x.includes('not a string literal'))
      )
    }
    {
      const dir = fixture(scratch, 'rule3-operator', {
        modules: withMint({ 'src/admin.ts': 'runAsPlatform({ operator: { request } }, o, fn)\n' }),
      })
      say(
        'rule 3: an operator source needs no row, because the host authorizes it at runtime',
        judge(readPackage(dir)).violations.length === 0
      )
    }

    // ---- Rule 4, planted. ----
    {
      const dir = fixture(scratch, 'rule4-factory', {
        modules: withMint({ 'src/bad.ts': 'const c = new HttpContextFactory().create()\n' }),
      })
      const { violations } = judge(readPackage(dir))
      say(
        'rule 4: HttpContextFactory in a production module is red',
        violations.some((x) => x.startsWith('rule 4'))
      )
    }
    {
      const dir = fixture(scratch, 'rule4-new', {
        modules: withMint({ 'src/bad.ts': 'const c = new HttpContext(a, b)\n' }),
      })
      const { violations } = judge(readPackage(dir))
      say(
        'rule 4: new HttpContext( is red',
        violations.some((x) => x.startsWith('rule 4') && x.includes('new HttpContext('))
      )
    }
    {
      const dir = fixture(scratch, 'rule4-type', {
        modules: withMint({
          'src/ok.ts': "import type { HttpContext } from 'x'\nexport const f = (c: HttpContext) => c\n",
        }),
      })
      say(
        'rule 4 null mutant: HttpContext as a TYPE is green, which is every honest use of it',
        judge(readPackage(dir)).violations.length === 0
      )
    }

    // ---- Rule 5, both directions. ----
    {
      const dir = fixture(scratch, 'rule5-orphan-source', {
        modules: withMint({}),
        ledger: {
          systemSources: { ghost: { grants: ['tenant:enter'], reason: 'r', review: 'v' } },
        },
      })
      const { violations } = judge(readPackage(dir))
      say(
        'rule 5: a system row with no wave and no call site is red',
        violations.some((x) => x.startsWith('rule 5') && x.includes('ghost'))
      )
    }
    {
      const dir = fixture(scratch, 'rule5-owed-source', {
        modules: withMint({}),
        ledger: {
          systemSources: { later: { grants: ['tenant:enter'], reason: 'r', review: 'v', wave: 8 } },
        },
      })
      const { violations, counts } = judge(readPackage(dir))
      say('rule 5 null mutant: a system row OWED to a wave is green', violations.length === 0)
      say('rule 5: an owed row is counted as debt and printed', counts.debt === 1)
    }
    {
      const dir = fixture(scratch, 'rule5-arrived-source', {
        modules: withMint({
          'src/sweep.ts': "runAsPlatform({ system: { entry: 'tick', name: 'later' } }, o, fn)\n",
        }),
        ledger: {
          systemSources: { later: { grants: ['tenant:enter'], reason: 'r', review: 'v', wave: 8 } },
        },
      })
      const { violations } = judge(readPackage(dir))
      say(
        'rule 5: a row owed to a wave whose call site is HERE is red, so the wave cannot outlive itself',
        violations.some((x) => x.startsWith('rule 5') && x.includes('Delete the wave'))
      )
    }
    {
      const dir = fixture(scratch, 'rule5-orphan-exclusion', {
        modules: withMint({}),
        ledger: {
          relationExclusions: {
            'src/gone.ts': { relations: ['sol_platform_roster'], why: 'it was here once' },
          },
        },
      })
      const { violations } = judge(readPackage(dir))
      say(
        'rule 5: an exclusion naming a module the package does not have is red',
        violations.some((x) => x.startsWith('rule 5') && x.includes('src/gone.ts'))
      )
    }
    {
      const dir = fixture(scratch, 'rule5-idle-exclusion', {
        modules: withMint({ 'src/quiet.ts': 'export const a = 1\n' }),
        ledger: {
          relationExclusions: {
            'src/quiet.ts': { relations: ['sol_platform_roster'], why: 'it used to name one' },
          },
        },
      })
      const { violations } = judge(readPackage(dir))
      say(
        'rule 5: an exclusion whose module names no relation holds nothing open and is red',
        violations.some((x) => x.startsWith('rule 5') && x.includes('holds nothing open'))
      )
    }
    {
      const dir = fixture(scratch, 'rule5-arrived-exclusion', {
        modules: withMint({ 'src/soon.ts': "const q = 'SELECT 1 FROM sol_platform_roster'\n" }),
        ledger: {
          relationExclusions: {
            'src/soon.ts': { relations: ['sol_platform_roster'], why: 'wave 4 writes it', wave: 4 },
          },
        },
      })
      const { violations } = judge(readPackage(dir))
      say(
        'rule 5: an owed exclusion whose module NAMES a relation now is red',
        violations.some((x) => x.startsWith('rule 5') && x.includes('Delete the wave'))
      )
    }
    {
      // The case that refuted the first version of rule 5, kept as a case so it cannot come back.
      const dir = fixture(scratch, 'rule5-owed-but-present', {
        modules: withMint({ 'src/carried.ts': 'export const a = 1\n' }),
        ledger: {
          relationExclusions: {
            'src/carried.ts': {
              relations: ['sol_platform_sessions'],
              why: "ISO-13's policy renderer, in this module, in wave 4",
              wave: 4,
            },
          },
        },
      })
      say(
        'rule 5 null mutant: an owed exclusion whose module EXISTS but names nothing yet is green',
        judge(readPackage(dir)).violations.length === 0
      )
    }

    // ---- The run block, spawned, because the exit codes live there. ----
    {
      const dir = fixture(scratch, 'spawn-green', { modules: withMint({}) })
      const run = spawnSelf(['--package', dir])
      say('a clean package exits 0', run.code === 0, `code ${run.code}`)
      say("a clean run says the choke holds", run.out.includes("SCP-05's choke holds"))
      say('a clean run prints its counts', /module\(s\)/.test(run.out))
    }
    {
      const dir = fixture(scratch, 'spawn-red', {
        modules: withMint({ 'src/sneak.ts': "const q = 'sol_platform_session_open(?)'\n" }),
      })
      const run = spawnSelf(['--package', dir])
      say('a violation exits 1', run.code === 1, `code ${run.code}`)
      say('a violation is printed with its rule', run.out.includes('SCP-05 rule 1'))
    }
    {
      const dir = fixture(scratch, 'spawn-no-ledger', { modules: withMint({}), ledger: null })
      const run = spawnSelf(['--package', dir])
      say('a package with no ledger REFUSES with exit 2', run.code === 2, `code ${run.code}`)
      say('the refusal names the ledger', run.out.includes(LEDGER))
    }
    {
      const dir = fixture(scratch, 'spawn-bad-ledger', { modules: withMint({}) })
      writeFileSync(join(dir, LEDGER), '{ not json')
      const run = spawnSelf(['--package', dir])
      say('a malformed ledger REFUSES with exit 2 rather than skipping rows', run.code === 2, `code ${run.code}`)
    }
    {
      const dir = join(scratch, 'spawn-no-src')
      mkdirSync(dir, { recursive: true })
      const run = spawnSelf(['--package', dir])
      say('a directory with no src/ judges nothing and exits 1', run.code === 1, `code ${run.code}`)
      say('that run says it reported nothing about SCP-05', run.out.includes('reports nothing about SCP-05'))
    }

    // ---- The real package, which is the case that matters most. ----
    {
      const real = join(ROOT, 'packages', 'sol')
      if (existsSync(join(real, 'src'))) {
        const state = readPackage(real)
        say('the real package reads', state.error === undefined, state.error ?? '')
        if (!state.error && !state.skip) {
          const { violations } = judge(state)
          say('the real package is green', violations.length === 0, violations.join(' | '))
        }
      } else {
        say('the real package is not here, so it is not judged', true)
      }
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }

  console.log(`check-platform-sessions --self-test: ${cases} case(s), ${failures.length} failure(s)`)
  if (failures.length > 0) {
    for (const f of failures) console.error(`FAIL ${f}`)
    process.exit(1)
  }
}

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`, every
// guard in this repository guarded this way is a silent no-op, and finding 1 of
// `WAVE-2-2026-10-31-the-carry.md` is the measurement: 33 of them printed nothing and exited 0.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else main(process.argv.slice(2))
}
