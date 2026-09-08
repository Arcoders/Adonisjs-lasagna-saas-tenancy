# AI rebuild, handoff 2: the design pass is analysed, half written

> **SUPERSEDED AS THE ENTRY POINT. Start at `README.md`.**
>
> This file was written 2026-09-05, when eight of the twenty documents existed. All twenty exist
> now, written 2026-09-06 and reconciled the same night. What is out of date is section 1 and
> section 3, which describe twelve documents as remaining; both are corrected in place below.
> Everything else still holds and is still worth reading, in particular section 6 on the four
> traps, section 8 on the operating gotchas, and section 11 on the honesty bound.
>
> One thing this file could not have said and the reader needs: a third gate now exists,
> `build-crosswalk.mjs`, and it was written because the reconciliation found two documents that
> had lost an invariant while `COVERAGE.md` stayed green over the locations that invariant was
> closing. It is the only mechanism in the bundle whose failure arms have been watched going red.

**`HANDOFF.md` is the round-1 briefing and is also history: its numbers still hold, its "what the
design session is asked for" section is what this file superseded.**

Prepared 2026-09-05, at the end of the analysis pipeline. Corrected 2026-09-07.

---

## 1. The one-line state

Thirteen rails analysed, adversarially reviewed and repaired. **All twenty documents are written**,
plus the README, and the bundle has been through one bundle-wide reconciliation pass. What remains is
not writing. It is `18-verification.md`'s wave 0: converting the mechanism half of this bundle from
readings into observations.

## 2. What is done

`design/ai-rebuild/` holds:

| File | Status |
|---|---|
| `00-foundation.md` | The constitution. Baseline ledger verified at `e861abd`, 12 discipline rules, the forcing-construct catalogue. |
| `01-diagnosis.md` | Six root-cause families, with the census. |
| `02-module-map.md` | 18 rail-shaped modules, one manifest, move-first in four commits. |
| `03-public-surface.md` | Additive, one deliberate break. |
| `04-carrier.md` | The largest cluster: 15 defects, one contract. |
| `08-cost-quota.md` | Two of the five criticals. |
| `18-verification.md` | The mutant corpus and the six criteria rewritten. |
| `19-execution.md` | 13 waves, the forced order, the cross-rail reconciliation. |
| `COVERAGE.md` | **Generated.** 183/183. |
| `FIXORDER.md` | **Generated.** 112 ordering constraints, 19 cross-rail. |
| `build-coverage.mjs` | The coverage gate. Five failure arms, each watched going red. |
| `build-fixorder.mjs` | The fix-order gate, with a floor and a per-rail anti-inert check. |
| `round1-locations.json`, `clusters.json` | Vendored inputs. |

## 3. What is left

Not writing. The twelve rail documents named here were written on 2026-09-06 and the README with
them. The rail map now lives once, in `rails.mjs`, imported by the gates rather than retyped.

Three things the writing pass produced that this section should hand on rather than lose:

- **Do not take `04-carrier.md` and `08-cost-quota.md` as the model for depth.** They were the two
  worked examples, and both turned out to be the only documents in the bundle that had lost material:
  `04-carrier.md` had dropped D2-I3 entirely, four confirmed locations with it, and `08-cost-quota.md`
  shipped D5-I7 as a heading with an empty body. Both are repaired. The twelve written against them
  did not reproduce the failure, and they give every invariant the full field set, which is why they
  run 40 to 88 KB rather than 15 to 19. That length was measured for restatement and found to be
  density, not padding.
- **`04-carrier.md` publishes a crosswalk table instead of renumbering.** A dropped invariant closed
  its letters up, so C3 is D2-I5 and the restored one is C8. Four citations in three documents point
  at those letters. `build-crosswalk.mjs` consumes the published table rather than assuming positional
  identity, which is what keeps that rail from reading as six phantom mismatches.
- **The bundle now has three gates, not two.** `build-crosswalk.mjs` asserts that every invariant a
  repaired analysis declares is carried by a section of its document, that no invariant heading is
  empty, and that no bundle file carries a raw control byte. `README.md` section 5 has the reasoning.

What genuinely remains is wave 0 of `18-verification.md`, and section 11 of this file says why.

## 4. Where the material is

**Vendored into the repo at `design/ai-rebuild/analysis/`**, 26 files, two per rail:

- `D<n>-<name>-final.md` **The repaired design. This is the one to write from.**
- `D<n>-<name>-refutation.md` The adversarial review, default verdict refute. Read it when a final's
  reasoning is unclear, because the final is written as an answer to it.

Both generators read this directory first and fall back to the out-of-repo original, so the bundle
works on a fresh clone. Verified: both produce identical output from the vendored copy.

The first-pass analyses (`D<n>-<name>.md`, superseded by the finals) and the per-rail input packs
(`design-packs/D*.md`, every confirmed location with the panel's corrections) stay outside the repo
in `~/.claude/plans/redteam-r1-artifacts/`. Neither is needed to write the twelve documents; the
packs are worth having if a rail's location list needs re-reading from the ledger.

## 5. The numbers

| | |
|---|---|
| Confirmed locations | **183** (5 critical, 58 high, 88 medium, 32 low) |
| Coverage | **183/183**, none claimed twice, no invented anchors |
| Invariants after repair | **100** across 13 rails |
| Reviewer findings accepted / rebutted | **246 / 32** |
| Ordering constraints | **112**, 19 crossing rails |
| Known-uncaught rows | **88**, each with what would close it |

The adversarial pass mattered: of 94 first-pass invariants, **10 survived clean** against 103 fatal
findings. The diagnosis held everywhere; the mechanism half mostly did not.

## 6. Four traps verified against the tree, and the rule they produced

These are in `00-foundation.md` sections 4.11 and 4.12 and must not be re-litigated. Each was
verified during the design pass, not assumed:

1. **Widening a boolean to a string union forces nothing here.** `eslint.config.js` has `rules:`
   blocks and no `strict-boolean-expressions`, so `if (await seams.isPriced(...))` at
   `model_router.ts:489` keeps compiling and, all three members being truthy, becomes silently
   always-true.
2. **A `Record` keyed on a published union is not total.** `AiRouteCriterion` carries `(string & {})`
   deliberately. Key totality on the closed `as const` twin.
3. **A `switch` with a `default:` arm absorbs a new member** (`model_router.ts:772` has one).
4. **A plain structural interface is forgeable in one object literal.** Unforgeability needs a
   non-exported `unique symbol`.

And the near-miss worth remembering: a first-pass invariant proposed replacing a hand-rolled
`host.startsWith('127.')` with core's `isInternalAddressLiteral`, which is documented as "loopback
**or a private range**". Under `mode: 'local-only'` that would have reported every RFC1918 endpoint
as loopback to the compliance engine, and its own mutant would still have gone red. The correct
shipped control is `isLoopbackUrl` (`packages/core/src/utils/url.ts:387`). The fix for "a foreign
contract restated instead of imported" was to import the wrong foreign contract.

## 7. One correction owed, and it is written down but not yet in its document

The thirteen rails were repaired in parallel, which reproduced the corpus's own signature: each
reviewed as correct in isolation. Four constraints name a rail being repaired concurrently. Two
survived, two did not:

- **`13-config-boot` (D10) must withdraw a rebuttal.** Its final says three times that the companion
  rail "has no repaired design" and rebuts a reviewer finding on that basis. D8 *was* repaired in the
  same batch, and D8-I1 makes `AiCompanionControllerDeps.rateLimiter` a **required** field, removing
  the `?? DISABLED_AI_RATE_LIMITER` fallback the rebuttal rests on. The reviewer was right. Fix this
  when writing `13-config-boot.md`.
- **`10-compliance-erasure` (D7) must rename a trigger.** It orders its work before "the
  L2-authoritative `bumpEpoch` read-back", but D9 **deletes** that read-back rather than repairing it
  (the wired cache exposes no L1-bypassing read). The ordering still holds for its original reason;
  only the name is wrong.

Both are recorded in `19-execution.md` section 3.

## 8. Operating gotchas, all paid for

- **Session limits killed three fleets mid-run.** Agents frequently write their output file and then
  die on the structured return, so **always check the disk before concluding an agent produced
  nothing**. Six `-final.md` files existed when the notification reported three.
- **A structured-output schema can be rejected for being too large.** Thirteen agents were lost that
  way. The fix that worked: have the agent write markdown to disk and return a five-field summary.
- **`grep` with alternations over these large files times out at 120s** in this shell. Use the Grep
  tool or a small Node script.
- **Never point a generator at a scratch copy without `--check`.** `build-coverage.mjs` used to write
  the committed table from whatever directory it was given; it now treats an explicit directory as
  verification only.
- Both generators normalise house voice on output, so a regeneration cannot reintroduce em-dashes.

## 9. What not to do

- **Do not plan from a finding's title.** 76 to 91 per cent of panel votes carried a written
  correction.
- **Do not size on "230 findings".** The unit is the 183 locations.
- **Do not rebuild what ships.** `00-foundation.md` section 3 is the verified ledger, including three
  corrections to the *previous* bundle's ledger (27 guards versus 51, 18 vectors versus 28, and an
  audit-consumption gap that has largely closed).
- **Do not claim a mechanism forces anything without naming its catalogue construct.**
- **Do not reorder the five load-bearing sequences** in `19-execution.md` section 1. The GDPR one is
  the only mistake in the bundle that cannot be undone after the fact.

## 10. State of the tree

Branch `LASAGNA-140726/recover-crypto`, HEAD `e861abd`, **113 commits unpushed** (672 ahead of
`origin/master`, zero behind either). `design/ai-rebuild/` is untracked, as is the rest of `design/`.

Still outstanding outside this work: the push (needs `knip:deps`) and **reverting the temporary branch
trigger on line 6 of `ci.yml`** before merging to master.

## 11. The honest bound on all of it

**Every "this guard goes red" and "this spec stays green" claim in this bundle was read from spec
source. None was verified by planting the mutant and observing.** Every rail says so about itself.
Converting those readings into observations is work item one of `18-verification.md`, and until it is
done the mechanism half of this bundle is a set of hypotheses with file and line numbers attached.
