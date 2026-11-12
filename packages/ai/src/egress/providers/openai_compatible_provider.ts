import { HttpAiProvider, type AIProviderDeps, defaultAiProviderDeps } from './base_provider.js'
import { parseOpenAiStream } from '../wire/openai_sse.js'
import type { BudgetedByteSource } from '../wire/wire_budget.js'
import {
  DEFAULT_DEEPSEEK_BASE_URL,
  DEFAULT_DEEPSEEK_MODEL,
  DEFAULT_KIMI_BASE_URL,
  DEFAULT_KIMI_MODEL,
  OPENAI_CHAT_COMPLETIONS_PATH,
  OPENAI_MODELS_PATH,
} from './provider_constants.js'
import type { AIProviderConfig, AIProviderName } from '../../config/define_config.js'
import type {
  AICapabilities,
  AIContentPart,
  AIMessage,
  AIProviderProbe,
  AIStreamRequest,
  AIToolDefinition,
  StreamFragment,
} from '../../config/ai_provider_contract.js'

/** The built-in identity of an OpenAI-compatible provider (its name + public endpoint + model). */
export interface OpenAICompatibleParams {
  name: AIProviderName
  baseUrl: string
  defaultModel: string
}

/**
 * A provider for any OpenAI-compatible chat-completions endpoint (DeepSeek, Kimi,
 * and self-hosted). One adapter serves them all because they share the wire
 * format; only the name, base URL and default model differ. Streams through the
 * kernel's pinned fetch with no vendor SDK. Base URL and model are config-with-default.
 */
export default class OpenAICompatibleProvider extends HttpAiProvider {
  readonly name: AIProviderName
  // The OpenAI-compatible dialect serializes tool definitions and tool turns
  // (toOpenAiTool / toOpenAiMessage), so DeepSeek, Kimi and self-hosted backends
  // declare the optional tool-calling capability. The chat controller refuses a
  // tool loop against a provider that does not, never a silent drop.
  //
  // `vision` is the SERIALIZER's ceiling: toOpenAiContentPart emits the dialect's
  // `image_url` data-URL form, which every OpenAI-compatible endpoint with vision
  // accepts. It says nothing about whether the model behind a given endpoint can
  // see, which for a self-hosted backend depends on what was loaded onto it; that
  // is the host's declaration.
  override readonly capabilities: AICapabilities = { streaming: true, tools: true, vision: true }
  readonly #baseUrl: string

  constructor(
    params: OpenAICompatibleParams,
    cfg: AIProviderConfig,
    deps: AIProviderDeps = defaultAiProviderDeps
  ) {
    super(cfg, deps, params.defaultModel)
    this.name = params.name
    this.#baseUrl = cfg.baseUrl ?? params.baseUrl
  }

  protected endpoint(): string {
    return `${this.#baseUrl}${OPENAI_CHAT_COMPLETIONS_PATH}`
  }

  /**
   * Reachability, asked of the endpoint the operator configured rather than of the
   * vendor's public one. This is the adapter self-hosted deployments run on, and
   * the deployment it exists for is the one where `baseUrl` points at a box the
   * operator owns: "is vLLM up" has an answer, and "is DeepSeek up" mostly has the
   * answer "yes, your network is not".
   */
  async probe(signal: AbortSignal): Promise<AIProviderProbe> {
    return this.probeReachability(`${this.#baseUrl}${OPENAI_MODELS_PATH}`, signal)
  }

  protected headers(): Record<string, string> {
    return {
      'content-type': 'application/json',
      'authorization': `Bearer ${this.cfg.apiKey}`,
    }
  }

  protected requestBody(request: AIStreamRequest, model: string): unknown {
    return {
      model,
      messages: request.messages.map(toOpenAiMessage),
      stream: true,
      ...(request.maxTokens !== undefined ? { max_tokens: request.maxTokens } : {}),
      // Tool fields are added only when the request carries tools, so a plain
      // chat call serializes byte-for-byte as before (zero overhead).
      ...(request.tools && request.tools.length > 0
        ? {
            tools: request.tools.map(toOpenAiTool),
            tool_choice: toOpenAiToolChoice(request.toolChoice),
          }
        : {}),
      stream_options: { include_usage: true },
    }
  }

  protected parseBody(source: BudgetedByteSource): AsyncIterable<StreamFragment> {
    return parseOpenAiStream(source)
  }
}

/** DeepSeek (`deepseek-chat`), an OpenAI-compatible provider. */
export class DeepSeekProvider extends OpenAICompatibleProvider {
  constructor(cfg: AIProviderConfig, deps: AIProviderDeps = defaultAiProviderDeps) {
    super(
      {
        name: 'deepseek',
        baseUrl: DEFAULT_DEEPSEEK_BASE_URL,
        defaultModel: DEFAULT_DEEPSEEK_MODEL,
      },
      cfg,
      deps
    )
  }
}

/** Kimi / Moonshot (`kimi-latest`), an OpenAI-compatible provider. */
export class KimiProvider extends OpenAICompatibleProvider {
  constructor(cfg: AIProviderConfig, deps: AIProviderDeps = defaultAiProviderDeps) {
    super(
      { name: 'kimi', baseUrl: DEFAULT_KIMI_BASE_URL, defaultModel: DEFAULT_KIMI_MODEL },
      cfg,
      deps
    )
  }
}

/** Map an {@link AIToolDefinition} to the OpenAI `tools[]` function shape. Pure. */
export function toOpenAiTool(tool: AIToolDefinition): unknown {
  return {
    type: 'function',
    function: { name: tool.name, description: tool.description, parameters: tool.inputSchema },
  }
}

/** Map the contract `toolChoice` to OpenAI's `tool_choice`, defaulting to `'auto'`. Pure. */
export function toOpenAiToolChoice(choice: AIStreamRequest['toolChoice']): unknown {
  if (choice === 'none') return 'none'
  if (choice && typeof choice === 'object') {
    return { type: 'function', function: { name: choice.name } }
  }
  return 'auto'
}

/**
 * Map an {@link AIMessage} to OpenAI's message shape. Plain messages pass through
 * as `{ role, content }`. An assistant tool-call turn carries `tool_calls[]`
 * (each `function.arguments` staying the raw JSON string), and a `role: 'tool'`
 * result becomes `{ role: 'tool', tool_call_id, content }`. A turn carrying
 * `parts` becomes the dialect's content-part array. Pure.
 *
 * A tool turn is checked first and never carries parts: tool turns are authored
 * by the gateway between rounds, out of a handler's return value, and nothing in
 * that path has bytes to attach.
 */
export function toOpenAiMessage(message: AIMessage): unknown {
  if (message.role === 'tool') {
    return { role: 'tool', tool_call_id: message.toolCallId, content: message.content }
  }
  if (message.role === 'assistant' && message.toolCalls && message.toolCalls.length > 0) {
    return {
      role: 'assistant',
      content: message.content,
      tool_calls: message.toolCalls.map((call) => ({
        id: call.id,
        type: 'function',
        function: { name: call.name, arguments: call.arguments },
      })),
    }
  }
  if (message.parts !== undefined) {
    return { role: message.role, content: message.parts.map(toOpenAiContentPart) }
  }
  return { role: message.role, content: message.content }
}

/**
 * One {@link AIContentPart} as an OpenAI content part. Images ride the data-URL
 * form of `image_url`, which every OpenAI-compatible endpoint that has vision
 * accepts and which keeps the bytes inside the request rather than handing the
 * provider a URL to go fetch. The bytes are base64 encoded HERE and nowhere
 * earlier: read once, encoded once, released with the body.
 *
 * The `default` branch binds `part` to `never`, so adding a content-part kind
 * fails this build rather than dropping that part silently onto the wire.
 */
function toOpenAiContentPart(part: AIContentPart): unknown {
  switch (part.kind) {
    case 'text':
      return { type: 'text', text: part.text }
    case 'image':
      return {
        type: 'image_url',
        image_url: {
          url: `data:${part.mediaType};base64,${Buffer.from(part.bytes).toString('base64')}`,
        },
      }
    default: {
      const unserializable: never = part
      throw new Error(`unserializable AI content part: ${JSON.stringify(unserializable)}`)
    }
  }
}
