import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * Docs-integrity for the AI satellite's nested config surface, and for the tool
 * authoring surface the guide teaches.
 *
 * Core's `config_documented.spec.ts` walks TOP-LEVEL config keys, so it sees `config.ai`
 * and stops there. Everything under it is invisible: a new bound, a new hook or a renamed
 * option could ship undocumented and every gate would stay green.
 *
 * The walker below closes that for the whole block rather than for one nested interface.
 * It is table-driven for a specific reason: this bundle adds a config block per wave, and
 * a hardcoded pair per block means each wave has to remember to add a guard nobody will
 * miss until the docs have already rotted. One row per interface makes the omission the
 * loud thing instead of the quiet one.
 *
 * Files only (no Ignitor, no DB), so it belongs in the architectural tier.
 */

const PKG_ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))
const TOOLS_DOC = REPO_ROOT + 'docs/guides/satellites/ai-tools.md'
const SECURITY_DOC = REPO_ROOT + 'docs/guides/satellites/ai-security.md'
const AI_DOC = REPO_ROOT + 'docs/guides/satellites/ai.md'
const CONFIG_REFERENCE = REPO_ROOT + 'docs/reference/configuration.md'
const COMPANION_DOC = REPO_ROOT + 'docs/guides/satellites/ai-companion-session.md'
const DEFINE_CONFIG = PKG_ROOT + 'src/config/define_config.ts'
const COMPLIANCE_TYPES = PKG_ROOT + 'src/compliance/types.ts'
const MODEL_CATALOG_TYPES = PKG_ROOT + 'src/config/model_catalog.ts'
const FIELD_PREDICATE_TYPES = PKG_ROOT + 'src/config/field_predicate.ts'
const REVIEW_RULE_TYPES = PKG_ROOT + 'src/config/review_rule.ts'
const TOOLS_SURFACE = PKG_ROOT + 'src/tools/index.ts'
const PACKAGE_JSON = PKG_ROOT + 'package.json'

/** One nested `config.ai.*` block and where a reader is entitled to find it. */
interface ConfigSurfaceRow {
  /** The interface declared in `define_config.ts`. */
  readonly interfaceName: string
  /** The dotted path, used in the failure message so it names the real thing. */
  readonly configPath: string
  /** Pages that may document it. A key documented on any of them counts. */
  readonly docPages: readonly string[]
  /**
   * A few keys the parse must surface. Without this a renamed interface returns an empty
   * key list and the row passes while guarding nothing, which is the worst outcome
   * available: a green gate over an unread file.
   */
  readonly sanityKeys: readonly string[]
  /**
   * Where the interface is declared, when it is not `define_config.ts`. The policy
   * engine keeps its host-authoring types next to the engine that reads them, so the
   * walker has to be told rather than assume one file.
   */
  readonly declaredIn?: string
}

/**
 * The table every later wave adds one row to. `configuration.md` is on every row because
 * it carries the complete dotted-path surface; the guides are listed where they teach the
 * block in prose, so a key explained there rather than tabulated still counts.
 */
const CONFIG_SURFACE: readonly ConfigSurfaceRow[] = [
  {
    interfaceName: 'AiConfig',
    configPath: 'config.ai',
    docPages: [CONFIG_REFERENCE, AI_DOC, SECURITY_DOC, TOOLS_DOC],
    sanityKeys: ['allowedProviders', 'embedding', 'memory', 'audit', 'tools'],
  },
  {
    interfaceName: 'AIProviderConfig',
    configPath: 'config.ai.<provider>',
    docPages: [CONFIG_REFERENCE, AI_DOC],
    sanityKeys: ['apiKey', 'baseUrl', 'allowedModels'],
  },
  {
    interfaceName: 'AIEmbeddingConfig',
    configPath: 'config.ai.embedding',
    docPages: [CONFIG_REFERENCE, AI_DOC],
    sanityKeys: ['provider', 'dimension', 'authorizeIngestion'],
  },
  {
    interfaceName: 'AIIngestionConfig',
    configPath: 'config.ai.embedding.ingestion',
    docPages: [CONFIG_REFERENCE, AI_DOC],
    sanityKeys: ['enabled', 'maxDocuments'],
  },
  {
    interfaceName: 'AIRetrievalConfig',
    configPath: 'config.ai.retrieval',
    docPages: [CONFIG_REFERENCE, AI_DOC],
    sanityKeys: ['retrievalFilter', 'maxLimit'],
  },
  {
    interfaceName: 'AIMemoryConfig',
    configPath: 'config.ai.memory',
    docPages: [CONFIG_REFERENCE, AI_DOC],
    sanityKeys: ['maxTurns', 'ttlMs', 'encryption'],
  },
  {
    interfaceName: 'AIAuditConfig',
    configPath: 'config.ai.audit',
    docPages: [CONFIG_REFERENCE, AI_DOC, SECURITY_DOC],
    sanityKeys: ['enabled', 'anomaly'],
  },
  {
    interfaceName: 'AIAnomalyConfig',
    configPath: 'config.ai.audit.anomaly',
    docPages: [CONFIG_REFERENCE, SECURITY_DOC],
    sanityKeys: ['windowMs', 'threshold'],
  },
  {
    interfaceName: 'AIAuditReplicationConfig',
    configPath: 'config.ai.audit.replication',
    docPages: [CONFIG_REFERENCE, AI_DOC, SECURITY_DOC],
    sanityKeys: ['sink'],
  },
  {
    interfaceName: 'AIResilienceConfig',
    configPath: 'config.ai.resilience',
    docPages: [CONFIG_REFERENCE, SECURITY_DOC],
    sanityKeys: ['memory', 'idempotency', 'rateLimit'],
  },
  {
    interfaceName: 'AIInjectionConfig',
    configPath: 'config.ai.injection',
    docPages: [CONFIG_REFERENCE, SECURITY_DOC],
    sanityKeys: ['classifier', 'onError', 'scanRetrieved'],
  },
  {
    interfaceName: 'AIProviderCircuitConfig',
    configPath: 'config.ai.providerCircuit',
    docPages: [CONFIG_REFERENCE, AI_DOC],
    sanityKeys: ['enabled', 'volumeThreshold', 'slowTtfbMs', 'reroute'],
  },
  {
    interfaceName: 'AISelfHostedConfig',
    configPath: 'config.ai.selfHosted',
    docPages: [CONFIG_REFERENCE, AI_DOC],
    sanityKeys: ['origins'],
  },
  {
    interfaceName: 'AIOutputDlpConfig',
    configPath: 'config.ai.outputDlp',
    docPages: [CONFIG_REFERENCE, SECURITY_DOC],
    sanityKeys: ['detectors', 'onMatch', 'overlapChars'],
  },
  {
    interfaceName: 'AIVisionConfig',
    configPath: 'config.ai.vision',
    docPages: [CONFIG_REFERENCE, SECURITY_DOC],
    sanityKeys: ['preparer', 'maxImageBytes', 'minImageLongEdgePx', 'signatures'],
  },
  {
    interfaceName: 'AiSemanticCacheConfig',
    configPath: 'config.ai.semanticCache',
    docPages: [CONFIG_REFERENCE, AI_DOC],
    sanityKeys: ['enabled', 'ttlMs'],
  },
  {
    interfaceName: 'AIDocumentsConfig',
    configPath: 'config.ai.documents',
    docPages: [CONFIG_REFERENCE, AI_DOC],
    sanityKeys: ['paginator', 'maxPages', 'maxPageChars', 'maxDocumentChars'],
  },
  {
    interfaceName: 'AIExtractConfig',
    configPath: 'config.ai.extract',
    docPages: [CONFIG_REFERENCE, AI_DOC],
    sanityKeys: [
      'parseOutput',
      'maxRepairAttempts',
      'maxOutputChars',
      'resolveReference',
      'predicates',
    ],
  },
  {
    interfaceName: 'AICompanionConfig',
    configPath: 'config.ai.companion',
    docPages: [CONFIG_REFERENCE, COMPANION_DOC],
    sanityKeys: ['enabled', 'authorizeHandoff', 'sessionTtlMs', 'maxStreamsPerUser'],
  },
  {
    interfaceName: 'AICostConfig',
    configPath: 'config.ai.cost',
    docPages: [CONFIG_REFERENCE, AI_DOC],
    sanityKeys: ['priceBook', 'currency', 'maxRequestMicros'],
  },
  {
    interfaceName: 'AIModelsConfig',
    configPath: 'config.ai.models',
    docPages: [CONFIG_REFERENCE, AI_DOC],
    sanityKeys: ['catalog', 'resolverTimeoutMs'],
  },
  {
    interfaceName: 'AITaskDeclaration',
    configPath: 'config.ai.models.tasks.<name>',
    docPages: [CONFIG_REFERENCE, AI_DOC],
    sanityKeys: ['requires'],
  },
  {
    interfaceName: 'AIModelRouteConfig',
    configPath: 'config.ai.models.route',
    docPages: [CONFIG_REFERENCE, AI_DOC],
    sanityKeys: ['order'],
  },
  {
    interfaceName: 'ModelCatalogEntry',
    configPath: 'config.ai.models.catalog[]',
    docPages: [CONFIG_REFERENCE, AI_DOC],
    sanityKeys: ['id', 'provider', 'capabilities', 'status'],
    declaredIn: MODEL_CATALOG_TYPES,
  },
  {
    interfaceName: 'AIFieldPredicate',
    configPath: 'config.ai.extract.predicates[]',
    docPages: [CONFIG_REFERENCE, AI_DOC],
    sanityKeys: ['name', 'onFail', 'check'],
    declaredIn: FIELD_PREDICATE_TYPES,
  },
  {
    interfaceName: 'AIExtractReviewRule',
    configPath: 'config.ai.extract.review[]',
    docPages: [CONFIG_REFERENCE, AI_DOC],
    sanityKeys: ['name', 'when', 'summarize'],
    declaredIn: REVIEW_RULE_TYPES,
  },
  {
    interfaceName: 'AIToolsConfig',
    configPath: 'config.ai.tools',
    docPages: [CONFIG_REFERENCE, TOOLS_DOC],
    sanityKeys: ['registry', 'resolveTools', 'authorizeTool', 'actionTools', 'maxRounds'],
  },
  {
    interfaceName: 'AIToolHostDefinition',
    configPath: 'config.ai.tools.registry[]',
    docPages: [CONFIG_REFERENCE, TOOLS_DOC],
    sanityKeys: ['handler', 'requiresConfirmation', 'parseInput'],
  },
  {
    interfaceName: 'ModelPrice',
    configPath: 'config.ai.cost.priceBook',
    docPages: [CONFIG_REFERENCE, AI_DOC],
    sanityKeys: ['inputMicrosPerKToken', 'outputMicrosPerKToken'],
  },
  {
    interfaceName: 'AIExtractPromptTurn',
    configPath: 'config.ai.extract.prompt[]',
    docPages: [CONFIG_REFERENCE, AI_DOC],
    sanityKeys: ['role', 'content'],
  },
  {
    interfaceName: 'AIImageSignature',
    configPath: 'config.ai.vision.signatures[]',
    docPages: [CONFIG_REFERENCE, SECURITY_DOC],
    sanityKeys: ['mediaType', 'match'],
  },
  {
    interfaceName: 'AIImageSignatureClause',
    configPath: 'config.ai.vision.signatures[].match[]',
    docPages: [CONFIG_REFERENCE, SECURITY_DOC],
    sanityKeys: ['offset', 'hex'],
  },
  {
    interfaceName: 'AIComplianceConfig',
    configPath: 'config.ai.compliance',
    docPages: [CONFIG_REFERENCE, SECURITY_DOC],
    sanityKeys: ['profiles', 'applicableProfiles'],
    declaredIn: COMPLIANCE_TYPES,
  },
  {
    interfaceName: 'RegulatoryProfile',
    configPath: 'config.ai.compliance.profiles[]',
    docPages: [CONFIG_REFERENCE, SECURITY_DOC],
    sanityKeys: ['id', 'manifestVersion', 'obligations'],
    declaredIn: COMPLIANCE_TYPES,
  },
  {
    interfaceName: 'Obligation',
    configPath: 'config.ai.compliance.profiles[].obligations[]',
    docPages: [CONFIG_REFERENCE, SECURITY_DOC],
    sanityKeys: ['id', 'framework', 'citation', 'requires'],
    declaredIn: COMPLIANCE_TYPES,
  },
]

/**
 * Shapes declared in `define_config.ts` that a host never writes.
 *
 * Every other interface in that file is a declaration: something a deployment writes
 * down once, which a reader has to be able to find documented in order to write at
 * all. These three cross the seam the other way, at request time, as values this
 * package hands the host or takes back from it. They are taught where their seam is
 * taught, and filing them under a `config.` path no host ever types would document
 * them in the one place nobody would look.
 */
const NOT_HOST_AUTHORED: readonly string[] = [
  // Handed to `audit.onAnomaly` when a threshold trips.
  'AIAnomalySummary',
  // What a host's `injection.classifier` answers, once per request.
  'InjectionVerdict',
  // Handed to a tool handler, for the duration of one call.
  'ToolContext',
]

/**
 * Whether a key is really documented, rather than merely appearing somewhere as an
 * English word.
 *
 * Three shapes count, in descending order of how sure we are. The exact dotted path under
 * this block (`` `ai.embedding.provider` ``) is unambiguous and is what the reference
 * table uses. The other two come from core's `config_documented.spec.ts`: an inline-code
 * token, and a property in a code fence, which is how the guides teach a block. A bare
 * `includes` is deliberately NOT one of them, because it lets a key named `memory` be
 * satisfied by the sentence "conversation memory is opt-in", which is a false green in
 * exactly the place it matters.
 */
function isDocumented(key: string, corpus: string, configPath: string): boolean {
  const dotted = `${configPath.replace(/^config\./, '')}.${key}`
  if (corpus.includes('`' + dotted + '`')) return true
  const asToken = new RegExp('`' + key + '[.`?:]')
  const asProperty = new RegExp('\\b' + key + '\\s*\\??:')
  return asToken.test(corpus) || asProperty.test(corpus)
}

const read = (path: string) => readFileSync(path, 'utf8')

/** Top-level property names of an `export interface <name> { ... }`, brace-matched. */
function interfaceKeys(source: string, name: string): string[] {
  // Anchored on a word boundary: a bare indexOf for `interface Obligation` finds
  // `interface ObligationRequirement` when that is declared first, and the row then
  // guards a different interface than the one it names.
  const declaration = new RegExp(`interface ${name}\\b`).exec(source)
  const start = declaration?.index ?? -1
  if (start === -1) return []
  const open = source.indexOf('{', start)
  let depth = 0
  let end = open
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') {
      depth--
      if (depth === 0) {
        end = i
        break
      }
    }
  }
  const body = source.slice(open + 1, end)
  const keys: string[] = []
  let d = 0
  for (const line of body.split('\n')) {
    const opens = (line.match(/\{/g) ?? []).length
    const closes = (line.match(/\}/g) ?? []).length
    // `readonly` is optional on the way in. Without absorbing it, an interface that
    // declares its properties readonly parses to zero keys and its row guards nothing;
    // the sanity-key assertion is what turned that from a silent green into this fix.
    const m = d === 0 ? line.match(/^\s*(?:readonly\s+)?(\w+)\??\s*:/) : null
    if (m) keys.push(m[1]!)
    d += opens - closes
  }
  return keys
}

/** Exported function names from the public `./tools` surface. */
function exportedFunctions(source: string): string[] {
  return [...source.matchAll(/^export function (\w+)/gm)].map((m) => m[1]!)
}

test.group('Docs integrity: the nested config.ai surface', () => {
  for (const row of CONFIG_SURFACE) {
    test(`every ${row.configPath} option is documented`, ({ assert }) => {
      const source = read(row.declaredIn ?? DEFINE_CONFIG)
      const keys = interfaceKeys(source, row.interfaceName)

      assert.includeMembers(
        keys,
        [...row.sanityKeys],
        `the ${row.interfaceName} parse returned nothing recognisable, so this row would ` +
          `guard an empty set. Did the interface get renamed?`
      )

      const corpus = row.docPages.map(read).join('\n')
      const undocumented = keys.filter((key) => !isDocumented(key, corpus, row.configPath))
      assert.deepEqual(
        undocumented,
        [],
        `These ${row.configPath} options are declared but documented nowhere a reader ` +
          `would look (core's top-level config_documented spec cannot see nested keys): ` +
          `${undocumented.join(', ')}`
      )
    })
  }

  test('the table covers every host-authored shape declared in define_config', ({ assert }) => {
    // The meta-guard, and it used to read `AI\w*Config`, which made the NAME of a type
    // stand in for whether a host has to write it. `AITaskDeclaration` was the first one
    // to fall through: a nested authoring shape, declared, exported, and invisible to
    // every gate on this page, which is how it arrived carrying an undocumented key.
    // A reader who cannot find an option documented cannot write it, and what decides
    // that is authorship, not a suffix.
    const declared = [...read(DEFINE_CONFIG).matchAll(/^export interface (\w+)/gm)].map(
      (match) => match[1]!
    )
    assert.isAbove(
      declared.length,
      20,
      `the define_config parse returned ${declared.length} interfaces, so this guard is ` +
        `about to pass over an empty set. Did the file move or the declarations change shape?`
    )

    const stale = NOT_HOST_AUTHORED.filter((name) => !declared.includes(name))
    assert.deepEqual(
      stale,
      [],
      `These exemptions name types define_config no longer declares, so they are covering ` +
        `nothing and would keep covering nothing after a rename: ${stale.join(', ')}`
    )

    const covered = new Set(CONFIG_SURFACE.map((row) => row.interfaceName))
    const missing = declared.filter(
      (name) => !covered.has(name) && !NOT_HOST_AUTHORED.includes(name)
    )

    assert.deepEqual(
      missing,
      [],
      `These shapes have no row in CONFIG_SURFACE, so nothing checks that a host can find ` +
        `out how to write them: ${missing.join(', ')}. If one is handed to the host rather ` +
        `than written by it, exempt it in NOT_HOST_AUTHORED with the reason.`
    )
  })
})

test.group('Docs integrity: AI tools surface', () => {
  test('every public ./tools authoring helper is documented', ({ assert }) => {
    const page = read(TOOLS_DOC)
    const helpers = exportedFunctions(read(TOOLS_SURFACE))
    assert.includeMembers(helpers, ['readOnlyTool'], 'the ./tools surface should export helpers')

    // `defineTool` / `defineAiTools` are type-inference identities a host may never
    // name; what must be documented is the path a reader is told to take. Assert the
    // ergonomic entry point and the import path explicitly rather than every symbol.
    assert.include(page, 'readOnlyTool', 'the minimal authoring path must be documented')
    assert.include(
      page,
      '@adonisjs-lasagna/ai/tools',
      'the guide must name the real import path for the authoring surface'
    )
  })

  test('the ./tools subpath is a real export, not just a documented one', ({ assert }) => {
    // The guide tells hosts to import from `@adonisjs-lasagna/ai/tools`. Both halves
    // of the export map must carry it: `exports` for runtime, `typesVersions` for the
    // declarations TypeScript resolves separately.
    const pkg = JSON.parse(read(PACKAGE_JSON)) as {
      exports?: Record<string, unknown>
      typesVersions?: Record<string, Record<string, string[]>>
    }
    // `Object.hasOwn`, not `assert.property`: chai reads a dot in the key as a nested
    // path, so `property(exports, './tools')` looks for `exports['']['/tools']` and
    // fails on an export map that is perfectly correct.
    assert.isTrue(
      Object.hasOwn(pkg.exports ?? {}, './tools'),
      'package.json exports must expose ./tools'
    )
    assert.isTrue(
      Object.hasOwn(pkg.typesVersions?.['*'] ?? {}, 'tools'),
      'package.json typesVersions must expose tools (TypeScript resolves declarations separately)'
    )
  })

  test('the tool error codes a host handles are documented', ({ assert }) => {
    // A host writing a client against the stream needs the codes by name: these are
    // what arrive as an in-band `event: error`, or as a pre-flight status. The
    // action-confirmation codes are included so the mutating-tool surface cannot drift
    // back to being undocumented once it shipped.
    const page = read(TOOLS_DOC)
    for (const code of [
      'tool_denied',
      'tool_action_disabled',
      'tool_budget_exhausted',
      'tool_confirmation_required',
      'tool_confirmation_invalid',
      'tool_action_unavailable',
    ]) {
      assert.include(page, code, `the guide must document the ${code} refusal`)
    }
  })

  test('the security page reflects that tools shipped, not that they are post-1.0', ({
    assert,
  }) => {
    // The anti-drift that matters most: a threat model claiming a surface does not
    // exist, after it shipped, is worse than no threat model. Vector #12 / I7 / LLM06
    // must no longer be described as unimplemented.
    const page = read(SECURITY_DOC)
    assert.notMatch(
      page,
      /Tools ship post-1\.0/i,
      'vector #12 still claims tools are post-1.0, but they shipped'
    )
    assert.notMatch(
      page,
      /I7 is fixed but unimplemented/i,
      'the I7 row still claims the invariant is unimplemented'
    )
    assert.notMatch(
      page,
      /Post-1\.0 \(unimplemented\)/i,
      'the invariants table still marks I7 as unimplemented'
    )
    // And it must point at the guide that now teaches the surface.
    assert.include(page, '/guides/satellites/ai-tools')
  })
})
