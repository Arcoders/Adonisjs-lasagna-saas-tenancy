// `keys.js` is deliberately NOT re-exported. It holds the keyspace builders and the three Lua
// scripts, and no consumer in this tree imports one: the AI satellite's three seams name
// `QuotaService` and `QuotaReservation` and nothing else. Publishing them would be surface with no
// measured demand, which the decision of 2026-09-22 withdraws, and the engine's keyspace is
// exactly the kind of internal that becomes a compatibility promise the moment it is published.
// The specs reach it by relative path, and the wave-10 drain will be inside this package.
export * from './types.js'
export * from './quota_service.js'
// The middleware module IS published, and the reason is the one thing a `PluginSpec.middleware`
// declaration cannot do for it. That seam takes a middleware and a plane scope out of
// `'tenant' | 'central' | 'universal'`, so it stacks one middleware over a whole plane's routes,
// while `enforceRateLimit()` is a per-route FACTORY whose options shorten ONE route's window.
// `DECISION-2026-12-06-satellite-layout.md`'s decision 2 is therefore right that no `./middleware`
// entry is owed and wrong about why: the host reaches this name through the package barrel rather
// than not reaching it at all. The correction is recorded in that record's section G, with the
// fourth MFT-07 row the owner-map commit now has to decide, since `.` owns `src` and not
// `src/middleware/`.
//
// The two `__set…ForTests` seams are published with it, which is a cost taken rather than missed:
// `export *` carries every name a module exports, rule 2 of `check-barrel-covers-modules.mjs`
// admits no other line in a barrel, and sol's own `/sdk` and `/testing` goldens already publish
// `__resetSatelliteAdvisoryOwnersForTests` and `__resetConfigForTests`. The frozen docblocks said
// those seams were not re-exported from the public barrel, which this tree makes false, so the row
// repairs the sentence where it is written instead of leaving a published name denying its own
// publication.
export * from './middleware/enforce_rate_limit_middleware.js'
// The second middleware module, published for the reason the first one argues above and with one
// correction to it: BOTH are per-route factories, so neither could have been declared through
// `PluginSpec.middleware`, and `enforceQuota('apiCallsPerDay')` carries the quota NAME as its first
// argument, which a plane-wide declaration has nowhere to put. It brings `__setQuotaServiceResolverForTests`
// with it on the same footing as the rate-limit row's two, and the frozen docblock that said the
// name is "not re-exported from the public barrel" is repaired where it was written rather than
// left to deny its own publication.
export * from './middleware/enforce_quota_middleware.js'
