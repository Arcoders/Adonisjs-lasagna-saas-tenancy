import type { AIMessage, AITextPart } from '../config/ai_provider_contract.js'
// TYPE-ONLY. `AI_MODULE_GRAPH` already gives `extraction` an `images` edge, so this adds nothing
// either way; the annotation is what M1 needs.
import type { AdmittedImagePart } from '../images/image_gate.js'
import type { AIExtractPromptTurn } from '../config/define_config.js'
import type { CompiledExtractSchema } from './extract_schema.js'
import type { RepairInstruction } from './structured_output.js'
import { aiMessage } from '../runtime/content_parts.js'

/**
 * The turns one extraction attempt sends: the host's standing preamble, the
 * document, and on a re-ask what was wrong with the last answer.
 *
 * The host writes its own preamble roles (I4), so nothing here authors a system
 * turn. The document travels as a user turn, and its images ride as PARTS of that
 * turn rather than as turns of their own, so a caller's text and pictures stay one
 * document rather than becoming a conversation the model is invited to continue.
 *
 * This lives in its own module because it has a SECOND reader. The evaluation tier
 * scores a model at this task, and a score is only about production if the words
 * sent are the words production sends: a second copy of the assembly would drift,
 * and the eval would then be measuring a prompt nobody ships while reporting a
 * number about the one they do. One assembly, two callers.
 */
export function buildExtractTurns(input: {
  /** The document as text, when the caller sent any. */
  readonly text: string | undefined
  /** The host's standing preamble, `config.ai.extract.prompt`. */
  readonly prompt: readonly AIExtractPromptTurn[] | undefined
  readonly schema: CompiledExtractSchema
  readonly images: readonly AdmittedImagePart[]
  readonly repair: RepairInstruction | null
}): readonly AIMessage[] {
  const turns: AIMessage[] = []
  for (const turn of input.prompt ?? []) {
    turns.push(aiMessage({ role: turn.role, content: turn.content }))
  }

  // M1. The local is annotated rather than inferred, and the annotation is the narrowed union
  // `AiMessageOptions.parts` now takes: an image reaching a provider has to be a value
  // `admitPreparedPart` minted. `16-images.md` section 7 names this as one of the two claims it
  // most wanted a compiler for and did not run, that the error lands at the push rather than
  // somewhere upstream in the array's inference. Measured: with the local left as
  // `AIContentPart[]` the error lands at `aiMessage`, one line later and about the whole array,
  // which is a worse message for the same defect. Annotated, an unbranded push is the error.
  const parts: (AITextPart | AdmittedImagePart)[] = []
  const text =
    input.text ?? `Read the attached document and answer by calling the ${input.schema.name} tool.`
  parts.push({ kind: 'text', text })
  for (const image of input.images) parts.push(image)
  turns.push(aiMessage({ role: 'user', parts }))

  if (input.repair) turns.push(aiMessage({ role: 'user', content: input.repair.instruction }))
  return turns
}
