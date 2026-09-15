# Step 0c probe: ISO-02 narrowing and plane declaration against the real Lucid 22

Date: 2026-09-15. Everything below was run in this directory,
`C:/Users/abdou/AppData/Local/Temp/claude/c--LASAGNA/4cc45abc-ca5d-4152-9861-e9e69c454155/scratchpad/tsprobe-lucid/`.
Nothing under `C:\LASAGNA` was touched; `git -C c:/LASAGNA status --short` before and after shows the same three
lines (` M .gitignore`, `?? .ignore`, `?? .mcp.json`).

Every claim marked **Observed** was produced by a command whose exit code and output are recorded here and in
`out/`. Claims marked **Read** were read from files in `node_modules/` and carry a `path:line`. Nothing was taken
from published documentation; lucid.adonisjs.com was not fetched.

## 0. Environment

| Item | Value |
| --- | --- |
| Node | v24.15.0 |
| npm | 11.12.1 |
| Install command | `npm install --no-audit --no-fund typescript@5.9.3 @adonisjs/lucid@22 @adonisjs/core@7 luxon @types/luxon reflect-metadata` |
| Install result | **Observed:** `added 184 packages in 3m`, exit 0, no peer warning printed |
| typescript | 5.9.3 |
| @adonisjs/lucid | **22.4.2** |
| @adonisjs/core | 7.5.0 |
| luxon / @types/luxon | 3.7.2 / 3.7.5 |
| reflect-metadata | 0.2.2 |
| Peers lucid names | `@adonisjs/assembler`, `@adonisjs/core`, `@vinejs/vine`, `luxon`; **Read:** `peerDependenciesMeta` marks assembler, vine and luxon `optional: true` (`@adonisjs/lucid/package.json`). Assembler and vine were not installed and nothing demanded them. |
| package.json | `"type": "module"` was set after `npm init -y` so that `module: NodeNext` emits ESM and the emitted files run under `node`. |

Registry, **Observed** with `npm view @adonisjs/lucid dist-tags --json` and `versions --json` and `time --json`:
`latest` is `22.4.2` (published 2026-04-05T09:22:26Z), `next` is `22.0.0-next.9`, 186 versions in total, and the
highest version is 22.4.2. **There is no @adonisjs/lucid 23.** The installed 22.4.2 is the current release.

`tsconfig.json` (sol's flags, shared by every probe through `extends`):

```json
{
  "compilerOptions": {
    "strict": true, "noUncheckedIndexedAccess": true, "exactOptionalPropertyTypes": true,
    "experimentalDecorators": true, "emitDecoratorMetadata": true, "useUnknownInCatchVariables": false,
    "target": "ES2022", "module": "NodeNext", "moduleResolution": "NodeNext",
    "skipLibCheck": true, "outDir": "dist", "rootDir": "src", "declaration": false, "sourceMap": false
  },
  "include": ["src/**/*.ts"]
}
```

Each probe has its own `tsconfig.<probe>.json` (`extends: ./tsconfig.json`, `files: [src/<probe>.ts]`,
`outDir: dist/<probe>`) so that each exit code is its own measurement. All compiles were run as
`node node_modules/typescript/bin/tsc -p tsconfig.<probe>.json`. tsc's exit codes: 0 is success, 2 is
"diagnostics present, outputs generated" (emit is on, so errors still emit).

## 1. What the real BaseModel is

**Read:** `node_modules/@adonisjs/lucid/build/src/orm/base_model/index.d.ts:2` is
`export declare const BaseModel: LucidModel;`. `BaseModel` is a **const typed as the `LucidModel` interface**, not a
class with `static` members. Its static surface is the interface's, in
`node_modules/@adonisjs/lucid/build/src/types/model.d.ts`: `create` 694, `createMany` 702, `find` 710,
`findOrFail` 714, `findBy` 718 and 722, `findByOrFail` 726 and 730, `findManyBy` 734 and 738, `first` 742,
`firstOrFail` 746, `findMany` 750, `firstOrNew` 755, `firstOrCreate` 759, `updateOrCreate` 763,
`fetchOrCreateMany` 773, `updateOrCreateMany` 777, `all` 781, `query` 785, `truncate` 794, and the construct
signature `new (): LucidRow` at 795. A subclass `class X extends BaseModel` gets that interface as its static
side, and `declare static query: never` on the subclass typechecks because `never` is assignable to every member
type (TypeScript checks that the derived static side extends the base static side).

**Observed at runtime:** `node --input-type=module -e "import { BaseModel } from '@adonisjs/lucid/orm'; ..."` prints
`BaseModel.query typeof: function`. The ORM loads standalone without a booted application, which is what let the
emitted probes be executed rather than only read.

## 2. Probe A: the ISO-02 narrowing in its `declare` form

File: `src/a_iso02_declare.ts`. `TenantBackofficeModel extends BaseModel` declares **eighteen** statics as
`declare static <name>: never` (`query`, `find`, `findOrFail`, `findBy`, `findByOrFail`, `findMany`, `findManyBy`,
`first`, `firstOrFail`, `all`, `create`, `createMany`, `firstOrNew`, `firstOrCreate`, `updateOrCreate`,
`updateOrCreateMany`, `fetchOrCreateMany`, `truncate`). `Customer extends TenantBackofficeModel` carries
`@column({ isPrimary: true }) declare id: number` and `@column() declare email: string`. The control is
`CentralModel extends BaseModel {}` with `Plan extends CentralModel`.

| Command | Exit | Notes |
| --- | --- | --- |
| `tsc -p tsconfig.a_iso02_declare.json` | **0** | All eighteen `declare static ...: never` compile against the real base. Eight `@ts-expect-error` lines (`Customer.query()`, `.find(1)`, `.findOrFail(1)`, `.create({...})`, `.all()`, `.findBy(...)`, `.first()`, `.updateOrCreate(...)`) are all consumed; an unconsumed one would be TS2578 and exit 2. |
| `grep -c -E '^\s*static query' dist/a_iso02_declare/a_iso02_declare.js` | prints **0** | |
| `node dist/a_iso02_declare/a_iso02_declare.js` | **0** | output below |

Emitted class body, **Observed** (`awk` over the emitted file):

```js
export class TenantBackofficeModel extends BaseModel {
}
```

Runtime output, **Observed**:

```
declare-form: typeof Customer.query = function
declare-form: typeof Customer.find  = function
declare-form: typeof Plan.query     = function
declare-form: Customer.query === BaseModel.query ? true
```

Also **Observed** to compile in the same file (exit 0 covers them):

- The central control is fully typed: `const q: ModelQueryBuilderContract<typeof Plan, Plan> = Plan.query()`,
  `const one: Plan | null = await Plan.find(1)`, `const many: Plan[] = await Plan.all()`,
  `const made: Plan = await Plan.create({ name: 'free' })`.
- The sanctioned route typechecks: a stub `forTenant(scope).query<M extends LucidModel>(model: M)` accepts
  `Customer`. `typeof Customer` with `query: never` still satisfies `LucidModel`, because `never` is assignable to
  the interface's method type.
- **The instance path is not narrowed.** `await c.save()` and `await c.delete()` on a `Customer` compile. They
  reach the adapter through `Customer.$adapter`, not through any static the narrowing touched.

What the runtime output says about the mechanism: the `declare` narrowing is **type-level only**. At runtime
`Customer.query` is the very same function object as `BaseModel.query`. A JavaScript caller, an `as any`, or a
`.call(Customer)` reaches it. ISO-02's fail posture "Compile failure" holds for TypeScript call sites in the
program tsc sees and for nothing else; the runtime seal in the adapter is what stands behind everyone else.

### 2b. The mutant: the same narrowing without `declare`

File: `src/a_iso02_mutant.ts`. `TenantBackofficeModelMutant extends BaseModel` with five statics written
`static query: never` (no `declare`), plus `find`, `findOrFail`, `create`, `all`.

| Command | Exit | Notes |
| --- | --- | --- |
| `tsc -p tsconfig.a_iso02_mutant.json` | **0** | Identical typecheck. `strictPropertyInitialization` does not look at statics. The two `@ts-expect-error` lines on `CustomerMutant.query()` and `.find(1)` are consumed exactly as in the declare form. **tsc cannot tell the mutant from the original.** |
| `grep -n -E '^\s*static (query\|find\|findOrFail\|create\|all)\b' dist/a_iso02_mutant/a_iso02_mutant.js` | | prints lines **21 to 25** below |
| `grep -c -E '^\s*static query' dist/a_iso02_mutant/a_iso02_mutant.js` | prints **1** | |
| `node dist/a_iso02_mutant/a_iso02_mutant.js` | **0** | output below |

Emitted class body, **Observed**:

```js
export class TenantBackofficeModelMutant extends BaseModel {
    static query;
    static find;
    static findOrFail;
    static create;
    static all;
}
```

Runtime output, **Observed**:

```
mutant-form: typeof CustomerMutant.query = undefined
mutant-form: typeof CustomerMutant.find  = undefined
mutant-form: own property "query" on TenantBackofficeModelMutant ? true
mutant-form: direct CustomerMutant.query() threw: CustomerMutant.query is not a function
mutant-form: sanctioned route threw: model.query is undefined: the mutant erased the inherited static
```

The mutant destroys the sanctioned route as well as the forbidden one: `forTenant(scope).query(Customer)` calls
the model's inherited `query` under the hood, and under `useDefineForClassFields` (on by default at ES2022) the
emitted `static query;` defines an own property `undefined` that shadows the inherited function. The
CONTEXT.md verified fact ("`static query: never` on a subclass EMITS `static query;` and assigns `undefined`")
is confirmed against the real base, and the consequence is now measured: the type assertions stay green, the
compile stays green, and every query through the model breaks at runtime.

### 2c. Probe A2: the erased-static-side spelling

ISO-02's inexpressibility field says "A method Lucid adds in a future version arrives already unavailable, rather
than arriving outside a regular expression nobody updates." A per-name `declare static X: never` list cannot
deliver that sentence: it is an enumeration, in a type rather than a regex, and a static Lucid adds tomorrow is
inherited and callable. One spelling can deliver it, so it was compiled too. File: `src/a2_erased_statics.ts`.

```ts
export const TenantModelBase = BaseModel as unknown as new () => LucidRow
export class Customer extends TenantModelBase {
  static plane = 'tenant' as const
  @column({ isPrimary: true }) declare id: number
  @column() declare email: string
}
```

and, for the schema-class case, a mixin that returns its class as
`TenantModelClass<InstanceType<T>> = (new () => Row) & { readonly plane: 'tenant' }`:

```ts
export class Order extends compose(OrderSchema, TenantPlaneErased) {}
```

| Command | Exit | Notes |
| --- | --- | --- |
| `tsc -p tsconfig.a2_erased_statics.json` | **0** | `@ts-expect-error` consumed on `Customer.query()`, `.find(1)`, `.create(...)`, **and on `Customer.someStaticLucidAddsNextYear()`**, all TS2339 "Property does not exist on type 'typeof Customer'". Same on `Order.query()`, `Order.findOrFail(1)`. The `@column` decorators typecheck on the erased class. |
| `grep -c -E '^\s*static query' dist/a2_erased_statics/a2_erased_statics.js` | prints **0** | The emitted line 26 is `export const TenantModelBase = BaseModel;` and line 27 `export class Customer extends TenantModelBase {`. |
| `node dist/a2_erased_statics/a2_erased_statics.js` | **0** | `typeof Customer.query = function (runtime untouched)`, `Customer.plane = tenant \| Order.plane = tenant`, `Order prototype chain: TenantPlaned, then OrderSchema`, `Order.$columns at runtime = ["id","total"]` |

Costs, all **Observed** in the same compile:

- `Order.$columns` is a TS2339 too: erasing the static side erases the generated schema class's own statics along
  with Lucid's. A refinement `TenantModelClass<Row, Cols>` that keeps `$columns` is straightforward but was not
  compiled here.
- `typeof Customer` no longer satisfies `LucidModel`. Every sol API that takes a tenant model class must take
  `TenantModelClass<Row>` and widen with one cast inside the choke (`model as unknown as LucidModel`); the probe's
  `forTenant(scope).query(Order)` does exactly that and compiles.
- The instance path (`save`, `delete`, relations) is untouched by either spelling.

## 3. Probe B: schema classes in the installed @adonisjs/lucid 22.4.2

The generator exists. It is not opt-in. Its base class is not configurable. All of the following is **Read** from
the installed build; nothing was inferred from documentation.

### 3a. Commands (`node_modules/@adonisjs/lucid/build/commands/commands.json`)

- `schema:generate`: "Generate schema classes for all the tables in your database", flags `--connection`/`-c`,
  `--compact-output`, `options.startApp: true`, file `schema_generate.js`.
- `schema:dump`: "Dump the database schema to a SQL file", flags `--connection`, `--path`, `--prune`.
- `migration:run`, `migration:rollback`, `migration:reset`, `migration:refresh` each carry a boolean flag
  `schemaGenerate` (`--schema-generate`, `showNegatedVariantInHelp: true`, **`default: true`**) described as
  "Generate schema classes after migrating the database" (or after rollback, reset, refresh).
- `make:model`, `make:migration`, `make:factory`, `make:seeder`, `db:seed`, `db:truncate`, `db:wipe`,
  `migration:fresh`, `migration:status` are the rest. Fifteen commands in total.

### 3b. The trigger (`build/commands/migration/run.js`)

Line 36: `schemaGenerate = true;`. Lines 66 to 73:

```js
async generateSchemaClasses() {
    if (this.schemaGenerate === false || this.app.inProduction) {
        return;
    }
    const generate = await this.kernel.exec('schema:generate', this.getArgs());
    ...
```

Every migration command outside production regenerates the schema classes unless `--no-schema-generate` is passed.

### 3c. The command (`build/commands/schema_generate.js`)

- `if (managerConnection.config.schemaGeneration?.enabled === false) { this.logger.info('Schema generation is disabled'); return; }`
  Only an explicit `false` disables it; absent means enabled.
- `const outputPath = managerConnection.config.schemaGeneration?.outputPath ?? './database/schema.ts';`
- `schemas` is `['public']` unless the connection config has a `searchPath`, in which case that array is used.
- `excludeTables` always contains the migrations table and its `_versions` companion, plus whatever the config adds.
- `rulesPaths` are imported through `app.importDefault` and merged into the builder's rules.

### 3d. The config surface (`build/src/types/database.d.ts:285`)

```ts
schemaGeneration?: Partial<Pick<OrmSchemaGeneratorConfig, 'enabled' | 'outputPath' | 'rulesPaths' | 'excludeTables'>>;
```

`OrmSchemaGeneratorConfig` (`build/src/types/schema_generator.d.ts`) has `enabled?` (documented `@default true`),
`connectionName?`, `excludeTables?`, `schemas?`, `outputPath`, `rulesPaths?`. `SchemaRules` has `types`,
`columns`, `tables[name].{types, columns, skipColumns, primaryKey}` and `primaryKey`. A rule can change a column's
`tsType`, its `decorators` (name and args), its `imports`, and which column is the primary key.
**No field anywhere names a base class, an `extends` target, an import source for the base, or a class-name
template.**

### 3e. The class writer (`build/src/orm/schema_generator/builder.js`)

Line 184, inside `generateTableSchema`, is a string literal:

```js
`export class ${className}Schema extends BaseModel {`,
`  static $columns = [${schema.map((k) => `'${k.propertyName}'`).join(', ')}] as const`,
`  $columns = ${className}Schema.$columns`,
schema.map((k) => k.column).join('\n'),
'}',
```

Line 198, inside `generateSchemas`: `importsBag.add({ source: '@adonisjs/lucid/orm', namedImports: ['BaseModel', 'column'] });`.
Each column is emitted as `  @column(...)\n  declare <property>: <tsType>`. `className` is
`pascalCase(singular(tableName))`. The whole file is written by `generator.js` under the header
"This file is automatically generated / DO NOT EDIT manually / Run "node ace migration:run" command to re-generate
this file". **The base class is `BaseModel` by string constant.** The only way to change it is to post-process
the generated file, which the header forbids and the next migration undoes.

### 3f. The scaffold (`build/stubs/make/model/main.stub`)

```
import { {{ modelSchemaName }} } from '#database/schema'

export default class {{ modelName }} extends {{ modelSchemaName }} {
}
```

`make:model` in 22.4.2 produces a class that **extends the generated schema class**, unconditionally: with
`schemaGeneration.enabled: false` the scaffold still emits `extends CustomerSchema` against a file that does not
exist. `make_model.js` has no mention of `schema` and no branch on the config. The stub is rendered through
`codemods.makeUsingStub(stubsRoot, 'make/model/main.stub', ...)` (line 72), which is the framework's stub path;
@adonisjs/core 7.5.0 ships an `eject` command whose description is "Copy scaffolding stubs from a package to your
application for customization. Stubs are templates used by make:* commands" (`core/build/commands/eject.js:21-25`).
So a per-application override of what `make:model` writes exists, as a template the app owns, and it is not a
Lucid configuration value.

### 3g. Can a model still extend `BaseModel` directly?

Yes. **Observed:** Probe A's `CentralModel extends BaseModel {}` and `Plan extends CentralModel` compile and their
static surface is fully typed; nothing in the types or the runtime requires a schema class. The schema class is
the scaffold's default, not a requirement of the ORM.

### 3h. The D.8 unknowns, answered

| Question (audit section D item 8) | Answer | Evidence |
| --- | --- | --- |
| Is the generated schema class's base configurable? | **No.** | `builder.js:184` string literal; `builder.js:198` hardcoded import; no field in `SchemaRules` or `schemaGeneration` names a base. |
| Is generation opt-in? | **No, it is opt-out.** Default on; auto-run after every migration command outside production; disabled only by `schemaGeneration.enabled: false` or `--no-schema-generate`. | `schema_generate.js` (`=== false` check), `migration/run.js:36,66-73`, `commands.json` (`default: true` on four commands). |
| May a model still extend `BaseModel` directly? | **Yes.** | Probe A compiles and runs `Plan extends CentralModel extends BaseModel`. The `make:model` scaffold does not do this, but nothing forbids it. |
| Is there a later major that changes any of this? | **No later major exists.** `latest` is 22.4.2. | `npm view` output, section 0. |

Consequence for decision 4: the sentence "if the generator makes the base class configurable, the generator config
is the answer and the mixin is unnecessary" resolves to its negative branch. **The mixin form is necessary**, and
because `make:model` writes `extends XSchema` by default, the mixin form is the **default** authoring shape of a
Lucid 22 application, with the three thin base classes as the exception for models that do not use schema classes.

## 4. Probe C: the mixin form and what forces a plane

`compose` **Read:** `@adonisjs/core/build/src/helpers/main.d.ts:40` re-exports `compose` from `@poppinss/utils`
(`@poppinss/utils/build/src/compose.d.ts:12-20`, overloads for one to nine mixins, `compose(superclass, mixin)`
returning the mixin's return type). `NormalizeConstructor` **Read:** `@adonisjs/core/build/types/helpers.d.ts:21`
re-exports it from `@poppinss/utils/types`; defined at `@poppinss/types/build/src/base.d.ts:36` as
`Omit<T, 'constructor'> & { new (...args: any[]): InstanceType<T> }`. Both import paths resolve under NodeNext.

### 4a. The mixin over a generated-looking schema class (`src/c_mixin.ts`)

The schema classes are written exactly as `builder.js` emits them (`static $columns = [...] as const`,
`$columns = XSchema.$columns`, decorated `declare` fields). The mixin:

```ts
export function TenantPlane<T extends NormalizeConstructor<typeof BaseModel>>(superclass: T) {
  class TenantPlaned extends superclass {
    static plane = 'tenant' as const
    declare static query: never
    declare static find: never
    // ... findOrFail, findBy, first, all, create, createMany, updateOrCreate
  }
  return TenantPlaned
}
export class Customer extends compose(CustomerSchema, TenantPlane) {}
export class Plan extends compose(PlanSchema, CentralPlane) {}
export class NoPlane extends OrderSchema {}
```

| Command | Exit | Notes |
| --- | --- | --- |
| `tsc -p tsconfig.c_mixin.json` | **0** | `const planeOfCustomer: 'tenant' = Customer.plane` compiles; `Customer.query()` and `Customer.find(1)` are TS2349 (consumed): **the `never` narrowing survives `compose`**, because the mixin's static side intersects with `T`'s and `never & F` is `never`. `Plan.find(1)` on the central mixin returns `Promise<Plan \| null>`. |
| `grep -n -E '^\s*static (...)' dist/c_mixin/c_mixin.js` | | lines 59 `static plane = 'tenant';` and 65 `static plane = 'central';` only; no `static query` line (count 0) |
| `node dist/c_mixin/c_mixin.js` | **0** | output below |

Emitted mixin, **Observed**:

```js
export function TenantPlane(superclass) {
    class TenantPlaned extends superclass {
        static plane = 'tenant';
    }
    return TenantPlaned;
}
```

Runtime, **Observed**:

```
mixin-form: Customer.plane = tenant | Plan.plane = central
mixin-form: NoPlane.plane  = undefined
mixin-form: typeof Customer.query = function (declare form leaves the inherited function in place)
mixin-form: Customer instanceof chain: TenantPlaned -> CustomerSchema
mixin-form: Customer.$columns = ["email","id"]
```

The composed model keeps the schema class's `$columns` at both the type and the runtime level, keeps the
instance-side column types, and carries the plane as a real runtime value an adapter can read.

### 4b. Spellings that make "no plane declared" a compile error

All three were **Observed** in `src/c_mixin.ts` (exit 0 with the error consumed by `@ts-expect-error`) and the
first also unsuppressed in `src/c_noplane_negative.ts`:

1. **A generic constraint at a choke.** `registerModel<T extends LucidModel & { readonly plane: Plane }>(model: T)`.
   `registerModel(Customer)` and `registerModel(Plan)` compile. `registerModel(NoPlane)` fails.
   `tsc -p tsconfig.c_noplane_negative.json` exits **2** with:

   ```
   src/c_noplane_negative.ts(25,15): error TS2379: Argument of type 'typeof NoPlane' is not assignable to parameter of type 'PlaneDeclaredModel' with 'exactOptionalPropertyTypes: true'. Consider adding 'undefined' to the types of the target's properties.
     Property 'plane' is missing in type 'typeof NoPlane' but required in type '{ readonly plane: Plane; }'.
   ```

   Note the code: under `exactOptionalPropertyTypes` it is **TS2379**, not TS2345. The message still names the
   missing `plane`. A mutant description should quote the message rather than a code.
2. **A `satisfies` on the registration list.** `export const models = [Customer, Plan] satisfies readonly PlaneDeclaredModel[]`
   compiles; `[Customer, NoPlane] satisfies readonly PlaneDeclaredModel[]` is **TS2375** with the same
   "Property 'plane' is missing in type 'typeof NoPlane'" message (**Observed** unsuppressed in
   `src/c_codes_negative.ts`, line 24).
3. **An annotated assignment.** `const x: PlaneDeclaredModel = NoPlane` is **TS2375** as well (**Observed**
   unsuppressed, `src/c_codes_negative.ts` line 27). Same force as 1, one model at a time.

The erased-static-side accesses of section 2c were also compiled unsuppressed in the same file: `Customer.query()`,
`Customer.someStaticLucidAddsNextYear()` and `Customer.$columns` are each **TS2339** "Property '...' does not exist
on type 'typeof Customer'" (lines 38 to 40). `tsc -p tsconfig.c_codes_negative.json` exits **2** with exactly those
five diagnostics (`out/tsc.c_codes_negative.txt`). One footgun met while writing that file: a block-comment line
that begins with the literal directive text `@ts-expect-error` is read by tsc as a directive and, finding no error
on the next line, reports TS2578 "Unused '@ts-expect-error' directive". Golden text that quotes the directive must
not start a comment line with it.

Common shape: the static side of a class is checked **only where the class is passed as a value**. TypeScript has
no `implements` for the static side and no `abstract static`. So the force lives at a choke every model passes
through (registration, a discovery list, the adapter's accept signature), and never on the base class.

### 4c. Spellings that do NOT force a plane

| Spelling | File | tsc exit | Runtime value of `.plane` | What it means |
| --- | --- | --- | --- | --- |
| `abstract static plane: Plane` on an abstract base | `src/c_abstract_static.ts` | **2**, `error TS1243: 'static' modifier cannot be used with 'abstract' modifier.` | not reached | **The spelling does not exist in TypeScript 5.9.** ISO-01's mechanism and the audit's "an abstract static already gives ISO-01" both name it. |
| `static plane: Plane` (no initializer) on the base, subclass silent | `src/c_static_uninitialized.ts` (`ForgotPlaneA`) | **0** | `undefined` | Typed `Plane`, is `undefined`. The compiler performs the R6 conflation itself. Emits `static plane;` (line 22). |
| `declare static plane: Plane` on the base, subclass silent | same (`ForgotPlaneB`) | **0** | `undefined` | Same conflation, no emit. |

### 4d. The emit hazard on the plane, same shape as the ISO-02 mutant

**Observed** in `src/c_static_uninitialized.ts` (exit 0) and its run:

```
uninit-form: CustomerShadowed.plane = undefined (mixin set tenant; subclass re-declared without declare)
uninit-form: CustomerDeclared.plane = tenant (mixin set tenant; subclass re-declared WITH declare)
```

`class CustomerShadowed extends compose(CustomerSchema, TenantPlane) { static plane: 'tenant' }` emits
`static plane;` (line 56 of the emitted file) and shadows the mixin's `'tenant'` with `undefined`, while the type
still says `'tenant'`. The `declare` form keeps the value. A redundant type-only re-declaration is the whole
defect, tsc is green either way, and only an emit scan or a runtime read catches it.

## 5. Exact command ledger

```
cd .../scratchpad/tsprobe-lucid
npm init -y                                                              # exit 0
npm install --no-audit --no-fund typescript@5.9.3 @adonisjs/lucid@22 @adonisjs/core@7 luxon @types/luxon reflect-metadata
                                                                         # exit 0, "added 184 packages in 3m"
npm ls --depth=0                                                         # versions in section 0
npm view @adonisjs/lucid dist-tags --json                                # latest 22.4.2, no 23
node node_modules/typescript/bin/tsc -p tsconfig.a_iso02_declare.json    # exit 0
node node_modules/typescript/bin/tsc -p tsconfig.a_iso02_mutant.json     # exit 0
node node_modules/typescript/bin/tsc -p tsconfig.c_mixin.json            # exit 0
node node_modules/typescript/bin/tsc -p tsconfig.c_noplane_negative.json # exit 2, TS2379 "Property 'plane' is missing"
node node_modules/typescript/bin/tsc -p tsconfig.c_abstract_static.json  # exit 2, TS1243
node node_modules/typescript/bin/tsc -p tsconfig.c_static_uninitialized.json  # exit 0
node node_modules/typescript/bin/tsc -p tsconfig.a2_erased_statics.json  # exit 0
node node_modules/typescript/bin/tsc -p tsconfig.c_codes_negative.json   # exit 2, TS2375 x2 (satisfies, annotated assignment), TS2339 x3 (erased side)
grep -c -E '^\s*static query' dist/a_iso02_declare/a_iso02_declare.js    # 0
grep -c -E '^\s*static query' dist/a_iso02_mutant/a_iso02_mutant.js      # 1
node dist/a_iso02_declare/a_iso02_declare.js                             # exit 0, typeof Customer.query = function
node dist/a_iso02_mutant/a_iso02_mutant.js                               # exit 0, typeof CustomerMutant.query = undefined, both routes throw
node dist/c_mixin/c_mixin.js                                             # exit 0, Customer.plane = tenant
node dist/c_static_uninitialized/c_static_uninitialized.js               # exit 0, three undefined planes, one tenant
node dist/a2_erased_statics/a2_erased_statics.js                         # exit 0, runtime untouched
```

Per-probe diagnostics are in `out/tsc.<probe>.txt`, exit codes in `out/exit.<probe>.txt`, runtime output in
`out/run.<probe>.txt`, runtime exit codes in `out/runexit.<probe>.txt`. A first run of the emitted files crashed
because the `@ts-expect-error` call lines sat at module top level and executed; they were moved into functions
that are never called (`typeAssertionsNeverCalled*`) so the compiler sees them and the runtime does not. The
first grep counted a docblock comment that contained the words `static query`; the comments were reworded and
the grep anchored to line start. Both corrections are in the source as it stands.

## 6. What the design must say differently

1. **ISO-01, `*Mechanism.*`** says "An abstract static on the base class, so a subclass that declares neither does
   not compile." That spelling is TS1243 in TypeScript 5.9.3 (section 4c). The force has to move to a choke that
   receives the class as a value: `registerModel<T extends LucidModel & { readonly scope: ... }>` or the discovery
   list's `satisfies`, with the discovery scan as the second control. The same holds for the plane in decision 4,
   and the audit's own sentence "an abstract static already gives ISO-01" (finding 4, recommendation) is wrong for
   the same reason. Fail posture stays "compile failure", but at the registration site, not at the class.
2. **ISO-02, `*Why the pattern becomes inexpressible.*`** says "A method Lucid adds in a future version arrives
   already unavailable." For a per-name `declare static X: never` list that is false: the list is an enumeration,
   and an unlisted static is inherited and callable (section 2c). Either the sentence goes and the block says
   honestly that the list is closed by a spec that diffs the declared names against `LucidModel`'s keys and
   `Object.getOwnPropertyNames(BaseModel)`, or the block adopts the erased-static-side spelling, which delivers the
   sentence at the cost that a tenant model class is a `TenantModelClass<Row>` and not a `LucidModel`, loses the
   schema class's `$columns` from its type unless the type is refined to keep it, and needs one cast inside
   `forTenant`.
3. **ISO-02, `*Fail posture.*`** "Compile failure" is true for TypeScript call sites tsc sees and for nothing
   else: at runtime `Customer.query === BaseModel.query` (section 2). The block must say the narrowing is
   type-level and that the runtime seal on the adapter (decision 2's `options.client` verification and the
   connection-identity seals) is the posture for JavaScript callers, `as any`, and `.call(Model)`. The same
   applies to the instance path: `save()`, `delete()`, `refresh()` and relation queries are not statics and are
   not narrowed by any spelling; the adapter covers them or nothing does.
4. **ISO-02, `*Mutant.*` and `*Guard.*`** must add the emit mutant: drop `declare` and tsc stays at exit 0 while
   every query through the model, sanctioned or not, throws at runtime (section 2b). The compiler is not the guard
   for that mutant. The guard is a `scan` anchor on emitted JavaScript (`^\s*static (query|find|...)` must be empty
   under `packages/sol/.../models/`) or a `spec` that asserts `typeof TenantBackofficeModel.query === 'function'`
   and `typeof Customer.plane === 'string'`. The same scan covers the plane shadow mutant of section 4d.
5. **Decision 4 and finding 4** resolve on their negative branch: the generator's base is not configurable,
   generation is opt-out, and `make:model` scaffolds `extends XSchema` unconditionally (section 3). So the mixin
   form is necessary and is the default authoring shape; the three base classes are the convenience for models
   that do not use schema classes. `03-abi.md`'s `/models` row ("The three base classes and the mixins") should
   list the mixins first (`TenantPlane`, `BackofficePlane`, `CentralPlane`) and add the registration choke
   (`registerModel` or the `satisfies` list) as the thing that forces the plane, since neither the base classes
   nor the mixins can force it on their own. `06-isolation.md` section 1 must describe the Lucid 22 model shape
   (`class Customer extends compose(CustomerSchema, TenantPlane) {}`) rather than only inheritance.
6. **The plane static must be a value, never a declaration, in the mixin**: `static plane = 'tenant' as const`.
   `declare static plane` in a base is `undefined` at runtime while typed `Plane` (section 4c), and a subclass that
   re-declares `static plane: 'tenant'` without `declare` erases the value (section 4d). The design should say
   this in the mixin's block and put it under the same emit scan as item 4.
7. **The adapter's read of the plane must be total over `'tenant' | 'backoffice' | 'central' | undefined` and
   refuse `undefined`**, because two spellings tsc accepts produce `undefined` where the type says `Plane`
   (section 4c). This is the R6 shape the bundle exists to remove, and here the compiler is the one doing the
   conflating; a `switch` with `assertNever` over the three literals does not see the fourth value.
8. **Diagnostics in mutant text**: under `exactOptionalPropertyTypes` the choke failure is TS2379, not TS2345
   (section 4b). Mutant fields should quote the message ("Property 'plane' is missing") rather than a code, or the
   golden will drift on a compiler flag.
9. **An option worth recording**: because `make:model` is a framework stub that the `eject` command copies into
   the application for customisation (section 3f), sol's configure step can eject and patch that stub so that
   `make:model` writes `extends compose(XSchema, <Plane>)` and a chosen plane by default. That would make the
   omission hard to write, which is the brief's first principle, and it is a codemod on a template rather than a
   Lucid configuration, so the design should say so in those words.
10. **Facts the design may now state as read, not as general knowledge**: `BaseModel` is
    `declare const BaseModel: LucidModel`; the generator writes `database/schema.ts` by default under a
    "DO NOT EDIT" header and re-runs after every non-production migration command; `schemaGeneration` accepts
    `enabled`, `outputPath`, `rulesPaths`, `excludeTables` and nothing about the base; `compose` and
    `NormalizeConstructor` are at `@adonisjs/core/helpers` and `@adonisjs/core/types/helpers`.
