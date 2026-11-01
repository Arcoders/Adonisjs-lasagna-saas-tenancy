import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import fastGlob from 'fast-glob'
import ts from 'typescript'

/**
 * LIF-02's scan half, and the one that has to exist because the compiler cannot do this part.
 *
 * The brand in `types/scope.ts` makes a LITERAL `ActiveTenantScope` a type error at every call site,
 * which is what stops a caller writing one by hand. It cannot stop a CAST: `x as ActiveTenantScope`
 * compiles anywhere, in any module, and nothing in TypeScript can refuse it. So the invariant rests
 * on there being exactly one cast in the package, which is the same footing `sdk/brands.ts` has
 * carried since the frozen tree for the identifier brands, and this is the scan that holds it.
 *
 * LIF-02'S GUARD FIELD ASKS FOR A DIFFERENT SCAN AND IT DOES NOT FIT THIS TREE. It asks that
 * "`driver.connect(` appears in exactly one file outside the isolation module", which assumes one
 * choke. Measured on 2026-11-01: five files outside `src/isolation/` call it and each one is load
 * bearing. `tenancy.ts` is the background door; `request_macros.ts` and `universal_middleware.ts`
 * connect on the HTTP path BEFORE the circuit-breaker probe, which runs `SELECT 1` on a connection
 * name that does not exist until connect has registered it, so moving them changes HTTP ordering;
 * `tenant_seed.ts` needs the connection registered because it shells out to `db:seed --connection`;
 * and `tenant_repl.ts` needs the client value itself. Routing those through `tenancy.run` instead
 * would newly run a host's bootstrappers during a migration and a seed, and a bootstrapper that
 * queries a table the migration has not created yet would abort the migration, which is a regression
 * the invariant never asked for.
 *
 * WHAT REPLACES IT IS STRONGER WHERE IT COUNTS AND WEAKER WHERE IT DOES NOT. Counting `connect`
 * callers measures how many places hold a scope, which the type system already answers: all of them
 * do, because there is no other way to get one. Counting CASTS measures how many places can
 * manufacture one without classifying, which is the actual hole. The divergence is named debt for the
 * post-deadline round, with LIF-04's row id and severity, rather than a scan written to pass.
 */

const SRC = join(import.meta.dirname, '..', '..', '..', 'src')
const MINT = 'scope/active_tenant_scope.ts'

async function sourceFiles(): Promise<string[]> {
  const files = await fastGlob(['**/*.ts'], { cwd: SRC, onlyFiles: true })
  return files.map((f) => f.split('\\').join('/')).sort()
}

function read(relative: string): string {
  return readFileSync(join(SRC, relative), 'utf8')
}

/**
 * Every assertion and satisfies-expression naming `ActiveTenantScope`, read from the AST.
 *
 * IT IS A PARSE AND NOT A REGEX, and that is a lesson this repository has already paid for twice. A
 * text scan for `as ActiveTenantScope` matched this very invariant's own docblock, which names the
 * spelling in order to explain why it is dangerous, and `check-carried-diff.mjs`'s rule 5 found the
 * same class the harder way when driving `ts.createScanner` directly lost the file after a template
 * substitution. A comment is not a cast and only a parser knows the difference.
 */
function brandAssertions(relative: string): number {
  const source = ts.createSourceFile(
    relative,
    read(relative),
    ts.ScriptTarget.ESNext,
    true,
    ts.ScriptKind.TS
  )
  let found = 0
  const visit = (node: ts.Node): void => {
    if (
      (ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) &&
      /\bActiveTenantScope\b/.test(node.type.getText(source))
    ) {
      found++
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(source, visit)
  return found
}

test.group('ActiveTenantScope has one mint', () => {
  test('the cast to ActiveTenantScope appears in exactly one source file', async ({ assert }) => {
    const files = await sourceFiles()
    const casting = files.filter((f) => brandAssertions(f) > 0)
    assert.deepEqual(
      casting,
      [MINT],
      `a cast to ActiveTenantScope outside the one mint manufactures a classified tenant that was ` +
        `never classified. Found in: ${casting.join(', ')}`
    )
  })

  test('the one mint casts exactly once', async ({ assert }) => {
    // One file is not the same claim as one cast. A second assertion inside the mint would be a
    // second way to produce the brand, and it would pass the test above.
    assert.equal(brandAssertions(MINT), 1)
  })

  test('no source file writes the brand key into an object literal', async ({ assert }) => {
    const files = await sourceFiles()
    // The symbol is a module-private `declare const` in `types/scope.ts`, so the only way to name it
    // is to import it, and it is not exported. A file that mentions it at all outside its own
    // declaration is either exporting it or working around it, and both end the invariant.
    const naming = files.filter(
      (f) => f !== 'types/scope.ts' && read(f).includes('ACTIVE_TENANT_SCOPE')
    )
    assert.deepEqual(
      naming,
      [],
      `the brand symbol is named outside its declaring module by: ${naming.join(', ')}`
    )
  })

  test('types/scope.ts does not export the brand symbol', ({ assert }) => {
    const src = read('types/scope.ts')
    assert.isTrue(
      /^declare const ACTIVE_TENANT_SCOPE: unique symbol$/m.test(src),
      'the brand must stay an unexported `declare const unique symbol`: exporting it lets any module write the key'
    )
    assert.isFalse(
      /export\s+(declare\s+)?const ACTIVE_TENANT_SCOPE/.test(src),
      'the brand symbol is exported, so a literal scope can now be written anywhere'
    )
  })

  test('the mint is in a directory no published entry owns', async ({ assert }) => {
    // `24-layout.md` section 3 gives `src/scope/` no entry, which is what keeps `admitTenantScope`
    // unreachable from a host or a satellite: they name the TYPE, which `/types` publishes, and have
    // no way to mint one. If this directory ever acquires an entry, the mint has to move first.
    const map = JSON.parse(
      readFileSync(join(SRC, '..', 'entry-directories.json'), 'utf8')
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('//'))
        .join('\n')
    ) as { entries: Record<string, string[]> }
    const owners = Object.entries(map.entries)
      .filter(([, dirs]) => dirs.some((d) => d === 'src/scope' || d.startsWith('src/scope/')))
      .map(([entry]) => entry)
    assert.deepEqual(owners, [], `src/scope/ is owned by: ${owners.join(', ')}`)
  })

  test('every call of the mint names its entry kind and its accepts set', async ({ assert }) => {
    const files = await sourceFiles()
    const offenders: string[] = []
    for (const file of files) {
      if (file === MINT) continue
      const src = read(file)
      if (!src.includes('admitTenantScope(')) continue
      // Each call site is read as the text between the call and its closing brace. A call that names
      // neither field is the rubber stamp this invariant exists to make unspellable; LIF-03 is what
      // turns the `accepts` half into a type constraint and counts the wide ones.
      for (const match of src.matchAll(/admitTenantScope\(\{([\s\S]*?)\}\)/g)) {
        const body = match[1] ?? ''
        if (!/\bentry:/.test(body) || !/\baccepts:/.test(body)) offenders.push(file)
      }
    }
    assert.deepEqual(offenders, [], `mint calls missing entry or accepts: ${offenders.join(', ')}`)
  })
})
