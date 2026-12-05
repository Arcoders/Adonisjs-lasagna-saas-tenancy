import type { DiagnosisIssue, DoctorCheck, DoctorContext } from '@adonisjs-lasagna/sol/health'
import { matchesDeclaredOrigin } from '@adonisjs-lasagna/sol/egress'
import { AI_PROBE_DEADLINE_MS } from '../config/constants.js'
import { runHostCallback, type HostCallFailure } from '../runtime/host_deadline.js'
import type { AiConfig, AIProviderName } from '../config/define_config.js'
import type { AIProviderContract, AIProviderProbe } from '../config/ai_provider_contract.js'
import type { AiDoctorCheck } from './ai_doctor_check.js'

export interface AiEndpointCheckDeps {
  /** The live `ai` config, read at run time so the check reflects the current posture. */
  getAiConfig: () => AiConfig | undefined
  /** The registered providers. Resolved lazily so the check sees what boot actually registered. */
  getProviders: () => Promise<readonly AIProviderContract[]>
  /** Per-probe deadline. Injected so a spec does not sit through the real one. */
  deadlineMs?: number
}

/** The `ai.<provider>.baseUrl` a provider will dial, when its config block declares one. */
function configuredBaseUrl(ai: AiConfig, name: AIProviderName): string | undefined {
  const block = (ai as unknown as Record<string, unknown>)[name]
  if (typeof block !== 'object' || block === null) return undefined
  const baseUrl = (block as { baseUrl?: unknown }).baseUrl
  return typeof baseUrl === 'string' && baseUrl.length > 0 ? baseUrl : undefined
}

/**
 * Run one provider's probe under a deadline, and turn anything it does into a
 * verdict.
 *
 * The race is the point. `probe` is handed the signal and is expected to honour it,
 * but a provider is host-supplied code and a deadline that only asks is not a
 * deadline: without racing, a probe that ignores its signal holds the doctor open
 * for as long as it likes. `dispose` runs on every path so a fast probe leaves no
 * timer behind.
 */
async function probeWithDeadline(
  provider: AIProviderContract,
  deadlineMs: number
): Promise<AIProviderProbe> {
  const probe = provider.probe
  if (typeof probe !== 'function') throw new Error('provider does not implement probe')

  const startedAt = Date.now()
  const call = await runHostCallback({
    // A FRESH CONTROLLER NOBODY ABORTS, which is what makes one arm of the map below
    // unreachable here and is worth naming rather than leaving to a reader: a doctor
    // check has no request behind it, so there is no caller to go away.
    parent: new AbortController().signal,
    timeoutMs: deadlineMs,
    label: `ai probe ${provider.name}`,
    work: (signal) => probe.call(provider, signal),
  })
  if (call.ok) return call.value
  // Both paths are "no answer", but they are not the same no. The deadline firing
  // is the one the operator reads as "your box is slow or hung"; a probe that threw
  // ran out of somewhere else entirely and never got that far. Decided on the
  // CAUSE now rather than on the signal, which is the same fact read from the one
  // place that classifies it.
  return {
    reachable: false,
    reason: PROBE_REASON_BY_CAUSE[call.cause],
    latencyMs: Date.now() - startedAt,
  }
}

/**
 * What a probe that did not answer is reported as, total over {@link HostCallFailure}.
 *
 * `caller_aborted` cannot fire through `probeWithDeadline`, because the parent it
 * composes is a fresh controller nobody holds: a doctor check runs with no request
 * behind it. The arm exists because the map is total, and it answers `unreachable`
 * rather than `timeout`, which is the truthful reading if this function is ever
 * handed a real request's signal: whoever was asking stopped waiting, and nothing
 * was learned about the box.
 */
const PROBE_REASON_BY_CAUSE: Record<HostCallFailure, 'timeout' | 'unreachable'> = {
  caller_aborted: 'unreachable',
  seam_deadline: 'timeout',
  seam_threw: 'unreachable',
}

/**
 * The statuses a reverse proxy emits when it is up and whatever sits behind it is
 * not. On a declared self-hosted origin this is the ordinary failure: the ingress
 * answers, the model server behind it has crashed, is out of memory, or is still
 * loading. Treated apart from every other non-2xx because the box answering is
 * normally the whole question, and here it is the wrong question.
 */
const GATEWAY_STATUSES = new Set([502, 503, 504])

/**
 * The `ai_model_endpoint` doctor check: can the configured model endpoints actually
 * be reached, and if not, whose problem is it.
 *
 * It exists for the deployment that runs its own model server. A hosted vendor
 * tells you it is down on its status page; a vLLM box that was redeployed onto a
 * different port tells you nothing, and the symptom reaching the operator is a
 * stream that fails with the same code as a vendor outage. The provider-health
 * circuit already separates a slow call from a failed one, so what was missing is
 * the cheaper question underneath: did anything answer at all.
 *
 * Severity follows who can fix it, which is the only defensible rule here.
 * An endpoint the operator DECLARED as their own infrastructure
 * (`config.ai.selfHosted.origins`) that does not answer is their box being down: an
 * error. So is one that answers `502`, `503` or `504`, because on a box you own
 * that is an ingress telling you it could not reach the model behind it, and
 * counting it as "something answered" would pass the run in green while every
 * completion returns an outage. A public vendor that does not answer is very often
 * the network in between, and there is nothing in the config to change: a warning.
 * The declaration is read through the same matcher the transport uses, rather than
 * a second comparison that would eventually disagree with it about a trailing slash.
 *
 * A provider with no `probe` is reported as unprobed rather than skipped silently,
 * because a check whose green means "I looked at nothing" is the kind this repo has
 * been bitten by.
 */
export function aiEndpointCheck(deps: AiEndpointCheckDeps): AiDoctorCheck {
  return {
    name: 'ai_model_endpoint',
    description:
      'Probes each configured AI provider endpoint for reachability under a deadline, so a ' +
      'self-hosted model server that is down or moved is reported before the first request ' +
      'instead of looking like a vendor outage.',

    async run(ctx: DoctorContext): Promise<DiagnosisIssue[]> {
      const ai = deps.getAiConfig()
      if (!ai) return []

      // The one check in this package that leaves the process, so it asks first.
      // `GET /health/report` runs every registered check on every request, and a
      // monitoring system polling it would otherwise turn each poll into one dial per
      // provider, forever, with no breaker in front of it. Reported rather than
      // skipped: a diagnosis silent about an endpoint reads exactly like one that
      // found nothing wrong with it.
      if (ctx?.allowNetworkProbes !== true) {
        return [
          {
            code: 'ai_endpoint_not_probed',
            severity: 'info',
            message:
              'Model endpoints were not probed on this run, because it did not grant outbound ' +
              'network calls. Run `node ace tenant:doctor --check=ai_model_endpoint` to probe them.',
            scope: 'platform',
          },
        ]
      }

      let providers: readonly AIProviderContract[]
      try {
        providers = await deps.getProviders()
      } catch (error) {
        return [
          {
            code: 'ai_providers_unavailable',
            severity: 'error',
            message: `Could not resolve the AI provider registry: ${(error as Error).message}`,
            scope: 'platform',
          },
        ]
      }

      // W8. ZERO PROVIDERS IS NOT A CLEAN RUN, and before this it answered like one. The loop
      // below iterated nothing and the check returned `[]`, which in a doctor report is the
      // shape of "I looked and found nothing wrong". A deployment whose registry came back empty
      // is reachable: a host that allow-lists a provider name whose registration never ran gets
      // exactly this, and the endpoint probe was the one check positioned to notice.
      if (providers.length === 0) {
        return [
          {
            code: 'ai_endpoint_no_providers',
            severity: 'warn',
            message:
              'No AI provider is registered, so no model endpoint was probed. Nothing here is ' +
              'reachable: check that the providers named in config.ai.allowedProviders are ' +
              'registered by a provider that actually ran.',
            scope: 'platform',
          },
        ]
      }

      const deadlineMs = deps.deadlineMs ?? AI_PROBE_DEADLINE_MS
      const issues: DiagnosisIssue[] = []

      // Sequential on purpose. The provider list is bounded by `allowedProviders`
      // and is single digits, a doctor run is not latency-critical, and probing in
      // parallel would mean N simultaneous dials at whatever concurrency the list
      // happens to have rather than a number anybody chose.
      for (const provider of providers) {
        const baseUrl = configuredBaseUrl(ai, provider.name)
        const declared =
          baseUrl !== undefined && matchesDeclaredOrigin(baseUrl, ai.selfHosted?.origins)
        const meta = {
          provider: provider.name,
          ...(declared ? { selfHosted: true } : {}),
        }

        if (typeof provider.probe !== 'function') {
          issues.push({
            code: 'ai_endpoint_unprobed',
            severity: 'info',
            message: `${provider.name} does not implement a reachability probe; nothing was checked for it.`,
            scope: 'platform',
            meta,
          })
          continue
        }

        const result = await probeWithDeadline(provider, deadlineMs)
        const detail = { ...meta, reason: result.reason, latencyMs: result.latencyMs }

        if (result.reason === 'ok') {
          issues.push({
            code: 'ai_endpoint_reachable',
            severity: 'info',
            message: `${provider.name} answered in ${result.latencyMs}ms.`,
            scope: 'platform',
            meta: { ...detail, status: result.status },
          })
          continue
        }

        if (result.reason === 'http_error') {
          // A declared origin answering 502/503/504 is the one non-2xx that is not
          // good news. Something is listening — an ingress, a proxy — and it is
          // telling you it could not reach the thing behind it, which on a box the
          // operator owns is the single most common way a self-hosted model server
          // fails. Reported as reachable it would pass a doctor run in green while
          // every completion returns an outage.
          //
          // Kept deliberately NARROW: declared origins only, and only the three
          // gateway statuses. A hosted vendor's 503 is on their status page and not
          // in this config, and a 404 is not a fault at all — TGI and some vLLM
          // builds simply do not serve the metadata path — so widening either half
          // of this rule would fail doctor runs on deployments that work.
          if (declared && GATEWAY_STATUSES.has(result.status ?? 0)) {
            issues.push({
              code: 'ai_endpoint_degraded',
              severity: 'error',
              message: `${provider.name} is configured at an endpoint you declared as your own infrastructure, and it answered HTTP ${result.status}. Something is listening there, but it could not reach the model server behind it. Check that the model server is running and that the proxy in front of it points at the port it is actually on.`,
              scope: 'platform',
              meta: { ...detail, status: result.status },
            })
            continue
          }

          // Otherwise the box answered, which is the question. Not every
          // OpenAI-compatible server implements the metadata path, so a non-2xx here
          // is a fact worth recording and not a fault worth failing a doctor run over.
          issues.push({
            code: 'ai_endpoint_reachable',
            severity: 'info',
            message: `${provider.name} answered HTTP ${result.status} to the probe; the endpoint is up.`,
            scope: 'platform',
            meta: { ...detail, status: result.status },
          })
          continue
        }

        if (result.reason === 'unauthorized') {
          // An error rather than a warning, and the reasoning is worth keeping: the
          // probe sends the SAME credential to the SAME origin the stream does, so an
          // origin that rejects it here is overwhelmingly likely to reject it there.
          // The remaining case is a server that authorizes its metadata path
          // differently from its completions path, which is rare and is why the
          // message names the path rather than claiming every request will fail.
          issues.push({
            code: 'ai_endpoint_unauthorized',
            severity: 'error',
            message: `${provider.name} is up and answered HTTP ${result.status} to the model-metadata probe, which used the configured credential. Check the key. If completions still work, this endpoint authorizes that path differently.`,
            scope: 'platform',
            meta: { ...detail, status: result.status },
          })
          continue
        }

        if (result.reason === 'endpoint_blocked') {
          issues.push({
            code: 'ai_endpoint_blocked',
            severity: 'error',
            // Two different remedies, and telling an operator to declare an origin
            // they already declared is how a doctor message stops being read. A
            // declared origin still refused means the pin judged the ADDRESS: the
            // name resolved somewhere public, or to a link-local or reserved range
            // that no declaration can exempt.
            message: declared
              ? `${provider.name}'s endpoint is declared in config.ai.selfHosted.origins and was still refused by the SSRF pin, so it is the address that was rejected rather than the declaration. Check what the name resolves to from this host: a declaration cannot admit a public address, and nothing can admit a link-local or reserved one.`
              : `${provider.name}'s endpoint was refused by the SSRF pin. A private or plain-HTTP endpoint has to be declared in config.ai.selfHosted.origins; this will not fix itself.`,
            scope: 'platform',
            meta: detail,
          })
          continue
        }

        if (result.reason === 'tls_untrusted') {
          // The one failure here where the box is demonstrably UP: something
          // accepted the connection and then the handshake was rejected. Folding
          // this into "nothing is listening" sent the on-call operator to restart a
          // model server that was running fine, which is the exact mistake the
          // reason type exists to prevent one level up.
          issues.push({
            code: 'ai_endpoint_tls_untrusted',
            severity: 'error',
            message: declared
              ? `${provider.name}'s endpoint accepted the connection and the TLS handshake was rejected, so the server is running and it is the certificate that is the problem. Check that the certificate is valid for the name in the config and that this host trusts its issuer; a private CA has to be in this host's trust store. Do not restart the model server.`
              : `${provider.name}'s endpoint accepted the connection and the TLS handshake was rejected. The server is up; the certificate or the TLS version is what failed.`,
            scope: 'platform',
            meta: detail,
          })
          continue
        }

        // Nothing answered. The two ways of not answering get different sentences,
        // which is the entire reason the reason type distinguishes them: a refused
        // connection is a box that is not there, and a deadline is a box that is
        // there and not talking. An operator does a different thing next in each.
        issues.push({
          code: 'ai_endpoint_unreachable',
          severity: declared ? 'error' : 'warn',
          message:
            result.reason === 'timeout'
              ? declared
                ? `${provider.name} is configured at an endpoint you declared as your own infrastructure, and it accepted nothing within ${deadlineMs}ms. Something may be listening and not answering: a model server still loading, or one that is wedged.`
                : `${provider.name} did not answer within ${deadlineMs}ms. For a hosted vendor this is usually the network in between rather than your configuration.`
              : declared
                ? `${provider.name} is configured at an endpoint you declared as your own infrastructure, and the connection did not get that far: refused, reset, or a name that does not resolve. Nothing is listening where the config says.`
                : `${provider.name} could not be connected to at all: refused, reset, or a name that does not resolve. For a hosted vendor this is usually DNS or egress from this network rather than your configuration.`,
          scope: 'platform',
          meta: detail,
        })
      }

      return issues
    },
  }
}
