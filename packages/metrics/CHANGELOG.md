# Changelog

All notable changes to `@adonisjs-lasagna/metrics` are documented here. Below `1.0.0` a minor may
break, and `1.0.0` is earned on production mileage rather than declared. Pin exact versions.

## 0.1.0

The first release. Per-tenant usage metering for the `sol` kernel, and the package is complete: all
sixteen of the rows the kernel's carry routed here have landed.

### What it is

Two keyspaces and one drain. `MetricsService.emitBuiltIn` records the three built-in counters a
request produces, `requests`, `errors` and `bandwidth`, over a closed vocabulary so a name the
drain cannot read cannot be written; `emitMetric` records a host-defined named metric. Both expire
in forty eight hours, which is two periods, so a drain that runs once a day still finds yesterday's
counter after a missed run. `tenant:metrics:flush` drains them into `backoffice.tenant_metrics` and
`backoffice.tenant_custom_metrics`, and `tenant:metrics:rollup` recomputes the monthly rollup.

`TrackMetricsMiddleware` is the request-path writer, opt-in per route or per kernel, and it is
fail-open by contract: a metrics backend error never breaks the request it was measuring.

### What it requires

Node **>= 24.2.0**, `@adonisjs-lasagna/sol`, and the framework peers. `@adonisjs/redis` is what
gives the counters a store shared across instances; without it the provider installs an in-process
fallback whose cost is stated at the boot that installs it, since those counters are per process and
are lost on restart.

### What is worth knowing before you flush

- Every write goes in under the tenant's own claim, one tenant at a time. The relations carry
  row-level policies, so a statement carrying several tenants' rows is refused by the engine rather
  than by this package.
- A counter whose tenant the registry no longer answers for is DROPPED with its counters rather
  than written unattributed.
- The monthly rollup reads across tenants to find which have daily rows, which is a platform session
  with a `shared-plane:read` grant and one audit row per run, and then writes each tenant's months
  inside that tenant's claim.
