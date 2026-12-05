import app from '@adonisjs/core/services/app'
import type { HttpContext } from '@adonisjs/core/http'
import HealthService, { toPublicHealthReport } from '../health_service.js'
import { collectSnapshot } from './metrics_collector.js'
import { renderPrometheus } from './metrics_exporter.js'
import { HEALTH_HTTP_STATUS } from '../types.js'

/**
 * The default check set (backoffice_db, redis, circuit_breakers) is
 * registered by the provider's `boot()`. See
 * `registerDefaultChecks()` in default_checks.ts. The controller is
 * stateless: it serves whatever the service holds at probe time, so a
 * host that overrode or removed a default never has it resurrected here.
 */
export default class HealthController {
  async livez({ response }: HttpContext) {
    const svc = await app.container.make(HealthService)
    return response.ok(svc.liveness())
  }

  async readyz({ response }: HttpContext) {
    const svc = await app.container.make(HealthService)
    const report = await svc.readiness()
    // `/readyz` and `/healthz` are intentionally public (k8s probes), so the body
    // is the binary up/down projection, never the full report. The per-check
    // `meta`/`message` would leak OPEN-circuit tenant ids and raw DB/Redis errors
    // to an anonymous caller. Detail stays behind the admin `/health/report` surface.
    const publicReport = toPublicHealthReport(report)
    // HLT-01's mechanism, and the reason it is a `Record` rather than a comparison: a status added
    // to the vocabulary is a compile error HERE, where a chain of `===` would simply fall through
    // to 200. The two arms it replaced were `fail` and everything else, which is how
    // `unconfigured` would have been served as healthy on the day it landed.
    return response.status(HEALTH_HTTP_STATUS[report.status]).send(publicReport)
  }

  async healthz(ctx: HttpContext) {
    return this.readyz(ctx)
  }

  async metrics({ response }: HttpContext) {
    const snapshot = await collectSnapshot()
    response.header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
    return response.send(renderPrometheus(snapshot))
  }
}
