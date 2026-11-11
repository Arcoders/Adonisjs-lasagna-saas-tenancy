import { AI_PRESETS } from './constants.js'
import type { AiPreset } from './constants.js'
import { failAiConfig } from './validate_config.js'
import type { AiConfig } from './define_config.js'

/**
 * Expands `config.ai.preset` into the blocks it names and removes the key.
 *
 * Two properties carry the whole design, and both come from the key being REMOVED
 * rather than left behind:
 *
 *  - Nothing downstream branches on a preset. Every gate reads the same fields it
 *    reads for a host that wrote them by hand, so a preset cannot grow a code path
 *    of its own that only preset users exercise.
 *  - A `preset` key that survives to boot validation is proof the expansion never
 *    ran, which is what lets `assertAiConfig` refuse it. A resolver that left the
 *    key in place to be idempotent would be indistinguishable from one that never
 *    ran, and the failure it would hide is the worst shape available: every control
 *    the config file names sitting off while the file says it is on.
 *
 * Called from `defineAiConfig`, which is the single place a host's `ai` block
 * becomes the object the rest of the process reads. Deliberately NOT called from
 * the provider: by then core has taken the same object through `deepFreeze`, and a
 * second resolution there would leave `getConfig().ai` and
 * `app.config.get('multitenancy').ai` disagreeing about what is configured.
 *
 * Returns the SAME reference when there is no preset, so a host that never asks for
 * one carries no copy.
 */
export function resolveAiPreset(config: AiConfig): AiConfig {
  const preset = config.preset
  if (preset === undefined) return config

  if (!Object.hasOwn(AI_PRESETS, preset)) {
    failAiConfig(
      `[ai] config.ai.preset must be one of ${Object.keys(AI_PRESETS)
        .map((name) => `'${name}'`)
        .join(', ')}, received '${String(preset)}'`
    )
  }

  const { preset: _named, ...rest } = config
  const patch: Record<string, unknown> = {}
  const written: Record<string, unknown> = { ...rest }

  for (const [block, cells] of Object.entries(AI_PRESETS[preset as AiPreset])) {
    const host = written[block]
    if (host === undefined) {
      patch[block] = structuredClone(cells)
      continue
    }
    // The host wrote the block, so the merge drops a level and fills only the fields
    // it left out. Field level rather than block level is load-bearing in both
    // directions. The two injection cells of `hardened` do nothing until a
    // `classifier` is wired, so a block-level merge would take them away at exactly
    // the moment the host wrote the one field that makes them matter, leaving them
    // dead in every configuration that could reach them. And it costs nothing on the
    // other side: `detectors` is a REQUIRED field, so a host writing `outputDlp`
    // always writes it, and a deliberate empty list survives here because `[]` is not
    // `undefined`.
    if (typeof host !== 'object' || host === null || Array.isArray(host)) continue
    const merged: Record<string, unknown> = { ...(host as Record<string, unknown>) }
    for (const [field, value] of Object.entries(cells)) {
      // `undefined` rather than `in`, matching how core resolves its own defaults: a
      // field written as an explicit `undefined` takes the default, because the
      // alternative is a host reading its own config file and seeing a value that is
      // not the one in effect.
      if (merged[field] === undefined) merged[field] = structuredClone(value)
    }
    patch[block] = merged
  }

  return { ...rest, ...patch } as AiConfig
}
