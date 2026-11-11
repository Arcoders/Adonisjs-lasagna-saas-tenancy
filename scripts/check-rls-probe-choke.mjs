#!/usr/bin/env node
/**
 * ISO-06's scan. The invariant names `check-rls-probe-choke.mjs` as the second half of its third
 * construct, "a single choke plus a source scan", and until this file that name appeared in a
 * committed document and nowhere on disk.
 *
 * WHAT IT IS FOR, and the defect is measured rather than imagined. In the package sol replaces, the
 * catalog probe ran behind `if (isolation.driver === 'rowscope-pg' && isolation.rowScopeRls === true)`
 * at `isolation_wiring.ts:87-100`: two gates on facts that have nothing to do with whether a relation
 * needs a policy, one a driver NAME compared at a call site and one an operator's claim. For a
 * `schema-pg` host, which is this package's headline topology, the probe never ran at all, so a host
 * that applied the backoffice backstop and declared per-tenant models on the shared plane had neither
 * half checked. ISO-05 replaced the subject with a derivation and left the call unconditional on
 * purpose, so that this scan could land without unwinding a condition.
 *
 * THE ARGUMENT IS IN THE SUBJECT, and that is the half a reader should not skip. ISO-06's
 * inexpressibility field names two bypasses an earlier version of the block left open and declared
 * closed, because both leave the call unconditional, singular and top-level:
 *
 *     assertIsolationPreconditions(config.isolation.driver === 'rowscope-pg' ? derived : [])
 *     assertIsolationPreconditions(derived.filter(() => config.isolation.rowScopeRls))
 *
 * Each restores `isolation_wiring.ts:87-100` exactly, and a scan that read only the call's position
 * would pass both. So the argument must be the IDENTIFIER bound by `deriveScopedRelations`'s result,
 * with no call, conditional, member access or spread between the binding and the argument.
 *
 * THE TWELVE RULES. The heading read "THE FOUR RULES" over a list of six while nine were
 * implemented, which is the count no gate reads being the one that goes stale; rules 10 to 12 are
 * described here because they are the first ones whose subject is not the choke's own call.
 *
 * Rule 1: exactly one production module calls `assertIsolationPreconditions`, and the entry-point
 * barrels are not counted as callers. The barrel set is derived from the package's own `exports` map
 * and never from a path substring, because a substring test on a path is the defect ISO-10 spends its
 * whole altitude on. A barrel re-exports and does not call, so in practice the derivation changes no
 * verdict today; it is here because the day a barrel does carry a call, the reason it was excluded
 * should be a fact about the package and not a guess about its directory names.
 *
 * Rule 2: the call sits at the TOP LEVEL of the method `HOST_METHOD` names, which is `ready` since
 * finding 11 of the round of 2026-11-06 and was `boot` before it. Nested inside an `if`, a ternary, a
 * `&&`, a `||`, a loop, a `try`, a labelled statement or an inner function, it is red, and the
 * refusal names what it was nested in.
 *
 * Rule 3: the call's sole argument is a plain identifier, and that identifier is bound in the same
 * function to a direct call of `deriveScopedRelations`. A second argument, a conditional, a filter, a
 * member access, a spread or a literal is red.
 *
 * Rule 4: the call is PRESENT. A run that found no call is red, because deleting the call while
 * leaving the import in place is the mutant ISO-06 names and the importer count does not move for it.
 *
 * Rule 5: no production module but the seam's own home calls
 * `__setIsolationPreconditionDepsForTests`. The choke takes one argument so that the collaborators
 * cannot carry a gate, and a module-level seam that production could set would put that door straight
 * back: a `protection` that walls no plane arms no plane, probes no group and reports the boot clean.
 * This is the same construct `check-platform-sessions.mjs` uses to keep `HttpContextFactory` out of
 * production code.
 *
 * Rule 6: every value in `DRIVER_CATALOG`'s object literal is a member access ending in `.catalog`,
 * so the record READS each built-in driver's own declaration. ISO-06 requires that the record "never
 * becomes a second statement of what a driver already declares", and this rule exists because the
 * campaign of 2026-11-02 proved that nothing else could see it: mutant M10 replaced
 * `SchemaPgDriver.catalog` with `PG_CATALOG` and survived every oracle, because the driver's
 * declaration IS that shared const, so the two are the same object and a reference-identity assertion
 * cannot tell them apart. The property is about the SOURCE, so the source is what holds it. What it
 * buys is the day a driver's own answer changes: the record follows, instead of saying the old one.
 *
 * Rule 10: every `connect` method declared under `src/isolation/unpublished/` waits for
 * `assertIsolationVerified` before it resolves a connection, unconditionally and with nothing above
 * it that can leave the function. The count of subjects is held against `CONNECT_FLOOR`, because the
 * subject is derived from a directory name and a rename would otherwise turn the rule off in silence.
 *
 * Rule 11: the module that calls the choke arms the gate exactly once in `start`, which is the last
 * phase before the listen, and opens it exactly once in the choke's own phase. An arming in `ready`
 * arms after the window; a missing arming leaves the gate open, since an unarmed gate resolves
 * immediately by design; a missing opening hangs every tenant connection for the life of the process.
 *
 * Rule 12: `boot_refusal.ts` closes the gate inside `stopServingAfterBootRefusal`, exactly once,
 * unconditionally, and BEFORE it calls `terminate`. The order is the mechanism: `terminate()` closes
 * the listening socket and `server.close()` waits for what is in flight, so a request blocked on a
 * gate nothing has settled is in flight for ever and closing second hangs the teardown.
 *
 * WHAT IT CANNOT SEE, which ISO-06's own inexpressibility field states: a source edit inside
 * `deriveScopedRelations` itself, or a driver's `protection` declaration changed to `none`. Neither is
 * silent. ISO-05's fixture asserts a positive non-empty subject under two drivers and its third fail
 * state turns an empty set on an armed plane into a boot failure, so both edits surface as a red spec
 * or a red boot rather than as a green run over nothing.
 *
 * Run:   node scripts/check-rls-probe-choke.mjs [--package <dir>]
 * Test:  node scripts/check-rls-probe-choke.mjs --self-test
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

/** The choke, the derivation that must feed it, and the method the call has to sit in. */
export const CHOKE = 'assertIsolationPreconditions'
export const DERIVATION = 'deriveScopedRelations'

/** ISO-12's registration, as rule 8's subject: the zero-argument form boot is required to call. */
export const HOOKS = 'registerRelationScopeHooksFromRegistry'

/**
 * SCP-04's and SCP-05's per-statement install, as rule 9's subject.
 *
 * WHY IT NEEDS A RULE AT ALL, MEASURED. Finding 8 of the round of 2026-11-05 deleted the import and
 * the call from the provider's boot and ran the whole cadence: the suite stayed at its exact floor
 * of 5, `npm run check` stayed at 24 guards, `--guard-self-tests`, the typecheck, the build, lint,
 * knip and `gate -- sol` all stayed green. `installStatementGate` appeared in no gate, no register
 * row and no design document, and `__statementGateInstalled` was exported expressly so a spec could
 * assert the install and had no caller anywhere. What those two lines carry is every per-statement
 * control this package has: SCP-04's compare on the transaction a statement will run on and SCP-05's
 * authority check, on `ModelQueryBuilder.prototype` and `InsertQueryBuilder.prototype`, which is the
 * only thing that ever watched a relation read, a mass write or a pivot insert. It is the same class
 * as finding 1 of the round of 2026-11-04, reopened one commit after `3ab445e` closed it for ISO-12,
 * in the commit that installed this gate.
 *
 * Unlike `HOOKS` it takes ONE argument, the driver registry, so rule 9 asks for one rather than for
 * none and cannot borrow rule 8's zero-argument reasoning. What makes it checkable instead is that
 * the argument is the same identifier the choke's own rules already hold.
 */
export const STATEMENT_GATE = 'installStatementGate'

/**
 * What rule 7 admits in each position of {@link DERIVATION}'s argument list, and why that is all.
 *
 * WHY THIS RULE EXISTS, which is finding 5 of the round of 2026-11-04 and the measurement behind it.
 * Rule 3 already requires the choke's sole argument to be an identifier this module bound to a direct
 * call of the derivation, and `derivedBindingsOf` stopped there: it recorded the NAME and never looked
 * at the call's own arguments. So the gate was one token wide. Two lenses planted two different
 * bypasses inside the derivation's argument list, `deriveScopedRelations([], ...)` and a `protection`
 * record that walls no plane, and in both cases this gate stayed green, its own self-test stayed
 * green, all 22 guards stayed green, the typecheck passed and the suite returned its exact floor. On
 * the two headline drivers one of those plants makes ISO-17's derivation iterate no planes at all.
 * Reproduced again on 2026-11-05 before this rule was written: three plants, four measurements each,
 * every one identical to the null run.
 *
 * IT IS AN ALLOWLIST OF SHAPES AND IT SAYS SO. The honest alternative, demanding a plain identifier
 * in every position the way rule 3 does for the choke, is not available here: the legitimate
 * arguments ARE a call, a property access and a `??`, so a rule that admitted only identifiers would
 * refuse the correct code. So each position declares the shape that is the only right one for it, by
 * SYNTAX rather than by spelling, and everything else is red. What that buys is that a narrowing has
 * to be written as one of the shapes below or not at all, and every shape a narrowing needs, a
 * literal, an `as`, a ternary, a spread, or a call carrying arguments such as `.filter(...)`, is
 * outside the set.
 *
 * WHAT IT STILL CANNOT SEE, said rather than implied. The second position admits a property access
 * ending in `protection` whose chain contains a call, which is `drivers.active().protection`; a local
 * object bound earlier in the module and read as `fake.protection` has no call in its chain and is
 * refused, but a function that returned a doctored registry would pass. That is one door narrower
 * than it was and it is not closed, and the thing that would close it is the choke resolving its own
 * collaborators, which `isolation_precondition_seam.ts` explains this package deliberately does not
 * do because it would make the decision undrivable without an app.
 */
export const DERIVATION_ARGUMENTS = [
  {
    what: 'the registered set',
    admits: ['call-noargs'],
    why:
      'the whole registry and nothing narrower, read by calling the one function that answers it. A ' +
      'call carrying arguments is how `registeredModels().filter(...)` would read, and an array ' +
      'literal is how the measured plant read',
  },
  {
    what: "the active driver's own protection",
    admits: ['member'],
    why:
      'the driver answers for itself, which is ISO-06 rule applied to the derivation: a protection ' +
      'assembled at this call site walls whatever its author chose, so no plane is armed, no group ' +
      'is probed and the boot reports clean',
  },
  {
    what: 'the tenant-plane column',
    admits: ['identifier', 'member', 'nullish'],
    why:
      'a configured name or its default. Three shapes because the real one is a `??` over an ' +
      'optional read, and a ternary or a call here would be a column chosen by a condition',
  },
]
export const HOST_METHOD = 'ready'

/**
 * The phase rules 8 and 9's installs have to run in, which is `boot` and not `ready`.
 *
 * ROOT 10 OF THE ROUND OF 2026-11-07. Rule 2 was the only rule that read `call.host`, and that was
 * harmless while all three subjects sat in one method: when finding 11 moved the CHOKE to `ready` and
 * left the two installs in `boot`, a single `HOST_METHOD` could no longer answer for both, so rules 8
 * and 9 were left host-blind. A lens measured what that bought: it moved
 * `installStatementGate(drivers)` and `registerRelationScopeHooksFromRegistry()` into `ready()` and
 * got gate exit 0, its self-test green and the suite at its exact declared floor, with SCP-04's and
 * SCP-05's per-statement controls not installed until after the HTTP server is listening. The pass
 * ACCEPTS that window for ISO-05 and ISO-06 because their refusal kills the process; a per-statement
 * gate that is not installed yet refuses nothing and serves the request unchecked, which is not the
 * same trade at all.
 *
 * It also closes the helper-extraction route the same lens found: `skippable` reads the innermost
 * function, so extracting the call into a module function hid an early `return` above it, and the
 * extracted function's name is not `boot`, so this check refuses it before `skippable` is consulted.
 */
export const INSTALL_HOST_METHOD = 'boot'

/** The test-only setter rule 5 is about, and the one module allowed to declare and call it. */
export const SEAM_SETTER = '__setIsolationPreconditionDepsForTests'
export const SEAM_HOME = 'src/isolation/unpublished/isolation_precondition_seam.ts'

/**
 * The verification gate rules 10 to 12 are about: the mechanism that closes the residual `ready`
 * window section F of `WAVE-4-2026-11-07-the-nineteen-and-the-end-of-the-loop.md` declared open.
 *
 * WHY THE WINDOW NEEDS A RULE AT ALL, which is the argument for three more rules in a gate that
 * already has nine. The choke runs in `ready`, after the listen, and that is forced: `warmUp()`
 * imports the host's models and there is no later phase before the listen. The pass of 2026-11-07
 * accepted the window because ISO-06's refusal ends the process, and the round's root 16 then
 * measured the window at four serial round trips and widest on the hosts that reach it. The gate is
 * what turns "the refusal eventually kills the process" into "nothing reads tenant data unverified",
 * and it is four call sites in four files: one wait per driver, one arming, one opening and one
 * closing. Every one of them is deletable with the suite at its floor unless something reads the
 * source, which is the lesson rules 8 and 9 were each written for after the fact.
 *
 * THE SUBJECT IS EVERY `connect` DECLARED UNDER THE DRIVER DIRECTORY, found by walking rather than
 * listed, because a fourth driver is one file and the rule has to meet it without being edited. What
 * that admits is a false positive the day a non-driver class in that directory declares a method
 * called `connect`, which has not happened and would be a line in this block rather than a silent
 * hole. What it cannot see is a driver a HOST writes in its own package: nothing in this repository
 * reaches another repository's source, which is the same residual ISO-06's own inexpressibility
 * field states about a satellite writing its own probe.
 */
export const GATE_WAIT = 'assertIsolationVerified'
export const GATE_ARM = 'armIsolationVerification'
export const GATE_OPEN = 'recordIsolationVerified'
export const GATE_CLOSE = 'refuseIsolationVerification'
export const DRIVER_DIR = 'src/isolation/unpublished'
export const CONNECT_METHOD = 'connect'

/**
 * The floor on the subject, and it is a MINIMUM rather than an equality for one reason each way.
 *
 * A minimum, because a fifth driver should land without editing this gate. A floor at all, because
 * the subject is derived from a directory name: rename `src/isolation/unpublished/` and this rule
 * finds no `connect` anywhere, reports nothing and exits 0, which is the R6 shape this bundle is
 * named after sitting inside the rule written to close a hole. Three is what the tree has today:
 * the pooled base that `schema-pg` and `database-pg` both inherit, `rowscope-pg` and
 * `sqlite-memory`.
 */
export const CONNECT_FLOOR = 3

/**
 * The phase rule 11 requires the ARMING in, which is `start` and is neither of the other two.
 *
 * `boot` would work and is wrong for a reason worth the line: `boot` runs before the host's own
 * providers have booted, and the gate's arming is the one thing in this file that must not be
 * reachable by a host's `boot` hook ordering. `ready` is too late by construction, since it runs
 * after the listen, which is the window itself. `start` is the last phase that precedes the listen,
 * and it is where `assertConfiguredDriverRegistered` already sits for the same lifecycle reason.
 */
export const ARM_HOST_METHOD = 'start'

/** Where the closing half lives, and the function that owns it. See rule 12 for the order it holds. */
export const REFUSAL_HOME = 'src/boot/unpublished/boot_refusal.ts'
export const REFUSAL_HOST = 'stopServingAfterBootRefusal'
export const TERMINATE_CALL = 'terminate'

/** The catalogue rule 6 is about, and the module that owns it. */
export const RECORD = 'DRIVER_CATALOG'
export const RECORD_HOME = 'src/isolation/unpublished/driver_catalog.ts'
export const DECLARED_MEMBER = 'catalog'

/** One path spelling, so a path from the disk and a path from the exports map compare. */
const norm = (p) => posix.normalize(String(p).replace(/\\/g, '/')).replace(/^\.\//, '')

const parse = (source, fileName) =>
  ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS)

const lineOf = (sf, node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1

function modulesUnder(dir, prefix = 'src') {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...modulesUnder(join(dir, entry.name), rel))
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) out.push(rel)
  }
  return out.sort()
}

/**
 * Every method of a given name DECLARED in a module, read from the parse tree.
 *
 * It is an AST walk and not a text match for the reason rule 2 of `check-mutant-campaigns.mjs`
 * gives: this file's own prose names `connect` in order to explain the rule, `read_replica_service.ts`
 * CALLS `driver.connect(scope)` without declaring one, and `process_connection_budget.ts` names it in
 * a docblock. All three read identically under `grep` and none of them is a subject. A declaration
 * with no body, which is what an overload signature is, is not a subject either: there is nothing in
 * it to gate.
 */
export function methodsNamed(source, fileName = 'module.ts', name = CONNECT_METHOD) {
  const sf = parse(source, fileName)
  const found = []
  const visit = (node) => {
    if (
      ts.isMethodDeclaration(node) &&
      node.name !== undefined &&
      ts.isIdentifier(node.name) &&
      node.name.text === name &&
      node.body !== undefined
    ) {
      found.push({ line: lineOf(sf, node) })
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return found
}

/**
 * The entry-point barrels, DERIVED from the package's `exports` map.
 *
 * Each condition's target is a build path such as `./build/src/isolation/index.js`, and the module it
 * came from is the same path under `src/` with a `.ts` extension. A target that does not resolve to a
 * module on disk is dropped rather than guessed at, because this set only ever REMOVES callers from
 * rule 1's count and a wrong entry in it would hide a real one.
 */
export function barrelsOf(manifest) {
  const exports = manifest?.exports
  if (exports === null || typeof exports !== 'object') return []
  const out = new Set()
  const walk = (value) => {
    if (typeof value === 'string') {
      // `norm` has already stripped the leading `./`, which is where the first version of this
      // reader was wrong: it matched against a spelling nothing hands it and derived no barrel at
      // all, so rule 1 would have counted a barrel as a caller the day one carried a call.
      const match = /^build\/(src\/.*)\.js$/.exec(norm(value))
      if (match) out.add(`${match[1]}.ts`)
      return
    }
    if (value !== null && typeof value === 'object') for (const v of Object.values(value)) walk(v)
  }
  walk(exports)
  return [...out].sort()
}

/**
 * Every call of the choke in one module, with what it was nested in and what it was handed.
 *
 * `nesting` is the first enclosing construct that makes the call conditional or moves it off the top
 * level of `boot`, read from the innermost outwards and reported as the one a refusal names. `arg` is
 * the sole argument's shape: `identifier` with its name, or the syntax kind that was written instead.
 */
export function chokeCallsOf(source, fileName = 'module.ts', name = CHOKE) {
  const sf = parse(source, fileName)
  const found = []

  const describeArguments = (node) => {
    if (node.arguments.length !== 1) {
      return { kind: 'arity', detail: `${node.arguments.length} argument(s)` }
    }
    const only = node.arguments[0]
    if (ts.isIdentifier(only)) return { kind: 'identifier', detail: only.text }
    if (ts.isConditionalExpression(only)) return { kind: 'conditional', detail: 'a ternary' }
    if (ts.isCallExpression(only)) return { kind: 'call', detail: `a call of ${only.expression.getText(sf)}` }
    if (ts.isPropertyAccessExpression(only)) return { kind: 'member', detail: only.getText(sf) }
    if (ts.isSpreadElement(only)) return { kind: 'spread', detail: 'a spread' }
    if (ts.isBinaryExpression(only)) return { kind: 'binary', detail: only.getText(sf) }
    return { kind: 'other', detail: ts.SyntaxKind[only.kind] }
  }

  /** The chain from the call up to the source file, innermost first. */
  const ancestry = (node) => {
    const chain = []
    for (let p = node.parent; p !== undefined; p = p.parent) chain.push(p)
    return chain
  }

  /**
   * Whether a statement can transfer control OUT of the function that holds it.
   *
   * Nested functions are not descended into: a `return` inside an arrow passed to `app.booted(...)`
   * returns from the arrow, and `ready` already has one of those above everything else.
   */
  const canLeaveTheFunction = (statement) => {
    let found = false
    const walk = (node) => {
      if (found) return
      if (
        ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isArrowFunction(node) ||
        ts.isMethodDeclaration(node) ||
        ts.isClassDeclaration(node)
      ) {
        return
      }
      if (ts.isReturnStatement(node)) found = `a return at line ${lineOf(sf, node)}`
      else if (ts.isThrowStatement(node)) found = `a throw at line ${lineOf(sf, node)}`
      if (!found) ts.forEachChild(node, walk)
    }
    walk(statement)
    return found
  }

  /**
   * What, if anything, lets control leave the host function before it reaches this call.
   *
   * WHY THIS EXISTS, AND IT IS THE HOLE THE ROUND OF 2026-11-06 PUT A PLANT THROUGH. `nesting`
   * answers "is the call itself inside a conditional", which is the defect ISO-06 replaced, and it
   * says nothing about whether the statement list ever gets there. One line above
   * `installStatementGate(drivers)`:
   *
   *     if (config.isolation?.driver === 'sqlite-memory') return
   *
   * leaves every call unconditional, singular and top-level by the reading above, so rules 2, 8 and 9
   * all passed, and every per-statement control in SCP-04 and SCP-05 was disarmed on a chosen driver
   * while the suite sat at its exact declared floor of five. That is finding 8 of the round of
   * 2026-11-05 ("the call can be deleted") one spelling along: the call stayed and became
   * unreachable. A count of calls is not a proof that one runs.
   *
   * It is deliberately coarse. ANY preceding top-level statement that can return or throw makes the
   * call conditionally reachable, whether or not this scan can decide the condition, because deciding
   * it is exactly the judgement a gate must not make at the diff. Neither `boot` nor `ready` has such
   * a statement today, which was measured before the rule was written rather than hoped for.
   */
  const skippableBy = (node, chain) => {
    const fn = chain.find(
      (p) =>
        ts.isMethodDeclaration(p) ||
        ts.isFunctionDeclaration(p) ||
        ts.isFunctionExpression(p) ||
        ts.isArrowFunction(p)
    )
    const body = fn?.body
    if (body === undefined || !ts.isBlock(body)) return null
    const statements = body.statements
    const holder = chain.find((p) => statements.includes(p))
    if (holder === undefined) return null
    for (const statement of statements) {
      if (statement === holder) break
      const leaves = canLeaveTheFunction(statement)
      if (leaves) return leaves
    }
    return null
  }

  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ((ts.isIdentifier(node.expression) && node.expression.text === name) ||
        (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === name))
    ) {
      const chain = ancestry(node)
      let nesting = null
      let host = null
      for (const p of chain) {
        if (nesting === null) {
          if (ts.isIfStatement(p)) nesting = 'an if'
          else if (ts.isConditionalExpression(p)) nesting = 'a ternary'
          else if (ts.isBinaryExpression(p) && (p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || p.operatorToken.kind === ts.SyntaxKind.BarBarToken || p.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)) {
            nesting = `a ${p.operatorToken.getText(sf)}`
          } else if (ts.isForStatement(p) || ts.isForOfStatement(p) || ts.isForInStatement(p) || ts.isWhileStatement(p) || ts.isDoStatement(p)) {
            nesting = 'a loop'
          } else if (ts.isTryStatement(p) || ts.isCatchClause(p)) nesting = 'a try'
          else if (ts.isSwitchStatement(p)) nesting = 'a switch'
          // ROOT 10 OF THE ROUND OF 2026-11-07, third route. A labelled statement is a block a
          // `break label` can leave, so `sol: { if (x) break sol; installStatementGate(drivers) }`
          // is a conditional install written with none of the keywords above, and a lens built
          // exactly that: one statement, no helper, gate exit 0.
          else if (ts.isLabeledStatement(p)) nesting = 'a labelled statement'
        }
        if (
          host === null &&
          (ts.isMethodDeclaration(p) ||
            ts.isFunctionDeclaration(p) ||
            ts.isFunctionExpression(p) ||
            ts.isArrowFunction(p) ||
            ts.isPropertyAssignment(p))
        ) {
          if (ts.isPropertyAssignment(p)) {
            host = p.name && (ts.isIdentifier(p.name) || ts.isStringLiteralLike(p.name)) ? p.name.text : '<anonymous>'
          } else if (ts.isMethodDeclaration(p) || ts.isFunctionDeclaration(p)) {
            host = p.name && ts.isIdentifier(p.name) ? p.name.text : '<anonymous>'
          } else {
            // An arrow or a function expression. Its name, if any, is the binding it was assigned to.
            const parent = p.parent
            if (parent && ts.isPropertyAssignment(parent) && parent.name && (ts.isIdentifier(parent.name) || ts.isStringLiteralLike(parent.name))) {
              host = parent.name.text
            } else if (parent && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
              host = parent.name.text
            } else host = '<anonymous>'
          }
        }
      }
      found.push({
        line: lineOf(sf, node),
        nesting,
        host,
        skippable: skippableBy(node, chain),
        // The raw count beside the shape, because rule 8's subject takes NO arguments and
        // `describeArguments` reports every arity but one as the single kind `arity`.
        argCount: node.arguments.length,
        arg: describeArguments(node),
      })
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return found
}

/**
 * One argument of {@link DERIVATION}, classified by SYNTAX for rule 7.
 *
 * Parentheses and `!` are unwrapped rather than classified, because neither changes what the
 * expression is and refusing them would be a style rule wearing a control's clothes. An `as` or a
 * `satisfies` is NOT unwrapped: it is the shape the measured plant used to make a doctored
 * `protection` record typecheck, so it has to be visible as itself.
 */
export function describeDerivationArgument(node, sf) {
  let inner = node
  while (ts.isParenthesizedExpression(inner) || ts.isNonNullExpression(inner)) inner = inner.expression

  if (ts.isIdentifier(inner)) return { kind: 'identifier', detail: inner.text }
  if (ts.isCallExpression(inner)) {
    const bare = ts.isIdentifier(inner.expression)
    if (bare && inner.arguments.length === 0) {
      return { kind: 'call-noargs', detail: `${inner.expression.text}()` }
    }
    return {
      kind: 'call-args',
      detail: `a call of ${inner.expression.getText(sf)} with ${inner.arguments.length} argument(s)`,
    }
  }
  if (ts.isPropertyAccessExpression(inner) || ts.isElementAccessExpression(inner)) {
    // Does the chain contain a call? `drivers.active().protection` does and `fake.protection` does
    // not, which is the one thing separating the driver answering for itself from a local record.
    let hasCall = false
    const walk = (n) => {
      if (ts.isCallExpression(n)) hasCall = true
      ts.forEachChild(n, walk)
    }
    walk(inner)
    const name = ts.isPropertyAccessExpression(inner) ? inner.name.text : '<computed>'
    return { kind: 'member', detail: inner.getText(sf), member: name, hasCall }
  }
  if (ts.isBinaryExpression(inner)) {
    const nullish = inner.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
    return { kind: nullish ? 'nullish' : 'binary', detail: inner.getText(sf) }
  }
  if (ts.isArrayLiteralExpression(inner)) {
    return { kind: 'array-literal', detail: `an array literal of ${inner.elements.length} element(s)` }
  }
  if (ts.isObjectLiteralExpression(inner)) return { kind: 'object-literal', detail: 'an object literal' }
  if (ts.isAsExpression(inner)) return { kind: 'assertion', detail: 'an `as` expression' }
  if (ts.isSatisfiesExpression?.(inner)) return { kind: 'assertion', detail: 'a `satisfies` expression' }
  if (ts.isConditionalExpression(inner)) return { kind: 'conditional', detail: 'a ternary' }
  if (ts.isSpreadElement(inner)) return { kind: 'spread', detail: 'a spread' }
  if (ts.isStringLiteralLike(inner)) return { kind: 'literal', detail: 'a string literal' }
  if (ts.isAwaitExpression(inner)) return { kind: 'await', detail: 'an await' }
  return { kind: 'other', detail: ts.SyntaxKind[inner.kind] }
}

/**
 * Every call of {@link DERIVATION} in one module, with its arguments classified.
 *
 * Separate from {@link derivedBindingsOf} rather than folded into it: that function answers "which
 * names did this module bind to the derivation", which rule 3 reads, and widening its return would
 * change a shape three self-test cases already pin. This answers the different question rule 7 asks.
 */
export function derivationCallsOf(source, fileName = 'module.ts') {
  const sf = parse(source, fileName)
  const found = []
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ((ts.isIdentifier(node.expression) && node.expression.text === DERIVATION) ||
        (ts.isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === DERIVATION))
    ) {
      found.push({
        line: lineOf(sf, node),
        args: node.arguments.map((argument) => describeDerivationArgument(argument, sf)),
      })
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return found
}

/** Every call of one named function in a module, with its line. */
export function callsNamed(source, name, fileName = 'module.ts') {
  const sf = parse(source, fileName)
  const found = []
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ((ts.isIdentifier(node.expression) && node.expression.text === name) ||
        (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === name))
    ) {
      found.push({ line: lineOf(sf, node) })
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return found
}

/**
 * Rule 6's reader: how each entry of a named object literal gets its value.
 *
 * Returns one row per property, with the key and either `{ reads: '<Driver>' }` for a member access
 * ending in the declared member, or the syntax that was written instead. A spread is reported as its
 * own kind rather than walked, because a spread of another record is the same second statement one
 * indirection out.
 */
export function recordEntriesOf(source, name, member, fileName = 'module.ts') {
  const sf = parse(source, fileName)
  let found = null
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name) {
      let init = node.initializer
      while (init && (ts.isAsExpression(init) || ts.isParenthesizedExpression(init))) {
        init = init.expression
      }
      if (init && ts.isObjectLiteralExpression(init)) {
        found = init.properties.map((property) => {
          const line = lineOf(sf, property)
          if (ts.isSpreadAssignment(property)) return { key: '<spread>', kind: 'spread', line }
          if (!ts.isPropertyAssignment(property) || property.name === undefined) {
            return { key: '<unknown>', kind: ts.SyntaxKind[property.kind], line }
          }
          const key =
            ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name)
              ? property.name.text
              : property.name.getText(sf)
          const value = property.initializer
          if (ts.isPropertyAccessExpression(value) && value.name.text === member) {
            return { key, kind: 'reads', reads: value.expression.getText(sf), line }
          }
          if (ts.isIdentifier(value)) return { key, kind: 'identifier', detail: value.text, line }
          if (ts.isObjectLiteralExpression(value)) return { key, kind: 'literal', line }
          if (ts.isCallExpression(value)) return { key, kind: 'call', line }
          return { key, kind: 'other', detail: ts.SyntaxKind[value.kind], line }
        })
      }
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return found
}

/** Every identifier the module binds directly to a call of `deriveScopedRelations`. */
export function derivedBindingsOf(source, fileName = 'module.ts') {
  const sf = parse(source, fileName)
  const names = new Set()
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      let init = node.initializer
      while (ts.isAwaitExpression(init) || ts.isParenthesizedExpression(init)) init = init.expression
      if (
        ts.isCallExpression(init) &&
        ((ts.isIdentifier(init.expression) && init.expression.text === DERIVATION) ||
          (ts.isPropertyAccessExpression(init.expression) && init.expression.name.text === DERIVATION))
      ) {
        names.add(node.name.text)
      }
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return [...names].sort()
}

// ---------------------------------------------------------------------------------------------
// The package.
// ---------------------------------------------------------------------------------------------

export function readPackage(dir) {
  if (!existsSync(dir)) {
    return { error: `${dir} does not exist, and a run that read nothing would say nothing about ISO-06` }
  }
  const src = join(dir, 'src')
  if (!existsSync(src)) return { skip: `${norm(dir)} has no src/` }
  const manifestPath = join(dir, 'package.json')
  if (!existsSync(manifestPath)) {
    return {
      error:
        `${norm(dir)} has no package.json, so rule 1's barrel set cannot be derived from the ` +
        `exports map. Guessing it from path names is the defect ISO-10 exists to remove`,
    }
  }
  let manifest
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch (error) {
    return { error: `${norm(dir)}/package.json does not parse: ${error.message}` }
  }
  const modules = new Map()
  for (const rel of modulesUnder(src)) modules.set(rel, readFileSync(join(dir, rel), 'utf8'))
  return { label: norm(dir), dir, modules, barrels: barrelsOf(manifest) }
}

export function judge(state) {
  const violations = []
  const { modules, barrels } = state
  const barrelSet = new Set(barrels)
  const callers = []

  const seamCallers = []
  for (const [path, source] of modules) {
    if (barrelSet.has(path)) continue
    const calls = chokeCallsOf(source, path)
    if (calls.length > 0) callers.push({ path, calls })
    if (path !== SEAM_HOME) {
      for (const call of callsNamed(source, SEAM_SETTER, path)) {
        seamCallers.push({ path, line: call.line })
      }
    }
  }

  // Rule 5, which is about the seam and not about the call, so it is judged whether or not a call
  // was found: a tree that lost the call AND gained a production seam call should say both.
  for (const hit of seamCallers) {
    violations.push(
      `rule 5: ${hit.path}:${hit.line} calls ${SEAM_SETTER}, which only ${SEAM_HOME} may. The ` +
        `choke takes one argument so its collaborators cannot carry a gate, and a production ` +
        `module that sets them puts that door back: a protection that walls no plane arms no ` +
        `plane, probes no group and reports the boot clean`
    )
  }

  const total = callers.reduce((n, c) => n + c.calls.length, 0)

  // Rule 6, which reads the record and no call, so it is judged whether or not a call was found.
  let recordEntries = 0
  const recordSource = modules.get(RECORD_HOME)
  if (recordSource === undefined) {
    violations.push(
      `rule 6: ${RECORD_HOME} is not in this package, so ${RECORD} has no home and nothing here ` +
        `reports on whether the catalogue reads the drivers`
    )
  } else {
    const entries = recordEntriesOf(recordSource, RECORD, DECLARED_MEMBER, RECORD_HOME)
    if (entries === null) {
      violations.push(
        `rule 6: ${RECORD_HOME} declares no ${RECORD} object literal, so there is no catalogue to ` +
          `hold against the drivers' own declarations`
      )
    } else if (entries.length === 0) {
      violations.push(`rule 6: ${RECORD}'s literal is empty, so it answers for no driver`)
    } else {
      recordEntries = entries.length
      for (const entry of entries) {
        if (entry.kind === 'reads') continue
        violations.push(
          `rule 6: ${RECORD_HOME}:${entry.line} gives ${RECORD}["${entry.key}"] a ` +
            `${entry.kind}${entry.detail ? ` (${entry.detail})` : ''} instead of reading a ` +
            `driver's own .${DECLARED_MEMBER}. ISO-06 requires the record never to become a second ` +
            `statement of what a driver already declares, and a value that happens to agree today ` +
            `is invisible to every other control: the campaign's M10 wrote the shared const here ` +
            `and survived all three oracles, because the driver's declaration IS that const`
        )
      }
    }
  }

  // Rule 10: every driver's `connect` waits for the verification before it resolves a connection.
  // Outside the caller loop because its subject is the drivers and not the module that boots them.
  let connectMethods = 0
  for (const [path, source] of modules) {
    if (barrelSet.has(path)) continue
    if (!path.startsWith(`${DRIVER_DIR}/`)) continue
    const declared = methodsNamed(source, path, CONNECT_METHOD)
    if (declared.length === 0) continue
    connectMethods += declared.length
    const waits = chokeCallsOf(source, path, GATE_WAIT).filter((call) => call.host === CONNECT_METHOD)
    if (waits.length !== declared.length) {
      violations.push(
        `rule 10: ${path} declares ${declared.length} ${CONNECT_METHOD}() method(s) and calls ` +
          `${GATE_WAIT} ${waits.length} time(s) inside one. Every path that resolves a tenant ` +
          `connection has to wait for ISO-06's verification, because provider \`ready\` runs AFTER ` +
          `the HTTP server is listening and a request that arrives first would otherwise read a ` +
          `relation nobody has verified. Deleting the wait leaves the suite at its floor and this ` +
          `gate green on every other rule`
      )
    }
    for (const call of waits) {
      if (call.nesting !== null) {
        violations.push(
          `rule 10: ${path}:${call.line} calls ${GATE_WAIT} inside ${call.nesting}. A wait a ` +
            `condition can skip is no wait: the host that reaches its first request on the false ` +
            `arm reads unverified, which is the whole of the window this gate closes`
        )
      }
      if (call.skippable) {
        violations.push(
          `rule 10: ${path}:${call.line} calls ${GATE_WAIT} after ${call.skippable} in the same ` +
            `function, so control can leave before the wait. This is the placement that looks ` +
            `right and is not: \`connect\` returns early for a connection the manager already ` +
            `holds, so a wait below that return is open for every tenant whose pool entry survived ` +
            `an earlier request, and the first request of a cold process is the only one it ever ` +
            `gates. Root 2 of the round of 2026-11-07 is the same mis-scoping in the other direction`
        )
      }
    }
  }
  if (connectMethods < CONNECT_FLOOR) {
    violations.push(
      `rule 10: found ${connectMethods} ${CONNECT_METHOD}() method(s) under ${DRIVER_DIR}/ and the ` +
        `floor is ${CONNECT_FLOOR}, so this rule has no subject and reports nothing about the ` +
        `window. See CONNECT_FLOOR: the subject is derived from a directory name, and a rename ` +
        `would otherwise turn the rule off in silence`
    )
  }

  // Rule 12: the closing half, and the ORDER it has to run in. Outside the loop for the same reason
  // as rule 10: its subject is the refusal path rather than the module that boots isolation.
  const refusalSource = modules.get(REFUSAL_HOME)
  if (refusalSource === undefined) {
    violations.push(
      `rule 12: ${REFUSAL_HOME} is not in this package, so nothing closes the verification gate on ` +
        `a boot refusal and a request already waiting on it waits until the process dies`
    )
  } else {
    const closes = chokeCallsOf(refusalSource, REFUSAL_HOME, GATE_CLOSE).filter(
      (call) => call.host === REFUSAL_HOST
    )
    if (closes.length !== 1) {
      violations.push(
        `rule 12: ${REFUSAL_HOME} calls ${GATE_CLOSE} ${closes.length} time(s) inside ` +
          `${REFUSAL_HOST} and exactly one is required. Without it a refused boot leaves every ` +
          `waiting request holding a promise nothing settles, which is worse than the window it ` +
          `replaced: the window served a wrong answer and this hangs`
      )
    }
    for (const call of closes) {
      if (call.nesting !== null) {
        violations.push(
          `rule 12: ${REFUSAL_HOME}:${call.line} calls ${GATE_CLOSE} inside ${call.nesting}, so a ` +
            `refusal can reach the teardown without closing the gate`
        )
      }
    }
    const terminates = chokeCallsOf(refusalSource, REFUSAL_HOME, TERMINATE_CALL).filter(
      (call) => call.host === REFUSAL_HOST
    )
    const firstClose = Math.min(...closes.map((call) => call.line))
    const firstTerminate = Math.min(...terminates.map((call) => call.line))
    if (closes.length > 0 && terminates.length > 0 && firstClose > firstTerminate) {
      violations.push(
        `rule 12: ${REFUSAL_HOME} closes the gate at line ${firstClose}, AFTER it calls ` +
          `${TERMINATE_CALL} at line ${firstTerminate}, and the order is the mechanism. ` +
          `\`terminate()\` closes the listening socket and \`server.close()\` waits for what is in ` +
          `flight: a request blocked on a gate nothing has settled is in flight for ever, so ` +
          `closing second hangs the teardown that exists to end the process`
      )
    }
  }

  // Rule 4, after rules 5 and 6 because neither reads a call, and before the rest because they all do.
  if (total === 0) {
    violations.push(
      `rule 4: no production module calls ${CHOKE}. Deleting the call while leaving the import in ` +
        `place is the mutant ISO-06 names, and the importer count does not move for it, which is ` +
        `why this scan reads the call and not the import`
    )
    return {
      violations,
      counts: {
        modules: modules.size,
        barrels: barrels.length,
        calls: 0,
        seamCalls: seamCallers.length,
        recordEntries: recordEntries,
      },
    }
  }

  // Rule 1.
  if (callers.length > 1 || total > 1) {
    const where = callers
      .map((c) => `${c.path}:${c.calls.map((x) => x.line).join(',')}`)
      .join(' and ')
    violations.push(
      `rule 1: ${CHOKE} is called ${total} time(s) across ${callers.length} module(s) (${where}). ` +
        `It is a choke, so a second caller is a second answer to whether the probe runs`
    )
  }

  for (const caller of callers) {
    for (const call of caller.calls) {
      // Rule 2.
      if (call.nesting !== null) {
        violations.push(
          `rule 2: ${caller.path}:${call.line} calls ${CHOKE} inside ${call.nesting}. The whole ` +
            `defect ISO-06 replaces was two conditions at this call site, so a condition here is ` +
            `the defect restored rather than a style question`
        )
      }
      if (call.skippable) {
        violations.push(
          `rule 2: ${caller.path}:${call.line} calls ${CHOKE} after ${call.skippable} in the same ` +
            `function, so control can leave before reaching it. An unconditional call a preceding ` +
            `return can skip is not unconditional, which is finding 13 of the round of 2026-11-06: ` +
            `a plant of one early return left this gate green with every per-statement control off`
        )
      }
      if (call.host !== HOST_METHOD) {
        violations.push(
          `rule 2: ${caller.path}:${call.line} calls ${CHOKE} inside ${call.host ?? '<top level>'} ` +
            `and not inside ${HOST_METHOD}. It has to run in the phase that can SEE the host's ` +
            `models: AdonisJS imports the preload files inside warmUp(), after provider boot() and ` +
            `after provider start(), so in either of those phases the derivation's subject is sol's ` +
            `own two chain relations and not one relation of the host's, which is finding 11 of the ` +
            `round of 2026-11-06. This pin used to read "boot", on the premise that the refusal has ` +
            `to land before start() installs the request macro; that premise is true about the ` +
            `ordering and was false about the subject, and a verification of the wrong set is not ` +
            `made right by running it early`
        )
      }
      // Rule 3.
      if (call.arg.kind !== 'identifier') {
        violations.push(
          `rule 3: ${caller.path}:${call.line} hands ${CHOKE} ${call.arg.detail}. The argument is ` +
            `in the subject because moving the gate INTO it leaves the call unconditional, ` +
            `singular and top-level: ${CHOKE}(derived.filter(...)) restores the old behaviour ` +
            `exactly and would otherwise pass`
        )
      } else {
        const bound = derivedBindingsOf(modules.get(caller.path), caller.path)
        if (!bound.includes(call.arg.detail)) {
          violations.push(
            `rule 3: ${caller.path}:${call.line} hands ${CHOKE} the identifier "${call.arg.detail}", ` +
              `which this module does not bind to a direct call of ${DERIVATION}` +
              `${bound.length > 0 ? ` (it binds ${bound.join(', ')})` : ' (it binds nothing to it)'}. ` +
              `The subject has to be the derivation itself, or the choke asserts over a set ` +
              `somebody else chose`
          )
        }
      }
    }

    // Rule 7: the derivation's OWN argument list, which is where rule 3 stopped.
    for (const derivation of derivationCallsOf(modules.get(caller.path), caller.path)) {
      if (derivation.args.length !== DERIVATION_ARGUMENTS.length) {
        violations.push(
          `rule 7: ${caller.path}:${derivation.line} calls ${DERIVATION} with ` +
            `${derivation.args.length} argument(s) and it takes ${DERIVATION_ARGUMENTS.length}. ` +
            `The arity is in the subject because an argument this scan cannot place is one it ` +
            `cannot judge`
        )
        continue
      }
      for (const [index, expected] of DERIVATION_ARGUMENTS.entries()) {
        const actual = derivation.args[index]
        if (!expected.admits.includes(actual.kind)) {
          violations.push(
            `rule 7: ${caller.path}:${derivation.line} hands ${DERIVATION} ${actual.detail} as ` +
              `${expected.what}, and this position admits only ${expected.admits.join(' or ')}. ` +
              `${expected.why}`
          )
          continue
        }
        // The one extra condition, and it is the second position's: a property access ending in
        // `protection` whose chain holds no call is a local record read, not the driver answering.
        if (actual.kind === 'member' && index === 1) {
          if (actual.member !== 'protection' || actual.hasCall !== true) {
            violations.push(
              `rule 7: ${caller.path}:${derivation.line} hands ${DERIVATION} "${actual.detail}" as ` +
                `${expected.what}. It has to read \`protection\` off a call, which is the active ` +
                `driver answering for itself; a property of something bound here is a record whose ` +
                `author chose which planes are walled`
            )
          }
        }
      }
    }

    // Rule 8: ISO-12's registration, in the same module and on the same footing as the choke.
    const hookCalls = chokeCallsOf(modules.get(caller.path), caller.path, HOOKS)
    if (hookCalls.length !== 1) {
      violations.push(
        `rule 8: ${caller.path} calls ${HOOKS} ${hookCalls.length} time(s) and ISO-12 asks for ` +
          `exactly one. The module that calls ${CHOKE} is the one that boots isolation, so it is ` +
          `where the relation hooks are installed; replacing that call with a reference that ` +
          `invokes nothing left every guard, the typecheck and the suite exactly as they were ` +
          `while every per-tenant shared-plane model lost its before:find, before:fetch and ` +
          `before:paginate filters`
      )
    }
    for (const call of hookCalls) {
      if (call.argCount !== 0) {
        violations.push(
          `rule 8: ${caller.path}:${call.line} calls ${HOOKS} with ${call.argCount} argument(s). ` +
            `It takes none on purpose: an argument list is somewhere to narrow the subject, which ` +
            `is the same reason ${CHOKE} takes one argument and the derivation's own list is rule 7`
        )
      }
      if (call.nesting !== null) {
        violations.push(
          `rule 8: ${caller.path}:${call.line} calls ${HOOKS} inside ${call.nesting}. The hooks ` +
            `are the only filter Lucid's own relation reads ever meet, so a model that reached its ` +
            `first query because a condition was false has no filter at all`
        )
      }
      if (call.skippable) {
        violations.push(
          `rule 8: ${caller.path}:${call.line} calls ${HOOKS} after ${call.skippable} in the same ` +
            `function, so control can leave before the hooks are installed. See rule 2's note: ` +
            `finding 13 of the round of 2026-11-06 is that counting calls proves nothing about ` +
            `whether one runs`
        )
      }
      // ROOT 10 OF THE ROUND OF 2026-11-07. See INSTALL_HOST_METHOD: this rule was host-blind, so
      // the install could move into `ready`, after the HTTP server is listening, with everything
      // green.
      if (call.host !== INSTALL_HOST_METHOD) {
        violations.push(
          `rule 8: ${caller.path}:${call.line} calls ${HOOKS} inside ${call.host ?? '<top level>'} ` +
            `and not inside ${INSTALL_HOST_METHOD}. The relation hooks are the only filter Lucid's ` +
            `own relation reads ever meet, so installing them in a later phase serves every request ` +
            `that arrives first with no filter at all`
        )
      }
    }

    // Rule 9: SCP-04's and SCP-05's per-statement install, on the same footing as rules 7 and 8 and
    // for the reason `STATEMENT_GATE`'s own block carries: without it those two lines leave with
    // every gate, the typecheck and the suite exactly as they were.
    const gateCalls = chokeCallsOf(modules.get(caller.path), caller.path, STATEMENT_GATE)
    if (gateCalls.length !== 1) {
      violations.push(
        `rule 9: ${caller.path} calls ${STATEMENT_GATE} ${gateCalls.length} time(s) and SCP-04 ` +
          `asks for exactly one. The module that calls ${CHOKE} is the one that boots isolation, so ` +
          `it is where the per-statement checks are installed; deleting that call removed SCP-04's ` +
          `statement-time compare and SCP-05's authority check from every host, on the two ` +
          `prototypes that are the only thing watching a relation read, a mass write or a pivot ` +
          `insert, and left every guard green`
      )
    }
    for (const call of gateCalls) {
      if (call.argCount !== 1) {
        violations.push(
          `rule 9: ${caller.path}:${call.line} calls ${STATEMENT_GATE} with ${call.argCount} ` +
            `argument(s) and it takes exactly one, the driver registry. Zero means the install ` +
            `cannot ask which connection a tenant is on, and more than one is a subject this rule ` +
            `cannot read`
        )
      }
      if (call.nesting !== null) {
        violations.push(
          `rule 9: ${caller.path}:${call.line} calls ${STATEMENT_GATE} inside ${call.nesting}. The ` +
            `patch is process-wide and installed once, so a host that reached its first statement ` +
            `because a condition was false has no per-statement check at all, on any route`
        )
      }
      if (call.skippable) {
        violations.push(
          `rule 9: ${caller.path}:${call.line} calls ${STATEMENT_GATE} after ${call.skippable} in ` +
            `the same function, so control can leave before the patch is installed. This is the ` +
            `exact plant finding 13 of the round of 2026-11-06 put through this rule: one early ` +
            `return above this line disarmed SCP-04's statement-time compare and SCP-05's ` +
            `authority check on every route, and this gate exited 0 while the suite sat at its ` +
            `declared floor`
        )
      }
      // ROOT 10 OF THE ROUND OF 2026-11-07. See INSTALL_HOST_METHOD: this rule was host-blind too,
      // so a lens moved this very install into `ready()` and got gate exit 0, a green self-test and
      // the suite at its exact floor, with the per-statement controls absent until after the listen.
      if (call.host !== INSTALL_HOST_METHOD) {
        violations.push(
          `rule 9: ${caller.path}:${call.line} calls ${STATEMENT_GATE} inside ` +
            `${call.host ?? '<top level>'} and not inside ${INSTALL_HOST_METHOD}. This patch carries ` +
            `SCP-04's statement-time compare and SCP-05's authority check, and a phase that runs ` +
            `after the HTTP server is listening serves every request that arrives first with ` +
            `neither. ISO-05's and ISO-06's choke is allowed that window because its refusal ends ` +
            `the process; a control that is not installed yet refuses nothing`
        )
      }
    }

    // Rule 11: the gate's arming and its opening, in the two phases that can hold them.
    //
    // The ARMING is `start`'s, because that is the last phase that precedes the listen, and an
    // arming in `ready` would arm after the window it exists to close. The OPENING is the choke's own
    // phase, because the thing it reports is that the choke returned. They are a pair: an arming with
    // no opening hangs every tenant connection for the life of the process, and an opening with no
    // arming is a gate that was never closed, which is the state the window was in before.
    for (const [name, phase, why] of [
      [
        GATE_ARM,
        ARM_HOST_METHOD,
        `the arming has to happen before the listen, and \`start\` is the last phase that does. ` +
          `Armed in ${HOST_METHOD} it would arm after the window, and not armed at all the gate is ` +
          `open: an unarmed gate resolves immediately by design, so deleting this one line restores ` +
          `the residual window with every driver's wait still in place and every spec green`,
      ],
      [
        GATE_OPEN,
        HOST_METHOD,
        `the opening reports that the choke returned, so it belongs in the choke's own phase and ` +
          `after it. Deleted, every tenant connection on a real host waits until the process shuts ` +
          `down; moved earlier, it reports a verification that has not happened`,
      ],
    ]) {
      const calls = chokeCallsOf(modules.get(caller.path), caller.path, name)
      if (calls.length !== 1) {
        violations.push(
          `rule 11: ${caller.path} calls ${name} ${calls.length} time(s) and exactly one is ` +
            `required. ${why}`
        )
      }
      for (const call of calls) {
        if (call.nesting !== null) {
          violations.push(
            `rule 11: ${caller.path}:${call.line} calls ${name} inside ${call.nesting}, so a host ` +
              `taking the other arm gets no gate at all`
          )
        }
        if (call.host !== phase) {
          violations.push(
            `rule 11: ${caller.path}:${call.line} calls ${name} inside ` +
              `${call.host ?? '<top level>'} and not inside ${phase}. ${why}`
          )
        }
      }
    }
  }

  return {
    violations,
    counts: {
      modules: modules.size,
      barrels: barrels.length,
      calls: total,
      seamCalls: seamCallers.length,
      recordEntries: recordEntries,
    },
  }
}

export function main(argv) {
  const chosen = subjects(argv, ROOT)
  if (chosen.error) {
    console.error(`check-rls-probe-choke: ${chosen.error}`)
    process.exit(2)
  }
  // ISO-06'S SUBJECT IS THE KERNEL, and the line below used to say so only by accident.
  // `subjects()` returns EVERY workspace package when no `--package` is named, so the fallback to
  // `packages/sol` fired only in a tree with no `packages/` directory at all. That read the same
  // as "the kernel" for as long as the kernel was the only package, and on the day the first
  // satellite landed this scan judged it too and reported four violations for want of an isolation
  // driver, a driver catalogue and a boot refusal, none of which a satellite has any business
  // shipping. Nothing about the rules changed here: the default subject is now named rather than
  // inferred from the tree happening to hold one package, and a run that wants another package
  // still names it with `--package`. A kernel that was renamed or removed makes `readPackage`
  // refuse below, so the scan cannot go quiet by losing its subject.
  const namedAPackage = argv.some((a) => a === '--package' || a.startsWith('--package='))
  const dirs = namedAPackage ? chosen.dirs : [join(ROOT, 'packages', 'sol')]
  const violations = []
  const skipped = []
  let judged = 0
  for (const dir of dirs) {
    const state = readPackage(dir)
    if (state.error) {
      console.error(`check-rls-probe-choke: ${state.error}`)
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
      `${state.label}: ${counts.calls} call(s) of ${CHOKE} over ${counts.modules} module(s), ` +
        `${counts.barrels} entry barrel(s) derived from the exports map and not counted as callers, ` +
        `${counts.recordEntries} catalogue entr${counts.recordEntries === 1 ? 'y' : 'ies'} reading a driver's own declaration`
    )
  }
  for (const s of skipped) console.log(`not judged: ${s}`)
  if (judged === 0) {
    console.error(
      `check-rls-probe-choke: judged no package, so this run reports nothing about ISO-06. ` +
        `${dirs.length} director${dirs.length === 1 ? 'y was' : 'ies were'} read and none has a src/`
    )
    process.exit(1)
  }
  if (violations.length > 0) {
    for (const line of violations) console.error(`ISO-06 ${line}`)
    console.error(`check-rls-probe-choke: ${violations.length} violation(s) over ${judged} package(s)`)
    process.exit(1)
  }
  console.log(`check-rls-probe-choke: ISO-06's choke holds over ${judged} package(s)`)
}

// ---------------------------------------------------------------------------------------------
// The self-test. ISO-06's guard field asks for five fixtures by name: the conditional call, the
// filtered argument, the second caller, the absent call, and a clean tree. Each is here, each is
// watched going red, and the LAST case is the real package.
// ---------------------------------------------------------------------------------------------

const MANIFEST = JSON.stringify({
  name: 'fixture',
  exports: { './providers/sol_provider': { types: './build/src/providers/sol_provider.d.ts', default: './build/src/providers/sol_provider.js' }, './isolation': './build/src/isolation/index.js' },
})

/**
 * The two statements rules 7 and 8 require of the module that calls the choke.
 *
 * It is a shared prelude rather than being written into each fixture because every judge fixture
 * below tests ONE rule and has to be clean in the others: a fixture that tripped rule 7 by accident
 * would make the case for rule 2 pass for the wrong reason, which is the shape this gate's own
 * self-test exists to avoid. The derivation reads a legitimate shape in all three positions, which is
 * also the documentation of what rule 7 admits.
 */
const CLEAN_PRELUDE = `    const protectedRelations = deriveScopedRelations(
      models(),
      drivers.active().protection,
      column ?? 'tenant_id'
    )`

// THE HOST METHOD IS `ready` AND NOT `boot`, moved with HOST_METHOD by finding 11 of the round of
// 2026-11-06: the derivation has to run in the phase that can see the host's models, which AdonisJS
// imports inside warmUp(), after provider boot() and after provider start().
//
// AND THE TWO INSTALLS ARE IN `boot`, WHICH THIS FIXTURE GOT WRONG UNTIL 2026-11-07. They were in the
// shared prelude, so every fixture modelled a "clean tree" with both installs in `ready`, which is
// not what the package ships and is the exact arrangement root 10 added `INSTALL_HOST_METHOD` to
// refuse. The gate's own self-test is what caught it: the real package passed and fixture 5 went red.
// A fixture that disagrees with the tree it models is a self-test certifying the wrong shape.
const CLEAN_INSTALLS = `    registerRelationScopeHooksFromRegistry()
    installStatementGate(drivers)`

/**
 * The `start` phase, which this fixture had no reason to model until rule 11 existed.
 *
 * It carries the gate's arming for the same reason `CLEAN_INSTALLS` carries the two installs in
 * `boot`: the fixture has to be the shape the package ships, or a clean tree certifies an
 * arrangement the real rules refuse. That lesson was paid for on 2026-11-07 by the installs sitting
 * in the wrong phase here while the real package was right.
 */
const CLEAN_START = `    armIsolationVerification()`

const wiringWith = (body, bootBody = CLEAN_INSTALLS, startBody = CLEAN_START) => `import { deriveScopedRelations } from '../isolation/x.js'
import { assertIsolationPreconditions } from '../isolation/y.js'
import { registerRelationScopeHooksFromRegistry } from '../isolation/z.js'
import { installStatementGate } from '../isolation/w.js'
import { armIsolationVerification, recordIsolationVerified } from '../isolation/unpublished/isolation_verification_gate.js'

export const isolationWiring = {
  async boot(ctx: unknown): Promise<void> {
${bootBody}
  },
  async start(ctx: unknown): Promise<void> {
${startBody}
  },
  async ready(ctx: unknown): Promise<void> {
${body}
  },
}
`

/**
 * The `ready` body of a clean tree: the derivation, the choke and the gate's opening.
 *
 * The opening is AFTER the choke here, which is the only place it can be: it reports that the choke
 * returned. Rule 11 holds the phase and not the line, which is the honest bound of a source rule,
 * and what holds the ordering is that a call before the choke would report a verification that has
 * not happened yet and the suite's own witness reads the state between the two phases.
 */
const CLEAN_READY = `${CLEAN_PRELUDE}
    await assertIsolationPreconditions(protectedRelations)
    recordIsolationVerified()`

const RECORD_CLEAN = `export const DRIVER_CATALOG = {
  'schema-pg': SchemaPgDriver.catalog,
  'sqlite-memory': SqliteMemoryDriver.catalog,
}
`

const CLEAN_BOOT = wiringWith(CLEAN_READY)

/**
 * A driver whose `connect` waits for the verification before it resolves anything.
 *
 * Three of these are in every fixture's base, because `CONNECT_FLOOR` is three and a fixture with
 * none would make rule 10 fire on every case for a reason that has nothing to do with the case. The
 * wait is the FIRST statement, which is what rule 10 reads through `skippable`.
 */
const CLEAN_DRIVER = (name) => `import { assertIsolationVerified } from './isolation_verification_gate.js'

export default class ${name} {
  async connect(scope: unknown, opts: unknown = {}): Promise<unknown> {
    await assertIsolationVerified()
    return { scope, opts }
  }
}
`

/** The refusal path rule 12 reads: the gate closed, and closed BEFORE the socket. */
const CLEAN_REFUSAL = `import { refuseIsolationVerification } from '../../isolation/unpublished/isolation_verification_gate.js'

export async function stopServingAfterBootRefusal(app: unknown, error: unknown): Promise<void> {
  terminator.report(String(error))
  refuseIsolationVerification(error)
  await terminator.terminate(app)
  terminator.exit(1)
}
`

function fixture(scratch, name, modules) {
  const dir = join(scratch, name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), MANIFEST, 'utf8')
  const base = {
    'src/boot/isolation_wiring.ts': CLEAN_BOOT,
    'src/boot/unpublished/boot_refusal.ts': CLEAN_REFUSAL,
    'src/isolation/unpublished/driver_catalog.ts': RECORD_CLEAN,
    'src/isolation/unpublished/pooled_pg_driver.ts': CLEAN_DRIVER('PooledPgDriver'),
    'src/isolation/unpublished/rowscope_pg_driver.ts': CLEAN_DRIVER('RowScopePgDriver'),
    'src/isolation/unpublished/sqlite_memory_driver.ts': CLEAN_DRIVER('SqliteMemoryDriver'),
  }
  for (const [rel, source] of Object.entries({ ...base, ...modules })) {
    // A `null` source means this fixture does NOT have that module, which is how a case plants an
    // absence over something the base provides. Writing the word "null" into the file instead would
    // have made the absence cases pass for the wrong reason: a module with no `connect` in it reads
    // the same to rule 10 as a module that is not there, and only one of those is the plant.
    if (source === null) continue
    const target = join(dir, rel)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, source, 'utf8')
  }
  return dir
}

function spawnSelf(args) {
  try {
    return { code: 0, out: execFileSync(process.execPath, [SELF, ...args], { encoding: 'utf8', stdio: 'pipe' }) }
  } catch (error) {
    return { code: error.status ?? 1, out: `${error.stdout ?? ''}${error.stderr ?? ''}` }
  }
}

function selfTest() {
  let cases = 0
  const failures = []
  const say = (what, ok, detail = '') => {
    cases++
    if (!ok) failures.push(`${what}${detail ? ` :: ${detail}` : ''}`)
  }

  // ---- The readers. ----------------------------------------------------------------------------
  const clean = chokeCallsOf(CLEAN_BOOT, 'src/boot/isolation_wiring.ts')
  say('reader: the clean call is found once', clean.length === 1)
  say('reader: it is unconditional', clean[0]?.nesting === null, JSON.stringify(clean[0]))
  say('reader: its host is ready', clean[0]?.host === 'ready', JSON.stringify(clean[0]))
  say('reader: nothing can skip it', clean[0]?.skippable === null, JSON.stringify(clean[0]))
  say('reader: its argument is an identifier', clean[0]?.arg.kind === 'identifier')
  say('reader: and the identifier is named', clean[0]?.arg.detail === 'protectedRelations')
  say(
    'reader: the derivation binding is found',
    JSON.stringify(derivedBindingsOf(CLEAN_BOOT)) === JSON.stringify(['protectedRelations'])
  )
  say(
    'reader: an if is reported as the nesting',
    chokeCallsOf(wiringWith(`    if (x) await assertIsolationPreconditions(r)`))[0]?.nesting === 'an if'
  )
  say(
    'reader: a && is reported as the nesting',
    chokeCallsOf(wiringWith(`    x && (await assertIsolationPreconditions(r))`))[0]?.nesting === 'a &&'
  )
  say(
    'reader: a loop is reported as the nesting',
    chokeCallsOf(wiringWith(`    for (const p of ps) await assertIsolationPreconditions(r)`))[0]?.nesting === 'a loop'
  )
  say(
    'reader: a try is reported as the nesting, because a swallowed refusal is no refusal',
    chokeCallsOf(wiringWith(`    try { await assertIsolationPreconditions(r) } catch {}`))[0]?.nesting === 'a try'
  )
  say(
    'reader: a labelled statement is nesting, because a break can leave it',
    chokeCallsOf(wiringWith(`    sol: { if (x) break sol\n    await assertIsolationPreconditions(r) }`))[0]
      ?.nesting === 'a labelled statement'
  )
  say(
    'reader: a ternary argument is not an identifier',
    chokeCallsOf(wiringWith(`    await assertIsolationPreconditions(c ? r : [])`))[0]?.arg.kind === 'conditional'
  )
  say(
    'reader: a filtered argument is read as a call',
    chokeCallsOf(wiringWith(`    await assertIsolationPreconditions(r.filter(() => f))`))[0]?.arg.kind === 'call'
  )
  say(
    'reader: a member access argument is read as a member',
    chokeCallsOf(wiringWith(`    await assertIsolationPreconditions(state.relations)`))[0]?.arg.kind === 'member'
  )
  say(
    'reader: a spread argument is read as a spread',
    chokeCallsOf(wiringWith(`    await assertIsolationPreconditions(...rs)`))[0]?.arg.kind === 'spread'
  )
  say(
    'reader: a second argument is read as arity',
    chokeCallsOf(wiringWith(`    await assertIsolationPreconditions(r, db)`))[0]?.arg.kind === 'arity'
  )
  say(
    'reader: a call inside an inner function reports that function as the host',
    chokeCallsOf(wiringWith(`    const later = async () => { await assertIsolationPreconditions(r) }\n    await later()`))[0]?.host === 'later'
  )
  say(
    'reader: a derivation bound through await is still a binding',
    derivedBindingsOf(`const r = await deriveScopedRelations(a, b, c)`).includes('r')
  )
  say(
    'reader: a binding to something else is not a derivation binding',
    derivedBindingsOf(`const r = somethingElse(a)`).length === 0
  )
  say(
    'reader: the barrel set is derived from the exports map',
    JSON.stringify(barrelsOf(JSON.parse(MANIFEST))) ===
      JSON.stringify(['src/isolation/index.ts', 'src/providers/sol_provider.ts'])
  )
  say('reader: a package with no exports map yields no barrels', barrelsOf({}).length === 0)

  const scratch = mkdtempSync(join(tmpdir(), 'iso06-choke-'))
  try {
    // ---- The five fixtures ISO-06's guard field names, by name. ------------------------------
    const cleanPkg = readPackage(fixture(scratch, 'clean', { 'src/other.ts': 'export const x = 1\n' }))
    say('fixture 5 (a clean tree): no violation', judge(cleanPkg).violations.length === 0, JSON.stringify(judge(cleanPkg).violations))
    say('fixture 5: and the barrels were derived, not guessed', judge(cleanPkg).counts.barrels === 2)

    const conditional = readPackage(
      fixture(scratch, 'conditional', {
        'src/boot/isolation_wiring.ts': wiringWith(`${CLEAN_PRELUDE}
    if (config.isolation.driver === 'rowscope-pg') await assertIsolationPreconditions(protectedRelations)`),
      })
    )
    const conditionalOut = judge(conditional).violations
    say('fixture 1 (the conditional call): rule 2 goes red', conditionalOut.some((v) => v.startsWith('rule 2')), JSON.stringify(conditionalOut))
    say('fixture 1: and the refusal names the position', conditionalOut.some((v) => v.includes('inside an if')))

    const filtered = readPackage(
      fixture(scratch, 'filtered', {
        'src/boot/isolation_wiring.ts': wiringWith(`${CLEAN_PRELUDE}
    await assertIsolationPreconditions(protectedRelations.filter(() => config.isolation.rowScopeRls))`),
      })
    )
    const filteredOut = judge(filtered).violations
    say('fixture 2 (the filtered argument): rule 3 goes red', filteredOut.some((v) => v.startsWith('rule 3')), JSON.stringify(filteredOut))
    say('fixture 2: and the refusal names the argument', filteredOut.some((v) => v.includes('a call of')))

    const ternary = readPackage(
      fixture(scratch, 'ternary', {
        'src/boot/isolation_wiring.ts': wiringWith(`${CLEAN_PRELUDE}
    await assertIsolationPreconditions(config.isolation.driver === 'rowscope-pg' ? protectedRelations : [])`),
      })
    )
    say('fixture 2b (the ternary argument, the other bypass the block names): rule 3 goes red', judge(ternary).violations.some((v) => v.startsWith('rule 3')))

    const second = readPackage(
      fixture(scratch, 'second-caller', {
        'src/health/doctor.ts': `import { assertIsolationPreconditions } from '../isolation/y.js'\nexport async function report(r: unknown[]): Promise<void> { await assertIsolationPreconditions(r) }\n`,
      })
    )
    const secondOut = judge(second).violations
    say('fixture 3 (the second caller): rule 1 goes red', secondOut.some((v) => v.startsWith('rule 1')), JSON.stringify(secondOut))
    say('fixture 3: and it names both modules', secondOut.some((v) => v.includes('isolation_wiring.ts') && v.includes('doctor.ts')))

    const absent = readPackage(
      fixture(scratch, 'absent', {
        'src/boot/isolation_wiring.ts': `import { assertIsolationPreconditions } from '../isolation/y.js'\nexport const unused = assertIsolationPreconditions\n`,
      })
    )
    const absentOut = judge(absent).violations
    say('fixture 4 (the absent call, import left in place): rule 4 goes red', absentOut.some((v) => v.startsWith('rule 4')), JSON.stringify(absentOut))
    say('fixture 4: and it says why the import is not the subject', absentOut.some((v) => v.includes('importer count does not move')))

    const wrongIdentifier = readPackage(
      fixture(scratch, 'wrong-identifier', {
        'src/boot/isolation_wiring.ts': wiringWith(`${CLEAN_PRELUDE}
    const chosen = protectedRelations
    await assertIsolationPreconditions(chosen)`),
      })
    )
    say('an identifier the module did not bind to the derivation is red, which is the filter written on two lines', judge(wrongIdentifier).violations.some((v) => v.startsWith('rule 3')))

    // ---- Rule 7: the derivation's own argument list, which is finding 5 of the round. ----------
    // Each of these four is a bypass a lens actually planted, or the family one of them belongs to,
    // and every one of them left this gate, its self-test, all 22 guards, the typecheck and the suite
    // exactly as they were before the rule existed. They are written as judge fixtures rather than
    // reader assertions because the thing that was wrong was the JUDGE: the reader already saw the
    // call, and `derivedBindingsOf` recorded its name and threw the arguments away.
    const derivationPlants = [
      {
        name: 'empty-models',
        arg: `      [],`,
        replacing: `      models(),`,
        says: 'an array literal',
        what: 'the registered set emptied, which is the plant a lens measured',
      },
      {
        name: 'fake-protection',
        arg: `      { tenant: { backstop: 'none' } } as never,`,
        replacing: `      drivers.active().protection,`,
        says: 'an `as` expression',
        what: 'a protection record that walls no plane, which is the other plant a lens measured',
      },
      {
        name: 'filtered-models',
        arg: `      models().filter(() => true),`,
        replacing: `      models(),`,
        says: 'with 1 argument(s)',
        what: 'the registry narrowed by a filter, which is the family of the first',
      },
      {
        name: 'local-protection',
        arg: `      local.protection,`,
        replacing: `      drivers.active().protection,`,
        says: 'read `protection` off a call',
        what: 'protection read off something bound here rather than the driver answering',
      },
    ]
    for (const plant of derivationPlants) {
      const pkg = readPackage(
        fixture(scratch, plant.name, {
          'src/boot/isolation_wiring.ts': wiringWith(
            `${CLEAN_PRELUDE.replace(plant.replacing, plant.arg)}
    await assertIsolationPreconditions(protectedRelations)`
          ),
        })
      )
      const out = judge(pkg).violations
      say(`rule 7: ${plant.what} is red`, out.some((v) => v.startsWith('rule 7')), JSON.stringify(out))
      say(`rule 7: and the refusal names what was written`, out.some((v) => v.includes(plant.says)), JSON.stringify(out))
    }

    const wrongArity = readPackage(
      fixture(scratch, 'derivation-arity', {
        'src/boot/isolation_wiring.ts': wiringWith(`    const protectedRelations = deriveScopedRelations(models())
    registerRelationScopeHooksFromRegistry()
    await assertIsolationPreconditions(protectedRelations)`),
      })
    )
    say(
      'rule 7: a derivation called with the wrong arity is red, because an argument it cannot place is one it cannot judge',
      judge(wrongArity).violations.some((v) => v.startsWith('rule 7') && v.includes('and it takes 3'))
    )

    // ---- Rule 8: ISO-12's registration, which is finding 6 of the round. -----------------------
    const hookPlants = [
      {
        name: 'hooks-absent',
        bootBody: CLEAN_INSTALLS.replace(
          `    registerRelationScopeHooksFromRegistry()`,
          `    void registerRelationScopeHooksFromRegistry`
        ),
        says: '0 time(s)',
        what: 'the registration reduced to a reference that invokes nothing, which is the measured plant',
      },
      {
        name: 'hooks-conditional',
        bootBody: CLEAN_INSTALLS.replace(
          `    registerRelationScopeHooksFromRegistry()`,
          `    if (x) registerRelationScopeHooksFromRegistry()`
        ),
        says: 'inside an if',
        what: 'the registration put behind a condition',
      },
      {
        name: 'hooks-argued',
        bootBody: CLEAN_INSTALLS.replace(
          `    registerRelationScopeHooksFromRegistry()`,
          `    registerRelationScopeHooksFromRegistry(models())`
        ),
        says: 'with 1 argument(s)',
        what: 'the registration given an argument list, which is somewhere to narrow the subject',
      },
      {
        name: 'hooks-twice',
        bootBody: `${CLEAN_INSTALLS}
    registerRelationScopeHooksFromRegistry()`,
        says: '2 time(s)',
        what: 'the registration written twice, which is the other direction of exactly one',
      },
    ]
    for (const plant of hookPlants) {
      const pkg = readPackage(
        fixture(scratch, plant.name, {
          'src/boot/isolation_wiring.ts': plant.bootBody
            ? wiringWith(CLEAN_READY, plant.bootBody)
            : wiringWith(plant.body),
        })
      )
      const out = judge(pkg).violations
      say(`rule 8: ${plant.what} is red`, out.some((v) => v.startsWith('rule 8')), JSON.stringify(out))
      say(`rule 8: and the refusal names it`, out.some((v) => v.includes(plant.says)), JSON.stringify(out))
    }

    // ---- Rule 9: the per-statement install, which is finding 8 of the round of 2026-11-05. -----
    // The first of these is the plant a lens actually ran: it deleted the import and the call from
    // the provider's boot and the suite stayed at its exact floor, `npm run check` stayed at 24
    // guards, `--guard-self-tests` stayed green, and so did the typecheck, the build, lint, knip and
    // `gate -- sol`. The other three are the family that plant belongs to.
    const gatePlants = [
      {
        name: 'gate-absent',
        bootBody: CLEAN_INSTALLS.replace(
          `    installStatementGate(drivers)`,
          `    void installStatementGate`
        ),
        says: '0 time(s)',
        what: 'the install replaced by a reference that invokes nothing, which is the plant a lens ran',
      },
      {
        name: 'gate-conditional',
        bootBody: CLEAN_INSTALLS.replace(
          `    installStatementGate(drivers)`,
          `    if (ctx) installStatementGate(drivers)`
        ),
        says: 'inside an if',
        what: 'the install put behind a condition, which leaves a host with no check on any route',
      },
      {
        name: 'gate-unargued',
        bootBody: CLEAN_INSTALLS.replace(
          `    installStatementGate(drivers)`,
          `    installStatementGate()`
        ),
        says: 'with 0 argument(s)',
        what: 'the install given no driver registry, so it cannot ask which connection a tenant is on',
      },
      {
        name: 'gate-twice',
        bootBody: `${CLEAN_INSTALLS}
    installStatementGate(drivers)`,
        says: '2 time(s)',
        what: 'the install written twice, which is the other direction of exactly one',
      },
      // THE PLANT THAT DEFEATED THIS GATE, reproduced verbatim as finding 13 of the round of
      // 2026-11-06 wrote it. One early return above the prelude leaves every call singular,
      // unconditional and top-level, and before `skippable` existed this exited 0 with SCP-04's
      // statement-time compare and SCP-05's authority check installed on nothing.
      {
        name: 'gate-skipped-by-return',
        bootBody: `    if (config.isolation?.driver === 'sqlite-memory') return
${CLEAN_INSTALLS}`,
        says: 'a return at line',
        what: 'an early return above the install, so the patch is never reached on a chosen driver',
      },
      {
        name: 'gate-skipped-by-throw',
        bootBody: `    if (!config.isolation) throw new Error('no isolation block')
${CLEAN_INSTALLS}`,
        says: 'a throw at line',
        what: 'a preceding throw, which leaves the function by the other door',
      },
    ]
    for (const plant of gatePlants) {
      const pkg = readPackage(
        fixture(scratch, plant.name, {
          'src/boot/isolation_wiring.ts': plant.bootBody
            ? wiringWith(CLEAN_READY, plant.bootBody)
            : wiringWith(plant.body),
        })
      )
      const out = judge(pkg).violations
      say(`rule 9: ${plant.what} is red`, out.some((v) => v.startsWith('rule 9')), JSON.stringify(out))
      say(`rule 9: and the refusal names it`, out.some((v) => v.includes(plant.says)), JSON.stringify(out))
    }

    // ROOT 10 OF THE ROUND OF 2026-11-07: THE PLANT A LENS RAN, reproduced. Rules 8 and 9 read no
    // host, so moving both installs into `ready` gave gate exit 0, a green self-test and the suite
    // at its exact declared floor, with SCP-04's and SCP-05's per-statement controls not installed
    // until after the HTTP server is listening.
    const installsInReady = readPackage(
      fixture(scratch, 'installs-in-ready', {
        'src/boot/isolation_wiring.ts': wiringWith(
          `${CLEAN_PRELUDE}
${CLEAN_INSTALLS}
    await assertIsolationPreconditions(protectedRelations)`,
          `    // nothing installed here any more`
        ),
      })
    )
    const movedOut = judge(installsInReady).violations
    say(
      'rules 8 and 9: the two installs moved into ready, after the listen, are red',
      movedOut.some((v) => v.startsWith('rule 8') && v.includes('not inside boot')) &&
        movedOut.some((v) => v.startsWith('rule 9') && v.includes('not inside boot')),
      JSON.stringify(movedOut)
    )
    // AND THE HELPER-EXTRACTION ROUTE the same lens found: `skippable` reads the innermost function,
    // so an early return above an extracted call was invisible. The extracted function's name is not
    // `boot`, so the host check refuses it before `skippable` is ever consulted.
    const extracted = readPackage(
      fixture(scratch, 'installs-extracted', {
        'src/boot/isolation_wiring.ts': `import { deriveScopedRelations } from '../isolation/x.js'
import { assertIsolationPreconditions } from '../isolation/y.js'
import { registerRelationScopeHooksFromRegistry } from '../isolation/z.js'
import { installStatementGate } from '../isolation/w.js'

function installPerStatementControls(drivers: unknown): void {
  registerRelationScopeHooksFromRegistry()
  installStatementGate(drivers)
}

export const isolationWiring = {
  async boot(ctx: unknown): Promise<void> {
    if (driver === 'sqlite-memory') return
    installPerStatementControls(drivers)
  },
  async ready(ctx: unknown): Promise<void> {
${CLEAN_READY}
  },
}
`,
      })
    )
    const extractedOut = judge(extracted).violations
    say(
      'rules 8 and 9: the installs extracted behind a helper, hiding an early return, are red',
      extractedOut.some((v) => v.startsWith('rule 8')) &&
        extractedOut.some((v) => v.startsWith('rule 9')),
      JSON.stringify(extractedOut)
    )

    // ---- Rules 10 to 12: the verification gate that closes the residual `ready` window. ---------
    //
    // Each plant below is one of the four ways the mechanism can be lost, and every one of them
    // leaves the suite at its declared floor and the other nine rules of this gate green. They are
    // the reason the window's closure is a rule and not only a code comment.
    const gateWaitPlants = [
      {
        name: 'wait-deleted',
        modules: {
          'src/isolation/unpublished/pooled_pg_driver.ts': `export default class PooledPgDriver {
  async connect(scope: unknown): Promise<unknown> {
    return scope
  }
}
`,
        },
        rule: 'rule 10',
        says: 'calls assertIsolationVerified 0 time(s)',
        what: 'the wait deleted from a driver, which puts the whole window back for that driver',
      },
      {
        name: 'wait-conditional',
        modules: {
          'src/isolation/unpublished/pooled_pg_driver.ts': `import { assertIsolationVerified } from './isolation_verification_gate.js'

export default class PooledPgDriver {
  async connect(scope: unknown, opts: { verify?: boolean } = {}): Promise<unknown> {
    if (opts.verify !== false) await assertIsolationVerified()
    return scope
  }
}
`,
        },
        rule: 'rule 10',
        says: 'inside an if',
        what: 'the wait behind an option, which is the explicit-client route reopened under a new name',
      },
      {
        // THE PLACEMENT THAT LOOKS RIGHT. `retryDerivedConnectionCeiling()` sits exactly here, below
        // the cached-connection return, and copying that position is the mistake a reader is most
        // likely to make: the ceiling's retry is for the next caller, so below the return is correct
        // for it and wrong for a wait that is about this caller's own read.
        name: 'wait-below-the-cached-return',
        modules: {
          'src/isolation/unpublished/pooled_pg_driver.ts': `import { assertIsolationVerified } from './isolation_verification_gate.js'

export default class PooledPgDriver {
  async connect(scope: unknown): Promise<unknown> {
    if (this.manager.has(scope)) return this.manager.get(scope)
    await assertIsolationVerified()
    return scope
  }
}
`,
        },
        rule: 'rule 10',
        says: 'a return at line',
        what: 'the wait below the cached-connection return, so it gates only the first request of a cold process',
      },
      {
        name: 'drivers-renamed-away',
        modules: {
          'src/isolation/unpublished/pooled_pg_driver.ts': null,
          'src/isolation/unpublished/rowscope_pg_driver.ts': null,
          'src/isolation/unpublished/sqlite_memory_driver.ts': null,
        },
        rule: 'rule 10',
        says: 'the floor is 3',
        what: 'the whole subject gone, which is the vacuity CONNECT_FLOOR exists for',
      },
      {
        name: 'arming-deleted',
        wiring: wiringWith(CLEAN_READY, CLEAN_INSTALLS, `    // nothing armed here any more`),
        rule: 'rule 11',
        says: `calls ${GATE_ARM} 0 time(s)`,
        what: 'the arming deleted, which leaves an unarmed gate that is open by design',
      },
      {
        name: 'arming-in-ready',
        wiring: wiringWith(
          `    armIsolationVerification()
${CLEAN_READY}`,
          CLEAN_INSTALLS,
          `    // moved below`
        ),
        rule: 'rule 11',
        says: 'not inside start',
        what: 'the arming moved into ready, so it arms after the window it exists to close',
      },
      {
        name: 'opening-deleted',
        wiring: wiringWith(`${CLEAN_PRELUDE}
    await assertIsolationPreconditions(protectedRelations)`),
        rule: 'rule 11',
        says: `calls ${GATE_OPEN} 0 time(s)`,
        what: 'the opening deleted, so every tenant connection waits until the process shuts down',
      },
      {
        name: 'opening-conditional',
        wiring: wiringWith(`${CLEAN_PRELUDE}
    await assertIsolationPreconditions(protectedRelations)
    if (process.env.NODE_ENV !== 'test') recordIsolationVerified()`),
        rule: 'rule 11',
        says: 'inside an if',
        what: 'the opening behind a condition, which hangs the hosts on the other arm',
      },
      {
        name: 'refusal-deleted',
        modules: {
          'src/boot/unpublished/boot_refusal.ts': `export async function stopServingAfterBootRefusal(app: unknown, error: unknown): Promise<void> {
  terminator.report(String(error))
  await terminator.terminate(app)
  terminator.exit(1)
}
`,
        },
        rule: 'rule 12',
        says: `calls ${GATE_CLOSE} 0 time(s)`,
        what: 'the refusal deleted, so a refused boot leaves every waiting request holding a promise nothing settles',
      },
      {
        // THE ORDER, AND IT IS THE ONE PROPERTY HERE A READER WOULD NOT THINK TO CHECK. Closing the
        // gate after `terminate()` reads as tidier and hangs the teardown: `server.close()` waits
        // for what is in flight, and a request blocked on an unsettled gate is in flight for ever.
        name: 'refusal-after-the-socket',
        modules: {
          'src/boot/unpublished/boot_refusal.ts': `import { refuseIsolationVerification } from '../../isolation/unpublished/isolation_verification_gate.js'

export async function stopServingAfterBootRefusal(app: unknown, error: unknown): Promise<void> {
  terminator.report(String(error))
  await terminator.terminate(app)
  refuseIsolationVerification(error)
  terminator.exit(1)
}
`,
        },
        rule: 'rule 12',
        says: 'and the order is the mechanism',
        what: 'the refusal moved below the socket close, which hangs the teardown it is part of',
      },
    ]
    for (const plant of gateWaitPlants) {
      const modules = { ...(plant.modules ?? {}) }
      if (plant.wiring !== undefined) modules['src/boot/isolation_wiring.ts'] = plant.wiring
      const pkg = readPackage(fixture(scratch, plant.name, modules))
      const out = judge(pkg).violations
      say(
        `${plant.rule}: ${plant.what} is red`,
        out.some((v) => v.startsWith(plant.rule)),
        JSON.stringify(out)
      )
      say(
        `${plant.rule}: and the refusal names it`,
        out.some((v) => v.includes(plant.says)),
        JSON.stringify(out)
      )
    }

    const wrongHost = readPackage(
      fixture(scratch, 'wrong-host', {
        'src/boot/isolation_wiring.ts': `import { deriveScopedRelations } from '../isolation/x.js'
import { assertIsolationPreconditions } from '../isolation/y.js'

export const isolationWiring = {
  async start(ctx: unknown): Promise<void> {
${CLEAN_PRELUDE}
    await assertIsolationPreconditions(protectedRelations)
  },
}
`,
      })
    )
    say('a call moved out of boot into start is red, because start installs the request macro', judge(wrongHost).violations.some((v) => v.startsWith('rule 2')))

    const seamCaller = readPackage(
      fixture(scratch, 'seam-caller', {
        'src/isolation/unpublished/isolation_precondition_seam.ts': `export function ${SEAM_SETTER}(d: unknown): void { void d }
`,
        'src/health/doctor.ts': `import { ${SEAM_SETTER} } from '../isolation/unpublished/isolation_precondition_seam.js'
export function f(): void { ${SEAM_SETTER}({}) }
`,
      })
    )
    const seamOut = judge(seamCaller).violations
    say('rule 5: a production module calling the seam setter is red', seamOut.some((v) => v.startsWith('rule 5')), JSON.stringify(seamOut))
    say('rule 5: and the seam home itself is not', !seamOut.some((v) => v.includes('isolation_precondition_seam.ts:')))
    say('rule 5: it is judged even when the call is missing too', judge(readPackage(fixture(scratch, 'seam-and-absent', {
      'src/boot/isolation_wiring.ts': `export const nothing = 1
`,
      'src/health/doctor.ts': `import { ${SEAM_SETTER} } from '../x.js'
export function f(): void { ${SEAM_SETTER}({}) }
`,
    }))).violations.filter((v) => v.startsWith('rule 4') || v.startsWith('rule 5')).length === 2)

    say(
      'reader: an entry that reads a driver is reported as reads, with the driver named',
      recordEntriesOf(RECORD_CLEAN, RECORD, DECLARED_MEMBER)?.[0]?.reads === 'SchemaPgDriver'
    )
    say(
      'reader: an entry given a bare identifier is not a read',
      recordEntriesOf(
        RECORD_CLEAN.replace('SchemaPgDriver.catalog', 'PG_CATALOG'),
        RECORD,
        DECLARED_MEMBER
      )?.[0]?.kind === 'identifier'
    )
    say(
      'reader: an entry given an object literal is not a read either',
      recordEntriesOf(
        RECORD_CLEAN.replace('SchemaPgDriver.catalog', "{ catalog: 'engine' }"),
        RECORD,
        DECLARED_MEMBER
      )?.[0]?.kind === 'literal'
    )
    say(
      'reader: a spread is reported rather than walked, since a spread of another record is the same second statement',
      recordEntriesOf(
        RECORD_CLEAN.replace("  'schema-pg': SchemaPgDriver.catalog,", '  ...OTHER,'),
        RECORD,
        DECLARED_MEMBER
      )?.[0]?.kind === 'spread'
    )
    say(
      'reader: a module with no such record answers null rather than an empty list',
      recordEntriesOf('export const nothing = 1', RECORD, DECLARED_MEMBER) === null
    )

    const handWritten = readPackage(
      fixture(scratch, 'hand-written-record', {
        'src/isolation/unpublished/driver_catalog.ts': RECORD_CLEAN.replace(
          'SchemaPgDriver.catalog',
          'PG_CATALOG'
        ),
      })
    )
    const handOut = judge(handWritten).violations
    say(
      'rule 6: THE MUTANT THAT SURVIVED EVERY ORACLE, the record written out by hand, is red here',
      handOut.some((v) => v.startsWith('rule 6')),
      JSON.stringify(handOut)
    )
    say('rule 6: and it says why no other control can see it', handOut.some((v) => v.includes('M10')))
    say(
      'rule 6: an empty record is red rather than vacuously clean',
      judge(
        readPackage(
          fixture(scratch, 'empty-record', {
            'src/isolation/unpublished/driver_catalog.ts': 'export const DRIVER_CATALOG = {}\n',
          })
        )
      ).violations.some((v) => v.startsWith('rule 6'))
    )
    say(
      'rule 6: a missing record home is red rather than skipped',
      judge({ modules: new Map([['src/a.ts', 'export const x = 1\n']]), barrels: [] }).violations.some(
        (v) => v.startsWith('rule 6')
      )
    )

    // ---- The exit codes, which live in the run block. -----------------------------------------
    const cleanRun = spawnSelf(['--package', cleanPkg.dir])
    say('spawn: a clean package exits 0', cleanRun.code === 0, `${cleanRun.code} ${cleanRun.out}`)
    say('spawn: and says what it judged', cleanRun.out.includes('entry barrel(s) derived from the exports map'), cleanRun.out)

    const dirtyRun = spawnSelf(['--package', conditional.dir])
    say('spawn: a violation exits 1', dirtyRun.code === 1, `${dirtyRun.code} ${dirtyRun.out}`)
    say('spawn: and prints the invariant id', dirtyRun.out.includes('ISO-06 rule 2'), dirtyRun.out)

    const missing = spawnSelf(['--package', join(scratch, 'does-not-exist')])
    say('spawn: a --package that does not exist refuses with exit 2', missing.code === 2, `${missing.code} ${missing.out}`)
    say('spawn: and says the run would otherwise say nothing about ISO-06', missing.out.includes('say nothing about ISO-06'), missing.out)

    const noManifest = join(scratch, 'no-manifest')
    mkdirSync(join(noManifest, 'src'), { recursive: true })
    writeFileSync(join(noManifest, 'src', 'a.ts'), 'export const x = 1\n', 'utf8')
    const noManifestRun = spawnSelf(['--package', noManifest])
    say('spawn: a package with no package.json refuses with exit 2 rather than guessing the barrels', noManifestRun.code === 2, `${noManifestRun.code} ${noManifestRun.out}`)

    const emptyDir = join(scratch, 'empty')
    mkdirSync(emptyDir, { recursive: true })
    const emptyRun = spawnSelf(['--package', emptyDir])
    say('spawn: a directory with no src/ is not judged, and a run that judged nothing exits 1', emptyRun.code === 1, `${emptyRun.code} ${emptyRun.out}`)
    say('spawn: and that refusal says it reports nothing about ISO-06', emptyRun.out.includes('reports nothing about ISO-06'), emptyRun.out)

    const badArg = spawnSelf(['--nonsense'])
    say('spawn: an argument it does not take refuses with exit 2', badArg.code === 2, `${badArg.code} ${badArg.out}`)

    // ---- The LAST case is the real package. ---------------------------------------------------
    const real = readPackage(join(ROOT, 'packages', 'sol'))
    if (real.skip || real.error) {
      say('real: packages/sol is readable', false, real.skip ?? real.error)
    } else {
      const realOut = judge(real)
      say('real: packages/sol holds all four rules', realOut.violations.length === 0, JSON.stringify(realOut.violations))
      say('real: and it found exactly one call', realOut.counts.calls === 1, String(realOut.counts.calls))
      say('real: and derived its entry barrels from the exports map', realOut.counts.barrels > 0, String(realOut.counts.barrels))
      say('real: and no production module sets the seam', realOut.counts.seamCalls === 0, String(realOut.counts.seamCalls))
      say(
        "real: and all four catalogue entries read a driver's own declaration",
        realOut.counts.recordEntries === 4,
        String(realOut.counts.recordEntries)
      )
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }

  console.log(`check-rls-probe-choke --self-test: ${cases} case(s), ${failures.length} failure(s)`)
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
