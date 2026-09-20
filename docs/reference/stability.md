---
title: Stability
description: What "stable", "release candidate" and "experimental" mean for the packages of this repository, and what the semver promise covers.
---

# Stability

Every publishable package in this repository carries an explicit stability label, and the semver
promise is scoped to what those labels say. This page is the canonical source: the per-package
READMEs and the npm pages mirror it.

The guard that reads this table against the manifests, `check-stability-versions.mjs`, is NOT running
yet: it is a declared awaited row of `scripts/check.mjs`'s register, owned by wave 2, because it also
requires four `docs/reference` pages and a `.github/SECURITY.md` that this repository does not have.
So today this page is a claim a reader checks by hand, and it says so rather than advertising a gate
that would not fire.

There is one package today. The kernel sol is being built in waves
(`design/sol-build/20-execution.md`), and the satellites are carried into this repository later, each
gaining its row in the commit that carries it.

## The labels

| Label | Meaning |
|---|---|
| **Stable** | Production ready and covered by the full semver promise below. A breaking change ships only in a new major. Requires a `>=1.0.0` version. **Nothing carries this label yet.** |
| **Release candidate** | Feature complete, green in CI against real Postgres and Redis, and hardened against the isolation failure modes the suite tests for. The API is considered final. The label describes maturity and not a version floor, so a `0.x` release candidate is the conservative pairing. |
| **Experimental** | Works and is tested, but the surface may change or break in any minor release. Not covered by the semver promise. Pin your version and read the changelog before upgrading. |

## The packages

| Package | Stability | What it is |
|---|---|---|
| `@adonisjs-lasagna/sol` | Experimental | The multitenancy kernel. At `0.0.0` it publishes one entry point, `./providers/sol_provider`, which refuses to register in an application that can also reach `@adonisjs-lasagna/saas-tenancy`. |

## What `stable` requires

A package is promoted to `stable` only when all three hold at once:

1. **Real integration green in CI** against PostgreSQL and Redis.
2. **Covered by an independent security review** focused on isolation.
3. **Production mileage**: weeks of real traffic with no open isolation incident.

None of the three is met today, by anything, and the label above says so.

## The semver promise

- **Stable** surfaces follow semver strictly: a breaking change to a documented, stable API only
  ever ships in a new major. Nothing is stable yet.
- **Release candidate** surfaces have a frozen API and are intended to follow semver once the
  package reaches `1.0.0`.
- **Experimental** surfaces are excluded from the promise. They may change in any minor. Breaking
  changes are still called out in the changelog, but they are not gated behind a major.

Deprecations follow `03-abi.md`'s ABI-05: a removed surface first carries a `@deprecated` tag with
the date before which it will not be removed, api-extractor writes that tag into the committed
golden, and the removal is therefore a reviewable diff rather than an absence.
