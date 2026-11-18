import { userInfo } from 'node:os'
import type { ActorAttribution } from '../types.js'

/**
 * The erasure command's inputs, parsed ONCE into a value the rest of the path cannot
 * doubt.
 *
 * WHAT WENT WRONG. The command read four flags and derived the scope with a ternary:
 *
 *     const scope = this.principal ? 'user' : this.source ? 'source' : 'tenant'
 *
 * `--principal ''` is present and falsy, so an operator who passed an empty principal,
 * which is what a shell does with `--principal "$USER_ID"` when the variable is unset,
 * got a FULL TENANT PURGE. The same hole sat under `--source`. One input of the four was
 * already treated correctly, `if (!this.tenant)` refusing an absent tenant, which is the
 * clearest evidence available that the right altitude is every input rather than this
 * input.
 *
 * Three locations, one rule. The scope is decided once, by a function whose only two
 * answers are a minted intent and a refusal naming the flag, and nothing downstream
 * re-derives it: `#preview` takes the same intent the real run does, so a dry run cannot
 * report a different scope from the thing it is previewing.
 *
 * THE BRAND IS WHAT MAKES "SOLE CONSTRUCTOR" TRUE. `PurgeIntent` carries a
 * `unique symbol` property that no other module can write, so the only way to obtain one
 * is {@link parsePurgeIntent}. Reinstating the ternary, which the reviewer called the
 * likeliest regression, therefore produces a plain string with nothing that accepts it:
 * the service method takes an intent and there is no longer a `purgeUser` to pass a
 * principal to. That is the wiring pin the first design lacked.
 * `scripts/check-ai-purge-intent-minted.mjs` bans the cast and the brand outside this
 * file, because a cast is the one thing a brand cannot refuse.
 */

/** The brand. Declared, never exported, and never written outside {@link parsePurgeIntent}. */
declare const PURGE_INTENT: unique symbol

/** What every intent carries, whatever its scope. */
interface PurgeIntentBase {
  readonly [PURGE_INTENT]: true
  /**
   * Who to attribute the erasure to. REQUIRED, which is the point: an audit row for a
   * right-to-erasure with no provenance is the record that cannot answer the only
   * question anybody asks of it later.
   */
  readonly actor: ActorAttribution
}

/**
 * A minted erasure scope.
 *
 * A discriminated union and not a record with nullable fields, for the same reason
 * `PurgeSelector` is one: a tenant purge has no principal, so there must be no field to
 * read one from, and `this.principal!` stops being a load-bearing assertion because the
 * value lives on the arm that has it.
 */
export type PurgeScopeShape =
  | { readonly scope: 'tenant' }
  | { readonly scope: 'user'; readonly rawPrincipal: string }
  | { readonly scope: 'source'; readonly source: string }

export type PurgeIntent = PurgeIntentBase & PurgeScopeShape

/** The flags this parser reads. Named so the command passes its own shape and nothing else. */
export interface PurgeFlags {
  readonly principal?: string | undefined
  readonly source?: string | undefined
}

/** A refusal names the FLAG an operator has to fix, never an internal state. */
export type PurgeIntentResult =
  | { readonly ok: true; readonly intent: PurgeIntent }
  | { readonly ok: false; readonly reason: string }

/**
 * Read the OS user, as a three-member answer rather than `string | null`.
 *
 * The empty `catch { return null }` this replaces had nowhere to put the reason, which
 * is why the reason did not exist. Now the arm carries a code and the caller can tell a
 * sandbox with no passwd entry from a user whose name is the empty string.
 */
export function readOsActor(): ActorAttribution {
  let username: string
  try {
    username = userInfo().username
  } catch {
    return { kind: 'unavailable', code: 'os_user_unreadable' }
  }
  if (username === '') return { kind: 'unavailable', code: 'os_user_empty' }
  return { kind: 'os-user', id: username }
}

/**
 * Attribution from the `--actor` flag, falling back to the OS user.
 *
 * `--actor ''` is a refusal rather than a fallback, by the same rule the scope flags
 * follow: a flag an operator passed empty is a mistake to report, not an instruction to
 * guess around.
 */
export function parseActorAttribution(
  actor: string | undefined
):
  | { readonly ok: true; readonly actor: ActorAttribution }
  | { readonly ok: false; readonly reason: string } {
  if (actor === undefined) return { ok: true, actor: readOsActor() }
  if (actor.trim() === '') {
    return {
      ok: false,
      reason: '--actor was passed with an empty value; omit it or name the operator.',
    }
  }
  return { ok: true, actor: { kind: 'explicit', id: actor } }
}

/**
 * THE SOLE CONSTRUCTOR.
 *
 * Every refusal names the flag. An empty-but-present `--principal` or `--source` is a
 * refusal and never a fall-through to `'tenant'`, which is the whole defect. Passing
 * both is a refusal too, which the command checked before and now cannot forget to.
 */
export function parsePurgeIntent(
  flags: PurgeFlags,
  attribution: ActorAttribution
): PurgeIntentResult {
  const principal = flags.principal
  const source = flags.source

  if (principal !== undefined && source !== undefined) {
    return { ok: false, reason: 'Pass at most one of --principal or --source.' }
  }
  if (principal !== undefined) {
    if (principal.trim() === '') {
      return {
        ok: false,
        reason:
          '--principal was passed with an empty value. Refusing rather than widening: an empty ' +
          'principal used to fall through to a FULL TENANT purge.',
      }
    }
    return {
      ok: true,
      intent: mint({ scope: 'user', rawPrincipal: principal, actor: attribution }),
    }
  }
  if (source !== undefined) {
    if (source.trim() === '') {
      return {
        ok: false,
        reason:
          '--source was passed with an empty value. Refusing rather than widening: an empty ' +
          'source used to fall through to a FULL TENANT purge.',
      }
    }
    return { ok: true, intent: mint({ scope: 'source', source, actor: attribution }) }
  }
  return { ok: true, intent: mint({ scope: 'tenant', actor: attribution }) }
}

/**
 * The one place the brand is written.
 *
 * Takes the unbranded shape and returns the branded one. The cast is unavoidable and is
 * the reason the scan exists: a brand is a type-level claim and somebody has to make it
 * once. Keeping that once INSIDE this function, with the guard banning the spelling
 * anywhere else, is what the sole-constructor rule buys.
 */
function mint(shape: PurgeScopeShape & { readonly actor: ActorAttribution }): PurgeIntent {
  return shape as PurgeIntent
}
