import type { HttpContext } from '@adonisjs/core/http'
import { jobHostSeamScope } from '../../src/runtime/host_seam.js'
import type { HostSeamScope } from '../../src/runtime/host_seam.js'
import { FakeIncomingMessage, FakeServerResponse } from './fake_http_context.js'

/**
 * A seam scope for a spec, and a handle on the signal under it.
 *
 * W4 made `HostSeamScope` the thing every host callback runs under, and it is branded, so a spec
 * cannot write `{ signal }` and pass it: the two mints are the only producers. `jobHostSeamScope`
 * is the one that takes a signal rather than a request, which is what a unit spec has.
 *
 * The controller comes back so a case can fire the abort and watch a seam call come apart as a
 * `disconnected` failure rather than a `deadline` one, which is the distinction the residency
 * gate's `SEAM_FAILURE_REASONS` record turns into two different words in an operator's log.
 */
export function specHostSeamScope(): { scope: HostSeamScope; controller: AbortController } {
  const controller = new AbortController()
  return { scope: jobHostSeamScope(controller.signal), controller }
}

/** The common case: a scope whose signal never fires, which is what most specs want. */
export function seamScope(): HostSeamScope {
  return specHostSeamScope().scope
}

/**
 * The least a context needs for `hostSeamScopeFor` to read its disconnect, merged over whatever
 * else a spec's own fake supplies.
 *
 * W4 moved every host callback onto the request's own abort signal, which the kernel reads off
 * `ctx.request.request` and `ctx.response.response`. Several specs were written against
 * `{} as never`, which is not a context at all, and the honest consequence is that the seam call
 * fails and the authorizers refuse: fail-closed, so nothing dangerous, but it attributes a harness
 * artefact to the host's hook. The production reading is unchanged, because an AdonisJS context
 * always carries both.
 */
export function seamReadableCtx<T extends object>(extra?: T): HttpContext & T {
  const rawRequest = new FakeIncomingMessage()
  const res = new FakeServerResponse()
  const base = extra ?? ({} as T)
  return {
    ...base,
    request: { ...(base as { request?: object }).request, request: rawRequest },
    response: { ...(base as { response?: object }).response, response: res },
  } as unknown as HttpContext & T
}
