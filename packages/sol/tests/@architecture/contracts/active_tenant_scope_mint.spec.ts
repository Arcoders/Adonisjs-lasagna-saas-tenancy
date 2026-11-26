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
 *
 * IT COVERS TWO BRANDS SINCE SCP-04, and the file keeps its name. `08-scope.md`'s SCP-04 asks that
 * "the scan that catches `as RlsBoundTransaction` for ISO-11 grows `as ScopedTransaction` as a
 * subject". That scan is `check-no-rls-brand-cast.mjs`, which is ISO-11's and lands in wave 4 with
 * the brand it is named for, so there is nothing here to widen yet. What exists in this tree is this
 * file, which already holds exactly this property for exactly this construct, so the subject is
 * added here and the divergence is that the guard's NAME is this spec rather than that script. When
 * ISO-11 lands, the two either merge or this file hands its rows over; what must not happen in the
 * meantime is a second brand shipping with no scan at all, which is the state SCP-04's own Mechanism
 * calls the fabrication being a CI failure rather than a compile error.
 *
 * THE TWO BRANDS ARE NOT SYMMETRICAL IN ONE PLACE WORTH KNOWING. `ActiveTenantScope`'s cast is the
 * last statement of a function that has already decided; `ScopedTransaction`'s is the last statement
 * of a function that has already OPENED a transaction on a connection the driver named. So for the
 * second brand the thing a cast would bypass is a database round trip, which is why the mint's own
 * two call sites are also held, by `scripts/check-no-raw-transaction.mjs`, at one each.
 */

const SRC = join(import.meta.dirname, '..', '..', '..', 'src')

/**
 * Every brand this package mints, with the module that mints it and the module-private symbol that
 * makes a literal a type error.
 *
 * A table and not two copies of five tests, because the property is one property. ISO-09's and
 * ISO-11's brands join it when they land, which is `06-isolation.md`'s own wording that ISO-09
 * "widened it to its own brand".
 */
const BRANDS = [
  {
    type: 'ActiveTenantScope',
    symbol: 'ACTIVE_TENANT_SCOPE',
    declares: 'types/scope.ts',
    mint: 'scope/active_tenant_scope.ts',
  },
  {
    type: 'ScopedTransaction',
    symbol: 'SCOPED_TRANSACTION',
    declares: 'types/scope.ts',
    mint: 'scope/scoped_transaction.ts',
  },
  {
    type: 'PlatformSession',
    symbol: 'PLATFORM_SESSION',
    declares: 'types/platform_session.ts',
    mint: 'scope/platform_session.ts',
    // The mint imports the published interface as `PlatformSessionContract`, because the name
    // `PlatformSession` is taken in that module by the CLASS. So the cast reads
    // `unbranded as PlatformSessionContract`, and a reader looking only for the published spelling
    // counted zero casts in the file that has the only one, which is how this entry arrived.
    // Both spellings are counted, so a second cast under either name anywhere is still a finding.
    spelledAlso: ['PlatformSessionContract'],
  },
  {
    type: 'OperatorRequest',
    symbol: 'OPERATOR_REQUEST',
    declares: 'types/platform_session.ts',
    mint: 'http/operator_request.ts',
  },
  // ISO-13's two, landed with the engine that admits them. They are DECLARED beside the session's
  // brand and MINTED in a module NO ENTRY PUBLISHES, which is the same arrangement every row above
  // has and the reason is the same: the type a host names has to be reachable from an entry, and the
  // function that manufactures it must not be.
  //
  // THE MINT MOVED INTO `unpublished/` ON THIS COMMIT AND THE GOLDEN IS WHAT FOUND IT. Written first
  // at `isolation/platform_transaction.ts`, the module sat in a directory `/isolation` owns, so the
  // two open functions, the `PlatformMintArgs` they take and, worst of the three, the test seam that
  // replaces where they get their transactions from were all published API. SCP-04's own mint says
  // in its docblock why that is wrong: an injectable opener is a published back door into the thing
  // the invariant closes, and it costs nothing publicly only because `src/scope/` is published by no
  // entry. ISO-13's anchors still name the old path, which is a divergence the record carries.
  //
  // THE MINT IS ONE FILE FOR BOTH AND THAT IS WHAT THIS TABLE CHECKS. `openPlatformRead` and
  // `openUnattributedWrite` share a body and differ in the mode they ask for and the brand they cast
  // to, so each brand has exactly one assertion and both live in one module. A third mint, or a cast
  // in a satellite-facing module, is a finding here before it is anything else.
  {
    type: 'PlatformReadTransaction',
    symbol: 'PLATFORM_READ_TRANSACTION',
    declares: 'types/platform_session.ts',
    mint: 'isolation/unpublished/platform_transaction.ts',
  },
  {
    type: 'UnattributedWriteTransaction',
    symbol: 'UNATTRIBUTED_WRITE_TRANSACTION',
    declares: 'types/platform_session.ts',
    mint: 'isolation/unpublished/platform_transaction.ts',
  },
  // PLT-01's, and the arrangement is the one every row above has: declared in `src/types/`, which an
  // entry publishes because a plugin author's callback is typed by it, and minted in
  // `src/plugin/unpublished/`, which no entry publishes because the function that manufactures the
  // value must not be reachable from outside.
  {
    type: 'PluginCapabilities',
    symbol: 'PLUGIN_CAPABILITIES',
    declares: 'types/plugin_capabilities.ts',
    mint: 'plugin/unpublished/plugin_capabilities.ts',
  },
  // CTR-05'S TWO JOIN THE TABLE IN WAVE 5 AND THEY ARE WAVE 6's DEBT, not this wave's subject. They
  // shipped with two casts and no row here, so a second cast to either in any source file was green,
  // which is the exact hole every row above exists to close. They are added in the wave that noticed
  // because the alternative is a brand with no scan, which SCP-04's own mechanism calls the
  // fabrication being a CI failure rather than a compile error.
  //
  // THEIR DECLARER AND THEIR MINT ARE ONE FILE, which is new in this table and is why the symbol rule
  // below filters on `f !== brand.declares`: both brands are `declare const unique symbol`s inside
  // `sdk/execute_extension.ts` rather than in a `types/` module, because the invoker and the types it
  // mints are published from the same entry and the brand keys never leave that file either way.
  {
    type: 'ExtensionRun',
    symbol: 'EXTENSION_RUN',
    declares: 'sdk/execute_extension.ts',
    mint: 'sdk/execute_extension.ts',
  },
  {
    type: 'ExtensionResult',
    symbol: 'EXTENSION_RESULT',
    declares: 'sdk/execute_extension.ts',
    mint: 'sdk/execute_extension.ts',
  },
] as const

const MINT = BRANDS[0].mint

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
function brandAssertions(relative: string, brand: string | readonly string[]): number {
  return assertionsNaming(read(relative), brand, relative)
}

/**
 * Every spelling a brand can be cast to under, which is one for three of the four.
 *
 * A brand with two spellings is counted under both, so the "exactly one file" claim does not become
 * "exactly one file under the name I happened to look for". `PlatformSession` is the case: its mint
 * imports the published interface under an alias because the class takes the name, so a reader of
 * the published spelling alone found zero casts in the one file that has one.
 */
function spellings(brand: (typeof BRANDS)[number]): readonly string[] {
  return 'spelledAlso' in brand ? [brand.type, ...brand.spelledAlso] : [brand.type]
}

/**
 * The same count over a source string, so the word-boundary property below can be tested without a
 * file on disk.
 *
 * THE BOUNDARY IS LOAD BEARING AND IS TESTED FOR IT. `ScopedTransaction` and
 * `ScopedTransactionScope` are two real types in `types/scope.ts`, and the second is cast to inside
 * the mint by `scopeOfClient`. A substring match would count that cast, make the "exactly once" test
 * fail, and the natural repair would be to delete a legitimate structural read. `\b` refuses the
 * longer name because `S` is a word character, and the test named below is what keeps that true.
 */
function namesIdentifier(source: string, identifier: string): boolean {
  return new RegExp(`\\b${identifier}\\b`).test(source)
}

function assertionsNaming(
  source: string,
  brand: string | readonly string[],
  fileName = 'module.ts'
): number {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS)
  // Longest first, so `\b` cannot be defeated by a shorter alternative matching a prefix: on the
  // text `PlatformSessionContract` the alternation has to try the longer spelling before the one
  // whose boundary would fail.
  const names = (typeof brand === 'string' ? [brand] : [...brand]).sort(
    (a, b) => b.length - a.length
  )
  const pattern = new RegExp(`\\b(${names.join('|')})\\b`)
  let found = 0
  const visit = (node: ts.Node): void => {
    if (
      (ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) &&
      pattern.test(node.type.getText(sf))
    ) {
      found++
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return found
}

test.group('every brand has one mint', () => {
  for (const brand of BRANDS) {
    test(`the cast to ${brand.type} appears in exactly one source file`, async ({ assert }) => {
      const files = await sourceFiles()
      const casting = files.filter((f) => brandAssertions(f, spellings(brand)) > 0)
      assert.deepEqual(
        casting,
        [brand.mint],
        `a cast to ${brand.type} outside the one mint manufactures a value that was never ` +
          `produced by the function whose provenance it claims. Found in: ${casting.join(', ')}`
      )
    })

    test(`the ${brand.type} mint casts exactly once`, ({ assert }) => {
      // One file is not the same claim as one cast. A second assertion inside the mint would be a
      // second way to produce the brand, and it would pass the test above.
      assert.equal(brandAssertions(brand.mint, spellings(brand)), 1)
    })

    test(`no source file writes ${brand.symbol} into an object literal`, async ({ assert }) => {
      const files = await sourceFiles()
      // The symbol is a module-private `declare const` in `types/scope.ts`, so the only way to name
      // it is to import it, and it is not exported. A file that mentions it at all outside its own
      // declaration is either exporting it or working around it, and both end the invariant.
      //
      // IT IS AN IDENTIFIER MATCH AND NOT A SUBSTRING ONE, and this file is where that was measured:
      // the first version used `includes`, and `SCOPED_TRANSACTION` matched inside
      // `'E_SCOPED_TRANSACTION_MISMATCH'`, the error code of the exception SCP-04's refusal throws.
      // So the test went red over a string that names no symbol at all, which is the third time this
      // bundle has paid for a text scan standing in for a reader. `_` is a word character, so `\b`
      // refuses the longer identifier, and the case below is what keeps that true.
      const naming = files.filter(
        (f) => f !== brand.declares && namesIdentifier(read(f), brand.symbol)
      )
      assert.deepEqual(
        naming,
        [],
        `the brand symbol is named outside its declaring module by: ${naming.join(', ')}`
      )
    })

    test(`${brand.declares} does not export ${brand.symbol}`, ({ assert }) => {
      const src = read(brand.declares)
      assert.isTrue(
        new RegExp(`^declare const ${brand.symbol}: unique symbol$`, 'm').test(src),
        'the brand must stay an unexported `declare const unique symbol`: exporting it lets any module write the key'
      )
      assert.isFalse(
        new RegExp(`export\\s+(declare\\s+)?const ${brand.symbol}`).test(src),
        'the brand symbol is exported, so a literal of it can now be written anywhere'
      )
    })
  }

  test('the reader counts a brand and not a type whose name merely starts with it', ({
    assert,
  }) => {
    // The property the whole "exactly once" claim rests on, tested rather than trusted:
    // `ScopedTransactionScope` is a real type the mint casts to, and counting it would make the
    // count above wrong in the direction that invites deleting a legitimate read.
    assert.equal(assertionsNaming('const a = x as ScopedTransaction\n', 'ScopedTransaction'), 1)
    assert.equal(
      assertionsNaming('const a = x as ScopedTransactionScope\n', 'ScopedTransaction'),
      0
    )
    assert.equal(
      assertionsNaming('const a = x as unknown as ScopedTransaction\n', 'ScopedTransaction'),
      1,
      'a double cast still fabricates the brand and must be counted'
    )
    assert.equal(
      assertionsNaming('/** x as ScopedTransaction */\nconst a = 1\n', 'ScopedTransaction'),
      0,
      'a comment naming the spelling in order to explain it is not a cast'
    )
  })

  test('a brand with two spellings is counted under both, and the boundary still holds', ({
    assert,
  }) => {
    // The property the `PlatformSession` row rests on, tested rather than trusted. The alternation
    // is sorted longest first because `\b` would otherwise be defeated by the shorter alternative
    // matching a prefix of the longer name, which is the same class as `ScopedTransactionScope`
    // above arriving from the other direction.
    const both = ['PlatformSession', 'PlatformSessionContract'] as const
    assert.equal(assertionsNaming('const a = x as PlatformSessionContract\n', both), 1)
    assert.equal(assertionsNaming('const a = x as PlatformSession\n', both), 1)
    assert.equal(
      assertionsNaming('const a = x as PlatformSessionContract\n', 'PlatformSession'),
      0,
      'the alias is why the row exists: the published spelling alone counts the real cast as zero'
    )
    assert.equal(
      assertionsNaming('const a = x as PlatformSessionLedger\n', both),
      0,
      'a third type whose name merely starts with the brand is not a cast to it'
    )
  })

  test('the symbol reader counts an identifier and not a longer one containing it', ({
    assert,
  }) => {
    // The false positive this file actually hit, pinned: the exception's error code carries the
    // symbol's spelling inside a longer identifier, and an underscore is a word character.
    assert.isTrue(namesIdentifier('const k = SCOPED_TRANSACTION\n', 'SCOPED_TRANSACTION'))
    assert.isFalse(
      namesIdentifier(
        "static readonly code = 'E_SCOPED_TRANSACTION_MISMATCH'\n",
        'SCOPED_TRANSACTION'
      )
    )
    assert.isFalse(namesIdentifier('const k = ACTIVE_TENANT_SCOPE_V2\n', 'ACTIVE_TENANT_SCOPE'))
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
