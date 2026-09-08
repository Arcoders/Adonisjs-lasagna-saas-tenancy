# Core's forgotten exports, measured

> **CORRECTED 2026-09-07 by `core-01-public-surface.md`, which measured more than this file could.**
> This file counted the warnings in the four goldens that EXIST. That was the wrong denominator.
> Core publishes twenty entry points and only four have a golden at all, so the four could never
> have shown the size of the class. The public-surface lens ran api-extractor over all twenty and
> found **45 types reachable through a public signature and exported by no subpath**, against the
> 17 floor computed below. It also found the consequence already live in the tree:
> `packages/crypto/src/models/with_encrypted_fields.ts:19` hand-copies one of them, which is the
> `QuotaReservation` failure mode happening a second time in a different satellite.
>
> A second correction, and it is sharper. This file says the AI design was "almost right" about
> `QuotaReservation`. The quota-and-idempotency lens went further: `packages/ai` **already imports
> the type, type-only, in five files**. So "the package could not name the type" is false, not
> almost right. The hand-rolled validator exists because a TypeScript interface emits no runtime
> validator and because importing a VALUE from `/services` top-level-awaits `app.booted`. The
> forgotten-export class below is still real and still worth closing. It is not what caused that
> particular critical.
>
> Read this file for its method and its seventeen-symbol floor. Read `core-01-public-surface.md`
> for the number.

Produced by the parent session on 2026-09-07, independently of the `core-01-public-surface.md`
lens, and deliberately kept separate so the two can be compared rather than merged. Where they
disagree, read both before believing either.

## Why this was measured separately

The AI satellite's design bundle carries a critical defect whose root is here.
`08-cost-quota.md` reports that the AI package hand-rolled a four-of-seven shape check against
core's `QuotaReservation`, wrong in both directions, and gives the reason: the type is
"reachable through `QuotaService.reserve` and not importable", logged as a forgotten export in
core's own api-extractor golden. The package could not name the type, so it reinvented it.

That claim is **almost right and the difference matters**. `QuotaReservation` is exported from
`packages/core/src/services/index.ts:67`, so it is importable from the `/services` subpath. What
is true is that core's MAIN entry declares methods whose signatures name it without exporting
it, and the golden records that as `ae-forgotten-export`. A consumer reading the main entry sees
a type it cannot name and has no signal that a different subpath exports it.

So the question worth measuring is not how many warnings exist. It is how many symbols a
consumer genuinely cannot name from anywhere.

## The measurement

| | |
|---|---|
| Distinct forgotten symbols across all four goldens | **53** |
| Nameable from some subpath barrel, main entry forgot them | **36** |
| **Not nameable from any barrel** | **17** |
| Warnings in `etc/saas-tenancy.api.md` alone | 49 |

The seventeen a consumer must reinvent:

| Symbol | Golden that flags it |
|---|---|
| `CentralNamingStrategy` | `saas-tenancy.api.md` |
| `CustomDomainOptions` | `saas-tenancy.api.md` |
| `IsolationKind` | `saas-tenancy.api.md` |
| `LucidBaseModelClass` | `saas-tenancy.api.md`, `saas-tenancy.mixins.api.md` |
| `PgBouncerConfig` | `saas-tenancy.api.md` |
| `PlanDefinition` | `saas-tenancy.api.md` |
| `PlansConfig` | `saas-tenancy.api.md` |
| `ReadReplicaHost` | `saas-tenancy.api.md` |
| `ReadReplicasConfig` | `saas-tenancy.api.md` |
| `RouterLike` | `saas-tenancy.api.md` |
| `SatelliteCoverageFloors` | `saas-tenancy.sdk.api.md` |
| `SatelliteMigrationAlias` | `saas-tenancy.sdk.api.md` |
| `TenantMiddlewareRegistry` | `saas-tenancy.api.md` |
| `WebhookServiceDeps` | `saas-tenancy.api.md` |
| `currentId` | `saas-tenancy.api.md` |
| `lazyRedis` | `saas-tenancy.api.md` |
| `runForRequest` | `saas-tenancy.api.md` |

**Two of the seventeen sit in the SDK golden**, which is the contract satellites are built
against. `SatelliteCoverageFloors` and `SatelliteMigrationAlias` are exactly the kind of thing a
satellite needs to name, and this session exists to let two satellites be executed without
touching core.

Several of the rest are host-facing configuration shapes: `PlansConfig`, `PlanDefinition`,
`ReadReplicasConfig`, `ReadReplicaHost`, `PgBouncerConfig`, `CustomDomainOptions`. A host
configuring those cannot name the shape it is being asked to supply.

## The gate is green over all of it, and that is the finding

`scripts/check-api-report.mjs` is a golden-diff gate: it regenerates each entry point's report
and diffs it against the committed `etc/<name>.api.md`. **The committed goldens contain the
warnings.** The regenerated report contains the same warnings, the diff matches, and the gate
passes. Fifty-three symbols are resolved, recorded, committed and read by nobody.

That is the R4 family, the shape the AI corpus confirmed in thirteen of thirteen subsystems, at
the tooling layer: a control that is resolved, validated, documented and never consumed. The
warning text is data the guard does not read.

The half-fix is exporting the seventeen. The fix is a gate that fails on a new
`ae-forgotten-export`, so the class cannot regrow. Whether the existing 53 are grandfathered
into an allowlist that only shrinks, or fixed in one pass, is a decision for the design session.

## The honest limit of this method

A symbol counts as "nameable from a barrel" if its name appears anywhere in that barrel's source
text. That is loose in one direction: a symbol mentioned in a comment, or in a re-export whose
module does not actually surface it, would be counted as nameable when it is not. So the
**36 is optimistic and the 17 is a hard floor**. The real number of unnameable symbols is 17 or
more, never fewer.

The barrels were read from `packages/core/package.json`'s `exports` map rather than typed by
hand, so a subpath added later is covered without editing the script. Twenty barrel files
resolved.

Reproduce with the script the parent session used, kept in the scratchpad for this session only:
it reads the goldens, extracts every `ae-forgotten-export` symbol, and tests each against every
barrel resolved from the exports map. It is not a gate. Making it one is the deliverable.
