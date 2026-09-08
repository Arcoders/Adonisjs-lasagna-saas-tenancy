# 01 Diagnosis: four conditions, not 124 mistakes

The question that decides the shape of this work is not "what is broken in core". An inventory pass
already answered that: 124 anchored defects, 11 critical, plus 68 demands the two satellite designs
place on it. The question is **what kind of thing went wrong**, because 124 independent mistakes call
for 124 fixes and a habit calls for something else.

## 1. The census, and the number that decides everything

From `design/core-readiness/FINDINGS.md`, counted mechanically off its root-family column:

| Root family | Rows |
|---|---|
| **R6**, an absence conflated with a value | **42** |
| **R4**, a control resolved, validated, documented and read by nobody | **33 primary, 37 with second labels** |
| A type reachable through a public signature and nameable from nowhere | 14 |
| A gate scoped narrower than its subject | 6 |
| A detector's own alarm text committed as expected output | 2 |
| Everything else, mostly one row each | 27 |

**Seventy-five of 124, sixty per cent, are R4 or R6.** The AI corpus found the same two families
confirmed in thirteen of thirteen subsystems. Two independent codebases at the same density is not a
coincidence of authorship, it is a property of how the work was done.

And the inventory found the sharpest form of it. R6 is not forty-two separate oversights:

> `settle` returning `void`, `getUsage` returning `0`, `getLimit` returning `Infinity`, `readiness`
> returning `ok` and `health:check` exiting `0` are the same sentence in five places.

The sentence is: **the return type has no room in it for "I could not measure".** So the absence gets
spelled with a value that already means something else, and every caller downstream reads the wrong
thing without a single branch being wrong.

## 2. Why this is a build and not a repair campaign

Because fixing 75 instances of two shapes does not remove what produced them, and the evidence that
it would recur is that it already did: the AI package is a younger codebase written by the same
process, and it carries the same two families at the same density in every subsystem.

So the diagnosis has to go one level below the families, to the conditions that let a competent
author produce them repeatedly without any step feeling wrong. There are four, and each one is
**observed**, with the script that observed it named.

## 3. Condition one: the control and its reader live in different layers, with nothing connecting them

R4 is not "somebody forgot to call the validator". In every instance the control is present, correct,
documented, and sitting one architectural layer away from the code that needed it, with no type
saying they belong together.

**Observed, `_evidence/MEASUREMENTS.md` items 5 and 6.**

- `pluginScope.run(...)` is the only entry into the untrusted-plugin execution scope. It has **zero
  call sites in any `src/`** and 21 in specs. Three production controls read that scope: the
  read-only connection firewall in the tenant adapter, the sensitive-capability gate in the
  capability registry, and the core-access funnel. All three evaluate a predicate that is false at
  every production call. The module's docblock claims the opposite, and `plugin_permissions.ts` cites
  that read-only routing as the reason declared permissions need no enforcement, so **the
  compensating control offered for not enforcing something is the one that never runs.**
- `tenancy.run` at `tenancy.ts:62` is the entry point for every job, command and scheduler tick. It
  calls `ensureConnected(tenant)`, which opens a pool on the tenant's schema. There is **no read of
  tenant status anywhere on that path**, so background work reads and writes the schema of a
  suspended, failed or soft-deleted tenant. Core has an exhaustive lifecycle classifier. It lives in
  `middleware/tenant_lifecycle_disposition.ts`, which is the HTTP tree, so the background path could
  not reach it without an import crossing layers.

The second one is the tell. The classifier is not missing and the author of `tenancy.run` was not
careless. The classifier was **unreachable from where it was needed**, and the language offered no
complaint, because a function that does not call a checker compiles exactly like one that does.

**What sol does instead.** The control is not a function to remember, it is the only way to obtain
the value. `07-lifecycle.md` makes the connection handle unobtainable except through a function that
takes a lifecycle disposition, so opening a pool without classifying the tenant has no spelling.
`10-platform.md` does the same for the plugin scope: untrusted execution receives a capability object
minted only inside the scope, so a plugin path that skipped the scope holds nothing to call.

## 4. Condition two: return types with no room for the unknown

Five functions spell "I could not measure" as a value that already means something else. Nothing in
the toolchain objects, because each is individually well-typed.

**Observed, item 7:** `quota_service.ts:625`, `async settle(...): Promise<void>`. Read from the
inventory for the other four.

The shape is worse than it looks, because the substitute value is always the **reassuring** one.
`getLimit` returning `Infinity` for an unknown quota name means an unrecognised limit is unlimited.
`readiness` returning `ok` with no checks registered means an unconfigured probe is a healthy probe.
`health:check` exiting `0` means an unmeasured system is a passing system. In every case the absence
is rendered as the answer an operator most wants and least should trust.

**Observed, item 8**, and this is the part that makes it structural rather than accidental: the
readiness case is **pinned by a spec**. `behavior_health_service.spec.ts` holds a group named
"HealthService: readiness with no checks" whose body asserts the status is `ok`. Meanwhile the
doctor closed the identical shape, and its own spec names it "the false-green shape". One package,
one guarantee, two opposite answers, and closing the defect requires deleting the spec that certifies
it.

**What sol does instead.** A seam that can fail to answer returns a verdict with a member for not
knowing, and returns an **object**, not a string union, because section 5 of `00-foundation.md`
measured that `strict-boolean-expressions` is not enabled anywhere in this repo and a string union
therefore lets `if (verdict)` keep compiling as always-true. Every such surface is listed in its topic
document, with the fail posture named per domain, because "unknown" is fail-closed on the money rail
and fail-open on tracing, and there is no global default.

## 5. Condition three: the instrument covers a fifth of its subject

**Observed, items 2 and 3.** Core declares twenty entry points in its `exports` map and ships four
api-extractor configs. `check-api-report.mjs` is opt-in per entry: a subpath with no config is
**skipped, not failed**, and nothing cross-checks the exports map against the config set.

`/services` publishes 207 symbols. It is where 164 of the eleven consumer packages' import sites
resolve. It is pinned by nothing.

Two consequences that are not the same thing:

- **A leak lands silently.** Third-party types reach the public signature and no diff appears.
- **The alarm was disarmed in place.** The one golden that does see forgotten-export warnings has 49
  of them **committed into it as expected content**, so the diff matches and the alarm cannot fire.

And it is getting worse rather than staying still. The plan written three weeks earlier recorded four
configs for seventeen subpaths. Today it is four for twenty. Three entry points were added and none
acquired a config, which is the behaviour of an opt-in gate under normal development.

**What sol does instead.** `03-abi.md` makes the instrument the first thing that exists, before any
surface it will measure, and derives its subject from the `exports` map rather than from a directory
listing, so an entry point without a golden fails the gate rather than being skipped.

## 6. Condition four: guard scopes are hand-written lists, so they drift from their subject

This is the condition that explains why the other three survived review. Every guard here is real,
runs in CI, and covers less than the thing it is named after. Nothing reports the difference.

**Observed, item 4:** `check-backoffice-isolation.mjs:35` builds one regular expression,
`\b(<models>)\.query\(`. Its model list is derived from source, which is the good half. Its **method
list is one literal**. Counting every Lucid static that reaches a row: 117 production access sites on
backoffice models, **45 invisible to the guard**, and 28 of those carry no `tenant_id` filter and no
exemption marker. Eleven of the 28 are billing lookups keyed on a provider-global identifier, which
is the case where a cross-tenant read is reachable rather than merely unproven.

**Observed, `_evidence/lint-scope-drift.mjs`:** the two strictest lint rules in the repo,
`no-explicit-any` and `no-non-null-assertion`, are enabled for a hand-written list of 24 files whose
own comment describes it as "the `/plugin` public surface". `src/sdk/` holds 19 files and **nine are
outside the list**, including `manifest.ts`, which parses third-party manifest input and holds all
seven of the `any` casts in that uncovered set. The casts are locally guarded, so this is not a live
bug. It is a control that is documented as covering a surface and covers 15 of its 24 files, with the
hole on the parser of untrusted input.

Two more of the same shape, read rather than observed: `ISTHMUS_REGISTRY`'s `guardFile` field is
documented as relative to `packages/core/`, so the registry cannot express a guard living anywhere
else; and `check-doc-coverage` measures its own denominator against an English substring.

The common form: **the guard's subject is enumerated by hand, and the enumeration is where the
divergence hides.** Nobody reviews a list for what is not on it.

**What sol does instead.** Every guard derives its subject from the source of truth and fails on
divergence. The repo already knows how, in four places, and they are the pattern rather than the
exception: `check-peer-ranges.mjs` derives optional-versus-required from the barrel;
`buildMigrationAliasMap` fails the whole fleet map on any duplicate rather than skipping a bad row;
`check-japa-thunk-contract` pins a contract that would otherwise change quietly; `check-bench-paths`
resolves every URL. Sol's rule, in `09-isthmus.md`, is that a guard which names its subject by list
must ship the derivation that proves the list is complete, or it is not a guard.

## 7. The fifth thing, which is not a condition but a habit

**Prose used as a control.** Three findings are a docblock asserting a property nothing holds, two
are magic strings used as a control channel, and the sharpest instance is condition one's:
`plugin_execution_scope.ts` documents a scope production never enters, and a second file cites that
documentation as its reason not to enforce something.

This is why discipline rule 10 in `00-foundation.md` exists. A load-bearing claim becomes a type,
acquires a named spec, or is deleted. There is no fourth option where it stays in a comment.

## 8. What the four conditions predict

If the diagnosis is right, then the defects should cluster on the **controls** rather than on the
features, and on the **failure paths** rather than on the success paths. The inventory reports exactly
that from its own data, having reached it independently: R4 concentrated in the plugin scope, the
lifecycle classifier, the isolation marker, the connection ceiling and the permission list, and R6
concentrated on the money rail and on the health, breaker, doctor and resilience paths, "where 'I
could not measure' is returned as 'I measured, and it is fine'".

That is the check on this diagnosis. It was constructed from four measured conditions and it predicts
a distribution the inventory had already observed for other reasons.

## 9. The honesty bound

- The four conditions are **mine**, assembled from the inventory's rows plus five measurements. The
  inventory named families; it did not name conditions. If the conditions are wrong, the families are
  still right and this document is the part to discard.
- **Six of the seven data points here are observed.** The five R6 instances are read from the
  inventory, and only `settle` was re-observed.
- **The count of 124 was not re-derived.** It is the inventory's number, taken as given, and its own
  ledger indexes four disagreements between the lenses that produced it.
- Sixty per cent is a ratio over an inventory that made its own selection decisions about what counts
  as one finding. The 26 per cent inflation the AI red team measured between "statements" and
  "locations" is a live risk here too, and nothing in this pass re-collapsed core's 124 onto
  locations.
