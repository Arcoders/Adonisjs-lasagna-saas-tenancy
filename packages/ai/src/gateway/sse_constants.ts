/**
 * SSE wire constants for the gateway. Named so no frame string is inlined at a
 * call site. The heartbeat interval default lives in the package `constants.ts`
 * (it is config-tunable via `AiConfig.heartbeatMs`); these two are the frame
 * shapes themselves.
 */

/** The SSE event name used when a fragment does not set its own. */
export const DEFAULT_EVENT = 'token'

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
export const TOOL_CONFIRMATION_EVENT = 'tool_confirmation_required'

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
export const SOURCES_EVENT = 'sources'
