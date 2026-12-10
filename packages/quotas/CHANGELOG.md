# Changelog

All notable changes to `@adonisjs-lasagna/quotas` are documented here. Below `1.0.0` a minor may
break, and `1.0.0` is earned on production mileage rather than declared. Pin exact versions.

## 0.1.0

The first release. Per-tenant quotas and rate limiting for the `sol` kernel, and the package is
complete: all nine of the rows the kernel's carry routed here have landed.

### What it is

`QuotaService` is the metering rail the kernel's `metering` capability resolves to, so a satellite
that meters asks the kernel rather than importing this package. Its protocol is a HOLD and a
SETTLE: `reserve` holds a worst case against the tenant's daily budget and the operator ceiling,
both or neither, `settle` commits what was really used and clamps it to what was held, and
`release` returns the remainder. Each one is a single Lua round trip, so concurrent callers
serialise on the server and never over-grant under burst.

Two per-route middleware factories: `enforceQuota('apiCallsPerDay')` charges the named quota before
the handler runs, and `enforceRateLimit()` reads the resolved plan's `rateLimit` block and hands it
to the kernel's limiter.

### What it requires

Node **>= 24.2.0**, `@adonisjs-lasagna/sol`, `@adonisjs/redis` and the framework peers. The
keyspace is Redis and is not published: it is exactly the kind of internal that becomes a
compatibility promise the moment it is exported.

### Four postures that will surprise you if nobody says them

- **A quota name no plan and no operator ceiling defines REFUSES.** It does not resolve to
  unlimited. A misspelled quota name used to buy unbounded spend with nothing said anywhere, and
  refusing is a decision: the one typo a reviewer cannot see is the one that costs money.
- **A quota with no limit and no ceiling is inert**, touches no store and records nothing, so a host
  that wants accounting on an unlimited tier declares a limit or an operator ceiling.
- **`enforceQuota`'s `enforce: false` catches the quota refusal and nothing else.** The refusal is
  still recorded, through the `tenant_quota_exceeded` event, but usage past the ceiling is not
  counted, because a refused reservation commits nothing. A dependency outage under the fail-closed
  policy still refuses the request: which way an outage falls is `resilience.redis.quota`'s
  decision.
- **`release` answers two states with one value**, zero, and says so in its own docblock: a release
  that freed nothing and one that could not reach the store both answer zero. The hold's TTL
  reclaims an unreleased remainder on its own, so the cost is budget coming back late and never
  work admitted for free.
