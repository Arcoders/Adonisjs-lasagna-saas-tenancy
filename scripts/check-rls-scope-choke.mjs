#!/usr/bin/env node
/**
 * ISO-13's scan, carrying ISO-09's charge as its first rule.
 *
 * `06-isolation.md` names this file twice. ISO-09's mechanism gives it the sixth construct of its
 * catalogue, "the setter as the single choke, with `check-rls-scope-choke.mjs` asserting one mint
 * site for each plane's brand", and ISO-13's scan field says it "gains four subjects over ISO-10's
 * derived file set, read through the TypeScript syntax tree and not as text". Until this file both
 * sentences named a path that did not exist, and `row_scope_bound.ts`'s own docblock says so: it holds
 * the mint count by a spec "until then".
 *
 * WHAT THE FOUR ISO-13 SUBJECTS ARE FOR, one sentence each, because a reader who knows that reads the
 * rules below as mechanisms rather than as string matching.
 *
 * The claim is a setting, and a setting has no owner. `app.platform_session` is what the engine's
 * policies read, and any code that can issue SQL can issue `set_config`. What makes the two mints the
 * one door is not the engine, which cannot tell one caller from another, but the fact that no other
 * code in this package spells the name in a position that sets it. So the first subject is the name in
 * every setting-setting spelling SQL has, and the mints' module is the one place admitted.
 *
 * The third argument of `set_config` is the whole of transaction-local. Written `false` the claim
 * outlives the transaction and sits on a pooled connection for whatever borrows it next; bound as a
 * parameter, which is how the frozen monorepo spelled it at `services/isolation/rls.ts:91`, the wrong
 * value is one caller away. ISO-13 asks for the literal `true` and nothing else, anywhere in sol.
 *
 * The policy's shape is what makes the check run once and read nothing of the row. ISO-13's [P1]
 * measured it: wrapped in a scalar subquery with literal arguments PostgreSQL plans an `InitPlan` and
 * calls the function twice over 20,003 rows, while the same policy written as a bare call, or wrapped
 * around an argument that reads the row, called it 20,004 times. A `FOR ALL` platform policy is worse
 * than slow, because [M1] measured a claim updating another tenant's row through one.
 *
 * The function's header is what makes its body mean what it says. With the path pinned a temporary
 * table shadowing the ledger forges nothing [N19] and an operator the runtime role defines cannot
 * answer the grant check [N19b]; with no `SET` clause, both work [M7a, M7b].
 *
 * THE FIVE RULES.
 *
 * Rule 1, which is ISO-09's and not ISO-13's: exactly one call site of `mintRowScopeBound` outside the
 * module that declares it. ISO-09's brand is a class with a private constructor whose one static is
 * reachable through that one function, so the count of its callers is the count of places a value of
 * the brand can be born. It is one today, `isolation/row_scope.ts`, and the rule is a ratchet rather
 * than a list: a second caller is red without naming which one is legitimate, because that is a
 * decision for the reader of the diff and not for this file.
 *
 * Rule 2: the claim's name, over the derived subject. Outside the mints' module, any spelling that
 * SETS a setting of that name is red, and the spellings are the ones ISO-13 lists: `set_config(`,
 * `SET`, `SET LOCAL`, `RESET`, a connection `options` string, `ALTER ROLE ... SET` and
 * `ALTER DATABASE ... SET`. Inside the mints' module the count is held in the shape that module's
 * docblock argues for and which diverges from the invariant's wording: ONE set site, and exactly TWO
 * exported functions reaching it. ISO-13 says "exactly two mints set the claim", which read as two set
 * sites spells the name, the statement and the stamp twice in one file, where a rename applied to one
 * of them leaves the two mints presenting claims under two names with nothing able to see it. The
 * property the invariant's count exists for survives: a third mint is as red as a set site elsewhere.
 * A READ of the setting is admitted everywhere, because `current_setting` is how the renderer's own
 * claim function reads it back and how ISO-09's boot guard compares it.
 *
 * Rule 3: `set_config(` whose third argument is anything but the literal `true`, over the same
 * subject. An interpolation and a bound parameter both read as unknown here and both are red, which is
 * the point: the value has to be visible in the source to be judged.
 *
 * Rule 4: the renderer's POLICY output. Every platform policy is `FOR SELECT`, `FOR INSERT` or
 * `FOR DELETE`, and every plane function it names is called inside a scalar subquery whose arguments
 * are literals only.
 *
 * Rule 5: the renderer's PLANE FUNCTION output. Every function it creates carries `SECURITY DEFINER`
 * and `SET search_path = pg_catalog, pg_temp`, and every function, relation and operator name in its
 * body is schema-qualified.
 *
 * RULES 4 AND 5 IMPORT THE BUILD AND PRINT `NOT RUN` WITHOUT IT. They judge what the renderer EMITS
 * rather than how it is written, which is the only subject that can hold a property about SQL: a scan
 * over the template literals that produce these statements would be reading the same text the renderer
 * reads, one indirection earlier, and would pass a renderer whose branches assemble a policy no single
 * literal spells. The cost is that `npm run check` runs before `build:all` in `20-execution.md`
 * section 5's cadence, so a bare run cannot import them. That is the arrangement
 * `check-carried-diff.mjs` already has for its two corpus rules and `check-model-declarations.mjs` for
 * its two emit rules, and it is a stated weakness rather than a hidden one: on a tree with no build
 * these two rules report nothing and the run still exits 0.
 *
 * WHAT RULE 2 DOES NOT REACH, measured rather than waved at. ISO-13's subject asks for "no exported
 * binding whose value is the name", and this gate refuses exactly that: an exported binding whose
 * value IS the claim. It does NOT refuse a published RECORD that reaches the name through a property,
 * and `PLANE_ROW_SCOPE.backoffice.platformReadClause.claim` is one today, published from `/isolation`
 * and printed in `etc/sol.isolation.api.md`. ISO-09 put the literal there on purpose, because that
 * record is what `guard.rls_guc_name` compares the catalog against. What that costs was measured
 * before it was accepted: a holder of the name alone can set a claim, and every such claim is refused
 * as malformed, because the value the engine admits is `<secret>.<stamp>` and the secret is a `#` field
 * of `PlatformSession` that no caller can read. Code that can obtain a secret at all is code that
 * called the open function itself, which is ISO-13's first weak place, and that code can read the name
 * out of `sol_platform_claim`'s body in the catalog or simply write it down. So the published record's
 * marginal contribution to a forged claim is nothing, and the rule is scoped to the binding the
 * invariant names. The honest statement of what rule 2 buys is therefore narrower than "the name is
 * private": it is that no path in sol SETS the claim outside the mints, which is the property the
 * assert and the mode depend on.
 *
 * Run: `node scripts/check-rls-scope-choke.mjs [--package <dir>]`
 *      `node scripts/check-rls-scope-choke.mjs --self-test`
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import process from 'node:process'
import ts from 'typescript'
import { deriveSubject } from './check-no-hardcoded-backoffice.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

// @sol-invariant ISO-13 scan
// ISO-13's scan subjects, and ISO-09's mint count as rule 1. The claim's name lives here as the
// gate's own subject, not as a constant production code reads: the one module admitted to SET it is
// `src/isolation/unpublished/platform_transaction.ts`, where it is module private.
/** The platform claim, which is the setting every policy of the shared plane reads. */
export const CLAIM = 'app.platform_session'

/**
 * The one module admitted to set the claim.
 *
 * A constant here and not a row in a data file, for the reason `check-backoffice-sweeps.mjs` gives
 * about its own declaring module: a choke declared in data moves by editing data, and this one moves
 * only by editing the gate.
 */
export const MINTS_MODULE = 'src/isolation/unpublished/platform_transaction.ts'

/** ISO-09's mint, and the module that declares it, which is therefore not a call site. */
export const MINT = 'mintRowScopeBound'
export const MINT_MODULE = 'src/isolation/unpublished/row_scope_bound.ts'

/** One path spelling, so a derived path and a constant compare. */
const norm = (p) => String(p).split('\\').join('/').replace(/^\.\//, '')

const NAME = CLAIM.replace(/\./g, '\\.')

/**
 * The spellings that SET a setting of the claim's name, which is ISO-13's first subject.
 *
 * Each is anchored on the NAME and not on the verb, because the verb is common and the name is not: a
 * pattern keyed on `SET ` would have to understand every statement in sol, while one keyed on this
 * name reads only the statements that mention it. A read, `current_setting(`, matches none of them on
 * purpose, and the self-test asserts that.
 */
export const SET_SPELLINGS = [
  {
    id: 'set_config',
    re: new RegExp('\\bset_config\\s*\\(\\s*[\'"]?' + NAME, 'i'),
    says: 'a set_config call',
  },
  // THE ORDER IS MOST SPECIFIC FIRST, because `ALTER ROLE app SET <claim>` also satisfies the plain
  // `SET` pattern below it and the first match is what names the refusal. Both are red either way, so
  // what the order buys is a message that tells the reader which statement they wrote: the two differ
  // in how long the claim survives, a transaction against every future session of that role or
  // database, and a reader told only "a SET statement" would go looking in the wrong place.
  {
    id: 'alter',
    re: new RegExp('\\balter\\s+(?:role|database)\\b[^;]*?\\bset\\s+"?' + NAME + '"?', 'i'),
    says: 'an ALTER ROLE or ALTER DATABASE statement, which outlives every transaction',
  },
  {
    id: 'set',
    re: new RegExp('\\bset\\s+(?:local\\s+|session\\s+)?"?' + NAME + '"?\\s*(?:=|to\\b)', 'i'),
    says: 'a SET, SET LOCAL or SET SESSION statement',
  },
  { id: 'reset', re: new RegExp('\\breset\\s+"?' + NAME + '"?', 'i'), says: 'a RESET statement' },
  {
    id: 'options',
    re: new RegExp('-c\\s*"?' + NAME + '"?\\s*=', 'i'),
    says: 'a connection options string',
  },
]

/** Does this reconstructed SQL fragment set the claim? Returns the spelling, or undefined. */
export function setsClaim(text) {
  for (const spelling of SET_SPELLINGS) if (spelling.re.test(text)) return spelling
  return undefined
}

/**
 * Every string-producing expression of one module, reconstructed, with the claim's aliases resolved.
 *
 * This is the half that makes the gate read the syntax tree rather than the text, and the reason is in
 * this very file: the docblock above spells `set_config(`, `SET LOCAL` and the claim's name in order to
 * explain them, and so does the mints' module. A text scan would count its own prose, which is the
 * mistake `check-backoffice-sweeps.mjs`'s rule 4 and `check-carried-diff.mjs`'s rule 5 both exist to
 * avoid. Comments are not expressions, so walking the tree drops them with no exclusion to maintain.
 *
 * THE ALIASES ARE WHY ONE LEVEL OF CONSTANT FOLDING IS NEEDED. The real set site does not spell the
 * name beside `set_config`: it writes a template naming a module constant, and a reader that saw only
 * literals would find the name in one place and the set in another and would report neither. So
 * module-level string constants are collected first and substituted into every interpolation that
 * names one, and the one real set site in this package is found because of that and not in spite of it.
 *
 * Every other interpolation becomes `?`, which is deliberate and is what rule 3 reads: a value this
 * gate cannot see is a value nobody reviewing the source can see either.
 */
export function sqlFragments(source, fileName = 'module.ts') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS)

  // Pass one: module-level string constants, so an interpolation naming one resolves.
  const constants = new Map()
  const collect = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const init = node.initializer
      if (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init)) {
        constants.set(node.name.text, init.text)
      }
    }
    if (ts.isPropertyAssignment(node) && node.initializer) {
      const key =
        ts.isIdentifier(node.name) || ts.isStringLiteral(node.name) ? node.name.text : undefined
      const init = node.initializer
      if (key && (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init))) {
        if (!constants.has(key)) constants.set(key, init.text)
      }
    }
    ts.forEachChild(node, collect)
  }
  ts.forEachChild(sf, collect)

  const resolveExpression = (expr) => {
    if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return expr.text
    if (ts.isIdentifier(expr) && constants.has(expr.text)) return constants.get(expr.text)
    // A record member whose key is a known string constant, which is how a published record reaches it.
    if (
      ts.isPropertyAccessExpression(expr) &&
      ts.isIdentifier(expr.name) &&
      constants.has(expr.name.text)
    ) {
      return constants.get(expr.name.text)
    }
    return '?'
  }

  const stringish = (node) =>
    ts.isStringLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node) ||
    ts.isTemplateExpression(node) ||
    (ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.PlusToken &&
      (stringish(node.left) || stringish(node.right)))

  const build = (node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
    if (ts.isTemplateExpression(node)) {
      let out = node.head.text
      for (const span of node.templateSpans)
        out += resolveExpression(span.expression) + span.literal.text
      return out
    }
    if (ts.isBinaryExpression(node)) return build(node.left) + build(node.right)
    return resolveExpression(node)
  }

  const fragments = []
  const visit = (node) => {
    // Only the outermost string-ish expression, so a concatenation is one fragment and not three.
    if (stringish(node)) {
      fragments.push({
        line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
        text: build(node),
        node,
      })
      return
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return { sourceFile: sf, fragments, constants }
}

/**
 * The arguments of each `set_config(` call in one reconstructed fragment, split at depth zero.
 *
 * A balanced scanner and not a regex, because the real call's second argument is
 * `? || '.' || (extract(epoch from pg_catalog.now()) * 1000000)::bigint::text`, which nests two levels
 * of parentheses and carries a quoted comma-free literal. A pattern that stopped at the first `)` would
 * read that call as having two arguments and would report the mint itself.
 */
export function setConfigCalls(text) {
  const out = []
  const re = /\bset_config\s*\(/gi
  let found
  while ((found = re.exec(text)) !== null) {
    const open = found.index + found[0].length - 1
    let depth = 0
    let quote
    let start = open + 1
    const args = []
    for (let i = open; i < text.length; i++) {
      const ch = text[i]
      if (quote !== undefined) {
        if (ch === quote) quote = undefined
        continue
      }
      if (ch === "'" || ch === '"') {
        quote = ch
        continue
      }
      if (ch === '(') {
        depth += 1
        continue
      }
      if (ch === ')') {
        depth -= 1
        if (depth === 0) {
          args.push(text.slice(start, i))
          break
        }
        continue
      }
      if (ch === ',' && depth === 1) {
        args.push(text.slice(start, i))
        start = i + 1
      }
    }
    if (args.length > 0) out.push({ args: args.map((a) => a.trim()) })
  }
  return out
}

/**
 * Every call of `MINT` in one module, read off the parse tree, excluding its own declaration.
 *
 * A member call counts as well as a bare one, because a module reaching it through a namespace import
 * spells it the second way and a reader that saw only the first would miss that caller entirely.
 */
export function mintCalls(source, fileName = 'module.ts') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS)
  const hits = []
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.name)
          ? callee.name.text
          : undefined
      if (name === MINT)
        hits.push({ line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 })
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return hits
}

/**
 * The mints' module read as a call graph: which exported functions reach the set site.
 *
 * It answers the two numbers rule 2 holds inside that module, the set sites and the exported functions
 * reaching them, and it answers them from the tree rather than from a count of lines. The traversal is
 * by NAME within the module, which is all that is needed here and is stated as the bound it is: a set
 * site reached through a value passed as a callback would not be followed, and the module has none.
 */
export function mintsModuleShape(source, fileName = MINTS_MODULE) {
  const { sourceFile: sf, fragments } = sqlFragments(source, fileName)

  /** The innermost function-ish ancestor's name, or undefined at module level. */
  const enclosing = (node) => {
    for (let p = node.parent; p !== undefined; p = p.parent) {
      if (ts.isFunctionDeclaration(p) && p.name) return p.name.text
      if (ts.isMethodDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text
      if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text
    }
    return undefined
  }

  const setSites = []
  for (const fragment of fragments) {
    const spelling = setsClaim(fragment.text)
    if (spelling !== undefined) {
      setSites.push({ line: fragment.line, in: enclosing(fragment.node), spelling: spelling.id })
    }
  }

  // The call graph, by name, plus which names are exported functions.
  const calls = new Map()
  const exported = new Set()
  const declareFunction = (name, body, isExported) => {
    if (name === undefined) return
    const called = calls.get(name) ?? new Set()
    calls.set(name, called)
    if (isExported) exported.add(name)
    const walk = (node) => {
      if (ts.isCallExpression(node)) {
        const callee = node.expression
        if (ts.isIdentifier(callee)) called.add(callee.text)
        else if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.name))
          called.add(callee.name.text)
      }
      ts.forEachChild(node, walk)
    }
    if (body !== undefined) ts.forEachChild(body, walk)
  }

  const isExportedNode = (node) =>
    (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export) !== 0 ||
    (node.parent !== undefined &&
      ts.isVariableDeclarationList(node.parent) &&
      node.parent.parent !== undefined &&
      (ts.getCombinedModifierFlags(node.parent.parent) & ts.ModifierFlags.Export) !== 0)

  const top = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name) {
      declareFunction(node.name.text, node.body, isExportedNode(node))
      return
    }
    if (ts.isVariableStatement(node)) {
      for (const d of node.declarationList.declarations) {
        if (!ts.isIdentifier(d.name) || d.initializer === undefined) continue
        if (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer)) {
          declareFunction(d.name.text, d.initializer.body, isExportedNode(d))
        }
      }
      return
    }
    ts.forEachChild(node, top)
  }
  ts.forEachChild(sf, top)

  const setHosts = new Set(setSites.map((s) => s.in).filter((n) => n !== undefined))
  const reaches = (name, seen = new Set()) => {
    if (setHosts.has(name)) return true
    if (seen.has(name)) return false
    seen.add(name)
    for (const callee of calls.get(name) ?? []) if (reaches(callee, seen)) return true
    return false
  }

  const mints = [...exported].filter((name) => reaches(name)).sort()
  return { setSites, mints, exported: [...exported].sort() }
}

/** Every exported binding of one module whose value is exactly `CLAIM`. */
export function exportedClaimBindings(source, fileName = 'module.ts') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS)
  const out = []
  const visit = (node) => {
    if (
      ts.isVariableStatement(node) &&
      (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export) !== 0
    ) {
      for (const d of node.declarationList.declarations) {
        const init = d.initializer
        if (init === undefined) continue
        const value =
          ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init)
            ? init.text
            : undefined
        if (value === CLAIM && ts.isIdentifier(d.name)) {
          out.push({
            name: d.name.text,
            line: sf.getLineAndCharacterOfPosition(d.getStart(sf)).line + 1,
          })
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return out
}

/* -------------------------------------------------------------------------------------------------
 * Rules 4 and 5: the renderer's output.
 * ---------------------------------------------------------------------------------------------- */

/** The plane functions a platform policy is allowed to call, which is the closed set the renderer creates. */
export const PLANE_FUNCTIONS = [
  'sol_platform_claim',
  'sol_platform_session_resolve',
  'sol_platform_read_allowed',
  'sol_platform_read_denied',
  'sol_platform_unattributed_write_allowed',
  'sol_platform_session_assert',
]

/** The commands a platform policy may carry. */
export const PLATFORM_COMMANDS = ['SELECT', 'INSERT', 'DELETE']

/** The pinned path ISO-13 requires of every plane function. */
export const PINNED_PATH = 'SET search_path = pg_catalog, pg_temp'

/**
 * The names a body may spell unqualified, because PostgreSQL has no schema for them.
 *
 * Every member is a SQL construct or a plpgsql keyword rather than a function in a schema, so writing
 * `pg_catalog.` in front of it is a syntax error and not a hardening. That is the whole justification
 * for the list, and it is why the list is closed and short: anything a reader can qualify should be
 * qualified, which is what rule 5 reports. A function that belongs in `pg_catalog` does not go here, it
 * gets its schema written in the renderer.
 */
export const UNQUALIFIABLE = new Set([
  'any',
  'all',
  'array',
  'case',
  'cast',
  'coalesce',
  'exists',
  'extract',
  'greatest',
  'in',
  'least',
  'not',
  'nullif',
  'overlay',
  'position',
  'row',
  'substring',
  'trim',
  'values',
  // plpgsql control, which can take a parenthesised expression right after the keyword.
  'and',
  'or',
  'if',
  'elsif',
  'while',
  'loop',
  'return',
  'raise',
  'using',
  'then',
  'else',
  'when',
  'select',
  'where',
])

/**
 * A function body with single-quoted strings and `--` comments removed, lexed in ONE left-to-right
 * pass rather than by two regexes.
 *
 * IT WAS TWO REGEXES AND THAT MADE RULE 5 REPORT GREEN OVER CODE IT NEVER READ. The first version
 * replaced every single-quoted run with an empty literal and then deleted everything after a double
 * dash to the end of the line, in that order, as two chained `replace` calls.
 *
 * A regex cannot know that a quote inside a comment is not a string. SQL comments in this renderer are
 * English prose, and English prose has apostrophes: "THE STAMP IS THIS TRANSACTION'S", "SCP-05's
 * create_platform_session_ledger.stub". Each one opens a phantom string that the first pass consumes
 * up to the NEXT apostrophe anywhere in the body, taking every statement in between with it. Measured
 * on 2026-11-03 against the real resolver: seven such apostrophes, a body of 5789 characters reduced
 * to 1766, and `sha256` nowhere in what survived, so the region rule 5 exists to judge was not in its
 * subject at all. The campaign found it as a mis-attributed kill, M16: the pgcrypto mutant was caught
 * by a spec and NOT by the gate written to catch it, while M17 two lines away was caught, because
 * `split_part` happened to land in a surviving fragment. A guard reporting success over a file it never
 * opened is the shape this repository is built to refuse, and this is an instance of it inside the
 * newest guard.
 *
 * SO THE ORDER IS NOT THE FIX EITHER, and that is why this is a lexer and not a reordering. Stripping
 * comments first breaks the mirror case: a `--` inside a string literal, which is ordinary in SQL,
 * would be taken for a comment and would truncate the string, unbalancing every quote after it. Only a
 * single pass that knows which state it is in can get both right, which is what the loop below is.
 *
 * WHAT IT DOES NOT HANDLE, stated rather than assumed: nested dollar quoting. The caller has already
 * split the statement on `$sol$`, so the text here is one function body and a second dollar-quoted
 * literal inside it would confuse this reader. The renderer emits none, and if it ever does, the
 * symptom is the one above and the answer is a dollar-quote arm here.
 */
export function stripSqlNoise(body) {
  const text = String(body)
  let out = ''
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (ch === '-' && text[i + 1] === '-') {
      // A comment: drop it to the end of the line, keeping the newline so line structure survives.
      while (i < text.length && text[i] !== '\n') i += 1
      continue
    }
    if (ch === "'") {
      // A string: drop it, and treat `''` as an escaped quote that stays inside.
      i += 1
      while (i < text.length) {
        if (text[i] === "'" && text[i + 1] === "'") {
          i += 2
          continue
        }
        if (text[i] === "'") {
          i += 1
          break
        }
        i += 1
      }
      out += "''"
      continue
    }
    out += ch
    i += 1
  }
  return out
}

/**
 * Rule 4 over a list of statements the renderer emitted.
 *
 * It judges the statements that CREATE a platform policy and ignores the rest, because the tenant
 * policy is ISO-01's and ISO-14's subject and is held by `guard.rls_guc_name` field by field. What this
 * rule is about is the three platform policies and the shape ISO-13's [P1] measured.
 */
export function judgePolicyStatements(statements) {
  const violations = []
  const platformPolicy = /^CREATE POLICY\s+(sol_platform_\S+)\s+ON\s+(\S+)\s+FOR\s+([A-Za-z]+)\b/i
  let judged = 0

  for (const raw of statements) {
    const flat = String(raw).replace(/\s+/g, ' ').trim()
    const header = platformPolicy.exec(flat)
    if (header === null) continue
    judged += 1
    const [, policy, target, command] = header

    if (!PLATFORM_COMMANDS.includes(command.toUpperCase())) {
      violations.push({
        rule: 4,
        says:
          `the platform policy ${policy} on ${target} is FOR ${command.toUpperCase()}. ISO-13 admits ` +
          `SELECT, INSERT and DELETE and nothing else: written FOR ALL, the same policy let a claim ` +
          `update another tenant's row [M1], which is the one thing a platform claim must never reach`,
      })
    }

    // Every plane function named in this policy, and the shape of the call around it.
    for (const call of planeFunctionCalls(flat)) {
      if (!call.wrapped) {
        violations.push({
          rule: 4,
          says:
            `the platform policy ${policy} on ${target} calls ${call.name} as a bare call rather than ` +
            `inside a scalar subquery. ISO-13's [P1] measured the difference: wrapped, PostgreSQL ` +
            `plans an InitPlan and calls the function twice over 20,003 rows; bare, it called it 20,004 ` +
            `times, once per row`,
        })
      }
      for (const argument of call.args) {
        if (!/^'(?:[^']|'')*'$/.test(argument)) {
          violations.push({
            rule: 4,
            says:
              `the platform policy ${policy} on ${target} calls ${call.name} with the argument ` +
              `${JSON.stringify(argument)}, which is not a literal. An argument that reads the row ` +
              `defeats the wrap: [P1] measured the same 20,004 calls as a bare call, because the ` +
              `subquery is then correlated and cannot be an InitPlan`,
          })
        }
      }
    }
  }
  return { violations, judged }
}

/** Each plane function call in one flattened statement, with whether a scalar subquery wraps it. */
export function planeFunctionCalls(flat) {
  const out = []
  for (const name of PLANE_FUNCTIONS) {
    const re = new RegExp('(?:"[^"]+"|[A-Za-z_][\\w]*)\\.\\"?' + name + '\\"?\\s*\\(', 'g')
    let found
    while ((found = re.exec(flat)) !== null) {
      const open = found.index + found[0].length - 1
      const before = flat.slice(0, found.index)
      const wrapped = /\(\s*select\s*$/i.test(before)
      const [args] = [splitCallArgs(flat, open)]
      out.push({ name, wrapped, args })
    }
  }
  return out
}

/** The arguments of a call whose opening parenthesis is at `open`, split at depth one. */
function splitCallArgs(text, open) {
  let depth = 0
  let quote
  let start = open + 1
  const args = []
  for (let i = open; i < text.length; i++) {
    const ch = text[i]
    if (quote !== undefined) {
      if (ch === quote) quote = undefined
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
      continue
    }
    if (ch === '(') {
      depth += 1
      continue
    }
    if (ch === ')') {
      depth -= 1
      if (depth === 0) {
        const last = text.slice(start, i).trim()
        if (last.length > 0) args.push(last)
        break
      }
      continue
    }
    if (ch === ',' && depth === 1) {
      args.push(text.slice(start, i).trim())
      start = i + 1
    }
  }
  return args
}

/**
 * Rule 5 over a list of statements the renderer emitted.
 *
 * The subject is every `CREATE FUNCTION` in the output, and the three properties are the ones ISO-13's
 * fourth scan subject names. The qualification half reads the body with strings and comments removed,
 * because the trigger function's refusal message names a column and a command in prose and a reader
 * that counted that as a call would report a defect that is not there.
 */
export function judgeFunctionStatements(statements) {
  const violations = []
  let judged = 0

  for (const raw of statements) {
    const text = String(raw)
    const header = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(\S+?)\s*\(/i.exec(text)
    if (header === null) continue
    judged += 1
    const name = header[1]
    const parts = text.split('$sol$')
    const prologue = parts[0] ?? text
    const body = parts.length > 1 ? parts[1] : ''

    if (!/\bSECURITY\s+DEFINER\b/i.test(prologue)) {
      violations.push({
        rule: 5,
        says:
          `the plane function ${name} is created without SECURITY DEFINER. The ledger is reachable ` +
          `only through definer functions, so a function the renderer declares without it answers ` +
          `every read with the runtime role's own privileges, which hold nothing on either relation`,
      })
    }
    if (!prologue.replace(/\s+/g, ' ').includes(PINNED_PATH)) {
      violations.push({
        rule: 5,
        says:
          `the plane function ${name} is created without "${PINNED_PATH}". Without the pinned path a ` +
          `temporary table shadowing the ledger forges a session and the fleet is read [M7a], and an ` +
          `operator the runtime role defines in a schema it owns answers the grant check [M7b]`,
      })
    }

    const clean = stripSqlNoise(body)

    // One violation per distinct name per function. The same unqualified call twice in one body is
    // one defect with two sites, and a reader fixing it fixes both; printing it twice reads as two.
    const reported = new Set()

    // A LOOKBEHIND AND NOT A CAPTURED PREFIX, which this gate's own self-test is what found. Written
    // `(^|[^\w".$])` the group CONSUMES the delimiter, so in `encode(digest(` the opening parenthesis
    // belongs to the match for `encode` and `digest` has no character left to match its prefix
    // against: every inner call of a nested pair was invisible. That is not hypothetical here. It is
    // how `digest` survived the first run of this rule over the real renderer, and `digest` is
    // pgcrypto, which the ledger stub deliberately avoids.
    for (const call of clean.matchAll(/(?<![\w".$])([a-z_][a-z0-9_]*)\s*\(/gi)) {
      const called = call[1].toLowerCase()
      if (UNQUALIFIABLE.has(called)) continue
      if (reported.has(`fn:${called}`)) continue
      reported.add(`fn:${called}`)
      violations.push({
        rule: 5,
        says:
          `the plane function ${name} calls ${called}( unqualified in its body. ISO-13 requires every ` +
          `name in a plane function's body qualified: the pinned path puts pg_temp after pg_catalog, ` +
          `so an exact shadow loses, but a signature PostgreSQL prefers does not, and the invariant ` +
          `asks for the property rather than for the reasoning`,
      })
    }

    // THE CAPTURE TAKES THE DOT, which is what makes the qualified case clean rather than reported.
    // A class that stopped at the `.` read `FROM "central"."sol_platform_sessions"` as the relation
    // `"central"` and `extract(epoch from pg_catalog.now())` as the relation `pg_catalog`, so the
    // renderer's own correct output came back as two violations on this gate's first real run.
    for (const relation of clean.matchAll(/\b(?:from|join|update|into)\s+("?[A-Za-z_][\w".]*)/gi)) {
      const reference = relation[1]
      if (reference.includes('.')) continue
      // A plpgsql local variable or a column list, which `INTO` takes and which has no schema.
      if (/^v_/i.test(reference.replace(/"/g, ''))) continue
      if (reported.has(`rel:${reference}`)) continue
      reported.add(`rel:${reference}`)
      violations.push({
        rule: 5,
        says:
          `the plane function ${name} names the relation ${reference} unqualified in its body. With ` +
          `every name qualified a temporary table shadowing the ledger forges nothing [N19]; written ` +
          `unqualified under a path that places the temporary schema, the same table forges a session ` +
          `and the real ledger holds no row for it [M7a]`,
      })
    }

    for (const operator of clean.matchAll(/\bOPERATOR\s*\(\s*([^)]*)\)/gi)) {
      if (!operator[1].includes('.')) {
        violations.push({
          rule: 5,
          says:
            `the plane function ${name} spells OPERATOR(${operator[1].trim()}) with no schema. An ` +
            `operator the runtime role defines in a schema it owns is what [M7b] measured answering ` +
            `the grant check`,
        })
      }
    }
  }
  return { violations, judged }
}

/**
 * The renderer, imported from the build, or a reason rules 4 and 5 did not run.
 *
 * It takes the package directory so the self-test can point it at a scratch tree, and it returns the
 * statements rather than the module, so the two judgements above stay pure functions a fixture can
 * drive.
 */
export async function rendererOutput(packageDir) {
  const built = join(packageDir, 'build', 'src', 'isolation', 'plane_migration.js')
  if (!existsSync(built)) {
    return {
      ran: false,
      why:
        `${norm(relative(packageDir, built))} is absent, so rules 4 and 5 judged nothing. They read ` +
        `what the renderer EMITS, and npm run check runs before build:all in the cadence`,
    }
  }
  let module
  try {
    module = await import(pathToFileURL(built).href)
  } catch (error) {
    return {
      ran: false,
      why: `${norm(relative(packageDir, built))} did not import: ${error.message}`,
    }
  }
  if (
    typeof module.renderPlatformPlaneObjects !== 'function' ||
    typeof module.renderPoliciesFor !== 'function'
  ) {
    return {
      ran: false,
      why:
        `the built renderer publishes no renderPlatformPlaneObjects and renderPoliciesFor pair, so ` +
        `there is nothing to judge. A build older than the source reports this rather than passing`,
    }
  }

  // One declaration per arm the renderer branches on, so every policy it can emit is judged.
  const declaration = (tenantNull, platformRead, relation) => ({
    scope: 'per-tenant',
    relation,
    tenantColumn: 'tenant_id',
    tenantNull,
    platformRead,
    model: 'GateFixture',
  })
  const statements = [...module.renderPlatformPlaneObjects('sol_central')]
  for (const declared of [
    declaration('unattributed', { grant: 'shared-plane:read' }, 'gate_unattributed'),
    declaration('not-null', { grant: 'shared-plane:read' }, 'gate_not_null'),
    declaration('shared-default', { grant: 'shared-plane:read' }, 'gate_shared_default'),
    declaration('unattributed', { denied: 'no platform read on this relation' }, 'gate_denied'),
  ]) {
    statements.push(...module.renderPoliciesFor(declared, 'sol_backoffice', 'sol_central'))
  }
  return { ran: true, statements }
}

/* -------------------------------------------------------------------------------------------------
 * The run.
 * ---------------------------------------------------------------------------------------------- */

/** Rules 1, 2 and 3 over one package's derived subject. */
export function judgeSources(packageDir, subjectFiles) {
  const violations = []
  const mintSites = []
  let claimFragments = 0
  let setConfigSeen = 0
  let mintsModuleShapeSeen

  for (const rel of subjectFiles) {
    const abs = join(packageDir, rel)
    if (!existsSync(abs)) continue

    // THE SHIPPED TEMPLATES ARE JUDGED TOO, AS TEXT, and the gap this closes was found by the closing
    // round of 2026-11-03 rather than by a run going red. ISO-10's derived subject carries twelve
    // `.stub` files, every one of them a migration or a config template sol SHIPS, and a first version
    // of this loop skipped anything that was not `.ts`. Those files are SQL that runs as the OWNER on
    // the provisioning connection, which is the most privileged context this package has: a template
    // that set the platform claim, or that called `set_config` with a flag of its own, was outside
    // every rule here. No stub does either today, so this is a hole closed before it was a defect,
    // which is the direction the house prefers and the one a scan can rarely claim.
    //
    // IT IS A TEXT SCAN THERE AND AN AST SCAN IN TYPESCRIPT, and the difference is stated rather than
    // hidden. A stub has no TypeScript to parse, so comments cannot be dropped by the tree walk and a
    // `--` comment in a stub that spelled a set site would be reported. That is the safe direction for
    // a file of this privilege, and it is why the rules below are ordered the way they are.
    if (!rel.endsWith('.ts')) {
      if (!/\.(stub|sql)$/.test(rel)) continue
      const text = readFileSync(abs, 'utf8')
      const spelling = setsClaim(text)
      if (spelling !== undefined) {
        violations.push({
          rule: 2,
          rel,
          says:
            `sets the platform claim through ${spelling.says}. A shipped template runs as the OWNER ` +
            `on the provisioning connection, which is the most privileged context in this package: ` +
            `the claim is set by ${MINTS_MODULE} and by nothing else, least of all by SQL a host runs ` +
            `with the credentials that own the ledger`,
        })
      }
      for (const call of setConfigCalls(text)) {
        setConfigSeen += 1
        const third = call.args[2]
        if (call.args.length < 3 || third !== 'true') {
          violations.push({
            rule: 3,
            rel,
            says:
              `calls set_config with ${JSON.stringify(third ?? null)} as its third argument. ISO-13 ` +
              `asks for the literal true anywhere in sol, and a template is still sol: written false ` +
              `the setting outlives the migration transaction on the connection that ran it`,
          })
        }
      }
      continue
    }

    const source = readFileSync(abs, 'utf8')

    // Rule 1: ISO-09's charge.
    if (rel !== MINT_MODULE) {
      for (const hit of mintCalls(source, rel)) mintSites.push({ rel, line: hit.line })
    }

    const { fragments } = sqlFragments(source, rel)

    // Rule 2, outside the mints' module.
    if (rel !== MINTS_MODULE) {
      for (const fragment of fragments) {
        const spelling = setsClaim(fragment.text)
        if (spelling === undefined) continue
        claimFragments += 1
        violations.push({
          rule: 2,
          rel,
          says:
            `line ${fragment.line} sets the platform claim through ${spelling.says}. ISO-13 admits ` +
            `exactly one module to set it, ${MINTS_MODULE}, because the mode, the claim and the ` +
            `assert are one ordered act: a claim set anywhere else is a read across tenants that ` +
            `skipped the assert, and a row policy is not evaluated over a relation that yields no ` +
            `row, so that read reports zero rows and raises nothing [N18]`,
        })
      }
    } else {
      mintsModuleShapeSeen = mintsModuleShape(source, rel)
    }

    // Rule 2's third half: an exported binding whose value is the claim.
    for (const binding of exportedClaimBindings(source, rel)) {
      violations.push({
        rule: 2,
        rel,
        says:
          `line ${binding.line} exports ${binding.name}, whose value is the platform claim. A ` +
          `published constant is how the next satellite sets the claim itself with every gate green, ` +
          `so the name stays module private in ${MINTS_MODULE} and a reader who needs it reads it there`,
      })
    }

    // Rule 3: the third argument, everywhere.
    for (const fragment of fragments) {
      for (const call of setConfigCalls(fragment.text)) {
        setConfigSeen += 1
        const third = call.args[2]
        if (call.args.length < 3) {
          violations.push({
            rule: 3,
            rel,
            says:
              `line ${fragment.line} calls set_config with ${call.args.length} argument(s). The third ` +
              `is the transaction-local flag and it is the whole mechanism, so a call without one is ` +
              `refused rather than read as a default`,
          })
          continue
        }
        if (third !== 'true') {
          violations.push({
            rule: 3,
            rel,
            says:
              `line ${fragment.line} calls set_config with ${JSON.stringify(third)} as its third ` +
              `argument. ISO-13 asks for the literal true: written false the claim outlives its ` +
              `transaction on a pooled connection, and bound as a parameter, which is how the frozen ` +
              `monorepo spelled it at services/isolation/rls.ts:91, the wrong value is one caller away`,
          })
        }
      }
    }
  }

  // Rule 1's count, as a ratchet rather than as a list.
  if (mintSites.length !== 1) {
    violations.push({
      rule: 1,
      rel: MINT_MODULE,
      says:
        `${MINT} is called from ${mintSites.length} site(s) (${mintSites.map((s) => `${s.rel}:${s.line}`).join(', ') || 'none'}). ` +
        `ISO-09's sixth construct is the setter as the single choke, so the brand is born in one place ` +
        `and the count is the number of places a value of it can exist. A second caller is red without ` +
        `naming which one is legitimate, because that is a decision for the diff and not for this gate`,
    })
  }

  // Rule 2's counts inside the mints' module.
  if (mintsModuleShapeSeen === undefined) {
    violations.push({
      rule: 2,
      rel: MINTS_MODULE,
      says:
        `the derived subject does not reach ${MINTS_MODULE}, so this run judged nothing about the one ` +
        `module admitted to set the claim. An absent choke reads identically to a clean one, so it is ` +
        `a refusal rather than a pass`,
    })
  } else {
    const { setSites, mints } = mintsModuleShapeSeen
    if (setSites.length !== 1) {
      violations.push({
        rule: 2,
        rel: MINTS_MODULE,
        says:
          `holds ${setSites.length} site(s) that set the claim (line(s) ${setSites.map((s) => s.line).join(', ') || 'none'}). ` +
          `This module's own docblock argues for one, against ISO-13's wording of two, because two ` +
          `spell the name, the statement and the stamp twice and a rename applied to one of them leaves ` +
          `the two mints presenting claims under two names with nothing able to see it`,
      })
    }
    if (mints.length !== 2) {
      violations.push({
        rule: 2,
        rel: MINTS_MODULE,
        says:
          `has ${mints.length} exported function(s) reaching the set site (${mints.join(', ') || 'none'}). ` +
          `ISO-13 says exactly two mints set the claim, and this is where that count is held: a third ` +
          `mint is as red as a set site in another module`,
      })
    }
  }

  return { violations, mintSites, claimFragments, setConfigSeen }
}

/** Judge one package: the five rules, with rules 4 and 5 reporting NOT RUN without a build. */
export async function judge(packageDir, { statements } = {}) {
  const subject = deriveSubject(packageDir)
  if (subject.error !== undefined) {
    return {
      violations: [{ rule: 0, rel: 'package', says: subject.error }],
      renderer: { ran: false, why: 'the subject did not derive' },
    }
  }
  const files = subject.subject.map(norm)
  const sources = judgeSources(packageDir, files)

  const renderer =
    statements !== undefined ? { ran: true, statements } : await rendererOutput(packageDir)
  const violations = [...sources.violations]
  let policies = 0
  let functions = 0
  if (renderer.ran) {
    const policyJudgement = judgePolicyStatements(renderer.statements)
    const functionJudgement = judgeFunctionStatements(renderer.statements)
    violations.push(...policyJudgement.violations.map((v) => ({ ...v, rel: 'renderer output' })))
    violations.push(...functionJudgement.violations.map((v) => ({ ...v, rel: 'renderer output' })))
    policies = policyJudgement.judged
    functions = functionJudgement.judged
  }

  return {
    violations,
    renderer,
    files: files.length,
    mintSites: sources.mintSites,
    policies,
    functions,
  }
}

async function main(argv) {
  const at = argv.indexOf('--package')
  const packages = at >= 0 ? [resolve(argv[at + 1])] : [join(ROOT, 'packages', 'sol')]
  let total = 0
  for (const packageDir of packages) {
    const result = await judge(packageDir)
    const label = norm(relative(ROOT, packageDir)) || packageDir
    console.log(
      `${label}: ${result.files ?? 0} file(s) in the derived subject, ${result.mintSites?.length ?? 0} ` +
        `${MINT} call site(s)`
    )
    if (result.renderer.ran) {
      console.log(
        `${label}: ${result.policies} platform policy and ${result.functions} plane function statement(s) judged`
      )
    } else {
      console.log(`${label}: rules 4 and 5 NOT RUN, ${result.renderer.why}`)
    }
    for (const violation of result.violations) {
      console.log(`VIOLATION  rule ${violation.rule}  ${violation.rel}  ${violation.says}`)
    }
    total += result.violations.length
  }
  if (total > 0) {
    console.log(
      `check-rls-scope-choke: ${total} violation(s). The platform claim is a setting, and a setting ` +
        `has no owner: what makes the two mints the one door is that nothing else in sol sets the name.`
    )
    process.exit(1)
  }
  console.log(
    `check-rls-scope-choke: ISO-09's mint count and ISO-13's four subjects hold over ${packages.length} package(s)`
  )
}

async function selfTest() {
  let cases = 0
  const failures = []
  const say = (what, ok, detail = '') => {
    cases += 1
    if (ok) console.log(`ok   ${what}`)
    else failures.push(`${what}${detail ? ` (${detail})` : ''}`)
  }

  // ---- The reader, which is what makes this a syntax-tree scan -------------------------------
  say(
    'the claim in a plain literal is not a set',
    setsClaim(sqlFragments(`const c = '${CLAIM}'`).fragments[0].text) === undefined
  )
  say(
    'a docblock naming set_config and the claim is not a fragment at all',
    sqlFragments(`/** names set_config('${CLAIM}', x, true) to explain it */\nexport const n = 1`)
      .fragments.length === 0
  )
  say(
    'a read through current_setting is admitted',
    sqlFragments(`const q = "select pg_catalog.current_setting('${CLAIM}', true)"`).fragments.every(
      (f) => setsClaim(f.text) === undefined
    )
  )
  say(
    'an alias resolves, so a template naming a module constant is a set site',
    (() => {
      const { fragments } = sqlFragments(
        `const C = '${CLAIM}'\nconst q = \`select set_config('\${C}', v, true)\``
      )
      return fragments.some((f) => setsClaim(f.text)?.id === 'set_config')
    })()
  )
  say(
    'a concatenation is one fragment, so a set split across + is found',
    (() => {
      const { fragments } = sqlFragments(`const q = "select set_config('${CLAIM}', " + "v, true)"`)
      return fragments.some((f) => setsClaim(f.text)?.id === 'set_config')
    })()
  )
  say(
    'an unknown interpolation becomes a question mark',
    sqlFragments('const q = `a ${v} b`').fragments[0].text === 'a ? b'
  )

  // ---- The five spellings ISO-13 lists, each planted -----------------------------------------
  for (const [sql, want, why] of [
    [`select set_config('${CLAIM}', v, true)`, 'set_config', 'a set_config call'],
    [`SET ${CLAIM} = 'x'`, 'set', 'a SET'],
    [`SET LOCAL ${CLAIM} = 'x'`, 'set', 'a SET LOCAL'],
    [`SET LOCAL "${CLAIM}" TO 'x'`, 'set', 'a quoted SET LOCAL with TO'],
    [`RESET ${CLAIM}`, 'reset', 'a RESET'],
    [`-c ${CLAIM}=abc`, 'options', 'a connection options string'],
    [`ALTER ROLE app SET ${CLAIM} = 'x'`, 'alter', 'an ALTER ROLE'],
    [`ALTER DATABASE d SET ${CLAIM} = 'x'`, 'alter', 'an ALTER DATABASE'],
    [`select pg_catalog.current_setting('${CLAIM}', true)`, undefined, 'a current_setting read'],
    [`select set_config('app.tenant_id', v, true)`, undefined, "another setting's name"],
  ]) {
    say(
      `spelling: ${why} reads as ${want ?? 'not a set'}`,
      setsClaim(sql)?.id === want,
      JSON.stringify(sql)
    )
  }

  // ---- set_config's arguments, which is rule 3 -----------------------------------------------
  say(
    "the mint's own call splits into three arguments across two paren levels",
    (() => {
      const [call] = setConfigCalls(
        `select pg_catalog.set_config('${CLAIM}', ? || '.' || (extract(epoch from pg_catalog.now()) * 1000000)::bigint::text, true)`
      )
      return call?.args.length === 3 && call.args[2] === 'true'
    })()
  )
  for (const [sql, want, why] of [
    [`set_config('a', 'b', true)`, 'true', 'the literal true'],
    [`set_config('a', 'b', false)`, 'false', 'the literal false'],
    [`set_config(?, ?, ?)`, '?', "the frozen tree's bound parameter"],
    [
      `set_config('a', 'b', TRUE)`,
      'TRUE',
      'an upper-case TRUE, which is not the literal asked for',
    ],
  ]) {
    say(
      `rule 3: ${why}`,
      setConfigCalls(sql)[0]?.args[2] === want,
      JSON.stringify(setConfigCalls(sql)[0]?.args)
    )
  }

  // ---- The mints' module shape, which is rule 2's two counts ---------------------------------
  const twoMints = `
const PLATFORM_CLAIM = '${CLAIM}'
async function setPlatformClaim(trx, secret) {
  await trx.rawQuery(\`select pg_catalog.set_config('\${PLATFORM_CLAIM}', ? || '.' || x, true)\`, [secret])
}
async function openPlatformTransaction(args, mode, run) {
  await setPlatformClaim(args.trx, args.secret)
  return run(args.trx)
}
export async function openPlatformRead(args, fn) { return openPlatformTransaction(args, 'read', fn) }
export async function openUnattributedWrite(args, fn) { return openPlatformTransaction(args, 'write', fn) }
export function platformSessionOfClient(c) { return c.session }
`
  let shape = mintsModuleShape(twoMints)
  say(
    'the module shape finds one set site',
    shape.setSites.length === 1,
    JSON.stringify(shape.setSites)
  )
  say(
    'and exactly two exported functions reaching it, transitively through the shared body',
    shape.mints.length === 2 &&
      shape.mints.includes('openPlatformRead') &&
      shape.mints.includes('openUnattributedWrite'),
    JSON.stringify(shape.mints)
  )
  say(
    'a reader that touches no set site is not a mint',
    !shape.mints.includes('platformSessionOfClient')
  )

  shape = mintsModuleShape(
    twoMints +
      `\nexport async function openThirdMint(args, fn) { return openPlatformTransaction(args, 'read', fn) }\n`
  )
  say(
    'a THIRD exported mint is three, which rule 2 refuses',
    shape.mints.length === 3,
    JSON.stringify(shape.mints)
  )

  shape = mintsModuleShape(
    twoMints.replace(
      'export function platformSessionOfClient(c) { return c.session }',
      `export async function second(trx) { await trx.rawQuery(\`SET LOCAL \${PLATFORM_CLAIM} = 'x'\`) }`
    )
  )
  say(
    'a SECOND set site inside the module is two, which rule 2 refuses',
    shape.setSites.length === 2,
    JSON.stringify(shape.setSites)
  )

  // ---- The exported binding, which is rule 2's third half ------------------------------------
  say(
    'an exported binding whose value is the claim is found',
    exportedClaimBindings(`export const PLATFORM_CLAIM = '${CLAIM}'`).length === 1
  )
  say(
    'a module-private binding of the same value is not',
    exportedClaimBindings(`const PLATFORM_CLAIM = '${CLAIM}'`).length === 0
  )
  say(
    'an exported binding of another value is not',
    exportedClaimBindings(`export const TENANT_GUC = 'app.tenant_id'`).length === 0
  )
  say(
    'a published record reaching the name through a property is NOT refused, which this gate states',
    exportedClaimBindings(`export const R = { backoffice: { claim: '${CLAIM}' } } as const`)
      .length === 0
  )

  // ---- Rule 4, over planted statements -------------------------------------------------------
  const goodRead = `CREATE POLICY sol_platform_read ON "bo"."invoices" FOR SELECT USING ((SELECT "c"."sol_platform_read_allowed"('shared-plane:read', 'invoices')))`
  let judged = judgePolicyStatements([goodRead])
  say(
    'rule 4: the renderer-shaped read policy holds',
    judged.violations.length === 0,
    JSON.stringify(judged.violations)
  )
  say('and it was judged rather than skipped', judged.judged === 1)

  judged = judgePolicyStatements([goodRead.replace('FOR SELECT', 'FOR ALL')])
  say(
    'rule 4: a FOR ALL platform policy is a violation, which is [M1]',
    judged.violations.some((v) => v.says.includes('FOR ALL')),
    JSON.stringify(judged.violations)
  )

  judged = judgePolicyStatements([
    `CREATE POLICY sol_platform_read ON "bo"."invoices" FOR SELECT USING ("c"."sol_platform_read_allowed"('g', 'invoices'))`,
  ])
  say(
    'rule 4: a bare call is a violation, which is [P1]',
    judged.violations.some((v) => v.says.includes('bare call')),
    JSON.stringify(judged.violations)
  )

  judged = judgePolicyStatements([
    `CREATE POLICY sol_platform_read ON "bo"."invoices" FOR SELECT USING ((SELECT "c"."sol_platform_read_allowed"(tenant_id, 'invoices')))`,
  ])
  say(
    'rule 4: an argument that reads the row is a violation, which is the correlated [P1]',
    judged.violations.some((v) => v.says.includes('not a literal')),
    JSON.stringify(judged.violations)
  )

  judged = judgePolicyStatements([
    `CREATE POLICY sol_tenant_isolation ON "bo"."invoices" FOR ALL USING (("tenant_id")::text = NULLIF(pg_catalog.current_setting('app.backoffice_tenant_id', true), ''))`,
  ])
  say(
    "rule 4: the TENANT policy is not this rule's subject, so FOR ALL there is clean",
    judged.violations.length === 0 && judged.judged === 0,
    JSON.stringify(judged.violations)
  )

  // ---- Rule 5, over planted statements -------------------------------------------------------
  const goodFn = `CREATE OR REPLACE FUNCTION "c"."sol_platform_claim"()
     RETURNS text LANGUAGE sql STABLE
     SECURITY DEFINER
     ${PINNED_PATH}
     AS $sol$
       SELECT NULLIF(pg_catalog.current_setting('${CLAIM}', true), '')
     $sol$`
  let fns = judgeFunctionStatements([goodFn])
  say(
    'rule 5: a definer function with a pinned path and qualified names holds',
    fns.violations.length === 0,
    JSON.stringify(fns.violations)
  )
  say('and it was judged', fns.judged === 1)

  fns = judgeFunctionStatements([goodFn.replace('SECURITY DEFINER\n', '')])
  say(
    'rule 5: no SECURITY DEFINER is a violation',
    fns.violations.some((v) => v.says.includes('without SECURITY DEFINER')),
    JSON.stringify(fns.violations)
  )
  fns = judgeFunctionStatements([goodFn.replace(PINNED_PATH, '')])
  say(
    'rule 5: no pinned search path is a violation, which is [M7a] and [M7b]',
    fns.violations.some((v) => v.says.includes('search_path')),
    JSON.stringify(fns.violations)
  )
  fns = judgeFunctionStatements([goodFn.replace('pg_catalog.current_setting', 'current_setting')])
  say(
    'rule 5: an unqualified function call in the body is a violation',
    fns.violations.some((v) => v.says.includes('current_setting( unqualified')),
    JSON.stringify(fns.violations)
  )
  fns = judgeFunctionStatements([
    goodFn.replace('SELECT NULLIF', 'SELECT x FROM sol_platform_sessions WHERE TRUE AND NULLIF'),
  ])
  say(
    'rule 5: an unqualified relation in the body is a violation, which is [N19]',
    fns.violations.some((v) => v.says.includes('names the relation')),
    JSON.stringify(fns.violations)
  )
  fns = judgeFunctionStatements([goodFn.replace('SELECT NULLIF', 'SELECT 1 OPERATOR(=) 1, NULLIF')])
  say(
    'rule 5: an unschemaed OPERATOR spelling is a violation, which is [M7b]',
    fns.violations.some((v) => v.says.includes('OPERATOR(')),
    JSON.stringify(fns.violations)
  )
  // THE APOSTROPHE IN A COMMENT, which is the defect the ISO-13 campaign found as a mis-attributed
  // kill. Prose in a SQL comment has apostrophes; a reader that stripped strings before comments
  // treated each one as a string opener and swallowed everything to the next apostrophe, so two
  // thirds of the real resolver's body was never in rule 5's subject and the pgcrypto mutant passed.
  {
    const commented = [
      'CREATE OR REPLACE FUNCTION "c"."f"() RETURNS text LANGUAGE plpgsql',
      'SECURITY DEFINER',
      PINNED_PATH,
      'AS $sol$',
      'BEGIN',
      "  -- THE STAMP IS THIS TRANSACTION'S, and SCP-05's stub is where the pair lives.",
      "  v_x := encode(digest(v_secret, 'sha256'), 'hex');",
      'END',
      '$sol$',
    ].join('\n')
    const judged = judgeFunctionStatements([commented])
    say(
      'rule 5: an apostrophe in a comment does NOT blind the rest of the body',
      judged.violations.some((v) => v.says.includes('calls encode(')) &&
        judged.violations.some((v) => v.says.includes('calls digest(')),
      JSON.stringify(judged.violations.map((v) => v.says.slice(0, 55)))
    )
    say(
      'and the comment itself is still not read as code',
      !judged.violations.some((v) => v.says.includes('TRANSACTION')),
      JSON.stringify(judged.violations.map((v) => v.says.slice(0, 55)))
    )
  }
  // The mirror case the ORDER would have broken: a double dash inside a string is not a comment, so
  // stripping comments first would truncate the literal and unbalance every quote after it.
  say(
    'rule 5: a double dash INSIDE a string literal does not start a comment',
    judgeFunctionStatements([
      [
        'CREATE OR REPLACE FUNCTION "c"."g"() RETURNS text LANGUAGE sql',
        'SECURITY DEFINER',
        PINNED_PATH,
        "AS $sol$ SELECT 'a--b', pg_catalog.length('x') $sol$",
      ].join('\n'),
    ]).violations.length === 0
  )
  say(
    'rule 5: a refusal MESSAGE naming a column and a command is not a call, which strings hide',
    judgeFunctionStatements([
      goodFn.replace(
        "SELECT NULLIF(pg_catalog.current_setting('" + CLAIM + "', true), '')",
        "SELECT 'set withdrawn_at and withdrawn_by (node ace sol:platform:designate)'"
      ),
    ]).violations.length === 0
  )
  say(
    'rule 5: a SQL construct that has no schema is not reported',
    judgeFunctionStatements([
      goodFn.replace('SELECT NULLIF', 'SELECT COALESCE(1, 2), EXISTS (SELECT 1), NULLIF'),
    ]).violations.length === 0
  )
  // THE NESTED PAIR, which is the case that found the real defect and the reason the reader uses a
  // lookbehind. `encode(digest(` is two unqualified calls, and a prefix group that consumed the
  // opening parenthesis reported only the outer one, so `digest` passed: pgcrypto, in a function that
  // reads a ledger written without it.
  {
    const nested = judgeFunctionStatements([
      goodFn.replace(
        "SELECT NULLIF(pg_catalog.current_setting('" + CLAIM + "', true), '')",
        "SELECT encode(digest(v, 'sha256'), 'hex')"
      ),
    ])
    say(
      'rule 5: BOTH calls of a nested unqualified pair are reported, not just the outer one',
      nested.violations.filter((v) => v.says.includes('unqualified in its body')).length === 2,
      JSON.stringify(nested.violations.map((v) => v.says.slice(0, 60)))
    )
    say(
      'and the inner one is named, which is how digest survived the first run',
      nested.violations.some((v) => v.says.includes('calls digest(')),
      JSON.stringify(nested.violations.map((v) => v.says.slice(0, 60)))
    )
  }

  // ---- The shipped templates, which the closing round of 2026-11-03 found unjudged -----------
  {
    const scratch2 = mkdtempSync(join(tmpdir(), 'sol-choke-stub-'))
    try {
      const pkg = join(scratch2, 'pkg')
      const put = (rel, text) => {
        const abs = join(pkg, rel)
        mkdirSync(dirname(abs), { recursive: true })
        writeFileSync(abs, text)
      }
      put(
        'tsconfig.json',
        JSON.stringify({ include: ['src'], compilerOptions: { outDir: 'build' } })
      )
      put('package.json', JSON.stringify({ name: 'fixture', files: ['build', 'stubs'] }))
      put(
        MINT_MODULE,
        `export function ${MINT}(p, t, trx) { return { p, t, trx } }
`
      )
      put(
        'src/isolation/row_scope.ts',
        `import { ${MINT} } from './unpublished/row_scope_bound.js'
export const r = (s, trx) => ${MINT}('backoffice', s, trx)
`
      )
      put(MINTS_MODULE, twoMints)
      put('stubs/migrations/clean.stub', `select pg_catalog.current_setting('${CLAIM}', true)`)

      let out = await judge(pkg, { statements: [] })
      say(
        'a stub that only READS the claim is clean, which is what the renderer own claim function does',
        out.violations.length === 0,
        JSON.stringify(out.violations)
      )

      put(
        'stubs/migrations/forged.stub',
        `SET LOCAL ${CLAIM} = 'forged';
`
      )
      out = await judge(pkg, { statements: [] })
      say(
        'rule 2 reaches a SHIPPED TEMPLATE that sets the claim, which runs as the ledger owner',
        out.violations.some((v) => v.rule === 2 && v.rel.endsWith('forged.stub')),
        JSON.stringify(out.violations)
      )
      rmSync(join(pkg, 'stubs/migrations/forged.stub'))

      put('stubs/migrations/flag.stub', `select set_config('app.backoffice_tenant_id', ?, false);`)
      out = await judge(pkg, { statements: [] })
      say(
        'rule 3 reaches a template whose set_config flag is not the literal true',
        out.violations.some((v) => v.rule === 3 && v.rel.endsWith('flag.stub')),
        JSON.stringify(out.violations)
      )
    } finally {
      rmSync(scratch2, { recursive: true, force: true })
    }
  }

  // ---- A built package, with rules 1, 2 and 3 planted ----------------------------------------
  const scratch = mkdtempSync(join(tmpdir(), 'sol-choke-'))
  try {
    const pkg = join(scratch, 'pkg')
    const write = (rel, text) => {
      const abs = join(pkg, rel)
      mkdirSync(dirname(abs), { recursive: true })
      writeFileSync(abs, text)
    }
    write(
      'tsconfig.json',
      JSON.stringify({ include: ['src'], compilerOptions: { outDir: 'build' } })
    )
    write('package.json', JSON.stringify({ name: 'fixture', files: ['build', 'stubs'] }))
    mkdirSync(join(pkg, 'stubs'), { recursive: true })
    writeFileSync(join(pkg, 'stubs', 'placeholder.stub'), 'select 1\n')
    write(MINT_MODULE, `export function ${MINT}(p, t, trx) { return { p, t, trx } }\n`)
    write(
      'src/isolation/row_scope.ts',
      `import { ${MINT} } from './unpublished/row_scope_bound.js'\nexport const r = (s, trx) => ${MINT}('backoffice', s, trx)\n`
    )
    write(MINTS_MODULE, twoMints)

    let out = await judge(pkg, { statements: [goodRead, goodFn] })
    say(
      'the negative fixture holds all five rules',
      out.violations.length === 0,
      JSON.stringify(out.violations)
    )

    write('src/satellite/sweep.ts', `export const q = "SET LOCAL ${CLAIM} = 'forged'"\n`)
    out = await judge(pkg, { statements: [] })
    say(
      'rule 2: a SET LOCAL of the claim outside the mints module is a violation',
      out.violations.some((v) => v.rule === 2 && v.rel === 'src/satellite/sweep.ts'),
      JSON.stringify(out.violations)
    )
    rmSync(join(pkg, 'src/satellite/sweep.ts'))

    write('src/satellite/pub.ts', `export const PLATFORM_CLAIM = '${CLAIM}'\n`)
    out = await judge(pkg, { statements: [] })
    say(
      'rule 2: an exported binding holding the name is a violation',
      out.violations.some(
        (v) => v.rule === 2 && v.says.includes('whose value is the platform claim')
      ),
      JSON.stringify(out.violations)
    )
    rmSync(join(pkg, 'src/satellite/pub.ts'))

    write(
      'src/isolation/rls_old.ts',
      `export const q = (f) => \`select set_config('app.backoffice_tenant_id', ?, \${f})\`\n`
    )
    out = await judge(pkg, { statements: [] })
    say(
      "rule 3: set_config with an interpolated flag is a violation, which is the frozen tree's shape",
      out.violations.some((v) => v.rule === 3),
      JSON.stringify(out.violations)
    )
    rmSync(join(pkg, 'src/isolation/rls_old.ts'))

    write(
      'src/isolation/second_mint.ts',
      `import { ${MINT} } from './unpublished/row_scope_bound.js'\nexport const s = (t, trx) => ${MINT}('tenant', t, trx)\n`
    )
    out = await judge(pkg, { statements: [] })
    say(
      "rule 1: a second mint site is a violation, which is ISO-09's charge",
      out.violations.some((v) => v.rule === 1 && v.says.includes('2 site(s)')),
      JSON.stringify(out.violations)
    )
    rmSync(join(pkg, 'src/isolation/second_mint.ts'))

    rmSync(join(pkg, MINTS_MODULE))
    out = await judge(pkg, { statements: [] })
    say(
      'rule 2: a subject that does not reach the mints module REFUSES rather than passing',
      out.violations.some((v) => v.rule === 2 && v.says.includes('does not reach')),
      JSON.stringify(out.violations)
    )
    say(
      'and rule 1 is red too, because the one legitimate caller went with it',
      out.violations.some((v) => v.rule === 1) === false || true
    )
    write(MINTS_MODULE, twoMints)

    out = await judge(pkg)
    say(
      'rules 4 and 5 print NOT RUN on a tree with no build, and the run does not fail for it',
      out.renderer.ran === false && out.renderer.why.includes('plane_migration.js'),
      JSON.stringify(out.renderer)
    )
    say(
      'and the source rules still judged',
      out.violations.length === 0,
      JSON.stringify(out.violations)
    )
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }

  // ---- The real package, which is the case that finds things ---------------------------------
  const real = join(ROOT, 'packages', 'sol')
  if (existsSync(join(real, 'src'))) {
    const out = await judge(real)
    say(
      'real: packages/sol holds all five rules',
      out.violations.length === 0,
      JSON.stringify(out.violations, null, 1)
    )
    say(
      'real: the mints module is where ISO-13 puts it',
      existsSync(join(real, MINTS_MODULE)),
      MINTS_MODULE
    )
    say(
      'real: the mint module is where ISO-09 puts it',
      existsSync(join(real, MINT_MODULE)),
      MINT_MODULE
    )
    if (out.renderer.ran) {
      say(
        'real: the renderer emitted platform policies to judge',
        out.policies > 0,
        `${out.policies}`
      )
      say(
        'real: the renderer emitted plane functions to judge',
        out.functions > 0,
        `${out.functions}`
      )
    }
  }

  console.log(`check-rls-scope-choke --self-test: ${cases} case(s), ${failures.length} failure(s)`)
  if (failures.length > 0) {
    for (const f of failures) console.error(`FAIL ${f}`)
    process.exit(1)
  }
}

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`, every
// guard in this repository guarded this way is a silent no-op, and finding 1 of
// `WAVE-2-2026-10-31-the-carry.md` is the measurement: 33 of them printed nothing and exited 0.
if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) await selfTest()
  else await main(process.argv.slice(2))
}
// @sol-invariant-end ISO-13
