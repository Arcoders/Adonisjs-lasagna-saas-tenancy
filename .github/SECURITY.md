# Security policy

## Supported versions

| Version | Supported |
|---|---|
| `0.1.x` | Yes, and it is the only line that exists. |

Every package in this repository ships `0.1.0` and carries **no semver promise**: `1.0.0` is earned
on production mileage rather than declared. A security fix lands as a patch on `0.1.x`, and until
`1.0.0` a fix may also arrive in a minor that changes something else. Pin exact versions.

## Reporting a vulnerability

**Use GitHub's private vulnerability reporting** on this repository, under its Security tab. That
route opens a private advisory that only the maintainers can read, it needs no email address from
either side, and it is the only channel this project asks you to use. Please do not open a public
issue for anything you believe is exploitable.

What helps, in rough order of how much it helps:

- the version of each `@adonisjs-lasagna/*` package installed, and the Node and PostgreSQL versions;
- the configuration that reaches the defect, which for this project usually means the relevant part
  of `config/multitenancy.ts`;
- whether the defect crosses a tenant boundary, because that is the class this project exists to
  prevent and it is triaged first;
- a reproduction, and a failing test if you have one. A script that proves the claim is worth more
  here than a description of it, which is the standard the project holds its own evidence to.

You will get an acknowledgement, and then either a fix or a reason why what you found is working as
designed. If it is the second, you will get the measurement behind that answer rather than an
assertion.

## What this project treats as a vulnerability

The kernel's subject is multitenancy, so the severe classes are specific:

- **A cross-tenant read or write.** Any path by which one tenant's request, job, command or
  migration reads or writes another tenant's rows, schema or keyspace. This includes a read that
  leaks only one bit, such as a uniqueness check or a foreign-key error that reveals the existence
  of another tenant's row.
- **An unattributed platform read.** The platform session exists so that every cross-tenant read is
  authorised, attributed and bounded in time. A route to reading across tenants without a session,
  or with an attribution the caller chose, is in this class.
- **A broken audit chain.** The WORM chain is append-only and verifiable; a way to rewrite, truncate
  or forge a chained row, or to make `verify` answer `intact` over a chain it could not see, is in
  this class.
- **Egress that escapes its pin.** The outbound fetch floor pins addresses and bounds bodies; an
  SSRF route past it, or a way to make the byte ceiling unenforced, is in this class.
- **A secret or a tenant identifier reaching a place it should not**, including a tenant id that
  escapes an identifier check and reaches a positional key slot, a schema name or raw SQL.

## What is already known and declared

This repository declares its own gaps rather than hiding them, and a declared gap is not a
vulnerability report:

- `npm run check` prints one red guard by declared debt. The guard register carries the reason for
  every state, and `design/sol-build/` carries the records.
- The kernel's suite has a **declared floor of five deliberate failures**, printed by name on every
  run. A sixth name is a finding; those five are not.
- The satellites `webhooks`, `feature-flags`, `impersonation` and `branding` do not exist yet, and
  `compliance` is carried at 8 of its 12 rows. Nothing in those gaps ships.
- The at-rest tenant-DEK encryption settings of `@adonisjs-lasagna/ai` refuse the boot, because the
  crypto satellite they need is not part of this release. That refusal is deliberate and
  fail-closed: it exists so a host that asked for a per-tenant key never silently gets the fleet
  key.

If one of those turns out to be worse than its declaration says, that is exactly worth reporting.
