export { default as HealthService, toPublicHealthReport } from './health_service.js'
export type {
  CheckStatus,
  CheckResult,
  HealthCheckFn,
  HealthReport,
  PublicCheckResult,
  PublicHealthReport,
  AddCheckOptions,
} from './health_service.js'

export { default as HealthController } from './health_controller.js'

export { multitenancyRoutes } from './routes.js'
export type { MultitenancyRoutesOptions, RouteMiddleware } from './routes.js'
// `multitenancyBillingRoutes` + `billingHealthCheck` moved to `@adonisjs-lasagna/billing`.

export {
  backofficeDbCheck,
  redisCheck,
  tenantPoolsCheck,
  readReplicasCheck,
  makeCircuitBreakerCheck,
  registerDefaultChecks,
} from './default_checks.js'

export { renderPrometheus } from './metrics_exporter.js'
export type { MetricsSnapshot } from './metrics_exporter.js'

export {
  registerSatelliteMetrics,
  clearSatelliteMetrics,
  registeredSatellites,
  collectSatelliteMetrics,
  MAX_SATELLITE_METRIC_FAMILIES,
  MAX_SATELLITE_METRIC_SAMPLES,
  SATELLITE_METRICS_TIMEOUT_MS,
  FORBIDDEN_SATELLITE_LABEL,
} from './satellite_metrics.js'
export type {
  SatelliteMetricFamily,
  SatelliteMetricSample,
  SatelliteMetricsCollector,
  SatelliteMetricsSnapshot,
  SatelliteMetricDropReason,
  CollectedSatelliteFamily,
  CollectSatelliteMetricsOptions,
} from './satellite_metrics.js'

export { collectSnapshot } from './metrics_collector.js'
