/**
 * The module manifest: which module may import which, as one table rather than eighteen rules.
 *
 * `02-module-map.md` section 4 asks for exactly this, "one manifest, not eighteen rules", and names
 * it as the single source consumed by the layering spec and by the ten `check-ai-invariant-*.mjs`
 * scripts that each re-derive membership from their own path prefixes. It is a frozen constant and
 * it is held by `tests/@architecture/boundaries/ai_module_layering.spec.ts`.
 *
 * ## WHAT THIS TABLE IS, AND IT IS NOT WHAT SECTION 3 HOPED FOR
 *
 * **It pins what the package IS, not what it should become, and the difference was measured before
 * the first file moved.** A pure rename relabels nodes and cannot delete an edge, so every boundary
 * rule in section 3 was decided by the assignment alone and could be tested in advance. Five of the
 * nine turned out false of this tree. Writing the aspirational sets here instead would have produced
 * a manifest the package violates on the day it lands, and a spec that is red for reasons no rename
 * can fix is a spec somebody deletes.
 *
 * So {@link AI_MODULE_GRAPH} is the measured quotient of the import graph, and what it buys is a
 * RATCHET: a new edge between two modules that do not already have one is a red run. That is less
 * than section 3 wanted and far more than the package had, which was nothing. The gap between the
 * two is {@link TARGET_RULES}, and each row there names the rail that closes it.
 *
 * ## THE TWO CYCLES, AND WHY `config/` CONTAINING ONE IS NOT THE QUESTION
 *
 * Section 3 says `config/` "deliberately contains the eight-file cycle rather than pretending to
 * break it", and section 4 asks the spec to assert the surviving file-level cycle is wholly inside
 * it. **Measured against this tree, the runtime import graph is ACYCLIC at the file level.** The
 * eight-file config spine and the two-file `compliance/` pair are cycles only when type-only edges
 * are counted, and the walker this package already trusts skips those, correctly: a type-only cycle
 * is erased at compile time and cannot produce an initialisation-order bug. So that assertion would
 * have been red, or green over nothing.
 *
 * What DOES cycle is the module graph, in two components, and both are recorded in
 * {@link MODULE_CYCLES} rather than asserted away:
 *
 *   - a 14-module component, driven by `config/validate_config.ts` reaching into three rails;
 *   - `boot` and `diagnostics`, because two doctor checks import the mount gate.
 *
 * ## WHAT NO TABLE HERE CAN SEE
 *
 * Section 7's honesty bound, restated because it applies to this file and not only to the spec: a
 * dynamic `import()` with a computed specifier is invisible, and so is a rail reaching another
 * rail's behaviour through a container resolution instead of an import. Container-mediated coupling
 * is outside every mechanism in this file. The mitigation is that new cross-rail dependencies are
 * container-resolved only through `boot/`, which the spec CAN see, and it is a convention rather
 * than a control.
 */

/** The platform modules. They own no domain, and `diagnostics/` is importable only by `boot/`. */
export const PLATFORM_MODULES = ['config', 'runtime', 'guards', 'diagnostics', 'boot'] as const

/** The thirteen rails, each owning one subject end to end. */
export const RAIL_MODULES = [
  'access',
  'async',
  'audit',
  'chat',
  'companion',
  'compliance',
  'cost',
  'egress',
  'extraction',
  'images',
  'retrieval',
  'stream',
  'tools',
] as const

/**
 * The published test doubles, which are neither platform nor a rail.
 *
 * Section 3's eighteen modules do not cover the tree: `src/testing/` is a published entry of mock
 * providers and conformance helpers and appears in no table there. It is named here rather than
 * folded into one of the eighteen, because folding it in would have been the sort of quiet
 * reassignment this manifest exists to prevent.
 */
export const SUPPORT_MODULES = ['testing'] as const

/** Every module of the package. */
export const AI_MODULES = [...PLATFORM_MODULES, ...RAIL_MODULES, ...SUPPORT_MODULES] as const

export type AiModule = (typeof AI_MODULES)[number]

/**
 * Module to the set of modules it may import, measured from the tree at wave 1's close.
 *
 * A module may always import itself. An empty array means the module imports nothing else in the
 * package, which is true of nothing today: even `runtime/` and `guards/` reach `config/`.
 */
export const AI_MODULE_GRAPH: Readonly<Record<AiModule, readonly AiModule[]>> = Object.freeze({
  access: ['config', 'guards', 'runtime'],
  async: ['access', 'audit', 'compliance', 'config', 'egress', 'guards', 'retrieval', 'runtime'],
  audit: ['access', 'config', 'guards', 'runtime'],
  // `images` since M3 of `16-images.md`, and the RATCHET IS WHAT FOUND IT: `boot` already declared
  // twelve of the thirteen rails, and `images` was the one it did not, for no reason anybody chose.
  // Nothing from that rail had ever been published as a VALUE. Types are erased, so the barrel's
  // `export type { AIImageRejectReason, ... }` never produced an edge, and M3 publishes
  // `AI_IMAGE_REJECT_CODES` because the open alias now names its member type and api-extractor
  // reports `ae-forgotten-export` otherwise. So the manifest was wrong rather than the edge, which
  // is the one of the two answers this table's own docblock says to write down: re-exporting a
  // rail's published vocabulary is what `boot/index.ts` IS, and it does it for every other rail.
  // Moving the array into `config/` was the alternative and it is the worse one, because
  // `IMAGE_FAULT` and `CODE_BY_IMAGE_FAULT` key on it and a vocabulary in one module with its
  // totality in another is how the two come to disagree.
  boot: [
    'access',
    'async',
    'audit',
    'chat',
    'companion',
    'compliance',
    'config',
    'cost',
    'diagnostics',
    'egress',
    'extraction',
    'guards',
    'images',
    'retrieval',
    'runtime',
    'stream',
    'tools',
  ],
  chat: [
    'access',
    'async',
    'audit',
    'compliance',
    'config',
    'cost',
    'egress',
    'extraction',
    'guards',
    'images',
    'retrieval',
    'runtime',
    'stream',
    'tools',
  ],
  companion: [
    'access',
    'audit',
    'compliance',
    'config',
    'cost',
    'guards',
    'images',
    'runtime',
    'stream',
  ],
  compliance: ['audit', 'guards', 'retrieval', 'runtime'],
  config: ['compliance', 'extraction', 'guards'],
  // `async` since N4 of `15-async-idempotency.md`, and the edge is the invariant rather than a
  // convenience. `AiIdempotencyScope` carries a brand keyed on a non-exported `unique symbol`, so a
  // scope cannot be written as an object literal anywhere: the only route to one is a mint in the
  // module that owns the carrier. `cost/semantic_cache.ts` had a literal, which is one of the five
  // N4 names, and it keeps everything that was actually ITS business, the choice of the shared
  // principal and the proof that the request was principal-invariant before an entry was written or
  // read. What crosses here is the carrier and nothing else. Before this the edge was type-only and
  // therefore erased, which is why the manifest did not carry it: a brand turns a type-only
  // dependency into a runtime one, and that is the price of making the literal unspellable.
  cost: ['access', 'async', 'config', 'guards', 'runtime'],
  // `egress` since W8 of `05-egress.md`: the `ai_model_sunset` check reports catalog models whose
  // announced end has not arrived, which means reading the catalog, and the admission that makes a
  // resolver's answer safe to read lives in `egress/model_catalog.ts`. The alternative was a second
  // admission inside `diagnostics/`, which is the shape `admitModelCatalog`'s own docblock refuses:
  // a conformance suite that agrees with a paraphrase of the validator eventually certifies
  // something the router then refuses. Same kind of edge as the `retrieval` and `audit` ones above
  // it, which exist for the same reason: a check about a rail has to read that rail.
  diagnostics: [
    'audit',
    'boot',
    'compliance',
    'config',
    'egress',
    'guards',
    'retrieval',
    'runtime',
  ],
  egress: ['compliance', 'config', 'guards', 'runtime'],
  extraction: [
    'access',
    'async',
    'audit',
    'compliance',
    'config',
    'cost',
    'egress',
    'guards',
    'images',
    'runtime',
    'stream',
    'tools',
  ],
  guards: ['config'],
  images: ['config', 'runtime'],
  retrieval: [
    'access',
    'async',
    'audit',
    'compliance',
    'config',
    'cost',
    'egress',
    'guards',
    'runtime',
  ],
  runtime: ['config'],
  stream: ['config', 'cost', 'egress', 'guards', 'runtime'],
  testing: ['config', 'egress', 'extraction', 'images'],
  tools: ['audit', 'config', 'extraction', 'guards', 'runtime'],
})

/**
 * The module-level cycles this package has, named so that a THIRD one is a red run.
 *
 * Recorded rather than asserted away. Both are real coupling and neither is a rename's business:
 * the first exists because `config/validate_config.ts` validates a host's block by reaching into
 * three rails' vocabularies at boot, and the second because two doctor checks read the mount gate.
 */
export const MODULE_CYCLES: readonly (readonly AiModule[])[] = Object.freeze([
  Object.freeze([
    'access',
    'async',
    'audit',
    'compliance',
    'config',
    'cost',
    'egress',
    'extraction',
    'guards',
    'images',
    'retrieval',
    'runtime',
    'stream',
    'tools',
  ] as const),
  Object.freeze(['boot', 'diagnostics'] as const),
])

/**
 * Section 3's boundary rules that this tree does NOT satisfy, with the rail that closes each.
 *
 * This is the array section 6 calls `residualEdges` and expects to have exactly one member. It has
 * more than one, over three of section 3's rules, and the gap is the finding rather than a failure
 * of the move: a rename cannot delete an edge, so every one of these was already true before the
 * first `git mv` and was simply invisible, which is the whole argument section 2 makes about the
 * old folder vocabulary.
 *
 * Count the rows rather than trusting a number written here. This block said "it has four" while
 * the array below held eight, because the diagnostics rows were added after the sentence was
 * written, and a count in this docblock cannot be anything but stale for long: the list shrinks by
 * design, so the first rail to land makes any figure wrong. No spec can pin one either, since a
 * pinned count is red the moment the ratchet does its job.
 *
 * It is a RATCHET. A row whose edge is gone is a red run, so the list only shrinks, and a rail that
 * repairs one deletes its row in the commit that does it.
 */
export const TARGET_RULES: readonly {
  readonly rule: string
  readonly from: AiModule
  readonly to: AiModule
  readonly sites: readonly string[]
  readonly owner: string
  readonly why: string
}[] = Object.freeze([
  {
    rule: 'config/ imports nothing in the package',
    from: 'config',
    to: 'compliance',
    sites: ['config/validate_config.ts -> compliance/capabilities.ts'],
    owner: 'D10',
    why: 'boot validation reads the compliance capability vocabulary to check a host block against it. Inverting it means a rail registering its own validator, which is a change to how configuration is validated and not to where a file lives',
  },
  {
    rule: 'config/ imports nothing in the package',
    from: 'config',
    to: 'extraction',
    sites: ['config/validate_config.ts -> extraction/extract_schema.ts'],
    owner: 'D3',
    why: 'the same validator compiles a host declared extract schema at boot to reject a bad one early. The schema compiler is the extraction rail s and the check is the config spine s, and one of the two has to move',
  },
  {
    rule: 'config/ imports nothing in the package',
    from: 'config',
    to: 'guards',
    sites: ['config/validate_config.ts -> guards/ai_guard_audit.ts'],
    owner: 'D12',
    why: 'the validator emits a guard event when it refuses a block, so the refusal is auditable. Removing the edge means the caller emits instead, which moves where a boot refusal is recorded',
  },
  {
    rule: 'egress/ may not import any rail',
    from: 'egress',
    to: 'compliance',
    sites: ['egress/residency_gate.ts -> compliance/posture.ts'],
    owner: 'D1',
    why: 'the residency gate reads the deployment posture to decide whether a region is admissible. Section 3 calls this rule a FREE guard because the property already holds, and measured over 29 edges leaving the module it holds for 28 of them. This is the one',
  },
  {
    rule: 'diagnostics/ imports config/ and runtime/ only',
    from: 'diagnostics',
    to: 'boot',
    sites: [
      'diagnostics/ai_companion_check.ts -> boot/mount_gate.ts',
      'diagnostics/ai_membership_gate_check.ts -> boot/mount_gate.ts',
    ],
    owner: 'D10',
    why: 'two checks ask the mount gate which operations a host allow-listed, which is the only place that answer exists. It is also the whole of the boot and diagnostics cycle, so closing it closes a cycle too',
  },
  {
    rule: 'diagnostics/ imports config/ and runtime/ only',
    from: 'diagnostics',
    to: 'audit',
    sites: ['diagnostics/ai_audit_check.ts -> audit/audit_replication.ts'],
    owner: 'D6',
    why: 'the ai_audit check reports where the off-site copy stands, and A8 moved that judgement out of its SQL and into `replicationStanding`, which is the audit rail s own pure function. The edge is new and the alternative was worse: the query used to compute the lag itself, as a subtraction under a WHERE that dropped the negative case, and its derived table was driven from the chain table so a wiped tenant produced no row at all and the check printed that every tenant was fully replicated. Two readers judging the same fact in two places is what let one of them be wrong for the life of the feature, so the doctor reads positions and the rail judges them',
  },
  {
    rule: 'diagnostics/ imports config/ and runtime/ only',
    from: 'diagnostics',
    to: 'compliance',
    sites: [
      'diagnostics/ai_compliance_policy_check.ts -> compliance/evaluate.ts',
      'diagnostics/ai_compliance_policy_check.ts -> compliance/capabilities.ts',
    ],
    owner: 'D7',
    why: 'the policy check evaluates a host policy to report on it, which is the engine s own function. A doctor check that reported without evaluating would be reporting nothing',
  },
  {
    rule: 'diagnostics/ imports config/ and runtime/ only',
    from: 'diagnostics',
    to: 'retrieval',
    sites: ['diagnostics/ai_embedding_binding_check.ts -> retrieval/embedding_binding.ts'],
    owner: 'D13',
    why: 'the binding check probes the embeddings placement, and the probe lives with the vector store it probes',
  },
  {
    rule: 'diagnostics/ imports config/ and runtime/ only',
    from: 'diagnostics',
    to: 'guards',
    sites: [
      'diagnostics/ai_budget_check.ts -> guards/ai_guard_audit.ts',
      'diagnostics/ai_cost_budget_check.ts -> guards/ai_guard_audit.ts',
    ],
    owner: 'D12',
    why: 'two checks emit a guard event for what they found. Section 3 allows `config/` and `runtime/` and does not mention `guards/`, which every other module reaches, so this row may be the rule being wrong rather than the code',
  },
])

/**
 * Rules of section 3 this tree DOES satisfy, named so that breaking one is a red run.
 *
 * These are the free guards: properties that hold today and that nothing pinned until now. Listing
 * them is the point, because section 3's own wording for the egress rule, "this is a free guard, the
 * property already holds and nothing pins it", applies to every row here.
 */
export const HELD_RULES: readonly { readonly rule: string; readonly mechanism: string }[] =
  Object.freeze([
    {
      rule: 'nothing but boot/ may import chat/',
      mechanism:
        'measured: the only two edges into `chat/` are from `boot/ai_provider.ts` and `boot/routes.ts`, which import every rail by design. Section 3 words this as "nothing may import chat/" and that is false as written, since `boot/` must mount it; the rule is correct once boot is excepted, and it is the widest-fan-out rail in the package',
    },
    {
      rule: 'nothing outside boot/ may import diagnostics/',
      mechanism:
        'measured: `boot/` is the only importer, which is the half of section 4 that holds. The fourteen checks have zero consumers in `src/` other than the provider, so a fifteenth that was written and never wired is what this pins',
    },
    {
      rule: 'no directory named providers exists outside egress/',
      mechanism:
        'wave 1 moved the vendor adapters to `egress/providers/` and the AdonisJS service provider from `packages/ai/providers/` into `boot/`, so the two senses of the word can no longer be confused. Held by `check-ai-module-collisions.mjs`',
    },
    {
      rule: 'runtime/ and guards/ import config/ and nothing else',
      mechanism:
        'measured: one edge each, both to `config/`. These are the leaf primitives, and the rule section 3 states for them is the one platform rule that survived contact with the tree',
    },
    {
      rule: 'images/ imports no rail',
      mechanism: 'measured: `config/` and `runtime/` only, which is section 3 s rule exactly',
    },
    {
      rule: 'access/ imports no rail',
      mechanism:
        'measured: `config/`, `guards/` and `runtime/` only. Every controller reaches its gates through `gate_chain`, which was four path literals before the move and is a module edge now',
    },
  ])
