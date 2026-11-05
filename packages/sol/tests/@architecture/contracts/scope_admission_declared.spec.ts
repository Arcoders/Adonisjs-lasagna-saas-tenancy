import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import fastGlob from 'fast-glob'
import ts from 'typescript'
import { HTTP_FLOOR_ADMITS, OPERATIONAL_ADMITS } from '../../../src/scope/active_tenant_scope.js'

/**
 * LIF-03's scan half.
 *
 * The Mechanism makes an empty `accepts` unconstructible (`active_tenant_scope_types.spec.ts`'s
 * mutant 8) and makes the parameter required (LIF-02's own mutant), which together close "I did not
 * think about which tenants this should run for". What neither the type nor the required parameter
 * can do is say a WIDE declaration was reviewed rather than copy-pasted, which is the Guard's own
 * second half: "a scan additionally reports the count of sites accepting a refused disposition, so
 * the exceptions stay countable and reviewable rather than growing quietly."
 *
 * So this is a declared list, in the shape `invariant-debt.json` and `entry-directories.debt.json`
 * already established in this bundle: every site whose `accepts` admits more than `['serve']` has a
 * row here with a one-line reason, held against the SOURCE in both directions. An undeclared wide
 * site is new and unreviewed, which is red. A declared site that has gone narrow is a row nobody
 * deleted, which is red too, so the list is never a ceiling that only grows by accident.
 *
 * LIF-03'S OWN STATEMENT NAMES A SUBJECT THAT DOES NOT EXIST IN THIS TREE. It gives
 * `tenant_crypto_shred` and `tenant_gdpr_anonymize` as the worked example: two destructive commands
 * that declare they accept a soft-deleted tenant because erasure must run on one. Neither command
 * exists here. They are LIF-05 through LIF-08's own subject (the erasure outcome vocabulary and its
 * runner), which this wave does not land; `no_silent_guard_allowlist.ts` names "crypto shred" once, in
 * prose, as a future caller of the WORM writer, and that is the only trace of it in this tree today.
 * So the invariant's worked example is measured WITHOUT A WITNESS here, the same shape this bundle
 * has already named for ISO-17 against the AI satellite and for BND-01 before its wave existed. What
 * stands in for it is every site this wave actually built: the eight migration-family commands and
 * the two installer jobs, all of which admit a tenant LIF-02's floor would otherwise refuse, all
 * declared below with why.
 */

const SRC = join(import.meta.dirname, '..', '..', '..', 'src')

async function sourceFiles(): Promise<string[]> {
  const files = await fastGlob(['**/*.ts'], { cwd: SRC, onlyFiles: true })
  return files.map((f) => f.split('\\').join('/')).sort()
}

function read(relative: string): string {
  return readFileSync(join(SRC, relative), 'utf8')
}

type Wideness = 'narrow' | 'wide'

/**
 * The name of the nearest enclosing named binding: a `const`/`let` the call initialises, failing
 * that a function or method declaration, failing that `'(module)'`.
 *
 * MOST SITES RESOLVE TO `'scope'`, and that is the real output rather than a weak key: this
 * package's own convention is `const scope = admitTenantScope(...)` or
 * `const scope = await driver.connect(...)`, so the variable declarator is found before the walk
 * ever reaches a method name. It still disambiguates every file that has more than one site
 * (`tenant_healer.ts`'s two calls resolve to its two functions, `healScope` and `healTenant`,
 * because neither assigns the result to a local), and a key is not asked to be pretty, only stable
 * and unique within its file.
 */
function enclosingName(node: ts.Node): string {
  let cur: ts.Node | undefined = node.parent
  while (cur) {
    if (
      (ts.isFunctionDeclaration(cur) || ts.isMethodDeclaration(cur)) &&
      cur.name &&
      ts.isIdentifier(cur.name)
    ) {
      return cur.name.text
    }
    if (ts.isVariableDeclaration(cur) && ts.isIdentifier(cur.name)) {
      return cur.name.text
    }
    cur = cur.parent
  }
  return '(module)'
}

/**
 * Classify an `accepts` expression as narrow (exactly `['serve']`) or wide (admits a refusal).
 *
 * Resolves the two named sets by their ACTUAL EXPORTED VALUES rather than by matching the identifier
 * spelling, so a reviewer who renames `OPERATIONAL_ADMITS` does not silently break this classifier. A
 * conditional expression (the HTTP macro's ternary) is wide if either branch is; `a ?? b` (the two
 * caller-configurable fan-outs) is classified by its default `b`, since that is what a caller gets
 * when it declares nothing, which is the declaration this scan is about.
 */
function classify(expr: ts.Expression): Wideness {
  if (ts.isConditionalExpression(expr)) {
    return classify(expr.whenTrue) === 'wide' || classify(expr.whenFalse) === 'wide'
      ? 'wide'
      : 'narrow'
  }
  if (
    ts.isBinaryExpression(expr) &&
    expr.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
  ) {
    return classify(expr.right)
  }
  if (ts.isIdentifier(expr)) {
    if (expr.text === 'OPERATIONAL_ADMITS') {
      return OPERATIONAL_ADMITS.length === 1 && OPERATIONAL_ADMITS[0] === 'serve'
        ? 'narrow'
        : 'wide'
    }
    if (expr.text === 'HTTP_FLOOR_ADMITS') {
      return HTTP_FLOOR_ADMITS.length === 1 && HTTP_FLOOR_ADMITS[0] === 'serve' ? 'narrow' : 'wide'
    }
    // An identifier this classifier does not recognise (a parameter, a re-export under a new name).
    // Treated as wide: an unresolved declaration is exactly the thing this scan must not wave through.
    return 'wide'
  }
  if (ts.isArrayLiteralExpression(expr)) {
    const members = expr.elements.filter(ts.isStringLiteral).map((e) => e.text)
    return members.length === 1 && members[0] === 'serve' ? 'narrow' : 'wide'
  }
  return 'wide'
}

interface Site {
  file: string
  fn: string
  wideness: Wideness
}

/**
 * The doors themselves, which forward whatever their caller declared and so declare nothing.
 *
 * They are excluded by FILE and not by shape, because what distinguishes them is not how the call is
 * written: `tenancy.ts`'s `run` and `scope/platform_session.ts`'s `enterTenant` both pass
 * `options.accepts` straight to the mint. The classifier reads that as wide, correctly and
 * uselessly, since the declaration it is about belongs to whoever called them. A list of two is also
 * the honest ceiling: a third door would have to be added here by hand, and this scan going red is
 * how a reviewer would find out one had been built.
 */
const DOORS: readonly string[] = ['tenancy.ts', 'scope/platform_session.ts']

async function findSites(): Promise<Site[]> {
  const files = await sourceFiles()
  const sites: Site[] = []
  for (const file of files) {
    const text = read(file)
    if (
      !text.includes('admitTenantScope(') &&
      !/\btenancy\.run\(/.test(text) &&
      !/\.enterTenant\(/.test(text)
    ) {
      continue
    }
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS)
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        const callee = node.expression
        const isAdmit = ts.isIdentifier(callee) && callee.text === 'admitTenantScope'
        const isTenancyRun =
          ts.isPropertyAccessExpression(callee) &&
          callee.name.text === 'run' &&
          ts.isIdentifier(callee.expression) &&
          callee.expression.text === 'tenancy'
        // SCP-05's door. `session.enterTenant(tenant, { accepts }, fn)` is a third place a caller
        // declares what it admits, and it had to be added here the day `tenant_exec.ts` moved onto
        // it: without it this scan lost a wide site and reported a declared row as gone, which is
        // the failure it is built to produce rather than one to repair by deleting the row.
        const isEnterTenant =
          ts.isPropertyAccessExpression(callee) && callee.name.text === 'enterTenant'
        if (isAdmit || isTenancyRun || isEnterTenant) {
          if (!DOORS.includes(file)) {
            const objectArg = node.arguments.find(ts.isObjectLiteralExpression)
            const acceptsProp = objectArg?.properties.find(
              (p): p is ts.PropertyAssignment =>
                ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'accepts'
            )
            if (acceptsProp) {
              sites.push({
                file,
                fn: enclosingName(node),
                wideness: classify(acceptsProp.initializer),
              })
            }
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    ts.forEachChild(source, visit)
  }
  return sites
}

/**
 * The declared wide sites, each a file and its enclosing function, with why. Keyed by function name
 * rather than line number so a reformat does not move the row; two sites in one file are
 * disambiguated by which function they are in, which `tenant_healer.ts` needs.
 */
const DECLARED_WIDE: ReadonlyArray<{ file: string; fn: string; why: string }> = [
  {
    file: 'commands/run_tenant_migrations.ts',
    fn: 'scope',
    why: 'selects tenants with includeDeleted and no status filter; refusing provisioning would break the command migration exists to run',
  },
  {
    file: 'commands/rollback_tenant_migrations.ts',
    fn: 'scope',
    why: 'same selection as run_tenant_migrations.ts, rolling back the same migrations',
  },
  {
    file: 'commands/tenant_migrate.ts',
    fn: 'scope',
    why: 'same selection; the per-tenant task runs inline inside run()',
  },
  {
    file: 'commands/tenant_migrate_rollback.ts',
    fn: 'scope',
    why: 'same selection, the rollback counterpart',
  },
  {
    file: 'commands/tenant_migrate_fresh.ts',
    fn: 'scope',
    why: 'resets and re-migrates a tenant by id, which is explicitly asked for regardless of state',
  },
  {
    file: 'commands/tenant_repl.ts',
    fn: 'scope',
    why: 'an operator loading a tenant into a REPL is most often looking at a broken one',
  },
  {
    file: 'commands/tenant_reprovision.ts',
    fn: 'run',
    why: 'the scope is minted inline (no local binding) right after this command writes status=provisioning, so it must admit provisioning',
  },
  {
    file: 'commands/tenant_exec.ts',
    fn: 'handle',
    why: 'runs arbitrary ace commands against operator-selected tenants; the operator already narrowed with --status. Since SCP-05 it declares this through session.enterTenant rather than tenancy.run, which changes the door and not the declaration: a platform session widens who may enter and never which states may be entered, so this set is still the only thing deciding',
  },
  {
    file: 'commands/tenant_audit_export.ts',
    fn: '(module)',
    why: 'an audit export is the ONE operational path where a refused tenant is the normal case rather than an edge: a data subject exercising GDPR Article 15 against a suspended account, and an auditor reading the trail of a tenant that failed provisioning, are the reads this command exists for, so a set narrow enough to pass this scan would be a set that refuses the regulation. It admits six of the seven states and `unrecognised-status` is deliberately OUT, which is what makes this a decision rather than a widening: that state is sol failing to understand the tenant row rather than the tenant being in a state somebody chose, and an export on a status nothing recognises would be a read whose subject nobody can describe. The command docblock carries the same reasoning at the call',
  },
  {
    file: 'http/request_macros.ts',
    fn: 'scope',
    why: 'allowInactive and the HTTP floor itself both admit the retryable half so request.tenant() reproduces the frozen floor',
  },
  {
    file: 'jobs/install_tenant.ts',
    fn: 'scope',
    why: 'provisions a tenant, which by definition starts in provisioning and may be retried after failed',
  },
  {
    file: 'jobs/uninstall_tenant.ts',
    fn: 'scope',
    why: 'a teardown must work on a tenant nothing else will serve, which is the case it exists for',
  },
  {
    file: 'lifecycle/tenant_healer.ts',
    fn: 'healScope',
    why: 'the healer exists for tenants in a broken state; refusing one would refuse exactly its subject',
  },
  {
    file: 'lifecycle/tenant_healer.ts',
    fn: 'healTenant',
    why: 'same door, the inline tenancy.run that binds the post-migrate hooks (no local binding, so the key is the enclosing function)',
  },
  {
    file: 'testing/with_tenant.ts',
    fn: 'withTenant',
    why: 'a test fixture is routinely a tenant in a deliberately refused state; the wide default keeps suspended-tenant tests writable (no local binding, so the key is the enclosing function)',
  },
]

test.group('LIF-03 wide admissions are declared', () => {
  test('every wide-accepting production site is in the declared list', async ({ assert }) => {
    const sites = await findSites()
    const wide = sites.filter((s) => s.wideness === 'wide')
    const declaredKeys = new Set(DECLARED_WIDE.map((d) => `${d.file}#${d.fn}`))
    const undeclared = wide.map((s) => `${s.file}#${s.fn}`).filter((key) => !declaredKeys.has(key))
    assert.deepEqual(
      undeclared,
      [],
      `a wide accepts set was added with no declared reason: ${undeclared.join(', ')}. ` +
        `Add it to DECLARED_WIDE with why, after review.`
    )
  })

  test('every declared row is still wide, so the list only shrinks', async ({ assert }) => {
    const sites = await findSites()
    const wideKeys = new Set(
      sites.filter((s) => s.wideness === 'wide').map((s) => `${s.file}#${s.fn}`)
    )
    const stale = DECLARED_WIDE.filter((d) => !wideKeys.has(`${d.file}#${d.fn}`)).map(
      (d) => `${d.file}#${d.fn}`
    )
    assert.deepEqual(
      stale,
      [],
      `a declared row is no longer a wide site and should be removed: ${stale.join(', ')}`
    )
  })

  test('every declared row still exists as a call site', async ({ assert }) => {
    const sites = await findSites()
    const keys = new Set(sites.map((s) => `${s.file}#${s.fn}`))
    const missing = DECLARED_WIDE.filter((d) => !keys.has(`${d.file}#${d.fn}`)).map(
      (d) => `${d.file}#${d.fn}`
    )
    assert.deepEqual(
      missing,
      [],
      `a declared row names a site that no longer calls the door: ${missing.join(', ')}`
    )
  })

  test('the count is what the Guard asks a reviewer to see', ({ assert }) => {
    // 15 today: the eight migration-family commands, the audit export, the HTTP macro, the two
    // installer jobs, the healer's two call sites, and the test helper's wide default. Changing this
    // number is not an error; it is the signal the Guard exists to produce, and a reviewer reads the
    // diff. It read 14 until 2026-11-05, when `tenant_audit_export.ts` joined: that command admits
    // six of the seven states because a refused tenant is the normal subject of a GDPR Article 15
    // export, which is a reason worth a reviewer's eye rather than a row nobody notices.
    assert.equal(DECLARED_WIDE.length, 15)
  })
})
