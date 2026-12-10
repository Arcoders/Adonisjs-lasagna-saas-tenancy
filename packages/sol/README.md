# @adonisjs-lasagna/sol

Sol is the multitenancy kernel for AdonisJS: schema-based PostgreSQL tenancy, the isolation driver
seam, the platform session, and the satellite ABI the rest of the platform compiles against.

## Status

`0.1.0`, and the version is the honest part. The kernel is complete and measured, and it has no
production mileage: `1.0.0` is earned on that mileage rather than declared. Pin an exact version.

**THIS FILE DESCRIBED A DIFFERENT PACKAGE UNTIL 2026-12-10 and the correction is worth leaving
here, because it is the shape this project is named after.** It said that at `0.0.0` the package
published one thing, `./providers/sol_provider`, and that this "is not an oversight and it is not a
placeholder". That was true of wave 1 and false from the carry onward: the package publishes
nineteen entry points. Its install section was also wrong in a way that crashes a host, which is
the next section.

## Installing

```
npm i @adonisjs-lasagna/sol
node ace configure @adonisjs-lasagna/sol
```

**The second line is not optional and this file used to omit it.** `configure` is what publishes
`config/multitenancy.ts`, the tenant model, `app/repositories/tenant_repository.ts`, the tenancy
provider that binds the tenant repository, the `create_tenants_table` migration and the default
migration plan's five further stubs, and it registers the provider and the ace commands in
`adonisrc.ts`. A host that installs the package and hand-registers the provider instead, which is
what this README told you to do, boots into a hard refusal from the foundation wiring naming the
missing `config/multitenancy.ts`. The refusal is correct; the instruction was not.

Then run the migrations `configure` published, and read the `multitenancy` config block it wrote:
every decision the kernel leaves to the host is a field in it, with its reasoning in the stub.

## Requirements

Node **>= 24.2.0**, and the floor is read rather than declared: the package's own guards test
`import.meta.main`, which does not exist below it. PostgreSQL only, and the engine major is pinned
by an invariant rather than by taste.

Required peers: `@adonisjs/core ^7`, `@adonisjs/lucid ^22`, `@adonisjs/redis ^10`, `luxon ^3` and
`@types/luxon ^3`. Optional peers, each reachable only through the entry point that needs it and
never from the kernel's own import graph: `@adonisjs/queue`, `bullmq`, `bentocache` and `opossum`.
A host that installs none of the four gets a kernel that imports cleanly; the adapters that need
them are the ones that refuse.

## What it publishes

Nineteen entry points, each with a committed api-extractor golden that is the specification of its
surface:

| Entry | What it is for |
|---|---|
| `.` | The root: the tenancy facade, the config reader and the configure hook. |
| `./types` | Every type a host or a satellite names, and the config block's shape. |
| `./models` | The per-plane model bases, the plane markers and the registration choke. |
| `./sdk` | Identifier safety, the advisory lock allocations, the configure kit and the host helpers. |
| `./plugin` | The satellite plugin spec, its capabilities and the permission mint. |
| `./events` | The event taxonomy a host subscribes to. |
| `./egress` | The outbound fetch floor: SSRF pinning and the byte ceiling. |
| `./health` | The doctor, its checks and the `/healthz` and `/readyz` surfaces. |
| `./observability` | The cache tiers and their read modes, the circuit breaker and the queue seam. |
| `./exceptions` | The exception family, by name. |
| `./isolation` | The driver seam, the row-scope brand, the adjudicated engine majors and the advisory lock classes. |
| `./secrets` | Encrypt and decrypt for stored values, with the app-key and strict variants. |
| `./audit` | The audit chain, its append route and the platform ledger. |
| `./metering` | The quota rail a satellite meters against. |
| `./jobs` | The install and uninstall tenant jobs, with their payloads. |
| `./middleware` | The tenant guard, the custom domain resolver and the rate limiter. |
| `./testing` | The test kit: tenant builders and the harness seams. |
| `./commands` | The ace commands, reached through `adonisrc.ts`. |
| `./providers/sol_provider` | The provider, registered by `configure`. |

**One rule lives inside that provider and it predates everything else here.** Sol and the package
it replaces, `@adonisjs-lasagna/saas-tenancy`, may never both be loaded in one process: both
register a provider binding the same container singletons, so two of them is a race whose symptom
is intermittent cross-tenant routing, and nothing throws. Sol's provider refuses to register in an
application that can reach the other package.

## Where the design lives

In the repository and **not in this package**: `design/` is not in the tarball, so the pointers
below are for a reader who has the repository, which is what this section used to claim without
saying so. `design/sol-build/README.md` is the front door, `03-abi.md` settles what this package
publishes and why, and `20-execution.md` carries the wave plan and the orderings that may not be
reversed.

## Licence

MIT. See `LICENSE`, which ships with the package.
