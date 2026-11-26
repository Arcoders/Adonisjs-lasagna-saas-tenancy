import type { AiReservedSseEvent } from '../config/constants.js'

/**
 * Every name below is held against `AI_RESERVED_SSE_EVENTS` by `satisfies`, which is
 * C1 (D2-I1)'s half of this file. The names were the vocabulary and there was no array,
 * so nothing could be total over them and the one decision each needs, whether the
 * frame carries part of the ANSWER, was made by a predicate at each reader instead.
 *
 * `satisfies` rather than a type annotation on purpose: an annotation widens each
 * constant from its literal type to the union and breaks every `===` narrowing that
 * reads it. This way a name declared here and absent from the array does not compile,
 * and the constants keep meaning exactly what they say.
 */

/**
 * SSE wire constants for the gateway. Named so no frame string is inlined at a
 * call site. The heartbeat interval default lives in the package `constants.ts`
 * (it is config-tunable via `AiConfig.heartbeatMs`); these two are the frame
 * shapes themselves.
 */

/** The SSE event name used when a fragment does not set its own. */
export const DEFAULT_EVENT = 'token' satisfies AiReservedSseEvent

/** An SSE comment frame, written as the heartbeat to hold the connection open. */
export const HEARTBEAT_FRAME = ':\n\n'

/**
 * The SSE event carrying a human-in-the-loop action confirmation challenge.
 * Its `data:` is a JSON `{ id, name, summary, token,
 * expiresAt }`: the client shows `summary` to the human and, on agreement,
 * echoes `token` back in the `X-Ai-Tool-Confirmation` header. It is deliberately
 * NOT {@link DEFAULT_EVENT}, so `reconstructAssistantText` (which allow-lists
 * only the default event) never folds a live capability token into the persisted
 * assistant turn.
 */
export const TOOL_CONFIRMATION_EVENT = 'tool_confirmation_required' satisfies AiReservedSseEvent

/**
 * There is a fourth reserved event name, `STOP_EVENT`, and it is deliberately
 * NOT here: it lives beside the classifier that produces it, in
 * `providers/wire/stop_reason.ts`. This file is the vocabulary of frames that
 * reach a socket, and that one never does: the streaming spine intercepts it,
 * records why the model stopped, and drops it.
 */

/**
 * The SSE event carrying retrieval provenance: which documents a RAG turn
 * actually retrieved, as a JSON `{ retrieved, sources: [{ source, hash }] }`.
 * Written once, before the model's first token, so a host can judge grounding
 * against what was in front of the model rather than against the prose.
 *
 * Like {@link TOOL_CONFIRMATION_EVENT} it is deliberately NOT
 * {@link DEFAULT_EVENT}, so `reconstructAssistantText` skips it and a
 * bibliography never becomes part of the persisted assistant turn.
 */
export const SOURCES_EVENT = 'sources' satisfies AiReservedSseEvent

/**
 * The first frame of a companion stream: `{ sessionId, token, handle, expiresAt }`.
 *
 * Written immediately after the headers flush rather than at the first interesting
 * thing that happens, because the interesting thing is a person picking up a phone
 * and it may be a minute away. A desktop cannot render its QR without this frame, so
 * a stream that withheld it until something arrived would be a blank screen for the
 * whole pairing wait, on a socket idle long enough for a proxy to reap it.
 */
export const COMPANION_READY_EVENT = 'ready' satisfies AiReservedSseEvent

/**
 * A companion payload landing on the desktop: `{ rev, mediaType, byteLength, data }`.
 *
 * `rev` counts payloads in the SESSION, which is the only number that survives a
 * reconnect: SSE ids count frames on one connection, so two connections stamp the
 * same document with different ids. Delivery is at-least-once by design, because
 * every ambiguous case re-emits, and `rev` is what lets a client tell a re-emit from
 * a second scan.
 *
 * Like the two events above it is deliberately NOT {@link DEFAULT_EVENT}: a
 * companion stream carries no model output at all, and a base64 document folded into
 * a persisted assistant turn would be the worst possible reading of these bytes.
 */
export const COMPANION_PAYLOAD_EVENT = 'payload' satisfies AiReservedSseEvent
