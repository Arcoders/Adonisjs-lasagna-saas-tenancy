import { test } from '@japa/runner'
import { createRequire } from 'node:module'
import { BaseModel } from '@adonisjs/lucid/orm'
import { NARROWED_MODEL_STATICS } from '../../../../src/models/unpublished/narrowed_statics.js'
import { TenantBackofficeModel } from '../../../../src/models/tenant_backoffice_model.js'

/**
 * ISO-02's derivation: the list of narrowed statics is closed against Lucid's OWN static surface, so
 * a method Lucid adds is a failing spec naming it rather than a callable hole.
 *
 * WHY A LIST NEEDS CLOSING AT ALL, which is the correction the step 0c probe of 2026-09-15 made to
 * this invariant's own altitude field. ISO-02 began as "a type replaces the guard's method list, and
 * with it every future method Lucid adds", and that is false of a per-name `declare` list: the list
 * is itself an enumeration, eighteen names in a type instead of one regular expression in a scan, and
 * a static the list does not name is inherited from `BaseModel` and callable on the subclass with the
 * compiler reporting nothing. The invariant's corrected sentence is the narrower one, that a method
 * Lucid adds "arrives as a red spec naming it, and stays callable until somebody classifies it". This
 * file is that spec.
 *
 * THE THREE CLASSIFICATIONS, which is ISO-02's Mechanism in its own words: every name must be
 * narrowed in the list, allowlisted with a written reason as a static that reaches no row, or a
 * function intrinsic. A name in none of the three is a red spec. The allowlist lives here rather than
 * in the source because it is the CLASSIFICATION and not the narrowing: the production artifact is
 * `narrowed_statics.ts`, and what this file adds is the judgement about everything else.
 *
 * IT READS BOTH SURFACES AND THEY ARE NOT THE SAME SET, which matters because the invariant names
 * only one of them. `Object.getOwnPropertyNames(BaseModel)` is what EXISTS at runtime and is what a
 * caller can reach; the keys of the `LucidModel` interface are what the TYPE says exists and are what
 * a narrowing has to be assignable to. `BaseModel` carries eleven names the interface does not,
 * among them the relation registrars and `newUpIfMissing`, and the interface carries none the class
 * lacks. A spec reading one would miss whichever side a future Lucid moved first.
 *
 * WHAT THIS FILE FOUND ON ITS FIRST RUN, because that is the measurement and not a hypothetical. Four
 * names in `LucidModel` reach a row and were not in ISO-02's eighteen, against the exact version the
 * invariant cites: `createQuietly`, `createManyQuietly`, `fetchOrNewUpMany` and `transaction`. Each
 * body was read rather than inferred from its name; `unpublished/narrowed_statics.ts` carries what
 * each one does and what the resulting divergence from the document owes. They are narrowed now, so
 * this spec is green over twenty-two, and the number in the invariant's statement is the one thing
 * here that is still owed a record.
 */

const require = createRequire(import.meta.url)
const ts = require('typescript')

/**
 * The three names a function has whatever it is. ISO-02 names exactly these, and they are not a
 * judgement: `length`, `name` and `prototype` are own properties of every class in JavaScript.
 */
const FUNCTION_INTRINSICS = ['length', 'name', 'prototype'] as const

/**
 * Every other static of Lucid's model surface, each with the reason it reaches no row.
 *
 * A REASON PER NAME AND NOT A PREFIX RULE, which is the one design decision in this file. The
 * `$`-prefixed names are nineteen of the twenty-nine below and a single `startsWith('$')` would
 * cover them, which is how the old core's guard worked and the shape ISO-02's altitude field is
 * about: a subject that is a substring test on a name. A prefix rule also cannot see the day Lucid
 * adds a `$`-prefixed static that queries. So each name is classified once, by hand, and a name Lucid
 * adds is unclassified until somebody writes why.
 */
const ALLOWLISTED: Readonly<Record<string, string>> = {
  $adapter: 'the adapter itself, which sol assigns at boot and which performs the routing',
  $addBelongsTo: 'declares a relation on the class; builds no query',
  $addColumn: 'declares a column on the class, which is what the @column decorator calls',
  $addComputed: 'declares a computed property on the class',
  $addHasMany: 'declares a relation on the class; builds no query',
  $addHasManyThrough: 'declares a relation on the class; builds no query',
  $addHasOne: 'declares a relation on the class; builds no query',
  $addManyToMany: 'declares a relation on the class; builds no query',
  $addRelation: 'declares a relation on the class; builds no query',
  $columnsDefinitions: 'the column map, read by the naming strategy and by the renderers',
  $computedDefinitions: 'the map of computed properties declared on the class',
  $relationsDefinitions: 'the map of relations declared on the class, which ISO-12 walks',
  $createFromAdapterResult: 'turns a row the adapter ALREADY fetched into an instance',
  $createMultipleFromAdapterResult: 'the same, for many rows the adapter already fetched',
  $defineProperty: 'defines a property on the class prototype',
  $getColumn: 'reads one entry out of the column map',
  $getColumnAlias: 'reads one alias out of the column map',
  $getComputed: 'reads one entry out of the computed map',
  $getRelation: 'reads one entry out of the relation map',
  $hasColumn: 'asks the column map whether a column is declared',
  $hasComputed: 'asks the computed map whether a property is declared',
  $hasRelation: 'asks the relation map whether a relation is declared',
  $hooks: 'the hook registry, which ISO-12 registers relation hooks into',
  $keys: 'the key mappers between model properties and database columns',
  $queryScopes: 'the named query scopes map',
  after: 'registers a lifecycle hook; ISO-02 names it as allowlisted',
  before: 'registers a lifecycle hook; ISO-02 names it as allowlisted',
  boot: 'builds the column and relation maps from the decorators; ISO-02 names it as allowlisted',
  booted: 'whether boot has already built the maps for this class',
  columnsForSelect: 'builds the alias map from the column definitions; issues no statement',
  connection:
    'the connection declaration, which sol assigns from backofficeConnectionName at boot; ISO-02 names it as allowlisted',
  namingStrategy: 'maps a model property name to a database column name',
  newUpIfMissing:
    'pairs rows the CALLER already fetched against a payload and news up the misses in memory',
  newUpWithOptions: 'news up one instance in memory and sets its client options',
  primaryKey: 'the primary key declaration, which the builder reads for a lookup',
  selfAssignPrimaryKey: 'whether the application rather than the engine assigns the key',
  table: 'the table declaration; ISO-02 names it as allowlisted',
  useAdapter: 'assigns the adapter, which is the line isolation_wiring.ts runs at boot',
}

/**
 * Every key of Lucid's `LucidModel` interface, read from the installed declarations.
 *
 * THE PATH IS DERIVED FROM THE RESOLVED ENTRY AND NOT WRITTEN, because a literal under
 * `node_modules` would be this spec asserting about a file layout rather than about the installed
 * package: `require.resolve('@adonisjs/lucid/orm')` answers with the module node actually loads, and
 * the declarations sit beside it in the same `build` tree. `package.json` cannot be resolved for the
 * same reason the first version of this function failed, since Lucid's `exports` map does not list
 * it, so the package ROOT is taken off the entry path instead.
 */
function lucidModelKeys(): readonly string[] {
  const entry = require.resolve('@adonisjs/lucid/orm').replace(/\\/g, '/')
  const root = entry.slice(0, entry.indexOf('/build/'))
  const declarations = `${root}/build/src/types/model.d.ts`
  const program = ts.createProgram([declarations], { strict: true, skipLibCheck: true })
  const checker = program.getTypeChecker()
  const source = program.getSourceFile(declarations)
  if (!source) throw new Error(`Could not read Lucid's model declarations at ${declarations}`)
  for (const statement of source.statements) {
    if (!ts.isInterfaceDeclaration(statement)) continue
    if (statement.name.text !== 'LucidModel') continue
    const symbol = checker.getSymbolAtLocation(statement.name)
    if (!symbol) break
    const type = checker.getDeclaredTypeOfSymbol(symbol)
    const names: string[] = checker
      .getPropertiesOfType(type)
      .map((p: { getName(): string }) => p.getName())
    return [...new Set(names)].sort()
  }
  throw new Error(`Could not find the LucidModel interface in ${declarations}`)
}

function classify(name: string): 'narrowed' | 'allowlisted' | 'intrinsic' | 'unclassified' {
  if ((NARROWED_MODEL_STATICS as readonly string[]).includes(name)) return 'narrowed'
  if (Object.hasOwn(ALLOWLISTED, name)) return 'allowlisted'
  if ((FUNCTION_INTRINSICS as readonly string[]).includes(name)) return 'intrinsic'
  return 'unclassified'
}

// @sol-invariant ISO-02 spec
test.group('ISO-02 the narrowed list is closed against Lucid', () => {
  test('every own static of BaseModel is narrowed, allowlisted or an intrinsic', ({ assert }) => {
    const unclassified = Object.getOwnPropertyNames(BaseModel).filter(
      (name) => classify(name) === 'unclassified'
    )
    assert.deepEqual(
      unclassified,
      [],
      `Lucid's BaseModel carries statics ISO-02 has not classified: ${unclassified.join(', ')}. ` +
        `Narrow it in src/models/unpublished/narrowed_statics.ts if it reaches a row, or allowlist ` +
        `it in this file with the reason it does not.`
    )
  })

  test('every key of the LucidModel interface is narrowed, allowlisted or an intrinsic', ({
    assert,
  }) => {
    // The TYPE side, which is the surface ISO-02's statement names and the one a narrowing has to be
    // assignable to. It is read from the installed declarations with the checker rather than by
    // matching text, so a member moved into a base interface is still found.
    const unclassified = lucidModelKeys().filter((name) => classify(name) === 'unclassified')
    assert.deepEqual(
      unclassified,
      [],
      `Lucid's LucidModel interface declares members ISO-02 has not classified: ` +
        `${unclassified.join(', ')}.`
    )
  })

  test('every narrowed name EXISTS on Lucid, so the list has no dead entries', ({ assert }) => {
    // The other direction, and the cheaper half to forget. A name that Lucid removed would keep its
    // `declare static` line forever, narrowing nothing while reading as a control, which is the
    // inert shape this repository counts. The two assertions together make the list exactly Lucid's
    // row-reaching surface rather than a superset of it.
    const keys = new Set([...Object.getOwnPropertyNames(BaseModel), ...lucidModelKeys()])
    const dead = NARROWED_MODEL_STATICS.filter((name) => !keys.has(name))
    assert.deepEqual(dead, [], `narrowed names Lucid no longer has: ${dead.join(', ')}`)
  })

  test('every narrowed name is narrowed to never on the base class and still inherited', ({
    assert,
  }) => {
    // THE RUNTIME HALF, AND IT IS THE ONE THE EMIT MUTANT BREAKS. `declare` means nothing is emitted,
    // so the subclass has no own property and the inherited function is the one `forTenant` reaches:
    // the step 0c probe observed `Customer.query === BaseModel.query`, and this asserts the same
    // identity for all twenty-two. Drop `declare` from a line and the own property appears, the
    // identity fails, and this test goes red beside `check-emitted-statics.mjs`.
    for (const name of NARROWED_MODEL_STATICS) {
      assert.isFalse(
        Object.hasOwn(TenantBackofficeModel, name),
        `${name} is an own static of TenantBackofficeModel, which means its declare was dropped`
      )
      assert.strictEqual(
        (TenantBackofficeModel as unknown as Record<string, unknown>)[name],
        (BaseModel as unknown as Record<string, unknown>)[name],
        `${name} no longer resolves to Lucid's own implementation`
      )
    }
  })

  test('the allowlist carries a written reason for every name in it and nothing else', ({
    assert,
  }) => {
    // A reason that is empty, or a name allowlisted that is also narrowed, would make the
    // classification above pass while saying nothing. The second check is the one that matters: with
    // both, `classify` answers `narrowed` first and the allowlist entry would be invisible.
    for (const [name, reason] of Object.entries(ALLOWLISTED)) {
      assert.isAbove(reason.length, 20, `the reason for ${name} is too short to be one`)
      assert.notInclude(
        [...NARROWED_MODEL_STATICS],
        name,
        `${name} is both narrowed and allowlisted, so one of the two is unread`
      )
    }
  })

  test('the list is sorted and has no duplicates, so a diff on it is readable', ({ assert }) => {
    const names = [...NARROWED_MODEL_STATICS]
    assert.deepEqual(names, [...names].sort(), 'NARROWED_MODEL_STATICS is not sorted')
    assert.lengthOf(new Set(names), names.length, 'NARROWED_MODEL_STATICS has a duplicate')
  })
})
// @sol-invariant-end ISO-02
