import AIException from '../runtime/ai_exception.js'
import { classifyThrownEgressFailure } from '../egress/egress_outcome.js'
import { providerHealthCode } from '../egress/provider_circuit.js'
import type { ProviderAdmission, ProviderCircuitSeam } from '../egress/provider_circuit.js'
import type { AIEmbeddingProviderContract } from '../config/ai_embedding_contract.js'
import type { TokenLedger } from './token_ledger.js'

/** One embed result, exactly as the provider contract answers it. */
export type EmbedResult = Awaited<ReturnType<AIEmbeddingProviderContract['embed']>>

/** What a dial needs: the provider, its health circuit, and this call's admission. */
export interface EmbedDialContext {
  readonly provider: AIEmbeddingProviderContract
  /**
   * The provider-health circuit. REQUIRED, not optional, because an absent circuit would make
   * "nobody wired a breaker" mean "admit everything", which is the state I9's second rule exists
   * for.
   */
  readonly circuit: ProviderCircuitSeam
  /**
   * What the circuit handed back when it let this call through.
   *
   * It is the CALLER'S, and that is the ordering guarantee rather than a convenience: the
   * admission has to happen before the reservation, so a refused call costs zero reserved budget,
   * and a dial module that admitted its own call would have to do it after the reserve.
   */
  readonly admission: ProviderAdmission
}

/**
 * R1 (D13-I1). The only code in `packages/ai/src` that calls `provider.embed(`.
 *
 * ## WHY THE DIAL MOVED AT ALL
 *
 * Two services held a `#embedObserved` of their own, byte-identical in the half that matters, and
 * each reported the token count to a local in its caller. The count travelled between two scopes
 * as a convention, and on every path where the post-dial work threw, the convention was broken and
 * a billed embed settled at zero. See `token_ledger.ts` for the shipped shape and the three
 * control-flow regions it was wrong in.
 *
 * The report is INSIDE this function now and the ledger's settle has no parameter, so there is no
 * value left to copy, late or early. `ledger.observed(embedded)` is the statement immediately
 * after the assignment from `provider.embed(`, which `check-ai-invariant-9.mjs` rule 6 holds.
 *
 * ## THE CIRCUIT ATTRIBUTION MOVED VERBATIM, AND CARRYING IT IS WHY THE DIAL CAN OWN THE REPORT
 *
 * This wrapper is deliberately NARROWER than its caller's try/catch: a vector-store failure, a
 * cap read or a settle blip happens AFTER the provider answered, and blaming the embedding backend
 * for a full disk would open a circuit on a provider that is perfectly healthy. Only what this
 * call itself throws counts. Both services had that reasoning written out, and the reason the dial
 * can own the token report is that it owns this boundary: the one frame that knows the provider
 * answered is the one frame that can say what it answered.
 *
 * An untyped throw goes to the ONE classifier rather than to a literal, which is W2's residue:
 * `provider_unavailable` used to be written at four sites, so a `SafeFetchError` that arrived
 * untyped recorded an OUTAGE on the breaker even when it was an abort or a pin refusal. The
 * classifier answers `request_aborted` for the first and `byok_endpoint_blocked` for the second,
 * neither of which is a health code, so neither reaches the circuit.
 *
 * ## WHAT IS NOT CLOSED, and R1 labels it an honest weak mechanism in those words
 *
 * Rule 6 is an adjacency rule over source text and not a type. What it buys is that the one line
 * still movable cannot move without a red build, in a function with nothing after it to move past.
 * What it does not buy is protection from a refactor wrapping this dial in a file-local helper
 * inside this module, which puts a call between the two statements and makes the rule read the
 * wrapper's line. Known-uncaught; closing it needs a parser over this module's AST.
 */
export async function dialEmbedding(
  ctx: EmbedDialContext,
  request: { input: string[]; model?: string | undefined },
  signal: AbortSignal,
  ledger: TokenLedger
): Promise<EmbedResult> {
  const dialedAt = Date.now()
  try {
    const embedded = await ctx.provider.embed(request, signal)
    ledger.observed(embedded)
    ctx.circuit.record(ctx.admission, { kind: 'success', ttfbMs: Date.now() - dialedAt })
    return embedded
  } catch (error) {
    const code = providerHealthCode(
      error instanceof AIException ? error.aiCode : classifyThrownEgressFailure(error).code
    )
    if (code !== undefined) {
      ctx.circuit.record(ctx.admission, {
        kind: 'failure',
        ttfbMs: Date.now() - dialedAt,
        code,
      })
    }
    throw error
  }
}
