import { HttpAiProvider, type AIProviderDeps, defaultAiProviderDeps } from './base_provider.js'
import { parseAnthropicStream } from '../wire/anthropic_sse.js'
import type { BudgetedByteSource } from '../wire/wire_budget.js'
import {
  ANTHROPIC_MESSAGES_PATH,
  DEFAULT_ANTHROPIC_BASE_URL,
  DEFAULT_ANTHROPIC_VERSION,
  DEFAULT_CLAUDE_MODEL,
} from './provider_constants.js'
import type { AIProviderConfig, AIProviderName } from '../../config/define_config.js'
import type {
  AICapabilities,
  AIContentPart,
  AIMessage,
  AIStreamRequest,
  AIToolDefinition,
  StreamFragment,
} from '../../config/ai_provider_contract.js'

/**
 * The Claude provider (Anthropic Messages SSE), the default. Streams through the
 * kernel's pinned fetch, with no vendor SDK (which would bypass the pin). Base
 * URL, model and the `anthropic-version` header are config-with-default.
 */
export default class ClaudeProvider extends HttpAiProvider {
  readonly name: AIProviderName = 'claude'
  // Claude serializes tool definitions and tool turns (toAnthropicTool /
  // toAnthropicMessage), so it declares the optional tool-calling capability.
  // The chat controller refuses a tool loop against a provider that does not
  // declare it (a conditionally-required capability), never a silent drop.
  //
  // `vision` is the SERIALIZER's ceiling: toAnthropicContentBlock emits the
  // dialect's base64 image block, so the adapter can put a picture on the wire.
  // Which of Anthropic's models may be sent one is the host's declaration, not
  // this line's, because the answer changes with every model they publish.
  override readonly capabilities: AICapabilities = { streaming: true, tools: true, vision: true }

  constructor(cfg: AIProviderConfig, deps: AIProviderDeps = defaultAiProviderDeps) {
    super(cfg, deps, DEFAULT_CLAUDE_MODEL)
  }

  protected endpoint(): string {
    return `${this.cfg.baseUrl ?? DEFAULT_ANTHROPIC_BASE_URL}${ANTHROPIC_MESSAGES_PATH}`
  }

  protected headers(): Record<string, string> {
    return {
      'content-type': 'application/json',
      'x-api-key': this.cfg.apiKey,
      'anthropic-version': this.cfg.apiVersion ?? DEFAULT_ANTHROPIC_VERSION,
    }
  }

  protected requestBody(request: AIStreamRequest, model: string): unknown {
    return {
      model,
      max_tokens: request.maxTokens,
      messages: request.messages.map(toAnthropicMessage),
      stream: true,
      // Tool fields are added only when the request carries tools, so a plain
      // chat call serializes byte-for-byte as before (zero overhead).
      ...(request.tools && request.tools.length > 0
        ? {
            tools: request.tools.map(toAnthropicTool),
            tool_choice: toAnthropicToolChoice(request.toolChoice),
          }
        : {}),
    }
  }

  protected parseBody(source: BudgetedByteSource): AsyncIterable<StreamFragment> {
    return parseAnthropicStream(source)
  }
}

/** Map an {@link AIToolDefinition} to the Anthropic Messages `tools[]` shape. Pure. */
export function toAnthropicTool(tool: AIToolDefinition): unknown {
  return { name: tool.name, description: tool.description, input_schema: tool.inputSchema }
}

/** Map the contract `toolChoice` to Anthropic's `tool_choice`, defaulting to `{ type: 'auto' }`. Pure. */
export function toAnthropicToolChoice(choice: AIStreamRequest['toolChoice']): unknown {
  if (choice === 'none') return { type: 'none' }
  if (choice && typeof choice === 'object') return { type: 'tool', name: choice.name }
  return { type: 'auto' }
}

/**
 * Map an {@link AIMessage} to Anthropic's message shape. Plain messages pass
 * through as `{ role, content }` (including a host system prompt, unchanged). An
 * assistant tool-call turn becomes a `tool_use` content array, and a `role: 'tool'`
 * result becomes a `user` message with a `tool_result` block (the dialect has no
 * tool role). A turn carrying `parts` becomes the dialect's content-block array.
 * Pure.
 *
 * A tool turn is checked first and never carries parts: tool turns are authored
 * by the gateway between rounds, out of a handler's return value, and nothing in
 * that path has bytes to attach.
 */
export function toAnthropicMessage(message: AIMessage): unknown {
  if (message.role === 'tool') {
    return {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: message.toolCallId, content: message.content }],
    }
  }
  if (message.role === 'assistant' && message.toolCalls && message.toolCalls.length > 0) {
    const content: unknown[] = []
    if (message.content.length > 0) content.push({ type: 'text', text: message.content })
    for (const call of message.toolCalls) {
      content.push({
        type: 'tool_use',
        id: call.id,
        name: call.name,
        input: parseToolInput(call.arguments),
      })
    }
    return { role: 'assistant', content }
  }
  if (message.parts !== undefined) {
    return { role: message.role, content: message.parts.map(toAnthropicContentBlock) }
  }
  return { role: message.role, content: message.content }
}

/**
 * One {@link AIContentPart} as an Anthropic content block. The bytes are base64
 * encoded HERE and nowhere earlier: an image is read once, encoded once at
 * serialization, and the encoded string dies with the request body.
 *
 * The `default` branch binds `part` to `never`, so adding a content-part kind
 * fails this build rather than dropping that part silently onto the wire, which
 * is the failure mode worth spending a compile error on.
 */
function toAnthropicContentBlock(part: AIContentPart): unknown {
  switch (part.kind) {
    case 'text':
      return { type: 'text', text: part.text }
    case 'image':
      return {
        type: 'image',
        source: {
          type: 'base64',
          media_type: part.mediaType,
          data: Buffer.from(part.bytes).toString('base64'),
        },
      }
    default: {
      const unserializable: never = part
      throw new Error(`unserializable AI content part: ${JSON.stringify(unserializable)}`)
    }
  }
}

/** Anthropic's `tool_use.input` must be a JSON object; parse the accumulated argument text, defaulting to `{}`. */
function parseToolInput(raw: string): Record<string, unknown> {
  try {
    const value = JSON.parse(raw)
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}
