/**
 * The closed array of config blocks, and the shape a block's accepted keys take.
 *
 * B3 (D10-I3). This file is HAND-WRITTEN and its sibling `config_keys.generated.ts` is not, and
 * the division is the whole mechanism. The generator reads `define_config.ts` and emits a
 * `Record<AiConfigBlock, KeySpec>`; this array is what that `Record` is total over. So a nested
 * block somebody adds to the config surface is emitted by the generator, has no name here, and
 * does not compile until a person adds one. A block deleted from the surface does not compile
 * either, because the `Record` is then missing a key. Both directions, by the compiler, which is
 * the same construct `security_ai_guard_emission_matrix.spec.ts` uses for guard ids and
 * `routes.ts` uses for mount sites.
 *
 * ## HOW A BLOCK IS NAMED
 *
 * By the dotted path a host writes under `config.ai`, which is what a refusal message
 * interpolates, with `root` for `config.ai` itself. `[]` is an array element and `.*` is the value
 * behind an open key domain, so `vision.signatures[]` is one signature and `models.tasks.*` is one
 * task declaration. A seam the host supplies as an object, `vision.preparer` for instance, is a
 * block here because it is reachable and has a closed member set; nothing is excluded by anybody's
 * judgement, which is the half a hand-written exemption list would have lost.
 *
 * ## WHAT THIS ARRAY'S FIRST CONTENT IS
 *
 * The 54 names were DERIVED, by running the generator against the tree at `b4f1f64`, and not
 * typed. The seven hand-written lists it replaces were all correct at that commit, measured key by
 * key in both directions: what shipped wrong was never a list, it was that eleven further nested
 * blocks had no walk at all and nothing could say so.
 */
export const AI_CONFIG_BLOCKS = [
  'audit',
  'audit.anomaly',
  'audit.replication',
  'audit.verify',
  'claude',
  'companion',
  'compliance',
  'compliance.profiles[]',
  'compliance.profiles[].obligations[]',
  'compliance.profiles[].obligations[].requires[]',
  'compliance.profiles[].obligations[].requires[].params',
  'cost',
  'deepseek',
  'documents',
  'documents.paginator',
  'embedding',
  'embedding.ingestion',
  'extract',
  'extract.parseOutput',
  'extract.predicates[]',
  'extract.prompt[]',
  'extract.resolveReference',
  'extract.review[]',
  'extract.schemas',
  'extract.schemas.*',
  'extract.schemas.*.schema',
  'injection',
  'kimi',
  'memory',
  'models',
  'models.catalog',
  'models.route',
  'models.tasks',
  'models.tasks.*',
  'outputDlp',
  'providerCircuit',
  'rateLimit',
  'resilience',
  'resilience.companion',
  'resilience.idempotency',
  'resilience.memory',
  'resilience.rateLimit',
  'retrieval',
  'root',
  'selfHosted',
  'semanticCache',
  'tools',
  'tools.actionTools',
  'tools.registry[]',
  'tools.registry[].inputSchema',
  'vision',
  'vision.preparer',
  'vision.signatures[]',
  'vision.signatures[].match[]',
] as const

/** One block of `config.ai`, named by its dotted path. */
export type AiConfigBlock = (typeof AI_CONFIG_BLOCKS)[number]

/**
 * What a block accepts.
 *
 * `open` is a domain whose keys are the host's to choose, and it carries the declaration that made
 * it open rather than being an absence. That matters more than it looks: a parse that matched
 * nothing also produces no keys, so without this member an open domain and a broken reader are the
 * same value, which is the shape this bundle is named after.
 */
export type KeySpec =
  | { readonly kind: 'closed'; readonly keys: readonly string[] }
  | { readonly kind: 'open'; readonly reason: string }
