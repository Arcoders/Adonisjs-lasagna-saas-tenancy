/**
 * The packages ABI-08 and ABI-09 are proved against: hand-written declarations, sol-shaped, with no
 * compiler in the loop.
 *
 * WHY A MODULE OF ITS OWN. Two callers need the same fixtures and must not drift apart. The gate's
 * `--self-test` plants each defect `03-abi.md` lists for the two invariants and watches the run go red,
 * and the gate itself runs four of these fixtures on EVERY run before it judges a real package, the
 * canary ABI-08's mechanism requires, because a self-test that proves the judgement against one
 * api-extractor says nothing about the one installed today. A canary built from its own copy of the
 * fixtures would be a second, weaker reading of the same question, which is the worst finding this
 * repository has recorded about its own instruments.
 *
 * WHAT A FIXTURE IS. A package directory holding `build/src/**` declarations, one api-extractor config
 * per `exports` key, a `tsconfig.json` whose program is those declarations, the owner map ABI-08 judges
 * by, and its own layout table, because the owner map is held against the layout table its package
 * names and a fixture that borrowed sol's would be judged against a document it does not match. The
 * barrels are generated the way MFT-07 reads them, one `export *` line per direct child of the entry's
 * directory, so a fixture cannot publish a module by accident.
 *
 * Tool, not a guard: `guards.register.mjs` carries it as such, and the gate's stamp digests it, so a
 * change here owes the self-test a run like a change to the gate does.
 */
import { writeFileSync, mkdirSync, rmSync, readdirSync, readFileSync } from 'node:fs'
import { join, dirname, posix } from 'node:path'
import { createRequire } from 'node:module'

/** The barrel entries of the base fixture, in the order their configs are written. */
export const XE_ENTRIES = ['.', './types', './isolation', './plugin', './sdk']

/** Where a barrel entry's directory is, in source space. */
const dirOfEntry = (key) => (key === '.' ? 'src' : `src/${key.slice(2)}`)

/** The golden file name the gate's own naming would give an entry of a package named `@fx/sol`. */
export const xeGolden = (key) => (key === '.' ? 'sol.api.md' : `sol.${key.replace(/^\.\//, '').replace(/\//g, '-')}.api.md`)

/** The config file name for an exports key, the rule `check-api-entry-coverage.mjs` enforces. */
export const xeConfigName = (key) => (key === '.' ? 'api-extractor.json' : `api-extractor.${key.replace(/^\.\//, '').replace(/\//g, '-')}.json`)

/**
 * The base fixture. Three cross-entry references, each in a different position, and nothing a host
 * could not name: `/isolation` takes `/types`' contract, `/sdk` takes `/plugin`'s exception in a
 * parameter and in class heritage, and `.` takes `/plugin`'s capabilities in a type argument.
 */
export const XE_BASE = {
  'src/types/contracts.d.ts': `/** @public */
export type TenantMetadata = Record<string, unknown>;
/**
 * A tenant row as the kernel sees it.
 * @public
 */
export interface TenantModelContract<TMeta extends object = TenantMetadata> {
    id: string;
    schemaName: string;
    meta: TMeta;
}
`,
  'src/plugin/exceptions.d.ts': `/** @public */
export declare class PluginException extends Error {
    readonly code: string;
    constructor(code: string, message: string);
}
`,
  'src/plugin/capabilities.d.ts': `/** @public */
export interface LasagnaCapabilities {
    core: {
        version: number;
    };
}
`,
  'src/isolation/backoffice.d.ts': `import type { TenantModelContract } from '../types/contracts.js';
/** @public */
export declare function schemaOf(tenant: TenantModelContract): string;
`,
  'src/sdk/define_plugin.d.ts': `import type { PluginException } from '../plugin/exceptions.js';
/** @public */
export declare function describeFailure(error: PluginException): string;
`,
  'src/sdk/manifest_exception.d.ts': `import { PluginException } from '../plugin/exceptions.js';
/** @public */
export declare class ManifestException extends PluginException {
    constructor(message: string);
}
`,
  'src/tenancy.d.ts': `import type { LasagnaCapabilities } from './plugin/capabilities.js';
/** @public */
export declare function capability<K extends keyof LasagnaCapabilities>(caps: LasagnaCapabilities, name: K): LasagnaCapabilities[K];
`,
}

/** The three rows the base fixture's ledger must carry, as the gate renders them. */
export const XE_BASE_ROWS = [
  '| `.` | `LasagnaCapabilities` | `build/src/plugin/capabilities.d.ts` | `./plugin` |',
  '| `./isolation` | `TenantModelContract` | `build/src/types/contracts.d.ts` | `./types` |',
  '| `./sdk` | `PluginException` | `build/src/plugin/exceptions.d.ts` | `./plugin` |',
]

const HIDDEN_INTERNAL = { 'src/internal/hidden.d.ts': `/** @public */\nexport interface HiddenOptions {\n    verbose: boolean;\n}\n` }
const USES_HIDDEN_INTERNAL = {
  'src/isolation/uses_hidden.d.ts': `import type { HiddenOptions } from '../internal/hidden.js';\n/** @public */\nexport declare function withHidden(o: HiddenOptions): boolean;\n`,
}

/** The `@adonisjs/core` a fixture's augmentations target, with only the two classes they merge into. */
const ADONIS_CORE = {
  'node_modules/@adonisjs/core/package.json': JSON.stringify(
    { name: '@adonisjs/core', version: '7.0.0', type: 'module', exports: { './http': { types: './http.d.ts' } } },
    null,
    2
  ),
  'node_modules/@adonisjs/core/http.d.ts': `export declare class Router {\n    constructor();\n}\nexport declare class Request {\n    constructor();\n}\n`,
}

/** A second framework package, resolvable from the fixture and declared by nobody. */
const HTTP_SERVER = {
  'node_modules/@adonisjs/http-server/package.json': JSON.stringify(
    { name: '@adonisjs/http-server', version: '8.0.0', type: 'module', types: './index.d.ts', exports: { '.': { types: './index.d.ts' } } },
    null,
    2
  ),
  'node_modules/@adonisjs/http-server/index.d.ts': `export declare class Router {\n    constructor();\n}\n`,
}

/** A dependency that ships JavaScript and no declarations, and the `@types` twin that carries them. */
const LUXON = {
  'node_modules/luxon/package.json': JSON.stringify({ name: 'luxon', version: '3.5.0', type: 'module', main: './luxon.js', exports: { '.': './luxon.js' } }, null, 2),
  'node_modules/luxon/luxon.js': 'export class DateTime {}\n',
}
const TYPES_LUXON = {
  'node_modules/@types/luxon/package.json': JSON.stringify({ name: '@types/luxon', version: '3.4.2', types: './index.d.ts' }, null, 2),
  'node_modules/@types/luxon/index.d.ts': 'export declare class DateTime {\n    toISO(): string;\n}\n',
}

/** An enum package resolvable from the fixture and declared by nobody. */
const TENANT_MODES = {
  'node_modules/tenant-modes/package.json': JSON.stringify({ name: 'tenant-modes', version: '1.0.0', type: 'module', exports: { '.': { types: './index.d.ts' } } }, null, 2),
  'node_modules/tenant-modes/index.d.ts': 'export declare enum Mode {\n    A = "a",\n    B = "b"\n}\n',
}

/** A types package whose one file is a script, so its interface is a global of every program loading it. */
const TENANT_GLOBALS = {
  'node_modules/@types/tenant-globals/package.json': JSON.stringify({ name: '@types/tenant-globals', version: '1.0.0', types: './index.d.ts' }, null, 2),
  'node_modules/@types/tenant-globals/index.d.ts': 'interface TenantGlobal {\n    id: string;\n}\ndeclare const TENANT_GLOBAL_KEY: unique symbol;\n',
}

/** A published function typed by that global, with no import and no directive, as tsc emits it. */
const GLOBAL_REF = { 'src/types/global_ref.d.ts': `/** @public */\nexport declare function currentGlobal(): TenantGlobal;\n` }

/** A config that takes its messages from a base config instead of carrying its own. */
const extending = (cfg, base) => {
  const { messages, ...rest } = cfg
  return { extends: base, ...rest }
}

/** A base config whose one effect is to take one diagnostic out of every report that extends it. */
const disarmingBase = (id) =>
  JSON.stringify({ messages: { extractorMessageReporting: { 'ae-missing-release-tag': { logLevel: 'none' }, [id]: { logLevel: 'none', addToApiReportFile: false } } } }, null, 2)

/**
 * The Router and request augmentations as `20-execution.md`'s wave 2 item 7 requires them: one module `.`
 * owns, spelled against `@adonisjs/core/http`, every member typed by a name `.` publishes, and the module
 * that declares the request macro spec importing it with no clause so `/plugin` keeps reaching it.
 */
const AUGMENTED = {
  'src/http_augmentations.d.ts': `import '@adonisjs/core/http';
import type { RouteScopeMacro, RequestTenantMacro } from './route_scope.js';
declare module '@adonisjs/core/http' {
    interface Router {
        tenant: RouteScopeMacro;
    }
    interface Request {
        tenant: RequestTenantMacro;
    }
}
`,
  'src/route_scope.d.ts': `/** @public */
export type RouteScopeCallback = () => void;
/** @public */
export type RouteScopeMacro = (callback: RouteScopeCallback) => void;
/** @public */
export type RequestTenantMacro = () => string;
`,
  'src/plugin/request_macro.d.ts': `import '../http_augmentations.js';
/** @public */
export interface TenantRequestMacroSpec {
    name: string;
}
`,
}

/** The reach the owner map declares for {@link AUGMENTED}: the frozen tree's `.` and `/plugin` reached it. */
const AUGMENTED_REACH = { 'src/http_augmentations.ts': ['.', './plugin'] }

/** A package whose `client` subpath is a script of globals, loaded by a types directive, as `vite/client` is. */
const TENANT_ENV = {
  'node_modules/tenant-env/package.json': JSON.stringify({ name: 'tenant-env', version: '1.0.0', type: 'module', exports: { './client': { types: './client.d.ts' } } }, null, 2),
  'node_modules/tenant-env/client.d.ts': 'interface TenantEnv {\n    region: string;\n}\n',
}

/** The Router and request augmentations with one more Router member, keyed by `key` and typed by a published name. */
const augmentedWithKey = (importLine, key) =>
  `import '@adonisjs/core/http';\nimport type { RouteScopeMacro, RequestTenantMacro } from './route_scope.js';\n${importLine}declare module '@adonisjs/core/http' {\n    interface Router {\n        tenant: RouteScopeMacro;\n        [${key}]: RouteScopeMacro;\n    }\n    interface Request {\n        tenant: RequestTenantMacro;\n    }\n}\n`

/**
 * Every control a case can add to the base. A control carries any of: `files` (declarations, in source
 * space), `withhold` (modules no barrel lists), `moduleEntries` (exports keys that map to one module),
 * `barrelExtra` (a second directory a barrel reads), `owners` (the owner map's entries, replacing the
 * default), `layout` (the fixture's layout table, replacing the default), `augmentations` (the owner
 * map's reach table), `pkg` (fields merged into package.json, a null removing one), `nodeModules` (files
 * under the fixture's node_modules), `tsconfig` (compiler options, an undefined one removing the base's),
 * `configPatch` (a function of an exports key and its config, returning the config to write),
 * `extraFiles` (files beside the configs, by path from the package), `exportsPatch` (exports values
 * replacing the generated ones, by key), and `noOwnerMap`.
 */
export const XE_CONTROLS = {
  // ---- the closure, by declaration and at every depth
  hidden: {
    files: {
      'src/isolation/unpublished/hidden.d.ts': `export interface HiddenOptions {\n    verbose: boolean;\n}\n`,
      'src/isolation/backoffice.d.ts': `import type { TenantModelContract } from '../types/contracts.js';
import type { HiddenOptions } from './unpublished/hidden.js';
/** @public */
export declare function schemaOf(tenant: TenantModelContract, options?: HiddenOptions): string;
`,
    },
  },
  shadow: {
    files: {
      'src/isolation/unpublished/shadow.d.ts': `export interface LasagnaCapabilities {\n    shadow: true;\n}\n`,
      'src/isolation/shadow_user.d.ts': `import type { LasagnaCapabilities as ShadowCapabilities } from './unpublished/shadow.js';\n/** @public */\nexport declare function isShadow(caps: ShadowCapabilities): boolean;\n`,
    },
  },
  deep: {
    files: {
      'src/sdk/unpublished/deep.d.ts': `export interface Outer {\n    inner: Inner;\n}\n/** @internal */\nexport interface Inner {\n    depth: number;\n}\n`,
      'src/sdk/deep_user.d.ts': `import type { Outer } from './unpublished/deep.js';\n/** @public */\nexport declare function measure(o: Outer): number;\n`,
    },
  },
  deepCross: {
    files: {
      'src/types/unpublished/row_meta.d.ts': `export interface RowMeta {\n    createdBy: string;\n}\n`,
      'src/types/contracts.d.ts': `import type { RowMeta } from './unpublished/row_meta.js';
/** @public */
export type TenantMetadata = Record<string, unknown>;
/** @public */
export interface TenantModelContract<TMeta extends object = TenantMetadata> {
    id: string;
    schemaName: string;
    meta: TMeta;
    row: RowMeta;
}
`,
    },
  },
  threeBehind: {
    files: {
      'src/types/unpublished/layers.d.ts': `export interface LayerOne {\n    two: LayerTwo;\n}\nexport interface LayerTwo {\n    three: LayerThree;\n}\nexport interface LayerThree {\n    depth: 3;\n}\n`,
      'src/types/contracts.d.ts': `import type { LayerOne } from './unpublished/layers.js';
/** @public */
export type TenantMetadata = Record<string, unknown>;
/** @public */
export interface TenantModelContract<TMeta extends object = TenantMetadata> {
    id: string;
    schemaName: string;
    meta: TMeta;
    layers: LayerOne;
}
`,
    },
  },
  collision: {
    files: {
      'src/plugin/widget.d.ts': `/** @public */\nexport interface Widget {\n    plugin: true;\n}\n`,
      'src/sdk/widget.d.ts': `import type { Widget as PluginWidget } from '../plugin/widget.js';\n/** @public */\nexport interface Widget {\n    sdk: true;\n}\n/** @public */\nexport declare function wrap(w: PluginWidget): Widget;\n`,
    },
  },
  ghostbarrel: {
    files: {
      'src/ghost/secret.d.ts': `/** @public */\nexport interface SecretShape {\n    s: string;\n}\n`,
      'src/ghost/index.d.ts': `export * from './secret.js';\n`,
      'src/isolation/ghost_user.d.ts': `import type { SecretShape } from '../ghost/secret.js';\n/** @public */\nexport declare function reveal(s: SecretShape): string;\n`,
    },
  },
  homeLost: {
    files: { 'src/types/unrelated.d.ts': `/** @public */\nexport type Unrelated = string;\n` },
    withhold: ['src/types/contracts.d.ts'],
  },
  valuePositions: {
    files: {
      'src/isolation/registry.d.ts': `import { PluginException } from '../plugin/exceptions.js';\n/** @public */\nexport declare class IsolationFailure extends PluginException {\n}\n/** @public */\nexport type ExceptionCtor = typeof PluginException;\n`,
    },
  },
  uniqueSymbol: {
    files: {
      'src/sdk/unpublished/brand.d.ts': `export declare const kBrand: unique symbol;\n`,
      'src/sdk/branded.d.ts': `import { kBrand } from './unpublished/brand.js';\n/** @public */\nexport interface Branded {\n    readonly [kBrand]: true;\n}\n`,
    },
  },
  betaLeak: {
    files: {
      'src/sdk/beta.d.ts': `/** @beta */\nexport interface BetaThing {\n    b: number;\n}\n/** @public */\nexport declare function useBeta(x: BetaThing): number;\n`,
    },
  },
  namespaced: {
    files: {
      'src/sdk/unpublished/ns.d.ts': `export declare namespace Limits {\n    interface Window {\n        ms: number;\n    }\n}\n`,
      'src/sdk/limits_user.d.ts': `import type { Limits } from './unpublished/ns.js';\n/** @public */\nexport declare function windowOf(w: Limits.Window): number;\n`,
    },
  },
  betaCross: {
    files: {
      'src/types/shape.d.ts': `/** @beta */\nexport interface BetaShape {\n    b: number;\n}\n`,
      'src/isolation/use_shape.d.ts': `import type { BetaShape } from '../types/shape.js';\n/** @public */\nexport declare function useShape(s: BetaShape): number;\n`,
    },
  },
  moduleEntry: {
    files: {
      'src/providers/sol_provider.d.ts': `/** @public */\nexport interface ProviderOptions {\n    eager: boolean;\n}\n/** @public */\nexport default class SolProvider {\n    readonly options: ProviderOptions;\n    constructor(options: ProviderOptions);\n}\n`,
      'src/boot_options.d.ts': `import type { ProviderOptions } from './providers/sol_provider.js';\n/** @public */\nexport declare function describeBoot(o: ProviderOptions): string;\n`,
    },
    moduleEntries: { './providers/sol_provider': 'src/providers/sol_provider.d.ts' },
  },
  // A home that publishes the class only as its default binding: the referring golden prints the
  // class's own name, which no consumer can import from the home.
  defaultHome: {
    files: {
      'src/providers/sol_provider.d.ts': `/** @public */\nexport default class SolProvider {\n    constructor();\n}\n`,
      'src/provider_ref.d.ts': `import type SolProvider from './providers/sol_provider.js';\n/** @public */\nexport declare function providerOf(): SolProvider;\n`,
    },
    moduleEntries: { './providers/sol_provider': 'src/providers/sol_provider.d.ts' },
  },
  // The same home with the named export MFT-07 forces beside the default.
  defaultHomeNamed: {
    files: {
      'src/providers/sol_provider.d.ts': `/** @public */\ndeclare class SolProvider {\n    constructor();\n}\nexport default SolProvider;\nexport { SolProvider };\n`,
      'src/provider_ref.d.ts': `import type { SolProvider } from './providers/sol_provider.js';\n/** @public */\nexport declare function providerOf(): SolProvider;\n`,
    },
    moduleEntries: { './providers/sol_provider': 'src/providers/sol_provider.d.ts' },
  },
  // ---- the side door and its spellings
  sidedoorControl: { files: { ...HIDDEN_INTERNAL, ...USES_HIDDEN_INTERNAL } },
  sidedoor: { files: { ...HIDDEN_INTERNAL, ...USES_HIDDEN_INTERNAL, 'src/isolation/options.d.ts': `export type { HiddenOptions } from '../internal/hidden.js';\n` } },
  sidedoorRenamed: {
    files: {
      ...HIDDEN_INTERNAL,
      'src/isolation/uses_hidden.d.ts': `import type { IsolationOptions } from './options.js';\n/** @public */\nexport declare function withHidden(o: IsolationOptions): boolean;\n`,
      'src/isolation/options.d.ts': `export type { HiddenOptions as IsolationOptions } from '../internal/hidden.js';\n`,
    },
  },
  sidedoorNamespace: {
    files: {
      ...HIDDEN_INTERNAL,
      'src/isolation/uses_hidden.d.ts': `import type { internals } from './options.js';\n/** @public */\nexport declare function withHidden(o: internals.HiddenOptions): boolean;\n`,
      'src/isolation/options.d.ts': `export * as internals from '../internal/hidden.js';\n`,
    },
  },
  sidedoorNamespaceBare: { files: { ...HIDDEN_INTERNAL, 'src/isolation/options.d.ts': `export * as internals from '../internal/hidden.js';\n` } },
  sidedoorCrossEntry: { files: { 'src/isolation/types_again.d.ts': `export type { TenantModelContract } from '../types/contracts.js';\n` } },
  // ---- the owner map: an entry that owns two directories
  extraDir: {
    files: { 'src/contracts/cache.d.ts': `/** @public */\nexport interface CacheContract {\n    get(key: string): unknown;\n}\n` },
    barrelExtra: { './plugin': ['src/contracts'] },
    owners: { '.': ['src'], './types': ['src/types'], './isolation': ['src/isolation'], './plugin': ['src/plugin', 'src/contracts'], './sdk': ['src/sdk'] },
    layout: { '.': ['src'], './types': ['src/types'], './isolation': ['src/isolation'], './plugin': ['src/plugin', 'src/contracts'], './sdk': ['src/sdk'] },
  },
  extraDirUndeclared: {
    files: { 'src/contracts/cache.d.ts': `/** @public */\nexport interface CacheContract {\n    get(key: string): unknown;\n}\n` },
    barrelExtra: { './plugin': ['src/contracts'] },
  },
  ownerDoubleClaim: { owners: { '.': ['src'], './types': ['src/types'], './isolation': ['src/isolation', 'src/types'], './plugin': ['src/plugin'], './sdk': ['src/sdk'] } },
  ownerMissingKey: { owners: { '.': ['src'], './types': ['src/types'], './isolation': ['src/isolation'], './plugin': ['src/plugin'] } },
  // ---- what the doc model filters, and the names it prints
  internalUnexported: {
    files: {
      'src/internal/hidden_internal.d.ts': `/** @internal */\nexport interface _HiddenInternal {\n    secret(): string;\n}\n`,
      'src/isolation/uses_internal.d.ts': `import type { _HiddenInternal } from '../internal/hidden_internal.js';\n/** @public */\nexport declare function internalOf(): _HiddenInternal;\n`,
    },
  },
  internalMemberOnly: {
    files: {
      ...HIDDEN_INTERNAL,
      'src/isolation/carrier.d.ts': `import type { HiddenOptions } from '../internal/hidden.js';\n/** @public */\nexport declare class HealthCarrier {\n    /** @internal */\n    _options(): HiddenOptions;\n    ok(): boolean;\n}\n`,
    },
  },
  aliasOnly: {
    files: {
      'src/types/aliased.d.ts': `interface TenantRecordShape {\n    id: string;\n}\nexport type { TenantRecordShape as TenantRecord };\n`,
      'src/isolation/uses_alias.d.ts': `import type { TenantRecord } from '../types/aliased.js';\n/** @public */\nexport declare function recordOf(): TenantRecord;\n`,
    },
  },
  aliasBoth: {
    files: {
      'src/types/aliased.d.ts': `/** @public */\nexport interface TenantRecordShape {\n    id: string;\n}\nexport type { TenantRecordShape as TenantRecord };\n`,
      'src/isolation/uses_alias.d.ts': `import type { TenantRecord } from '../types/aliased.js';\n/** @public */\nexport declare function recordOf(): TenantRecord;\n`,
    },
  },
  declForms: {
    files: {
      'src/types/forms.d.ts': `/** @public */
export interface FormInterface<T = {
    class: string;
    type: number;
}> {
    x: T;
}
/** @public */
export type FormAlias<T extends keyof {
    interface: 1;
} = 'interface'> = {
    k: T;
};
/** @public */
export declare class FormClass {
    a: string;
}
/** @public */
export declare abstract class FormAbstract {
    abstract b(): void;
}
/** @public */
export declare function formFn(a: string): string;
/** @public */
export declare function formFn(a: number): number;
/** @public */
export declare const enum FormConstEnum {
    A = 0
}
/** @public */
export declare enum FormEnum {
    B = 0
}
/** @public */
export declare namespace FormNs {
    interface Inner {
        i: number;
    }
}
/** @public */
export declare const formConst: {
    readonly class: 'x';
};
/** @public */
export declare let formLet: string;
/** @public */
export declare const formArrow: (s: string) => void;
`,
      'src/isolation/uses_forms.d.ts': `import type { FormInterface, FormAlias, FormClass, FormAbstract, formFn, FormConstEnum, FormEnum, FormNs, formConst, formLet, formArrow } from '../types/forms.js';
/** @public */
export declare function useForms(a: FormInterface, b: FormAlias, c: FormClass, d: FormAbstract, e: typeof formFn, f: FormConstEnum, g: FormEnum, h: FormNs.Inner, i: typeof formConst, j: typeof formLet, k: typeof formArrow): void;
`,
    },
  },
  declFormsHidden: {
    files: {
      'src/internal/forms.d.ts': `export declare const enum FirstMode {
    A = 0
}
export declare const enum SecondMode {
    B = 0
}
export declare abstract class HiddenBase {
    abstract run(): void;
}
export declare namespace HiddenNs {
    interface Inner {
        i: number;
    }
}
export declare const hiddenConst: {
    readonly type: 'x';
};
`,
      'src/isolation/uses_hidden_forms.d.ts': `import type { FirstMode, SecondMode, HiddenBase, HiddenNs, hiddenConst } from '../internal/forms.js';
/** @public */
export declare function useHiddenForms(a: FirstMode, b: SecondMode, c: HiddenBase, d: HiddenNs.Inner, e: typeof hiddenConst): void;
`,
    },
  },
  // ---- initializers, which api-extractor does not analyse
  enumInitCross: {
    files: {
      'src/types/mode.d.ts': `/** @public */\nexport declare enum Mode {\n    A = "a",\n    B = "b"\n}\n`,
      'src/isolation/mode_holder.d.ts': `import { Mode } from '../types/mode.js';\n/** @public */\nexport declare const defaultMode = Mode.B;\n/** @public */\nexport declare class ModeHolder {\n    readonly mode = Mode.A;\n}\n`,
    },
  },
  enumInitHidden: {
    files: {
      'src/internal/hidden_mode.d.ts': `export declare enum Mode {\n    X = "x",\n    Y = "y"\n}\n`,
      'src/isolation/mode_hidden.d.ts': `import { Mode } from '../internal/hidden_mode.js';\n/** @public */\nexport declare const hiddenMode = Mode.X;\n`,
    },
  },
  enumInitHiddenMasked: {
    files: {
      'src/types/mode.d.ts': `/** @public */\nexport declare enum Mode {\n    A = "a",\n    B = "b"\n}\n`,
      'src/isolation/mode_user.d.ts': `import type { Mode } from '../types/mode.js';\n/** @public */\nexport declare function byMode(mode: Mode): boolean;\n`,
      'src/internal/hidden_mode.d.ts': `export declare enum Mode {\n    X = "x",\n    Y = "y"\n}\n`,
      'src/isolation/mode_hidden.d.ts': `import { Mode } from '../internal/hidden_mode.js';\n/** @public */\nexport declare const hiddenMode = Mode.X;\n/** @public */\nexport declare function setHiddenMode(m: typeof hiddenMode): void;\n`,
    },
  },
  // ---- the spellings that reach a type around api-extractor's analysis
  importEqualsHidden: {
    files: {
      ...HIDDEN_INTERNAL,
      'src/isolation/eq_hidden.d.ts': `import H = require('../internal/hidden.js');\n/** @public */\nexport declare function eqHidden(): H.HiddenOptions;\n`,
    },
  },
  importEqualsCrossMasked: {
    files: {
      ...HIDDEN_INTERNAL,
      'src/isolation/eq_masked.d.ts': `import type { TenantModelContract } from '../types/contracts.js';\nimport H = require('../internal/hidden.js');\n/** @public */\nexport declare function eqMasked(t: TenantModelContract): H.HiddenOptions;\n`,
    },
  },
  // ---- golden import lines a host reads as `any` or cannot resolve
  luxonUndeclared: {
    files: { 'src/types/stamped.d.ts': `import type { DateTime } from 'luxon';\n/** @public */\nexport interface Stamped {\n    at: DateTime;\n}\n` },
    nodeModules: { ...LUXON, ...TYPES_LUXON },
    pkg: { peerDependencies: { luxon: '^3.5.0' } },
  },
  luxonDeclared: {
    files: { 'src/types/stamped.d.ts': `import type { DateTime } from 'luxon';\n/** @public */\nexport interface Stamped {\n    at: DateTime;\n}\n` },
    nodeModules: { ...LUXON, ...TYPES_LUXON },
    pkg: { peerDependencies: { luxon: '^3.5.0' }, dependencies: { '@types/luxon': '^3.4.2' } },
  },
  luxonNoTypes: {
    files: { 'src/types/stamped.d.ts': `import type { DateTime } from 'luxon';\n/** @public */\nexport interface Stamped {\n    at: DateTime;\n}\n` },
    nodeModules: { ...LUXON },
    pkg: { peerDependencies: { luxon: '^3.5.0' } },
  },
  // The shim is a script under a directory no entry owns, reached by the tsconfig's `include` and by no
  // import, which is how round 3 planted it: api-extractor then treats the bare name as an external
  // module and prints the import line with no diagnostic, and a host reads the type as `any`.
  ambientModule: {
    files: {
      'src/internal/ambient_shim.d.ts': `declare module 'virtual-thing' {\n    export interface Virtual {\n        v: string;\n    }\n}\n`,
      'src/types/virtual_user.d.ts': `import type { Virtual } from 'virtual-thing';\n/** @public */\nexport declare function virtualOf(): Virtual;\n`,
    },
  },
  // ---- links: one another entry answers, which stays a link, and one nobody answers
  linkCross: {
    files: {
      'src/isolation/linked.d.ts': `import type { TenantModelContract } from '../types/contracts.js';\n/**\n * Reads the schema of a {@link TenantModelContract}.\n * @public\n */\nexport declare function linkedSchema(t: TenantModelContract): string;\n`,
    },
  },
  linkNowhere: {
    files: {
      'src/isolation/linked.d.ts': `/**\n * Reads the schema of a {@link NoSuchThing}.\n * @public\n */\nexport declare function linkedSchema(): string;\n`,
    },
  },
  // ---- ABI-09: module augmentations
  augmented: { files: { ...AUGMENTED }, nodeModules: { ...ADONIS_CORE }, augmentations: AUGMENTED_REACH, pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } } },
  augHiddenOwned: {
    files: {
      ...AUGMENTED,
      'src/unpublished_aug.d.ts': `export type HiddenMacro = () => void;\n`,
      'src/http_augmentations.d.ts': `import '@adonisjs/core/http';\nimport type { RouteScopeMacro, RequestTenantMacro } from './route_scope.js';\nimport type { HiddenMacro } from './unpublished_aug.js';\ndeclare module '@adonisjs/core/http' {\n    interface Router {\n        tenant: RouteScopeMacro;\n        hidden: HiddenMacro;\n    }\n    interface Request {\n        tenant: RequestTenantMacro;\n    }\n}\n`,
    },
    withhold: ['src/unpublished_aug.d.ts'],
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augHiddenUnowned: {
    files: {
      ...AUGMENTED,
      'src/identity/hidden_macro.d.ts': `export type HiddenMacro = () => void;\n`,
      'src/http_augmentations.d.ts': `import '@adonisjs/core/http';\nimport type { RouteScopeMacro, RequestTenantMacro } from './route_scope.js';\nimport type { HiddenMacro } from './identity/hidden_macro.js';\ndeclare module '@adonisjs/core/http' {\n    interface Router {\n        tenant: RouteScopeMacro;\n        hidden: HiddenMacro;\n    }\n    interface Request {\n        tenant: RequestTenantMacro;\n    }\n}\n`,
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augLeftBehind: {
    files: {
      'src/http/router_macros.d.ts': `import '@adonisjs/core/http';\nimport type { RouteScopeMacro } from '../route_scope.js';\ndeclare module '@adonisjs/core/http' {\n    interface Router {\n        tenant: RouteScopeMacro;\n    }\n}\nexport {};\n`,
      'src/route_scope.d.ts': AUGMENTED['src/route_scope.d.ts'],
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: { 'src/http/router_macros.ts': ['.', './plugin'] },
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augCallbackBehind: {
    files: {
      ...AUGMENTED,
      'src/http/route_callback.d.ts': `export type RouteScopeCallback = () => void;\n`,
      'src/route_scope.d.ts': `import type { RouteScopeCallback } from './http/route_callback.js';\n/** @public */\nexport type RouteScopeMacro = (callback: RouteScopeCallback) => void;\n/** @public */\nexport type RequestTenantMacro = () => string;\n`,
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augPluginUnreached: {
    files: { ...AUGMENTED, 'src/plugin/request_macro.d.ts': `/** @public */\nexport interface TenantRequestMacroSpec {\n    name: string;\n}\n` },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augInline: {
    files: {
      ...AUGMENTED,
      'src/http_augmentations.d.ts': `import '@adonisjs/core/http';\nimport type { RouteScopeMacro, RequestTenantMacro } from './route_scope.js';\ndeclare module '@adonisjs/core/http' {\n    interface Router {\n        tenant: RouteScopeMacro;\n        central(callback: () => void): void;\n    }\n    interface Request {\n        tenant: RequestTenantMacro;\n    }\n}\n`,
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augUndeclaredTarget: {
    files: {
      ...AUGMENTED,
      'src/http_augmentations.d.ts': `import '@adonisjs/core/http';\nimport type { RouteScopeMacro, RequestTenantMacro } from './route_scope.js';\ndeclare module '@adonisjs/http-server' {\n    interface Router {\n        tenant: RouteScopeMacro;\n    }\n}\ndeclare module '@adonisjs/core/http' {\n    interface Request {\n        tenant: RequestTenantMacro;\n    }\n}\n`,
    },
    nodeModules: { ...ADONIS_CORE, ...HTTP_SERVER },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augUndeclaredRow: {
    files: { ...AUGMENTED },
    nodeModules: { ...ADONIS_CORE },
    augmentations: {},
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augNonInterface: {
    files: {
      ...AUGMENTED,
      'src/http_augmentations.d.ts': `import '@adonisjs/core/http';\nimport type { RouteScopeMacro, RequestTenantMacro } from './route_scope.js';\ndeclare module '@adonisjs/core/http' {\n    type TenantKey = string;\n    interface Router {\n        tenant: RouteScopeMacro;\n    }\n    interface Request {\n        tenant: RequestTenantMacro;\n    }\n}\n`,
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augMemberThirdParty: {
    files: {
      ...AUGMENTED,
      'src/http_augmentations.d.ts': `import '@adonisjs/core/http';\nimport type { RouteScopeMacro, RequestTenantMacro } from './route_scope.js';\ndeclare module '@adonisjs/core/http' {\n    interface Router {\n        tenant: RouteScopeMacro;\n        ready: Promise<boolean>;\n    }\n    interface Request {\n        tenant: RequestTenantMacro;\n    }\n}\n`,
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augBareImport: {
    files: {
      ...AUGMENTED,
      'src/http_augmentations.d.ts': `import '@adonisjs/core/http';\nimport type { RouteScopeMacro, RequestTenantMacro } from './route_scope.js';\nimport '@adonisjs/http-server';\ndeclare module '@adonisjs/core/http' {\n    interface Router {\n        tenant: RouteScopeMacro;\n    }\n    interface Request {\n        tenant: RequestTenantMacro;\n    }\n}\n`,
    },
    nodeModules: { ...ADONIS_CORE, ...HTTP_SERVER },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augRelativeTarget: {
    files: {
      ...AUGMENTED,
      'src/types/registry.d.ts': `/** @public */\nexport interface SatelliteConfigRegistry {\n    core: boolean;\n}\n`,
      'src/route_scope.d.ts': `/** @public */\nexport type RouteScopeCallback = () => void;\n/** @public */\nexport type RouteScopeMacro = (callback: RouteScopeCallback) => void;\n/** @public */\nexport type RequestTenantMacro = () => string;\n/** @public */\nexport type AuditFlag = boolean;\n`,
      'src/audit_registry.d.ts': `import type { AuditFlag } from './route_scope.js';\ndeclare module './types/registry.js' {\n    interface SatelliteConfigRegistry {\n        audit: AuditFlag;\n    }\n}\nexport {};\n`,
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: { ...AUGMENTED_REACH, 'src/audit_registry.ts': ['.'] },
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augImportTypeUndeclared: {
    files: {
      ...AUGMENTED,
      'src/http_augmentations.d.ts': `import '@adonisjs/core/http';\nimport type { RouteScopeMacro, RequestTenantMacro } from './route_scope.js';\ndeclare module '@adonisjs/core/http' {\n    interface Router {\n        tenant: RouteScopeMacro;\n        server: import('@adonisjs/http-server').Router;\n    }\n    interface Request {\n        tenant: RequestTenantMacro;\n    }\n}\n`,
    },
    nodeModules: { ...ADONIS_CORE, ...HTTP_SERVER },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augStaleRow: {
    files: { ...AUGMENTED },
    nodeModules: { ...ADONIS_CORE },
    augmentations: { ...AUGMENTED_REACH, 'src/tenancy.ts': ['.'] },
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augRowNotAnEntry: {
    files: { ...AUGMENTED },
    nodeModules: { ...ADONIS_CORE },
    augmentations: { 'src/http_augmentations.ts': ['.', './plugin', './nope'] },
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  // A published signature naming a third-party class sol itself augments: the checker sees a merged
  // symbol with a declaration in the package, and it is still a third-party type, not sol's.
  augmentedThirdPartyInSignature: {
    files: { ...AUGMENTED, 'src/isolation/request_user.d.ts': `import type { Request } from '@adonisjs/core/http';\n/** @public */\nexport declare function tenantOf(request: Request): string;\n` },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  betaCrossBeta: {
    files: {
      'src/types/shape.d.ts': `/** @beta */\nexport interface BetaShape {\n    b: number;\n}\n`,
      'src/isolation/use_shape.d.ts': `import type { BetaShape } from '../types/shape.js';\n/** @beta */\nexport declare function useShape(s: BetaShape): number;\n`,
    },
  },
  thirdPartyReExport: {
    files: { 'src/types/time.d.ts': `export type { DateTime } from 'luxon';\n` },
    nodeModules: { ...LUXON, ...TYPES_LUXON },
    pkg: { peerDependencies: { luxon: '^3.5.0' }, dependencies: { '@types/luxon': '^3.4.2' } },
  },
  namespaceExportOwned: {
    files: {
      'src/sdk/limits.d.ts': `/** @public */\nexport interface Window {\n    ms: number;\n}\n`,
      'src/sdk/limits_ns.d.ts': `export * as Limits from './limits.js';\n`,
      'src/sdk/limits_user.d.ts': `import type { Limits } from './limits_ns.js';\n/** @public */\nexport declare function windowOf(w: Limits.Window): number;\n`,
    },
    withhold: ['src/sdk/limits.d.ts'],
  },
  sidedoorUsedElsewhere: {
    files: {
      ...HIDDEN_INTERNAL,
      'src/isolation/options.d.ts': `export type { HiddenOptions } from '../internal/hidden.js';\n`,
      'src/sdk/uses_isolation_option.d.ts': `import type { HiddenOptions } from '../isolation/options.js';\n/** @public */\nexport declare function optionsOf(): HiddenOptions;\n`,
    },
  },
  // ---- the closing round of 2026-10-06, host lens: the package's own resolution is not a host's
  pathsAlias: {
    files: { 'src/isolation/backoffice.d.ts': `import type { TenantModelContract } from '~types/contracts.js';\n/** @public */\nexport declare function schemaOf(tenant: TenantModelContract): string;\n` },
    tsconfig: { paths: { '~types/*': ['./build/src/types/*'] } },
  },
  moduleSuffixes: {
    files: {
      'src/types/contracts.gate.d.ts': XE_BASE['src/types/contracts.d.ts'],
      'src/types/contracts.d.ts': XE_BASE['src/types/contracts.d.ts'].replace('id: string;', 'id: number;'),
    },
    withhold: ['src/types/contracts.gate.d.ts'],
    tsconfig: { moduleSuffixes: ['.gate', ''] },
  },
  bundlerExtensionless: {
    files: { 'src/isolation/backoffice.d.ts': `import type { TenantModelContract } from '../types/contracts';\n/** @public */\nexport declare function schemaOf(tenant: TenantModelContract): string;\n` },
    tsconfig: { module: 'ESNext', moduleResolution: 'Bundler' },
  },
  miscasedImport: {
    files: { 'src/sdk/tenant_view.d.ts': `import type { TenantModelContract } from '../Types/contracts.js';\n/** @public */\nexport declare function viewOf(t: TenantModelContract): string;\n` },
  },
  // ---- globals by another spelling: a script file, every top-level declaration of which is global
  scriptGlobals: {
    files: {
      'src/internal/env_globals.d.ts': `interface SolTenantHeader {\n    name: string;\n}\ndeclare function solDebugHeader(): SolTenantHeader;\n`,
      'src/types/contracts.d.ts': `import '../internal/env_globals.js';\n` + XE_BASE['src/types/contracts.d.ts'],
    },
  },
  // ---- an augmentation that merges into nothing
  augTargetUnresolved: {
    files: {
      ...AUGMENTED,
      'src/http_augmentations.d.ts': `import type { RouteScopeMacro, RequestTenantMacro } from './route_scope.js';\ndeclare module '@adonisjs/core/types/http' {\n    interface Router {\n        tenant: RouteScopeMacro;\n    }\n    interface Request {\n        tenant: RequestTenantMacro;\n    }\n}\n`,
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augMergesNothing: {
    files: {
      ...AUGMENTED,
      'src/http_augmentations.d.ts': `import '@adonisjs/core/http';\nimport type { RouteScopeMacro, RequestTenantMacro } from './route_scope.js';\ndeclare module '@adonisjs/core/http' {\n    interface HttpRouter {\n        tenant: RouteScopeMacro;\n    }\n    interface Request {\n        tenant: RequestTenantMacro;\n    }\n}\n`,
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augHeritageThirdParty: {
    files: {
      ...AUGMENTED,
      'src/http_augmentations.d.ts': `import type { RouteScopeMacro, RequestTenantMacro } from './route_scope.js';\nimport type { CookieJar } from '@adonisjs/core/http';\ndeclare module '@adonisjs/core/http' {\n    interface Router {\n        tenant: RouteScopeMacro;\n    }\n    interface Request extends CookieJar {\n        tenant: RequestTenantMacro;\n    }\n}\n`,
    },
    nodeModules: {
      ...ADONIS_CORE,
      'node_modules/@adonisjs/core/http.d.ts': `export declare class Router {\n    constructor();\n}\nexport declare class Request {\n    constructor();\n}\nexport interface CookieJar {\n    cookie(name: string): string | undefined;\n}\n`,
    },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  // ---- a peer the package marks optional, which a host may not have
  optionalPeer: {
    files: { 'src/types/opt_user.d.ts': `import type { OptThing } from 'opt-lib';\n/** @public */\nexport declare function optOf(): OptThing;\n` },
    nodeModules: {
      'node_modules/opt-lib/package.json': JSON.stringify({ name: 'opt-lib', version: '1.0.0', type: 'module', exports: { '.': { types: './index.d.ts' } } }, null, 2),
      'node_modules/opt-lib/index.d.ts': 'export interface OptThing {\n    o: string;\n}\n',
    },
    pkg: { peerDependencies: { 'opt-lib': '^1.0.0' }, peerDependenciesMeta: { 'opt-lib': { optional: true } } },
  },
  // ---- a cross-entry reference through another entry's namespace export, in its qualified form
  namespaceCrossEntry: {
    files: {
      'src/sdk/limits.d.ts': `/** @public */\nexport interface Window {\n    ms: number;\n}\n`,
      'src/sdk/limits_ns.d.ts': `export * as Limits from './limits.js';\n`,
      'src/isolation/window_user.d.ts': `import type { Limits } from '../sdk/limits_ns.js';\n/** @public */\nexport declare function windowMs(w: Limits.Window): number;\n`,
    },
    withhold: ['src/sdk/limits.d.ts'],
  },
  // ---- a link to a member another entry's type does not have, and one it does
  linkMissingMember: {
    files: {
      'src/isolation/linked.d.ts': `import type { TenantModelContract } from '../types/contracts.js';\n/**\n * Reads {@link TenantModelContract.noSuchField} of a tenant.\n * @public\n */\nexport declare function linkedSchema(t: TenantModelContract): string;\n`,
    },
  },
  linkMember: {
    files: {
      'src/isolation/linked.d.ts': `import type { TenantModelContract } from '../types/contracts.js';\n/**\n * Reads {@link TenantModelContract.schemaName} of a tenant.\n * @public\n */\nexport declare function linkedSchema(t: TenantModelContract): string;\n`,
    },
  },
  // ---- a home that publishes a class as a type only, named in class heritage by another entry
  typeOnlyClassHome: {
    files: { 'src/plugin/exceptions.d.ts': `/** @public */\ndeclare class PluginException extends Error {\n    readonly code: string;\n    constructor(code: string, message: string);\n}\nexport type { PluginException };\n` },
  },
  ownerExtraKey: { owners: { '.': ['src'], './types': ['src/types'], './isolation': ['src/isolation'], './plugin': ['src/plugin'], './sdk': ['src/sdk'], './ghost': ['src/ghost'] } },
  layoutForgetsAnEntry: { layout: { '.': ['src'], './types': ['src/types'], './isolation': ['src/isolation'], './plugin': ['src/plugin'] } },
  // A name a declared package does not have. A RELATIVE name that resolves to nothing makes api-extractor
  // throw, so the run is red without this gate; through a package api-extractor treats as external, it
  // prints the import line as written and only the checker sees that nothing answers it.
  undeclaredName: {
    files: { 'src/isolation/undeclared.d.ts': `import type { Missing } from '@adonisjs/core/http';\n/** @public */\nexport declare function undeclaredOf(): Missing;\n` },
    nodeModules: { ...ADONIS_CORE },
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  exportsMissing: {
    files: { 'src/isolation/reexport_missing.d.ts': `export type { Missing } from '@adonisjs/core/http';\n` },
    nodeModules: { ...ADONIS_CORE },
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  declareGlobal: {
    files: {
      'src/internal/global_shim.d.ts': `declare global {\n    interface HiddenGlobal {\n        g: string;\n    }\n}\nexport {};\n`,
      'src/types/global_user.d.ts': `/// <reference path="../internal/global_shim.d.ts" />\n/** @public */\nexport declare function globalOf(): HiddenGlobal;\n`,
    },
  },
  exportImportAlias: {
    files: {
      ...HIDDEN_INTERNAL,
      'src/isolation/ns_alias.d.ts': `import * as hidden from '../internal/hidden.js';\n/** @public */\nexport declare namespace Aliases {\n    export import Options = hidden.HiddenOptions;\n}\n`,
    },
  },
  importsField: {
    files: { 'src/types/hash_user.d.ts': `import type { HashThing } from '#hash';\n/** @public */\nexport declare function hashOf(): HashThing;\n`, 'src/internal/hash.d.ts': `export interface HashThing {\n    h: string;\n}\n` },
    pkg: { imports: { '#hash': { types: './build/src/internal/hash.d.ts', default: './build/src/internal/hash.js' } } },
  },
  // ---- a relative specifier that resolves to nothing, which api-extractor prints with no diagnostic
  unresolvedRelative: {
    files: { 'src/isolation/broken.d.ts': `import type { Gone } from './gone.js';\n/** @public */\nexport declare function broken(): Gone;\n` },
  },
  // ---- the owner map and its layout table agree, and both leave the entry its own directory out
  ownerOmitsOwnDirectory: {
    owners: { '.': ['src'], './types': ['src/types'], './isolation': ['src/isolation'], './plugin': ['src/plugin'], './sdk': ['src/contracts'] },
    layout: { '.': ['src'], './types': ['src/types'], './isolation': ['src/isolation'], './plugin': ['src/plugin'], './sdk': ['src/contracts'] },
  },
  // ---- a cross-entry reference added after the goldens and the ledger were committed
  newReference: {
    files: { 'src/sdk/tenant_view.d.ts': `import type { TenantModelContract } from '../types/contracts.js';\n/** @public */\nexport declare function viewOf(t: TenantModelContract): string;\n` },
  },
  // ---- the closing round of 2026-10-06, ABI-08 lens: a name nothing answers, in four more spellings
  unresolvedQualified: {
    files: { 'src/isolation/qualified.d.ts': `import type * as http from '@adonisjs/core/http';\n/** @public */\nexport declare function routerOf(): http.Missing;\n` },
    nodeModules: { ...ADONIS_CORE },
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  // The spelling tsc emits for an inferred third-party type.
  unresolvedImportType: {
    files: { 'src/isolation/import_type.d.ts': `/** @public */\nexport declare const routerOf: () => import("@adonisjs/core/http").Missing;\n` },
    nodeModules: { ...ADONIS_CORE },
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  unresolvedNamespaceMember: {
    files: {
      'src/isolation/http_names.d.ts': `export type { Missing } from '@adonisjs/core/http';\n`,
      'src/isolation/http_ns.d.ts': `export * as Http from './http_names.js';\n`,
    },
    withhold: ['src/isolation/http_names.d.ts'],
    nodeModules: { ...ADONIS_CORE },
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augUnresolvedTypeArgument: {
    files: {
      ...AUGMENTED,
      'src/route_scope.d.ts': AUGMENTED['src/route_scope.d.ts'] + `/** @public */\nexport type Macro<T> = () => T;\n`,
      'src/http_augmentations.d.ts': `import '@adonisjs/core/http';\nimport type { RouteScopeMacro, RequestTenantMacro, Macro } from './route_scope.js';\ndeclare module '@adonisjs/core/http' {\n    interface Router {\n        tenant: RouteScopeMacro;\n    }\n    interface Request {\n        tenant: RequestTenantMacro;\n        tenantKey: Macro<NoSuchType>;\n    }\n}\n`,
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  // ---- an initializer naming a package nobody declares, which api-extractor prints with no import line
  initializerUndeclared: {
    files: { 'src/types/mode_ref.d.ts': `import { Mode } from 'tenant-modes';\n/** @public */\nexport declare const defaultMode = Mode.A;\n` },
    nodeModules: { ...TENANT_MODES },
  },
  // ---- a messages block inherited through `extends`, on a judged package and on one without a map
  extendsDisarmsRelease: {
    configPatch: (key, cfg) => (key === './sdk' ? extending(cfg, './shared/base.json') : cfg),
    extraFiles: { 'shared/base.json': disarmingBase('ae-incompatible-release-tags') },
  },
  extendsDisarmsForgotten: {
    configPatch: (key, cfg) => extending(cfg, './shared/base.json'),
    extraFiles: { 'shared/base.json': disarmingBase('ae-forgotten-export') },
  },
  // ---- globals: one the package's tsconfig does not list, one it lists, and one a directive loads
  globalTypesUnlisted: {
    files: { ...GLOBAL_REF },
    nodeModules: { ...TENANT_GLOBALS },
    tsconfig: { types: undefined },
  },
  globalTypesListed: {
    files: { ...GLOBAL_REF },
    nodeModules: { ...TENANT_GLOBALS },
    tsconfig: { types: ['tenant-globals'] },
    pkg: { dependencies: { '@types/tenant-globals': '1.0.0' } },
  },
  globalByDirectiveUndeclared: {
    files: { 'src/types/global_ref.d.ts': `/// <reference types="tenant-globals" />\n` + GLOBAL_REF['src/types/global_ref.d.ts'] },
    nodeModules: { ...TENANT_GLOBALS },
  },
  globalByDirectiveDeclared: {
    files: { 'src/types/global_ref.d.ts': `/// <reference types="tenant-globals" />\n` + GLOBAL_REF['src/types/global_ref.d.ts'] },
    nodeModules: { ...TENANT_GLOBALS },
    pkg: { dependencies: { '@types/tenant-globals': '1.0.0' } },
  },
  // `globalThis` and `undefined` are symbols the checker makes, with no declaration, and every host has them.
  globalThisRef: {
    files: { 'src/sdk/global_scope.d.ts': `/** @public */\nexport type ParseLike = typeof globalThis.parseInt;\n/** @public */\nexport declare function patchGlobal(scope: typeof globalThis): void;\n` },
  },
  // ---- an unexported `unique symbol` named outside a computed key, which a host cannot name
  uniqueSymbolInTypeQuery: {
    files: {
      'src/sdk/unpublished/brand.d.ts': `export declare const kBrand: unique symbol;\n`,
      'src/sdk/brand_user.d.ts': `import type { kBrand } from './unpublished/brand.js';\n/** @public */\nexport declare function brandOf(): typeof kBrand;\n`,
    },
  },
  // ---- a config switching on api-extractor's own forgotten exports, in the report or in a doc model
  configIncludesForgotten: { configPatch: (key, cfg) => ({ ...cfg, apiReport: { ...cfg.apiReport, includeForgottenExports: true } }) },
  configDocModelIncludesForgotten: {
    configPatch: (key, cfg) => ({ ...cfg, docModel: { enabled: true, apiJsonFilePath: `<projectFolder>/temp/${xeConfigName(key)}.api.json`, includeForgottenExports: true } }),
  },
  // ---- module entries whose default export has no name, which tsc emits
  anonymousDefaults: {
    files: {
      'src/providers/anon_provider.d.ts': `/** @public */\nexport default class {\n    register(): void;\n}\n`,
      'src/hooks/anon_hook.d.ts': `/** @public */\nexport default function (prefix: string): void;\n`,
    },
    moduleEntries: { './providers/anon_provider': 'src/providers/anon_provider.d.ts', './hooks/anon_hook': 'src/hooks/anon_hook.d.ts' },
  },
  // ---- an entry's cross-entry references all removed, so its ledger has no row left
  noCrossReferences: {
    files: {
      'src/isolation/backoffice.d.ts': `/** @public */\nexport declare function schemaOf(tenant: string): string;\n`,
      'src/sdk/define_plugin.d.ts': `/** @public */\nexport declare function describeFailure(error: Error): string;\n`,
      'src/sdk/manifest_exception.d.ts': `/** @public */\nexport declare class ManifestException extends Error {\n    constructor(message: string);\n}\n`,
      'src/tenancy.d.ts': `/** @public */\nexport declare function capability(name: string): unknown;\n`,
    },
  },
  // ---- the closing round of 2026-10-06, ABI-09 lens: what an augmentation ships by other routes
  augNewInterface: {
    files: {
      ...AUGMENTED,
      'src/http_augmentations.d.ts': `import '@adonisjs/core/http';\nimport type { RouteScopeMacro, RequestTenantMacro } from './route_scope.js';\ndeclare module '@adonisjs/core/http' {\n    interface Router {\n        tenant: RouteScopeMacro;\n        scope: TenantScope;\n    }\n    interface TenantScope {\n        run: RouteScopeMacro;\n    }\n    interface Request {\n        tenant: RequestTenantMacro;\n    }\n}\n`,
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augTypeofImport: {
    files: {
      ...AUGMENTED,
      'src/internal/hidden_cfg.d.ts': `export interface HiddenOptions {\n    verbose: boolean;\n}\nexport declare const hiddenConfig: HiddenOptions;\n`,
      'src/http_augmentations.d.ts': `import '@adonisjs/core/http';\nimport type { RouteScopeMacro, RequestTenantMacro } from './route_scope.js';\ndeclare module '@adonisjs/core/http' {\n    interface Router extends Pick<typeof import('./internal/hidden_cfg.js'), 'hiddenConfig'> {\n        tenant: RouteScopeMacro;\n    }\n    interface Request {\n        tenant: RequestTenantMacro;\n    }\n}\n`,
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augHeritageRecord: {
    files: {
      ...AUGMENTED,
      'src/http_augmentations.d.ts': `import '@adonisjs/core/http';\nimport type { RouteScopeMacro, RequestTenantMacro } from './route_scope.js';\ndeclare module '@adonisjs/core/http' {\n    interface Router extends Record<'central', (callback: () => void) => { secret: string }> {\n        tenant: RouteScopeMacro;\n    }\n    interface Request {\n        tenant: RequestTenantMacro;\n    }\n}\n`,
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augInlineTypeArgument: {
    files: {
      ...AUGMENTED,
      'src/route_scope.d.ts': AUGMENTED['src/route_scope.d.ts'] + `/** @public */\nexport type Macro<T> = T;\n`,
      'src/http_augmentations.d.ts': `import '@adonisjs/core/http';\nimport type { RouteScopeMacro, RequestTenantMacro, Macro } from './route_scope.js';\ndeclare module '@adonisjs/core/http' {\n    interface Router {\n        tenant: RouteScopeMacro;\n        central: Macro<(callback: () => void) => { secret: string }>;\n    }\n    interface Request {\n        tenant: RequestTenantMacro;\n    }\n}\n`,
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augBetaMember: {
    files: {
      ...AUGMENTED,
      'src/route_scope.d.ts': AUGMENTED['src/route_scope.d.ts'] + `/** @beta */\nexport type BetaScopeMacro = (callback: RouteScopeCallback) => void;\n`,
      'src/http_augmentations.d.ts': `import '@adonisjs/core/http';\nimport type { RouteScopeMacro, RequestTenantMacro, BetaScopeMacro } from './route_scope.js';\ndeclare module '@adonisjs/core/http' {\n    interface Router {\n        tenant: RouteScopeMacro;\n        central: BetaScopeMacro;\n    }\n    interface Request {\n        tenant: RequestTenantMacro;\n    }\n}\n`,
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  // The reach row names `.` alone while `/plugin` reaches the file too.
  augRowOmitsAReacher: {
    files: { ...AUGMENTED },
    nodeModules: { ...ADONIS_CORE },
    augmentations: { 'src/http_augmentations.ts': ['.'] },
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  // The target is a dependency of the package, so the augmentation lands on its private copy.
  augTargetIsADependency: {
    files: { ...AUGMENTED },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: null, dependencies: { '@adonisjs/core': '7.0.0' } },
  },
  // An entry that is the augmentation module, which `/plugin` reaches only through a types directive.
  augReachedByDirective: {
    files: {
      'src/route_scope.d.ts': AUGMENTED['src/route_scope.d.ts'],
      'src/augmentations/http.d.ts': AUGMENTED['src/http_augmentations.d.ts'].replace("'./route_scope.js'", "'../route_scope.js'"),
      'src/plugin/request_macro.d.ts': `/// <reference types="@fx/sol/augmentations" />\n/** @public */\nexport interface TenantRequestMacroSpec {\n    name: string;\n}\n`,
    },
    moduleEntries: { './augmentations': 'src/augmentations/http.d.ts' },
    nodeModules: { ...ADONIS_CORE },
    augmentations: { 'src/augmentations/http.ts': ['./augmentations', './plugin'] },
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  // ---- an exports value outside the shape ABI-01 admits, which no host reads the way the gate would
  exportsOutsideShape: { exportsPatch: { './types': { node: './build/src/types/index.js', import: './build/src/types/index.js' } } },
  // ---- an augmentation of a module its file does not import, which TypeScript merges into nothing
  augWithoutTargetImport: {
    files: { ...AUGMENTED, 'src/http_augmentations.d.ts': AUGMENTED['src/http_augmentations.d.ts'].replace("import '@adonisjs/core/http';\n", '') },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  // ---- the reach of an augmentation through a tsconfig alias, which the gate resolves and no host does
  augReachThroughPathsAlias: {
    files: { ...AUGMENTED, 'src/plugin/request_macro.d.ts': AUGMENTED['src/plugin/request_macro.d.ts'].replace("import '../http_augmentations.js';", "import '~root/http_augmentations.js';") },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
    tsconfig: { paths: { '~root/*': ['./build/src/*'] } },
  },
  // ---- an augmentation whose target a host may not have, because the package marks its peer optional
  augTargetIsAnOptionalPeer: {
    files: { ...AUGMENTED },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' }, peerDependenciesMeta: { '@adonisjs/core': { optional: true } } },
  },
  // ---- a config replacing the program api-extractor builds, which the gate's own pinning would override
  configOverridesTsconfig: {
    configPatch: (key, cfg) => (key === './sdk' ? { ...cfg, compiler: { overrideTsconfig: { compilerOptions: { module: 'NodeNext', moduleResolution: 'NodeNext' }, include: ['build/**/*.d.ts'] } } } : cfg),
  },
  // ---- a types directive naming a subpath of the package its exports map does not publish
  typesDirectiveToAnUnpublishedSubpath: {
    files: { 'src/types/directive_user.d.ts': `/// <reference types="@fx/sol/nope" />\n/** @public */\nexport declare function directed(): string;\n` },
  },
  // ---- a global a declared package's module declares, which the closure imports, so every host has it
  globalOfAnImportedModule: {
    files: { 'src/types/kit_ref.d.ts': `import 'tenant-kit';\n/** @public */\nexport declare function kitOf(): TenantKitGlobal;\n/** @public */\nexport declare function kitPathOf(): TenantKitPathGlobal;\n` },
    nodeModules: {
      'node_modules/tenant-kit/package.json': JSON.stringify({ name: 'tenant-kit', version: '1.0.0', type: 'module', exports: { '.': { types: './index.d.ts' } } }, null, 2),
      'node_modules/tenant-kit/index.d.ts': '/// <reference path="./globals.d.ts" />\ndeclare global {\n    interface TenantKitGlobal {\n        kit: string;\n    }\n}\nexport declare const kitVersion: number;\n',
      'node_modules/tenant-kit/globals.d.ts': 'interface TenantKitPathGlobal {\n    path: string;\n}\n',
    },
    pkg: { dependencies: { 'tenant-kit': '1.0.0' } },
  },
  // ---- a Node global the tsconfig lists, which every host compiling for Node has
  nodeGlobalListed: {
    files: { 'src/types/bytes.d.ts': `/** @public */\nexport declare function bytesOf(): NodeBuffer;\n` },
    nodeModules: {
      'node_modules/@types/node/package.json': JSON.stringify({ name: '@types/node', version: '24.0.0', types: './index.d.ts' }, null, 2),
      'node_modules/@types/node/index.d.ts': 'interface NodeBuffer {\n    length: number;\n}\n',
    },
    tsconfig: { types: ['node'] },
  },
  // ---- a global loaded by a types directive naming a subpath of a declared package, as `vite/client` is
  globalBySubpathDirective: {
    files: { 'src/types/env_ref.d.ts': `/// <reference types="tenant-env/client" />\n/** @public */\nexport declare function envOf(): TenantEnv;\n` },
    nodeModules: { ...TENANT_ENV },
    pkg: { dependencies: { 'tenant-env': '1.0.0' } },
  },
  // ---- augmentation members keyed by a computed `unique symbol`, which is how a container binding is keyed
  augKeyPublished: {
    files: {
      ...AUGMENTED,
      'src/route_scope.d.ts': AUGMENTED['src/route_scope.d.ts'] + `/** @public */\nexport declare const TENANT_KEY: unique symbol;\n`,
      'src/http_augmentations.d.ts': augmentedWithKey(`import { TENANT_KEY } from './route_scope.js';\n`, 'TENANT_KEY'),
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augKeyUnexported: {
    files: {
      ...AUGMENTED,
      'src/internal/keys.d.ts': `export declare const TENANT_KEY: unique symbol;\n`,
      'src/http_augmentations.d.ts': augmentedWithKey(`import { TENANT_KEY } from './internal/keys.js';\n`, 'TENANT_KEY'),
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  augKeyUnresolved: {
    files: { ...AUGMENTED, 'src/http_augmentations.d.ts': augmentedWithKey('', 'NO_SUCH_KEY') },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  // The same global key, loaded by a types directive of the augmentation file the package declares, so
  // every entry that reaches the file loads the global too. A directive precedes every statement.
  augKeyGlobalLoaded: {
    files: { ...AUGMENTED, 'src/http_augmentations.d.ts': '/// <reference types="tenant-globals" />\n' + augmentedWithKey('', 'TENANT_GLOBAL_KEY') },
    nodeModules: { ...ADONIS_CORE, ...TENANT_GLOBALS },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' }, dependencies: { '@types/tenant-globals': '1.0.0' } },
  },
  augKeyGlobal: {
    files: { ...AUGMENTED, 'src/http_augmentations.d.ts': augmentedWithKey('', 'TENANT_GLOBAL_KEY') },
    nodeModules: { ...ADONIS_CORE, ...TENANT_GLOBALS },
    augmentations: AUGMENTED_REACH,
    tsconfig: { types: ['tenant-globals'] },
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' }, dependencies: { '@types/tenant-globals': '1.0.0' } },
  },
  // ---- the second round of 2026-10-06, ABI-09 lens
  // Two keys published, so an import can alias one as the other.
  augKeyPublishedTwo: {
    files: {
      ...AUGMENTED,
      'src/route_scope.d.ts': AUGMENTED['src/route_scope.d.ts'] + `/** @public */\nexport declare const TENANT_KEY: unique symbol;\n/** @public */\nexport declare const AUDIT_KEY: unique symbol;\n`,
      'src/http_augmentations.d.ts': augmentedWithKey(`import { TENANT_KEY } from './route_scope.js';\n`, 'TENANT_KEY'),
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  // The peer declares the member the augmentation adds, as a version of it would.
  augCollidesWithPeer: {
    files: { ...AUGMENTED },
    nodeModules: {
      ...ADONIS_CORE,
      'node_modules/@adonisjs/core/http.d.ts': `export declare class Router {\n    constructor();\n}\nexport declare class Request {\n    constructor();\n    tenant: string | undefined;\n}\n`,
    },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  // A second augmentation of the package declares the same member with another type.
  augCollidesInPackage: {
    files: {
      ...AUGMENTED,
      'src/plugin/plugin_aug.d.ts': `import '@adonisjs/core/http';\nimport type { RouteScopeMacro } from '../route_scope.js';\ndeclare module '@adonisjs/core/http' {\n    interface Request {\n        tenant: RouteScopeMacro;\n    }\n}\n`,
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: { ...AUGMENTED_REACH, 'src/plugin/plugin_aug.ts': ['./plugin'] },
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  // A side-effect import of a declaration file that does not exist, which no binding names.
  danglingRelativeImport: {
    files: { ...AUGMENTED, 'src/plugin/request_macro.d.ts': AUGMENTED['src/plugin/request_macro.d.ts'].replace("import '../http_augmentations.js';\n", "import '../http_augmentations.js';\nimport '../tenant_augmentations.js';\n") },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  // A golden folder outside the package, which another package can share.
  goldenFolderOutside: {
    configPatch: (key, cfg) => (key === './sdk' ? { ...cfg, apiReport: { ...cfg.apiReport, reportFolder: '<projectFolder>/../shared-etc/' } } : cfg),
  },
  // An augmentation of a Node builtin, which `@types/node` declares as an ambient module.
  augNodeBuiltin: {
    files: {
      ...AUGMENTED,
      'src/route_scope.d.ts': AUGMENTED['src/route_scope.d.ts'] + `/** @public */\nexport type IncomingTenant = () => string;\n`,
      'src/node_augmentations.d.ts': `import 'node:http';\nimport type { IncomingTenant } from './route_scope.js';\ndeclare module 'node:http' {\n    interface IncomingMessage {\n        tenantId: IncomingTenant;\n    }\n}\n`,
    },
    nodeModules: {
      ...ADONIS_CORE,
      'node_modules/@types/node/package.json': JSON.stringify({ name: '@types/node', version: '24.0.0', types: './index.d.ts' }, null, 2),
      'node_modules/@types/node/index.d.ts': "declare module 'node:http' {\n    export interface IncomingMessage {\n        method?: string;\n    }\n}\n",
    },
    tsconfig: { types: ['node'] },
    augmentations: { ...AUGMENTED_REACH, 'src/node_augmentations.ts': ['.'] },
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  // A key spelt through a namespace import of the module that publishes it.
  augKeyThroughNamespace: {
    files: {
      ...AUGMENTED,
      'src/route_scope.d.ts': AUGMENTED['src/route_scope.d.ts'] + `/** @public */\nexport declare const TENANT_KEY: unique symbol;\n`,
      'src/http_augmentations.d.ts': augmentedWithKey(`import * as scope from './route_scope.js';\n`, 'scope.TENANT_KEY'),
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  // A key whose symbol is published at @beta.
  augKeyBeta: {
    files: {
      ...AUGMENTED,
      'src/route_scope.d.ts': AUGMENTED['src/route_scope.d.ts'] + `/** @beta */\nexport declare const TENANT_KEY: unique symbol;\n`,
      'src/http_augmentations.d.ts': augmentedWithKey(`import { TENANT_KEY } from './route_scope.js';\n`, 'TENANT_KEY'),
    },
    nodeModules: { ...ADONIS_CORE },
    augmentations: AUGMENTED_REACH,
    pkg: { peerDependencies: { '@adonisjs/core': '^7.0.0' } },
  },
  // ---- a package the gate does not judge, because it commits no owner map
  noOwnerMap: { noOwnerMap: true },
}

/** The fixture as files: declarations, generated barrels (MFT-07's direct-children reading), entries. */
export function xeFixtureWith(names) {
  const files = { ...XE_BASE }
  const withhold = new Set()
  const moduleEntries = {}
  const barrelExtra = {}
  const nodeModules = {}
  const pkg = {}
  let owners = null
  let layout = null
  let augmentations = {}
  let optionalPeers = {}
  let noOwnerMap = false
  const tsconfig = {}
  const configPatches = []
  const extraFiles = {}
  const exportsPatch = {}
  for (const n of names) {
    const c = XE_CONTROLS[n]
    if (!c) throw new Error(`abi-fixtures: no control named ${n}`)
    Object.assign(files, c.files || {})
    Object.assign(tsconfig, c.tsconfig || {})
    for (const w of c.withhold || []) withhold.add(w)
    Object.assign(moduleEntries, c.moduleEntries || {})
    Object.assign(barrelExtra, c.barrelExtra || {})
    Object.assign(nodeModules, c.nodeModules || {})
    Object.assign(extraFiles, c.extraFiles || {})
    Object.assign(exportsPatch, c.exportsPatch || {})
    if (c.configPatch) configPatches.push(c.configPatch)
    // A null field is removed, so a control can take away what an earlier one added.
    for (const [k, v] of Object.entries(c.pkg || {})) {
      if (v === null) delete pkg[k]
      else pkg[k] = typeof v === 'object' && !Array.isArray(v) ? { ...(pkg[k] || {}), ...v } : v
    }
    if (c.owners) owners = c.owners
    if (c.layout) layout = c.layout
    if (c.augmentations) augmentations = c.augmentations
    if (c.optionalPeers) optionalPeers = c.optionalPeers
    if (c.noOwnerMap) noOwnerMap = true
  }
  const direct = (dir) =>
    Object.keys(files)
      .filter((p) => p.startsWith(dir + '/') && !p.slice(dir.length + 1).includes('/') && p.endsWith('.d.ts') && !p.endsWith('/index.d.ts'))
      .sort()
  const moduleTargets = new Set(Object.values(moduleEntries))
  for (const key of XE_ENTRIES) {
    const dir = dirOfEntry(key)
    const lines = []
    for (const d of [dir, ...(barrelExtra[key] || [])]) {
      for (const m of direct(d).filter((m) => !withhold.has(m) && !moduleTargets.has(m))) {
        const rel = posix.relative(dir, m).replace(/\.d\.ts$/, '.js')
        lines.push(`export * from '${rel.startsWith('.') ? rel : './' + rel}';`)
      }
    }
    files[`${dir}/index.d.ts`] = (lines.length ? lines.join('\n') : 'export {};') + '\n'
  }
  const entries = [...XE_ENTRIES, ...Object.keys(moduleEntries)]
  const defaultOwners = Object.fromEntries([
    ...XE_ENTRIES.map((k) => [k, [dirOfEntry(k)]]),
    ...Object.entries(moduleEntries).map(([k, m]) => [k, [posix.dirname(m)]]),
  ])
  return { files, entries, moduleEntries, owners: owners || defaultOwners, layout: layout || defaultOwners, augmentations, nodeModules, pkg, noOwnerMap, tsconfig, configPatches, extraFiles, exportsPatch, optionalPeers }
}

/** The fixture's own layout table, in the shape `24-layout.md` section 3 writes it. */
function layoutDocument(layout) {
  const rows = Object.entries(layout).flatMap(([k, ds]) => ds.map((d) => `| \`${d}/\` | \`${k === '.' ? '.' : k.slice(1)}\` | x | 0 |`))
  return [
    '# fixture layout',
    '',
    '## 3. The directories',
    '',
    '| Directory | Entry | What belongs in it | Rows landing |',
    '|---|---|---|---|',
    ...rows,
    '| `src/internal/` | none | x | 0 |',
    '| `src/identity/` | none | x | 0 |',
    '| `src/http/` | none | x | 0 |',
    '| `src/<entry>/unpublished/` | none | x | 0 |',
    '',
    '## 4. Next',
    '',
  ].join('\n')
}

/** The owner map ABI-08 judges a package by, pointing at the fixture's own layout table. */
export function ownerMapOf(fx) {
  return {
    layout: { document: 'design/24-layout.md', heading: '## 3. The directories' },
    entries: fx.owners,
    augmentations: fx.augmentations,
    optionalPeers: fx.optionalPeers,
  }
}

/**
 * Write a fixture into `dir`, replacing whatever an earlier write left there except `etc/`, which is
 * what a case commits and then plants a defect over.
 */
export function xeWrite(dir, names, opts = {}) {
  const fx = xeFixtureWith(names)
  mkdirSync(dir, { recursive: true })
  rmSync(join(dir, 'build'), { recursive: true, force: true })
  rmSync(join(dir, 'node_modules'), { recursive: true, force: true })
  for (const f of readdirSync(dir).filter((f) => /^api-extractor(\.[^.]+)?\.json$/.test(f) || f === 'entry-directories.json')) rmSync(join(dir, f))
  mkdirSync(join(dir, 'etc'), { recursive: true })
  const exportsMap = {}
  for (const key of fx.entries) {
    const mod = fx.moduleEntries[key]
    const base = mod ? './build/' + mod.replace(/\.d\.ts$/, '') : key === '.' ? './build/src/index' : `./build/${dirOfEntry(key)}/index`
    exportsMap[key] = { types: `${base}.d.ts`, import: `${base}.js` }
    const cfg = {
      mainEntryPointFilePath: '<projectFolder>/' + base.slice(2) + '.d.ts',
      apiReport: { enabled: true, reportFolder: '<projectFolder>/etc/', reportTempFolder: '<projectFolder>/temp/', reportFileName: xeGolden(key) },
      docModel: { enabled: false },
      dtsRollup: { enabled: false },
      tsdocMetadata: { enabled: false },
      messages: { extractorMessageReporting: { 'ae-missing-release-tag': { logLevel: 'none' } } },
    }
    if (opts.messages) cfg.messages = opts.messages
    const patched = fx.configPatches.reduce((c, patch) => patch(key, c), cfg)
    writeFileSync(join(dir, xeConfigName(key)), JSON.stringify(patched, null, 2))
  }
  for (const [p, body] of Object.entries(fx.extraFiles)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true })
    writeFileSync(join(dir, p), body)
  }
  for (const [name, body] of Object.entries(opts.extraConfigs || {})) writeFileSync(join(dir, name), JSON.stringify(body, null, 2))
  Object.assign(exportsMap, fx.exportsPatch)
  const pkg = { name: opts.name || '@fx/sol', version: '0.0.0', type: 'module', files: ['build'], exports: exportsMap, ...fx.pkg }
  writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg, null, 2))
  writeFileSync(
    join(dir, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', strict: true, skipLibCheck: true, types: [], ...fx.tsconfig }, include: ['build/**/*.d.ts'] }, null, 2)
  )
  writeFileSync(join(dir, 'tsconfig.build.json'), JSON.stringify({ extends: './tsconfig.json', compilerOptions: { outDir: './build', rootDir: './' }, include: ['src/**/*.ts'] }, null, 2))
  if (!fx.noOwnerMap && !opts.noOwnerMap) {
    writeFileSync(join(dir, 'entry-directories.json'), JSON.stringify(ownerMapOf(fx), null, 2))
    mkdirSync(join(dir, 'design'), { recursive: true })
    writeFileSync(join(dir, 'design', '24-layout.md'), layoutDocument(fx.layout))
  }
  for (const [p, body] of Object.entries(fx.files)) {
    mkdirSync(dirname(join(dir, 'build', p)), { recursive: true })
    writeFileSync(join(dir, 'build', p), body)
  }
  for (const [p, body] of Object.entries(fx.nodeModules)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true })
    writeFileSync(join(dir, p), body)
  }
  return fx
}

/**
 * An api-extractor that is the installed one with ONE thing changed after it runs: the doc model it
 * wrote. It is how the self-test plants a doc model that has lost a field, an item, or its version,
 * and how it plants the canary's own failure, a tool that trims `@internal` at the pinned version. The
 * shape is a wrapper rather than a patched copy because a patched copy of a 20 MB package per case is
 * minutes, and because what the gate reads is the model file and nothing else of the tool's insides.
 *
 * `tamper` receives the parsed model and returns the model to write. `messages`, when given, sees every
 * message before the gate's own callback does, may rewrite it, and returns false to drop it, which is
 * how a tool whose `ae-forgotten-export` stream disagrees with its own doc model is planted. `version`
 * is what the wrapper's own package.json claims, which is what the gate reads as "the installed
 * api-extractor".
 */
export function fakeExtractor(root, name, realEntry, { version, tamper, messages = null, prepared = null }) {
  const dir = join(root, 'fake-extractors', name)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'lib-commonjs', 'schemas'), { recursive: true })
  const realLib = dirname(realEntry)
  const realPkgDir = dirname(realLib)
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@microsoft/api-extractor', version, main: 'lib-commonjs/index.js' }, null, 2))
  writeFileSync(join(dir, 'lib-commonjs', 'schemas', 'api-extractor-defaults.json'), readFileSync(join(realLib, 'schemas', 'api-extractor-defaults.json')))
  writeFileSync(join(dir, 'tamper.cjs'), `module.exports = ${tamper.toString()};\n`)
  writeFileSync(join(dir, 'messages.cjs'), `module.exports = ${messages ? messages.toString() : 'null'};\n`)
  writeFileSync(join(dir, 'prepared.cjs'), `module.exports = ${prepared ? prepared.toString() : 'null'};\n`)
  writeFileSync(
    join(dir, 'lib-commonjs', 'index.js'),
    [
      "'use strict';",
      `const real = require(${JSON.stringify(realEntry)});`,
      "const fs = require('node:fs');",
      "const tamper = require('../tamper.cjs');",
      "const keep = require('../messages.cjs');",
      "const reshape = require('../prepared.cjs');",
      'const ExtractorConfig = Object.create(real.ExtractorConfig);',
      'ExtractorConfig.prepare = function (options) {',
      '  const config = real.ExtractorConfig.prepare(options);',
      '  return reshape ? reshape(config) : config;',
      '};',
      'const Extractor = Object.create(real.Extractor);',
      'Extractor.invoke = function (config, options) {',
      '  if (keep && options && options.messageCallback) {',
      '    const heard = options.messageCallback;',
      '    options = { ...options, messageCallback: (m) => { if (keep(m)) return heard(m); m.handled = true; m.logLevel = "none"; } };',
      '  }',
      '  const result = real.Extractor.invoke(config, options);',
      '  if (config.docModelGenerationOptions && config.apiJsonFilePath && fs.existsSync(config.apiJsonFilePath)) {',
      "    const model = JSON.parse(fs.readFileSync(config.apiJsonFilePath, 'utf8'));",
      '    fs.writeFileSync(config.apiJsonFilePath, JSON.stringify(tamper(model)));',
      '  }',
      '  return result;',
      '};',
      'module.exports = { ...real, Extractor, ExtractorConfig };',
      '',
    ].join('\n')
  )
  // The gate resolves TypeScript from the api-extractor it was handed, so the wrapper carries a shim
  // that requires the real one's, and the program and the checker stay one TypeScript instance. A shim
  // and not a junction: a recursive delete of a directory holding a junction is a hazard this
  // repository has already named on this machine.
  const realTs = createRequire(join(realPkgDir, 'package.json')).resolve('typescript')
  mkdirSync(join(dir, 'node_modules', 'typescript'), { recursive: true })
  writeFileSync(join(dir, 'node_modules', 'typescript', 'package.json'), JSON.stringify({ name: 'typescript', version: '0.0.0-shim', main: 'index.js' }))
  writeFileSync(join(dir, 'node_modules', 'typescript', 'index.js'), `module.exports = require(${JSON.stringify(realTs)});\n`)
  return join(dir, 'lib-commonjs', 'index.js')
}
