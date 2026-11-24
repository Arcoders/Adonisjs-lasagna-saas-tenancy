import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  decideSemanticCacheSharing,
  shareableEntry,
  type SemanticCacheInput,
} from '../../../src/cost/semantic_cache.js'
import type { CachedSseResponse } from '../../../src/async/idempotency.js'

/**
 * The shared cache is the one thing here that can hand a paying customer an answer
 * computed for somebody else, and the way it would come to do that wrongly is not by
 * being built wrong today. It is by a field being ADDED to the chat body in a year and
 * nobody asking the only question that matters about it.
 *
 * That question is NOT "is this field in the cache key". `ai_operation_descriptor_total`
 * already guards that one, and passing it is not enough here: `retrieve` IS bound into
 * the operation MAC, and a retrieval request still must not be shared, because the MAC
 * binds the ASK while the document ACL resolves per user afterwards. Two colleagues can
 * send byte-identical requests and be entitled to different documents.
 *
 * So this spec asks the sharper question of every body field: CAN THE ANSWER DIFFER
 * BETWEEN TWO CALLERS WHO SENT IDENTICAL BYTES? Each field must be classified below as
 * principal-invariant with a written reason, or principal-varying with the refusal it
 * produces. A field that is neither fails, which is what makes forgetting one loud
 * instead of silent, and silent is what it would otherwise be: same bytes in, a
 * plausible answer out, no error and no metric.
 */

const PKG_ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const CHAT = PKG_ROOT + 'src/chat/ai_chat_controller.ts'

/**
 * Fields whose value cannot make the answer depend on WHO asked. Each reason has to be
 * a property of the design rather than "we did not get to it".
 */
const PRINCIPAL_INVARIANT: Record<string, string> = {
  messages:
    'the turns themselves, bound into the operation MAC verbatim. Two callers who sent the same turns asked the same question; there is no per-caller resolution applied to a message before it reaches the provider',
  model:
    'the model the client named, bound into the MAC. Selection can override it, but selection reads tenant policy and provider health, never the principal, so two callers of one tenant reach the same model',
  maxTokens:
    'the resolved output cap, bound into the MAC as the RESOLVED value rather than the raw ask, so two requests that share an address were sent to the provider under the same bound',
}

/**
 * Fields that make the answer depend on the caller, with the refusal each produces.
 * These are the reasons the cache exists to refuse, and every one of them is a real
 * disclosure rather than a nicety.
 */
const PRINCIPAL_VARYING: Record<string, SemanticCacheRefusalName> = {
  retrieve: 'retrieval_ask',
  sessionId: 'session_bound',
}

type SemanticCacheRefusalName = 'retrieval_ask' | 'session_bound'

function read(path: string): string {
  return readFileSync(path, 'utf8')
}

/** The declared property names of `interfaceName`, top level only. */
function interfaceKeys(source: string, interfaceName: string): string[] {
  // Tolerates an `extends` clause: CachedSseResponse has one, and a parser that did
  // not would silently return [] and make the totality check pass over nothing.
  const declared = new RegExp(String.raw`interface \b${interfaceName}\b[^{]*\{`).exec(source)
  if (declared === null) return []
  const at = declared.index
  const open = source.indexOf('{', at)
  let depth = 0
  let end = -1
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1
    if (source[i] === '}') {
      depth -= 1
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
    const m = d === 0 ? line.match(/^\s*(?:readonly\s+)?(\w+)\??\s*:/) : null
    if (m) keys.push(m[1]!)
    d += opens - closes
  }
  return keys
}

/**
 * Every caller-varying hook UNWIRED, which is what makes a bare fixture shareable.
 *
 * R4 (D13-I4) widened this decision's domain from the request body to the body plus the response
 * pipeline, and `SemanticCacheInput.hooks` is required with no default for the reason every field
 * beside it is: a default would be a request quietly admitted to the shared cache because
 * somebody did not think about it. Spelt out rather than built from the array, so a twelfth hook
 * does not compile here either.
 */
function noHooks(): SemanticCacheInput['hooks'] {
  return {
    authorizeAIAccess: false,
    authorizeAudit: false,
    authorizeHandoff: false,
    authorizeIngestion: false,
    authorizeTool: false,
    classifier: false,
    handler: false,
    redactOutput: false,
    resolvePrincipal: false,
    resolveTools: false,
    retrievalFilter: false,
  }
}

/** A request that IS shareable, so each case below changes exactly one thing. */
function shareable(): SemanticCacheInput {
  return {
    config: { enabled: true },
    principal: 'user-1',
    sessionId: null,
    hasRetrieval: false,
    mayUseTools: false,
    hasToolConfirmation: false,
    hooks: noHooks(),
  }
}

test.group('AI semantic cache sharing totality', () => {
  test('every chat body field is classified invariant or varying', ({ assert }) => {
    const bodyKeys = interfaceKeys(read(CHAT), 'ChatBody')
    // Sanity first. A parse that silently returned [] would make the check below pass
    // over an empty set, and this spec would be guarding nothing while reading as if
    // it guarded everything.
    assert.includeMembers(
      bodyKeys,
      ['messages', 'model', 'maxTokens', 'sessionId', 'retrieve'],
      'the ChatBody interface parse should surface its known fields'
    )

    const unclassified = bodyKeys.filter(
      (key) => !Object.hasOwn(PRINCIPAL_INVARIANT, key) && !Object.hasOwn(PRINCIPAL_VARYING, key)
    )
    assert.deepEqual(
      unclassified,
      [],
      'These ChatBody fields have never been asked whether the answer they produce can ' +
        'differ between two callers who sent identical bytes. Until one is classified, a ' +
        "request carrying it can be served from another caller's answer: " +
        unclassified.join(', ')
    )
  })

  test('no field is classified both ways', ({ assert }) => {
    const both = Object.keys(PRINCIPAL_INVARIANT).filter((key) =>
      Object.hasOwn(PRINCIPAL_VARYING, key)
    )
    assert.deepEqual(both, [], `classified as both invariant and varying: ${both.join(', ')}`)
  })

  test('every invariance claim carries a real reason', ({ assert }) => {
    for (const [field, reason] of Object.entries(PRINCIPAL_INVARIANT)) {
      assert.isAbove(
        reason.length,
        60,
        `${field} is claimed principal-invariant with no argument for why. A one-word ` +
          'reason here is how a field that does vary by caller gets waved through'
      )
    }
  })

  test('each principal-varying field actually refuses, with its own reason', ({ assert }) => {
    // The classification above is a table, and a table can drift from the code it
    // describes. This drives the real function, so a field listed as varying that the
    // implementation no longer refuses fails here rather than reading as covered.
    assert.deepEqual(decideSemanticCacheSharing(shareable()), { shareable: true })

    assert.deepEqual(decideSemanticCacheSharing({ ...shareable(), hasRetrieval: true }), {
      shareable: false,
      reason: PRINCIPAL_VARYING.retrieve,
    })
    assert.deepEqual(decideSemanticCacheSharing({ ...shareable(), sessionId: 'sess-1' }), {
      shareable: false,
      reason: PRINCIPAL_VARYING.sessionId,
    })
  })

  test('the request-level facts outside the body refuse too', ({ assert }) => {
    // Not ChatBody fields, so the totality table does not cover them, but each is a
    // way the answer depends on the caller and each has to be refused on its own.
    assert.deepEqual(decideSemanticCacheSharing({ ...shareable(), mayUseTools: true }), {
      shareable: false,
      reason: 'tool_loop',
    })
    assert.deepEqual(decideSemanticCacheSharing({ ...shareable(), hasToolConfirmation: true }), {
      shareable: false,
      reason: 'tool_confirmation',
    })
    assert.deepEqual(decideSemanticCacheSharing({ ...shareable(), principal: null }), {
      shareable: false,
      reason: 'no_principal',
    })
  })

  test('absent or disabled config shares nothing', ({ assert }) => {
    assert.deepEqual(decideSemanticCacheSharing({ ...shareable(), config: undefined }), {
      shareable: false,
      reason: 'disabled',
    })
    assert.deepEqual(decideSemanticCacheSharing({ ...shareable(), config: { enabled: false } }), {
      shareable: false,
      reason: 'disabled',
    })
    // `enabled` is validated as a boolean at boot, but the runtime check is `!== true`
    // rather than `=== false` on purpose: a value that got past the validator by any
    // route must not read as consent.
    assert.deepEqual(
      decideSemanticCacheSharing({
        ...shareable(),
        config: { enabled: undefined as unknown as boolean },
      }),
      { shareable: false, reason: 'disabled' }
    )
  })

  test('a disqualifying fact wins over every qualifying one', ({ assert }) => {
    // Every refusal is checked against a request that is otherwise perfectly
    // shareable, so a future reordering that let one fact mask another shows up here.
    const decision = decideSemanticCacheSharing({
      ...shareable(),
      hasRetrieval: true,
      sessionId: 'sess-1',
      mayUseTools: true,
      hasToolConfirmation: true,
    })
    assert.isFalse(decision.shareable)
  })
})

/**
 * The SECOND totality question, and the one that nearly shipped a real leak.
 *
 * Deciding a request is shareable says the ANSWER may be shared. It says nothing
 * about the envelope the answer travels in, and the envelope turned out to carry a
 * per-caller capability: a shareable request has no `sessionId` by definition, so
 * conversation memory mints one for it, and the minted token is stored so the caller
 * can recover its session after a dropped turn-1. Shared verbatim, the second caller
 * would have received the FIRST caller's conversation token and could have read and
 * appended to their history.
 *
 * The sharing decision could never have caught that, because nothing about the request
 * is wrong. So the envelope gets its own classification, and it is total for the same
 * reason the body one is: the next field added to a cached response must be routed
 * deliberately rather than inherited by a spread nobody re-read.
 */
const ENTRY_SHAREABLE: Record<string, string> = {
  v: 'the storage version. Structural, identical for every entry, and the mechanism by which an entry written by another deploy reads as a clean miss',
  op: 'the operation MAC, which for a shared entry IS its address. Sharing it is what makes the entry findable by the next identical ask',
  kind: 'the response shape (sse or json). A property of how the answer was produced, not of who produced it',
  frames:
    'the answer itself. This is the thing being shared, deliberately and by the whole design of the feature',
  lastEventId:
    'the last SSE id the original stream wrote. A cursor into the frames above, used to resume a replay part-way, and meaningless outside them',
  result:
    'tokens settled and fragment count for the original call. Carried on purpose so a shared replay is as visible in a spend reconciliation as a live call, and it identifies nobody',
}

const ENTRY_STRIPPED: Record<string, string> = {
  sessionToken:
    "the conversation session minted for the FIRST caller. A capability, not a fact: handing it to a second caller would give them read and append access to somebody else's conversation history",
}

test.group('AI semantic cache envelope totality', () => {
  test('every cached-response field is classified shareable or stripped', ({ assert }) => {
    const source = read(PKG_ROOT + 'src/async/idempotency.ts')
    const fields = [
      ...interfaceKeys(source, 'CachedAiResponseBase'),
      ...interfaceKeys(source, 'CachedSseResponse'),
    ]
    assert.includeMembers(
      fields,
      ['v', 'op', 'result', 'kind', 'frames', 'lastEventId', 'sessionToken'],
      'the cached-response interface parse should surface its known fields'
    )

    const unclassified = fields.filter(
      (key) => !Object.hasOwn(ENTRY_SHAREABLE, key) && !Object.hasOwn(ENTRY_STRIPPED, key)
    )
    assert.deepEqual(
      unclassified,
      [],
      'These cached-response fields have never been asked whether they are safe to hand ' +
        'to a caller they were not produced for. Until one is classified it rides into the ' +
        'shared copy untouched: ' +
        unclassified.join(', ')
    )
  })

  test('the projection actually strips every field classified as stripped', ({ assert }) => {
    // The table above is a table, and a table drifts. This drives the real projection,
    // so a field listed as stripped that `shareableEntry` no longer removes fails here
    // rather than reading as covered.
    const full = {
      v: 5,
      kind: 'sse',
      op: 'a'.repeat(64),
      frames: ['data: hi\n\n'],
      lastEventId: '7',
      sessionToken: 'tok_first_callers_session',
      result: { tokensSettled: 3, fragments: 1 },
    } as const satisfies CachedSseResponse

    const shared = shareableEntry(full)
    for (const field of Object.keys(ENTRY_STRIPPED)) {
      assert.notProperty(
        shared,
        field,
        `${field} survived the shareable projection and would reach a caller it was not minted for`
      )
    }
    for (const field of Object.keys(ENTRY_SHAREABLE)) {
      assert.property(shared, field, `${field} is classified shareable but was dropped`)
    }
    // The answer must survive intact: a projection that also mangled the frames would
    // pass the two loops above and serve a broken stream.
    assert.deepEqual(shared.frames, full.frames)
  })

  test('no envelope field is classified both ways', ({ assert }) => {
    const both = Object.keys(ENTRY_SHAREABLE).filter((key) => Object.hasOwn(ENTRY_STRIPPED, key))
    assert.deepEqual(both, [])
  })

  test('every envelope classification carries a real reason', ({ assert }) => {
    for (const [field, reason] of Object.entries({ ...ENTRY_SHAREABLE, ...ENTRY_STRIPPED })) {
      assert.isAbove(
        reason.length,
        60,
        `${field} is classified with no argument for why. A one-word reason is how a ` +
          'per-caller capability gets waved into a shared store'
      )
    }
  })
})
