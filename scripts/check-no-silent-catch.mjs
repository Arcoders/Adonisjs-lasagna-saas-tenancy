#!/usr/bin/env node
/**
 * A `catch` on the plugin-platform seams either answers for the error or declares why it does not.
 *
 * WHAT THE AWAITED ROW SAID AND WHAT IT LEFT OUT. The register carried this guard with `wave: 5` and
 * the reason "bans a silently swallowed catch on the plugin-platform seam files, which arrive in wave
 * 5". No document in this bundle names it, so what it holds was decided by measuring the tree. What
 * the row leaves out is the harder half: a swallowed catch is sometimes the CORRECT posture on these
 * seams and three of them are load bearing. `plugin_env.ts` drops a malformed `TRUSTED_SATELLITES`
 * entry rather than failing the process, because the fail-closed default means a dropped entry can
 * only REMOVE reach; `tenant_scheduler_service.ts` catches a per-tenant dispatch failure INSIDE the
 * `each` callback, because a throw there aborts the cursor and would starve every later tenant; and
 * the request macro clears its memo slot on a rejection so the next read tries again. A rule that
 * banned the shape would have been reverted in a week, which is the law `check-crossrefs.mjs`'s
 * docblock already wrote about rules that fire on legitimate sites.
 *
 * SO THE RULE IS NOT "NO EMPTY CATCH". It is that every catch on these seams is in one of two states:
 * it ANSWERS, by rethrowing or by making the failure observable, or it is a row in {@link ADMITTED}
 * with the reason it does not. That is the same shape `isthmus/no_silent_guard_allowlist.ts` already
 * has one directory over, for guards that emit no event, and it is the shape that makes a posture
 * reviewable instead of forbidden.
 *
 * THE SUBJECT IS DERIVED FROM THE DISPATCHER AND NOT LISTED, which is the half worth the import.
 * `definePlugin`'s `#registerEntry` switches over `entry.kind` with `default: assertNever`, so the
 * compiler already holds the seam set exhaustive, and `check-plugin-capability-mint.mjs` already
 * parses that switch for its own rule 1. Its readers are imported here rather than copied: a second
 * parse of the same dispatcher is a second declaration of the builder surface, and the day the two
 * disagreed one of the gates would be measuring itself. So the subject is `src/plugin/` plus every
 * module the dispatcher routes a seam to plus the invoker, and a NEW seam's module joins the subject
 * with no edit here.
 *
 * RULE 1: THE SUBJECT IS NON-EMPTY AND THE DISPATCHER STILL PARSES. A scan whose subject silently
 * becomes zero is `check-isthmus-pillar.mjs`'s failure mode and this repository has paid for it.
 *
 * RULE 2: EVERY CATCH ANSWERS OR IS ADMITTED, in both directions. An admitted row for a catch that
 * now answers is red too, because a declaration left behind is a licence nobody is using.
 *
 * RULE 3: AN ADMITTED ROW CARRIES A REASON WORTH READING. A row with a four-word reason is the
 * exemption shape this bundle punishes, so the length is held and so is the count.
 *
 * WHAT COUNTS AS AN ANSWER is the closed vocabulary in {@link ANSWERS}, matched against the CALLEE of
 * a call inside the catch block or against the presence of a `throw`. It is deliberately coarse, and
 * the coarseness runs in the safe direction: a catch that calls something this list does not know is
 * reported and gets a row or a repair, never a silent pass. What it CANNOT judge is whether a logged
 * message says anything useful, which is a review question and is not pretended to be a rule here.
 *
 * IT READS THE PARSE TREE, which in this wave is not a stylistic preference. Four times a text matcher
 * read this repository's own explanations as its subject: a member reader that stopped at one
 * interface, an arm reader that found `default` in `const { default: Registry }`, a case-body reader
 * that found the word `name` in a comment saying the name is threaded, and a plant's inverse anchor
 * that matched a docblock naming the old spelling. Every catch on these seams carries a long comment
 * explaining its posture, so a regex for `logger` would find the word in the explanation of a catch
 * that logs nothing.
 *
 * Run:  node scripts/check-no-silent-catch.mjs
 *       node scripts/check-no-silent-catch.mjs --self-test
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ts from 'typescript'
import { seamTable, resolveSpecifier } from './check-plugin-capability-mint.mjs'

const ROOT = resolve(import.meta.dirname, '..')
const SOL = join(ROOT, 'packages', 'sol')
const DISPATCHER = 'src/plugin/define_plugin.ts'
const PLUGIN_DIR = 'src/plugin'

/**
 * The seam modules outside `src/plugin/` that are part of the platform and that the dispatcher does
 * not name, each with the reason it belongs in the subject.
 *
 * Two, and both are the wave's own subjects rather than a widening: the invoker is the one function
 * every routed seam passes through, and the hook registry is F26's choke, which the dispatcher
 * reaches only through `#registerProvisionExtensions` and not through a `case` body.
 */
export const EXTRA_SUBJECT = {
  'src/sdk/execute_extension.ts':
    "sol's invoker, which every routed seam passes through and which owns the deadline, the signal " +
    'and PLT-01 capability for all of them. A swallowed error here is swallowed for every seam at once.',
  'src/sdk/hook_registry.ts':
    "F26's choke. All 25 `hooks.run(` call sites reach one function, so its catch arms decide the " +
    'posture of every lifecycle hook in the package, and the dispatcher reaches it through ' +
    '`#registerProvisionExtensions` rather than through a `case` body.',
}

/** What makes a failure answered: a `throw`, or a call to one of these. */
export const ANSWERS = [
  'throw',
  'emitIsthmusEvent',
  'logger',
  'lazyLogger',
  'console',
  'warn',
  'error',
  'info',
  'debug',
  'trace',
  'reject',
  'assertNever',
  // A named reporter is an answer, and each of these is listed rather than matched by a stem. A
  // regex for `report|log|emit` would be shorter and it would be a guess: `reportSubscriberFailure`
  // is an answer because it emits a metric and a log, which somebody checked, and the next function
  // whose name begins `report` has to be checked too rather than admitted by its spelling.
  'reportSubscriberFailure',
  'mapTenantConnectError',
]

/**
 * Properties that make a RETURNED value an answer rather than a default.
 *
 * The third shape of an answer, beside a throw and a report, and the one a vocabulary of callee names
 * cannot see: `capability_requirement.ts` catches a failed container load and returns
 * `{ kind: 'absent', because: 'the application service could not be loaded' }`. That is the exact
 * opposite of this corpus's R6 habit, an absence that CARRIES its reason instead of sharing a
 * representation with an answer, so a rule that called it silent would be punishing the construct the
 * bundle exists to encourage. `kind` alone is not enough, because every discriminated union in this
 * package has one; what makes it an answer is that the reason travels with it.
 */
export const ANSWERING_MEMBERS = ['because', 'reason']

/**
 * The catches that do NOT answer and are admitted, keyed `<file>:<line>` with the reason.
 *
 * The key carries a line number, which is the one thing in this guard that drifts under a refactor,
 * and that is taken deliberately rather than worked around: a key on the catch's own text would be a
 * key on a comment somebody will reword, and `check-ai-location-anchors.mjs` paid for the inverse
 * lesson on 183 rows. A moved row is reported as both an unadmitted catch and a stale entry, which is
 * two messages naming one edit, and the repair is to move the row.
 */
export const ADMITTED = {
  // FOUR OF THESE SEVEN ARE NOT PLUGIN CODE, and that is a fact about the derivation rather than a
  // hole in it. The subject is the MODULE the dispatcher's `requestMacro` arm imports, not the
  // function, so `request_macros.ts` joins it whole and brings its tenant-resolution helpers with it.
  // Narrowing the subject to the exported seam would have meant parsing a call graph to decide what
  // "on the seam" means, and a rule whose subject is decided by a heuristic is one nobody can predict.
  'src/http/request_macros.ts:56':
    'a container resolve for the resolver registry before boot has finished. The docblock above it ' +
    'states the degradation: a cache miss here means the call came before the provider seeded the ' +
    'registry, and the resolution helpers then build one on demand from the current config, so there ' +
    'is one resolution authority and never a divergent legacy switch. An error here is "not booted ' +
    'yet", which is a state and not a failure.',
  'src/http/request_macros.ts:87':
    'the same resolve for the resolution cache, with the same reason: absent means uncached, and the ' +
    'caller is written to take `undefined` and go to the repository. Reporting it would fire on every ' +
    'pre-boot call on every host.',
  'src/http/request_macros.ts:127':
    'a config read that can run before the config is resolved, degrading to the UNCACHED path, which ' +
    'is the slower and more correct of the two. The alternative postures are both worse: throwing ' +
    'makes a tenant lookup fail because a cache is unconfigured, and logging fires once per lookup.',
  'src/http/request_macros.ts:166':
    'the same config read in the priming helper, which returns early instead of caching. Priming is ' +
    'an optimisation whose whole contract is that skipping it costs one extra query, so an error here ' +
    'has nothing to report: the next read does the work.',
  'src/plugin/unpublished/plugin_env.ts:34':
    'the deliberate drop of a malformed `TRUSTED_SATELLITES` entry, and the module argues it: an ' +
    'operator typo in the allowlist must not brick the deploy, and the fail-closed default means a ' +
    'dropped entry can only REMOVE reach and never grant it. It is also not silent in the sense that ' +
    'matters, because the minter already emitted `guard.plugin_extension_identifier` on the reject ' +
    'before throwing, which is one frame up and outside what this rule can see.',
  'src/plugin/unpublished/plugin_env.ts:67':
    'an unsafe plugin name is, by construction, not on a safe-only allowlist, so the catch returns ' +
    '`false` and the posture is the fail-closed one. There is nothing to report: the question asked ' +
    'was whether the name is trusted and the answer is no.',
  'src/plugin/capability_requirement.ts:169':
    'the announcement of a missing capability, and its own comment is the argument: "an announcement ' +
    'that cannot be made must not fail the work it describes". This is the one genuinely empty block ' +
    'in the subject. Reporting the failure of a report is the recursion that makes observability a ' +
    'liability, and the degradation is already the thing being announced.',
}

/** Every `.ts` under `packages/sol/src`, package-relative. */
function solSources() {
  const out = []
  const walk = (current, prefix) => {
    if (!existsSync(current)) return
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const next = join(current, entry.name)
      const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`
      if (entry.isDirectory()) walk(next, rel)
      else if (entry.name.endsWith('.ts')) out.push(rel)
    }
  }
  walk(join(SOL, 'src'), 'src')
  return out
}

function read(relative) {
  const abs = join(SOL, relative)
  return existsSync(abs) ? readFileSync(abs, 'utf8') : null
}

/**
 * The subject: `src/plugin/` plus every module the dispatcher routes a seam to plus {@link
 * EXTRA_SUBJECT}.
 *
 * `seamTable` and `resolveSpecifier` come from `check-plugin-capability-mint.mjs` rather than being
 * written again here. That gate guards its own runner with `import.meta.main`, so importing it runs
 * nothing, which is the question `check-evidence-corpus.mjs`'s own lesson says to ask before adding
 * an import edge in this bundle.
 */
export function subjectOf(dispatcherSource, files, extra = EXTRA_SUBJECT) {
  const table = seamTable(dispatcherSource)
  if (table === null) return null
  const seamModules = table
    .filter((row) => row.module !== null)
    .map((row) => resolveSpecifier(row.module))
  const want = new Set([...seamModules, ...Object.keys(extra)])
  const out = files.filter((file) => file.startsWith(`${PLUGIN_DIR}/`) || want.has(file))
  return { files: out, seams: table.length, seamModules: [...new Set(seamModules)] }
}

/**
 * Every catch clause of a source, as `{ line, answered, callees }`.
 *
 * `answered` is true when the block contains a `throw` anywhere inside it, or a call whose callee
 * names a member of {@link ANSWERS}. The callee is read off the node, so the word has to be in a
 * call position and not in the comment above it.
 */
export function catchesOf(source, answers = ANSWERS, members = ANSWERING_MEMBERS) {
  const file = ts.createSourceFile('x.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const out = []
  const walk = (node) => {
    if (ts.isCatchClause(node)) {
      let answered = false
      const callees = []
      const inner = (child) => {
        if (ts.isThrowStatement(child)) answered = true
        if (
          ts.isReturnStatement(child) &&
          child.expression !== undefined &&
          ts.isObjectLiteralExpression(child.expression) &&
          child.expression.properties.some(
            (p) => p.name !== undefined && members.includes(p.name.getText())
          )
        ) {
          answered = true
          callees.push('returns a reason')
        }
        if (ts.isCallExpression(child)) {
          const callee = child.expression
          const name = ts.isIdentifier(callee)
            ? callee.text
            : ts.isPropertyAccessExpression(callee)
              ? callee.name.getText()
              : null
          const root =
            ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)
              ? callee.expression.text
              : null
          if (name !== null) callees.push(name)
          if (root !== null) callees.push(root)
          if (name !== null && answers.includes(name)) answered = true
          if (root !== null && answers.includes(root)) answered = true
        }
        ts.forEachChild(child, inner)
      }
      ts.forEachChild(node.block, inner)
      out.push({
        line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
        answered,
        callees: [...new Set(callees)],
      })
    }
    ts.forEachChild(node, walk)
  }
  walk(file)
  return out
}

/* ------------------------------------------------------------------------------------- the rules */

/** Rule 1. */
export function checkSubject(subject) {
  if (subject === null) {
    return [
      `${DISPATCHER}: the seam switch could not be read, so the subject cannot be derived. A scan ` +
        'whose subject silently becomes zero reports success over everything',
    ]
  }
  const v = []
  if (subject.seams === 0) {
    v.push(`${DISPATCHER}: the dispatcher names no seam, so the derived subject is empty`)
  }
  if (subject.files.length === 0) {
    v.push('the derived subject is empty, which is a pass over nothing rather than a pass')
  }
  return v
}

/** Rule 2, in both directions. */
export function checkCatches(found, admitted = ADMITTED) {
  const v = []
  const used = new Set()
  for (const { file, line, answered, callees } of found) {
    const key = `${file}:${line}`
    const row = Object.hasOwn(admitted, key) ? admitted[key] : null
    if (answered) {
      if (row !== null) {
        used.add(key)
        v.push(
          `${key}: is admitted as a catch that does not answer, and it answers (${callees.join(', ') || 'throws'}). ` +
            'A declaration left behind is a licence nobody is using, and it leaves with the change ' +
            'that made it untrue'
        )
      }
      continue
    }
    if (row !== null) {
      used.add(key)
      continue
    }
    v.push(
      `${key}: catches and neither rethrows nor makes the failure observable` +
        `${callees.length > 0 ? ` (it calls ${callees.join(', ')})` : ' (its block is empty)'}. ` +
        'Either answer for the error, or add a row to ADMITTED with the reason this seam is better ' +
        'off swallowing it. A swallowed failure on a plugin seam is a plugin that half ran'
    )
  }
  for (const key of Object.keys(admitted)) {
    if (!used.has(key)) {
      v.push(
        `${key}: is admitted and no catch was found there. A row whose line has moved holds nothing, ` +
          'and the catch it was written for is now unadmitted somewhere else in the same file'
      )
    }
  }
  return v
}

/** Rule 3. */
export function checkReasons(admitted = ADMITTED) {
  const v = []
  for (const [key, reason] of Object.entries(admitted)) {
    if (typeof reason !== 'string' || reason.length < 60) {
      v.push(
        `${key}: is admitted with no reason worth reading. An exemption with an argument is usable; ` +
          'one with four words is the shape this bundle punishes'
      )
    }
  }
  return v
}

function main(argv) {
  if (argv.includes('--self-test')) return selfTest()

  const dispatcher = read(DISPATCHER)
  if (dispatcher === null) {
    console.error(`check-no-silent-catch: ${DISPATCHER} does not exist`)
    return 2
  }
  const subject = subjectOf(dispatcher, solSources())
  const r1 = checkSubject(subject)
  if (subject === null) {
    console.error(`check-no-silent-catch: ${r1.join('; ')}`)
    return 2
  }

  const found = []
  for (const file of subject.files) {
    for (const entry of catchesOf(read(file) ?? '')) found.push({ file, ...entry })
  }

  const failures = [...r1, ...checkCatches(found), ...checkReasons()]

  console.log(
    `check-no-silent-catch: ${found.length} catch(es) over ${subject.files.length} seam file(s) ` +
      `derived from ${subject.seams} dispatcher arm(s) (${subject.seamModules.length} seam module(s) ` +
      `plus ${Object.keys(EXTRA_SUBJECT).length} declared), ` +
      `${found.filter((c) => c.answered).length} answer, ${Object.keys(ADMITTED).length} admitted`
  )

  if (failures.length > 0) {
    console.error(`check-no-silent-catch: ${failures.length} violation(s)`)
    for (const failure of failures) console.error(`  - ${failure}`)
    return 1
  }
  console.log(
    'check-no-silent-catch: OK, every catch on the plugin-platform seams answers or declares why it ' +
      'does not'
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

  // --- catchesOf -----------------------------------------------------------------------------
  ok(
    'an empty catch does not answer',
    catchesOf('try { x() } catch {}\n')[0].answered === false
  )
  ok(
    'a rethrow answers',
    catchesOf('try { x() } catch (e) { throw e }\n')[0].answered === true
  )
  ok(
    'a wrapped throw answers',
    catchesOf('try { x() } catch (e) { throw new Boom("x", { cause: e }) }\n')[0].answered === true
  )
  ok(
    'an emit answers',
    catchesOf("try { x() } catch { emitIsthmusEvent('guard.x', {}) }\n")[0].answered === true
  )
  ok(
    'a logger call answers through its root',
    catchesOf('try { x() } catch { logger.warn({}, "m") }\n')[0].answered === true
  )
  ok(
    'an awaited optional logger answers',
    catchesOf('try { x() } catch { ;(await lazyLogger())?.error({}, "m") }\n')[0].answered === true
  )
  ok(
    'a catch that only returns a default does not answer',
    catchesOf('try { x() } catch { return false }\n')[0].answered === false
  )
  ok(
    'a catch that only deletes a slot does not answer',
    catchesOf('try { x() } catch { delete self[k] }\n')[0].answered === false
  )
  ok('two catches are two entries', catchesOf('try{a()}catch{}\ntry{b()}catch{}\n').length === 2)
  ok(
    'a nested catch inside a catch is its own entry',
    catchesOf('try { a() } catch { try { b() } catch { throw 1 } }\n').length === 2
  )
  // THE MISTAKE THIS WAVE MADE FOUR TIMES. Every catch on these seams carries a long comment saying
  // what its posture is, so the word has to be in a CALL position.
  ok(
    'a catch whose comment says it logs does not answer',
    catchesOf('try { x() } catch {\n  // logged by the caller, see emitIsthmusEvent above\n}\n')[0]
      .answered === false
  )
  ok(
    'a catch whose STRING mentions a logger does not answer',
    catchesOf('try { x() } catch { const m = "logger.warn" }\n')[0].answered === false
  )
  ok(
    'the line number is the catch own and not the try',
    catchesOf('const a = 1\nconst b = 2\ntry {\n  x()\n} catch {\n}\n')[0].line === 5
  )

  // --- rule 2, both directions ---------------------------------------------------------------
  const silent = [{ file: 'src/plugin/x.ts', line: 7, answered: false, callees: [] }]
  const reason =
    'a declared posture with a real argument behind it, long enough that rule 3 admits it as a reason ' +
    'somebody actually wrote'
  ok(
    'rule 2 passes on an answered catch',
    checkCatches([{ ...silent[0], answered: true }], {}).length === 0
  )
  red(
    'rule 2 reds an unadmitted silent catch',
    checkCatches(silent, {}),
    'src/plugin/x.ts:7: catches and neither rethrows nor makes the failure observable'
  )
  ok(
    'rule 2 passes on an admitted silent catch',
    checkCatches(silent, { 'src/plugin/x.ts:7': reason }).length === 0
  )
  red(
    'rule 2 reds a row for a catch that now answers',
    checkCatches([{ ...silent[0], answered: true, callees: ['logger'] }], {
      'src/plugin/x.ts:7': reason,
    }),
    'is admitted as a catch that does not answer, and it answers'
  )
  red(
    'rule 2 reds a row whose line has moved',
    checkCatches(silent, { 'src/plugin/x.ts:7': reason, 'src/plugin/x.ts:99': reason }),
    'src/plugin/x.ts:99: is admitted and no catch was found there'
  )
  red(
    'rule 2 names what an empty block is, so the message is actionable',
    checkCatches(silent, {}),
    'its block is empty'
  )
  red(
    'rule 2 names what a non-answering catch DID call',
    checkCatches([{ file: 'src/plugin/x.ts', line: 7, answered: false, callees: ['String'] }], {}),
    'it calls String'
  )

  // --- rule 3 --------------------------------------------------------------------------------
  ok('rule 3 passes on a real reason', checkReasons({ 'a:1': reason }).length === 0)
  red('rule 3 reds a four-word reason', checkReasons({ 'a:1': 'because it is fine' }), 'no reason worth reading')
  red('rule 3 reds a non-string reason', checkReasons({ 'a:1': 7 }), 'no reason worth reading')

  // --- rule 1 and the derived subject --------------------------------------------------------
  ok('rule 1 reds an unreadable dispatcher', checkSubject(null).length === 1)
  red(
    'rule 1 reds a dispatcher that names no seam',
    checkSubject({ files: ['src/plugin/a.ts'], seams: 0, seamModules: [] }),
    'names no seam'
  )
  red(
    'rule 1 reds an empty derived subject',
    checkSubject({ files: [], seams: 3, seamModules: [] }),
    'the derived subject is empty'
  )

  // --- the real tree, which is the case that can find something ------------------------------
  const realDispatcher = read(DISPATCHER)
  ok('the real dispatcher is there', realDispatcher !== null)
  const realSubject = realDispatcher === null ? null : subjectOf(realDispatcher, solSources())
  ok('the real subject derives', realSubject !== null && realSubject.files.length > 0)
  ok(
    'the real subject includes the whole plugin directory',
    realSubject !== null && realSubject.files.some((f) => f === DISPATCHER)
  )
  ok(
    'the real subject includes the invoker and the hook registry, which the dispatcher does not name',
    realSubject !== null &&
      Object.keys(EXTRA_SUBJECT).every((file) => realSubject.files.includes(file))
  )
  ok(
    'the real subject includes a module the dispatcher DOES name',
    realSubject !== null && realSubject.seamModules.length > 0 &&
      realSubject.seamModules.every((m) => realSubject.files.includes(m) || !m.startsWith('src/'))
  )
  if (realSubject !== null) {
    const found = []
    for (const file of realSubject.files) {
      for (const entry of catchesOf(read(file) ?? '')) found.push({ file, ...entry })
    }
    ok('the real tree has catches to judge', found.length > 0)
    ok('the real tree passes rule 2', checkCatches(found).length === 0)
  }

  console.log(`check-no-silent-catch self-test: ${ran} case(s), ${failed} failure(s)`)
  return failed === 0 ? 0 : 1
}

// The Node floor, tested by the property that makes it matter.
if (import.meta.main === undefined) {
  console.error(
    `check-no-silent-catch: Node ${process.versions.node} does not have import.meta.main, so this ` +
      'guard would exit 0 having examined nothing. Use Node >= 24.2.0 (see .nvmrc).'
  )
  process.exit(2)
}

if (import.meta.main) process.exit(main(process.argv.slice(2)))
