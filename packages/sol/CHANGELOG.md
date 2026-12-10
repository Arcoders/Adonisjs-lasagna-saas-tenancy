# Changelog

All notable changes to `@adonisjs-lasagna/sol` are documented here. The project follows
[Semantic Versioning](https://semver.org/), with one caveat stated plainly: below `1.0.0` a minor
may break, and `1.0.0` is earned on production mileage rather than declared. Pin exact versions.

## 0.1.0

The first release, and the version it carries is the honest part: the kernel is complete and
measured, and it has no production mileage.

### What it is

Multitenancy for AdonisJS over PostgreSQL: schema-based tenancy with an isolation driver seam, a
platform session that makes every cross-tenant read authorised, attributed and time-bounded, an
append-only audit chain, an outbound fetch floor, and the satellite ABI the rest of the platform
compiles against. **Nineteen published entry points**, each with a committed api-extractor golden
that is the specification of its surface, so a change to any of them is a reviewed diff.

Install with `npm i @adonisjs-lasagna/sol` and then `node ace configure @adonisjs-lasagna/sol`. The
second command is not optional: it publishes `config/multitenancy.ts`, the tenant model, the tenant
repository, the tenancy provider, the `create_tenants_table` migration and the default migration
plan's stubs, and it registers the provider and the ace commands in `adonisrc.ts`.

### What it requires

Node **>= 24.2.0** and PostgreSQL. Required peers: `@adonisjs/core ^7`, `@adonisjs/lucid ^22`,
`@adonisjs/redis ^10`, `luxon ^3` and `@types/luxon ^3`. Optional peers, each reachable only
through the entry point that needs it: `@adonisjs/queue`, `bullmq`, `bentocache` and `opossum`.

### What is in the tarball, and what is not

`build/` and `stubs/`, plus this file, the README, the LICENSE and the manifest. **Sourcemaps are
deliberately excluded**: the build still writes them for local debugging, and shipping them meant
shipping the complete TypeScript source of 440 modules inside them, including the internals the
`exports` map does not reach.

### Known limits, stated rather than discovered

- The provider refuses to register in an application that can also resolve
  `@adonisjs-lasagna/saas-tenancy`, the package sol replaces. Both bind the same container
  singletons, and two of them is a race whose symptom is intermittent cross-tenant routing with
  nothing thrown.
- `engines.node` is stricter than `@adonisjs/core` and `@adonisjs/lucid`, which admit `>=24.0.0`. A
  host on 24.0 or 24.1 satisfies the framework and not this package, and the reason is read rather
  than declared: this package's guards test `import.meta.main`, which begins to exist in 24.2.0.
- Five of the kernel suite's tests fail deliberately and are declared by name in
  `packages/sol/test-floor.json`. They are wave-1 specs whose harness no longer reaches the carried
  provider, kept because they are the only end-to-end witness of the single-kernel refusal.
