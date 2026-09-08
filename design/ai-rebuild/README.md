# The AI satellite rebuild

Twenty numbered documents, two generated tables, two generators and the vendored evidence they read.
This file is the front door. Five minutes here should tell you what you are holding, in what order to
read it, what is generated and how to check it, and exactly what the bundle does not promise.

## 1. What this is

A rebuild plan for `packages/ai`, the AI satellite of this AdonisJS PostgreSQL multitenancy package,
sized on measured evidence rather than on an opinion about the code. A red team read the 119 changed
source files at commit `e861abd` with three blind lenses per subsystem. A full three-lens adversarial
panel judged all 280 findings with none left unverified, 249 statements survived, and collapsed onto
the files they touch those statements are **183 locations carrying a confirmed defect** out of 203
touched: 5 critical, 58 high, 88 medium, 32 low. A cross-correlation pass then found that 82 of them
share a root with at least one other, collapsing into 16 clusters, the largest being fifteen defects
from a single decision about a type. That ratio, 82 defects from 16 decisions, is the signature of
design-level causes and it is the only argument this bundle makes for a rebuild rather than a patch
campaign.

The direction is `00-foundation.md`'s and it is not negotiable: no patches, no theater, everything
solved from the root, nothing hardwired. Every item lands as a type that makes the bad state
unrepresentable, a proper seam, a config field validated at boot, a named constant, or a source-scan
guard in `npm run check`. Two rules earn their place because this corpus is made of their violations:
additive before breaking, and a promise without a mechanism is an intention. It is not a rewrite from
zero, and half the bundle's credibility is that it says so with anchors: section 3 of the foundation is
a verified ledger of controls that already ship and must not be re-implemented.

## 2. Where to start reading

Start with `00-foundation.md`, in full, even if you intend to touch one file. Three of its parts change
how you read everything else: the baseline ledger, so you do not propose rebuilding what ships; the
twelve discipline rules; and the catalogue of constructs that actually force something here, which
exists because the naive type-level mechanisms are defeated by this package's own durability patterns.
Then `01-diagnosis.md`, which answers the question that decides the shape of the work, namely what kind
of thing went wrong. Its six root-cause families are the vocabulary every rail uses; without them a
rail reads as a list of fixes instead of a few decisions seen from many angles.

Then the one rail you are about to touch, and only that one. Each is executable alone: what already
ships with anchors, the gap as a concrete failure with its location, the invariants with their
mechanisms and their residues, the fix order, the acceptance condition, the honesty bound and the open
decisions. `04-carrier.md` is the compact worked example and `05-egress.md` the fullest; between them
they bracket how much depth a claim is owed. Then `19-execution.md`, before writing code, for the wave
your rail sits in and the five orderings that may never be reversed.

`02-module-map.md` and `03-public-surface.md` settle two structural questions and are worth one early
read whatever rail you own. `18-verification.md` is required for whoever owns the mutant corpus.
`COVERAGE.md` and `FIXORDER.md` are lookups, not reading.

## 3. The documents

| Document | What it carries | Written |
|---|---|---|
| `00-foundation.md` | The constitution: the direction, the ledger verified at `e861abd`, the discipline rules, the forcing-construct catalogue, the honesty bound, the section template. | By hand |
| `01-diagnosis.md` | The census and the six root-cause families: 82 defects from 16 decisions is a design-level cause, not 183 independent mistakes. | By hand |
| `02-module-map.md` | Settles that the restructure lands before the rebuild, as four pure-rename commits into 18 rail-shaped modules. | By hand |
| `03-public-surface.md` | Settles that the rebuild is additive across all seven subpath exports, with exactly one deliberate break. | By hand |
| `04-carrier.md` | 19 locations. The largest cluster: what a stream fragment may say about its own size, so every bound reads one measured payload. | By hand |
| `05-egress.md` | 29 locations. The wire and the providers, including the byte ceiling whose missing half sits in core's `safeFetch`. | By hand |
| `06-extraction.md` | 18 locations, one critical. The tool call is the answer here, so the gate must return it rather than have it captured beside it. | By hand |
| `07-tools-hitl.md` | 14 locations. The at-most-once fence holds; the record around it does not. | By hand |
| `08-cost-quota.md` | 13 locations, two of the five criticals. One mint, one choke, and a clamp counter that must land in wave 0. | By hand |
| `09-audit-chain.md` | 10 locations. The write half shipped and is guarded; the consumption half was built and wired to nothing. | By hand |
| `10-compliance-erasure.md` | 16 locations. What a report may assert, what a delete may be gated on, and the one ordering that cannot be undone. | By hand |
| `11-host-seams.md` | The enumeration the foundation demands: thirteen seams under two mechanisms, plus the remainder. Its invariants come from four rails. | By hand |
| `12-conformance-and-guards.md` | 11 locations. Every behavioural checker imports the production admission gate, which is its own kind of break. | By hand |
| `13-config-boot.md` | 14 locations. What config admits, what boot derives, the fields nobody reads, and the bundle's one withdrawn rebuttal. | By hand |
| `14-companion.md` | 12 locations, two of the five criticals in one file, 206 lines apart at `ai_companion_controller.ts:130` and `:336`. The anonymous surface, and the guard flood that arming its bound would create. | By hand |
| `15-async-idempotency.md` | 9 locations, fourteen ordering constraints. One store, one keyspace, and a verdict the seam can produce. | By hand |
| `16-images.md` | 6 locations. The smallest rail, read once and late, rewritten around a second consumer the analysis had not seen. | By hand |
| `17-chat-retrieval.md` | 12 locations. The remainder wave and why it could not go first: three dependencies decide what it may write. | By hand |
| `18-verification.md` | The mutant corpus: where it lives, how a mutant is planted with no new dependency, how an unplantable one is detected, and the six criteria rewritten so each can fail. | By hand |
| `19-execution.md` | Thirteen waves, the five irreversible orderings, the cross-rail reconciliation, the cadence, and the specs that must be rewritten visibly. | By hand |
| `COVERAGE.md` | Every one of the 183 locations, the invariant claiming it, the document carrying it, and the residue. | **Generated** |
| `FIXORDER.md` | All 112 ordering constraints, per rail, with the cross-rail ones marked. | **Generated** |
| `CROSSWALK.md` | All 100 invariants, each analysis invariant paired with the document section that carries it. | **Generated** |
| `README.md` | This file. | By hand |

Four supporting files sit beside them. `HANDOFF-2.md` is the state of the bundle at the end of the
analysis pipeline, and is what to read if you are picking the work up cold rather than executing a
rail. `HANDOFF.md` is the round-1 briefing, banner-marked as superseded for that purpose; its numbers
and inputs still hold. `round1-locations.json` and `clusters.json` are the vendored red-team outputs.
`analysis/` holds 26 files, two per rail: the repaired design (`D<n>-<name>-final.md`) and the
adversarial review that forced it (`D<n>-<name>-refutation.md`). Read a refutation when a final's
reasoning is not self-evident, because the final is written as an answer to it.

## 4. The numbers

| | |
|---|---|
| Confirmed locations | **183** (5 critical, 58 high, 88 medium, 32 low) |
| Coverage | **183 of 183**, none claimed twice, no invented anchors |
| Invariants after repair | **100** across 13 rails |
| Reviewer findings accepted / rebutted | **246 / 32** |
| Ordering constraints | **112**, 19 of them crossing rails |
| Known-uncaught rows | **88**, each with what would close it |

Of 94 first-pass invariants, **10 survived the adversarial review clean** against 103 fatal findings.
The diagnosis half held nearly everywhere; the mechanism half mostly did not, which is why every rail
is a third draft and why the refutations are vendored beside the finals.

**The unit is the 183 locations, never the raw finding count.** The panel judges statements, not sites.
Two blind lenses routinely file one defect twice, once anchored on a documented contract and once on a
speculative consequence, and the panel keeps the first and kills the second. Sizing on statements
inflates the real work by about 26 per cent, which is how 183 locations get quoted as 230 findings.
Nothing is planned from a finding's title either: between 76 and 91 per cent of the panel's votes
arrived carrying a written correction that narrowed the scope, moved the severity or corrected the line.

## 5. What is generated, and how to check it

**`COVERAGE.md`, `FIXORDER.md` and `CROSSWALK.md` are generated and are never edited by hand.** A
hand-written table making the bundle's central claim would drift the first time an invariant moved,
which is the failure mode this bundle exists to close, so all three come from scripts that assert what
they read and refuse to emit when the assertion fails. The rail map they share lives once, in
`rails.mjs`, because two copies would let the coverage table and the crosswalk pair a rail differently
and each stay green against its own copy.

```
node design/ai-rebuild/build-coverage.mjs --check
node design/ai-rebuild/build-fixorder.mjs --check
node design/ai-rebuild/build-crosswalk.mjs --check
```

`build-coverage.mjs` refuses unless every location in `round1-locations.json` is claimed by exactly one
invariant and no row names an anchor the ledger does not contain. An unclaimed location is a failed
build rather than a shorter table, and a location claimed twice fails too, because counting one site
under two invariants inflates closure the way counting statements inflated 183 into 230. It refuses
when the analyses directory is absent, on the stated ground that a coverage report over nothing read is
worse than no report, and it reads one file per rail, preferring the repaired final over the superseded
first pass so a rail cannot claim its own locations twice. `build-fixorder.mjs` refuses below a floor
of 100 constraints, refuses when it does not read exactly thirteen rails, and refuses when any single
rail contributes none, because a rail with no constraints is more likely a parse failure than a simple
rail. A set that shrinks silently reads exactly like a plan that got easier.

`build-crosswalk.mjs` closes the gap the first two leave, and it exists because that gap was not
hypothetical. The coverage gate maps a confirmed location to the **name** of its rail's document and
never opens it, so a document can lose an invariant entirely while the locations it was closing stay
claimed by a name. That happened twice, in the two documents the other twelve were written to imitate:
`04-carrier.md` had dropped D2-I3 and four locations with it, and `08-cost-quota.md` shipped D5-I7 as a
heading with no body. Both were found by a reviewer reading, which is not a mechanism. The crosswalk
asserts that every invariant a repaired analysis declares is carried by a section of its document, that
no invariant heading is empty, and that no bundle file carries a raw control byte. The last one is
first in the script, because it is the check that keeps the others honest: one NUL byte made a 92 KB
analysis "binary" to grep, which then reported nothing while `grep -c` still returned a plausible
count, so a whole verification pass read green over a file it had never examined.

**Its four failure arms were watched going red, and that makes it the one claim in this bundle that is
observed rather than read.** A planted control byte, a dropped invariant heading, an emptied body and a
published crosswalk row naming a heading that does not exist each fail the gate with the offending file
and line; an untouched copy passes; and a null mutant that reflows prose and adds a sentence leaves it
silent. Everything else in these twenty documents is still a hypothesis with a file and line number
attached, per section 7.

All three read the vendored analyses in `analysis/` first and fall back to the out-of-repo original
only when the vendored copy is missing, so the bundle regenerates on a fresh clone. All three treat an
explicit directory argument as verification only, so pointing a generator at a copy can never overwrite
the committed table with content nobody reviewed. The two that lift text from the analyses normalise
house voice on output, so a regeneration cannot reintroduce an em-dash or an arrow into a generated
table.

## 6. The four traps

Four constructs look like forcing functions and force nothing in this repo. Each was verified against
the tree, and each was caught being relied on by a first-pass invariant. A reader who does not know
them will propose a mechanism that forces nothing. They are argued in `00-foundation.md` sections 4.11
and 4.12 and must not be re-litigated.

1. **Widening a boolean into a string union forces nothing**, because no `strict-boolean-expressions`
   rule is enabled, so the truthiness test keeps compiling and silently becomes always-true.
2. **A `Record` keyed on a published union is not total**, because this package opens its unions on
   purpose; key totality on the closed `as const` twin instead.
3. **A plain structural interface is forgeable in one object literal**; unforgeability needs a
   non-exported `unique symbol` brand.
4. **A `switch` carrying a `default:` arm absorbs a new member** instead of failing on it.

## 7. The honesty bound

This section does not soften.

**Eighty-eight rows across the thirteen rails are recorded as known-uncaught**: patterns where no
mechanism available today closes the hole, each carrying what would close it and a ticket. That number
is a deliverable rather than an embarrassment, and its trajectory toward zero is the measurable form of
the bundle's central success criterion. It is not a rounding error against 183.

**Twenty-nine of the hundred invariants carry a mechanism their own text labels an honest weak
mechanism**, in those words. An honest weak mechanism makes the bug less likely rather than unwritable,
and it is usable; a dishonest strong one is how this corpus got here. The count is the invariant
sections carrying that exact phrase, whitespace-normalised so a line wrap cannot hide one, across the
thirteen rails that ship invariants; `11-host-seams.md` re-hosts three of them under its own S ids and
claims no invariant of its own, so they are not counted a second time.

The second claim in this paragraph is a different claim and it stands unqualified: where a mechanism
only reduces likelihood the document says so, and every invariant claiming a mechanism also states what
it does not close, so a residue named is a residue the next author cannot walk into. Naming a residue
is the floor. Labelling your own mechanism weak is the stronger admission, and far fewer invariants
make it, which is why the two are stated apart here.

**No red and no green in this bundle was observed.** Every claim that a guard goes red, that a spec
stays green with the defect planted, or that a mutant is caught was read from spec source during the
design pass. Not one was verified by planting the mutant and watching the run. Converting those
readings into observations is work item one of `18-verification.md`, and until that is done the
mechanism half of this bundle is a set of hypotheses with file and line numbers attached. Every rail
repeats this about itself, deliberately.

Three further limits bind everything. Line numbers are from `e861abd` and will drift as waves land,
because the design pass ran neither the suite nor the build. The bundle does not make the satellite
unhackable or prompt-injection-proof and claims compliance with no named regulation: compliance is a
property of the operator, and the erasure and retention work stands pending legal advice. And recorded
spend is expected to **rise** after the cost waves while real spend stays flat, because the confirmed
defects say spend is under-recorded today; that is stated in advance so the first honest measurement is
not read as a regression and quietly fixed back.

## 8. How the work is executed

Thirteen waves, in the order `19-execution.md` sets. Wave 0 changes no production behaviour and
everything after it depends on it: freeze the suite census as a golden harvested from the runners,
build the mutant corpus against the current tree before any rebuild code moves, take the untyped-500
and refusal-code censuses, and pre-register the expected recorded-cost rise. Wave 1 is the pure-rename
move, and waves 2 through 12 are the rails.

**`19-execution.md` section 2 is the authority on which wave a rail sits in, and the rail is not.** Most
rails open by naming their wave, and four never name one anywhere: `04-carrier.md` and `06-extraction.md`
are wave 3, `08-cost-quota.md` is wave 7, and `11-host-seams.md` is wave 10, each placed by the execution
document rather than by itself. Two more are split on purpose and say so. `07-tools-hitl.md` records that
wave 4 pins exactly one of its ten constraints, the ledger arm before the image and reference
vocabularies, and leaves the other nine to its own fix order. `10-compliance-erasure.md` names wave 5 for
G5 and G6, the pair the fifth irreversible ordering is about, and places G1 through G4 and G7 in no wave
at all. Neither split is a gap in the document. A rail that named one wave for a set of invariants that
does not all land together would be the worse document, and the honest form is the one both use.

**Every wave is an independent pull request, red first**: a failing spec that states the gap, then the
fix. Per item, the package's unit suite plus `npm run gate -- ai` plus `npm run check`, and the
api-extractor golden when public surface moved. Per wave, `npm run build:all && npm run typecheck`,
`npm run lint`, `node scripts/check-docs-code.mjs`, and the deep mutant job. Commit as `arcoders` with
no Co-Authored-By trailer, and nothing is pushed without the user's word. From wave 0 onward a guard
without a mutant naming it is not finished, and a spec rewrite is announced in its own pull request
description rather than folded into a diff, because at least five shipped specs currently pin a defect
as the contract and will go red for the right reason.

Five orderings are not preferences. Getting one backwards ships a worse system than the one being
repaired.

1. **The quota reservation predicate**: represent the inert handle before validating the three missing
   fields, or the critical gets worse. `08-cost-quota.md`.
2. **The audit chain anchor**: make the mark monotonic before anchoring `verify()` to it, or the fix
   hands an attacker a cheaper two-step erasure than the one it closes. `09-audit-chain.md`.
3. **The anonymous companion route**: change the bucket key and land the anonymous dispatch policy with
   the rate limit, never after, or you ship a guard one header rotation defeats while arming a flood
   that silences twenty-nine other AI guards. `14-companion.md`.
4. **The stream byte ceiling**: bound the wire before bounding the answer, or the downstream bound
   masks four confirmed wire defects behind a green spec. `05-egress.md` before `04-carrier.md`.
5. **The GDPR erasure rail**: decouple the backoffice deletes from the Redis epoch before repairing the
   idempotency store, because repairing the store is what arms the auto-purge gate fail-closed for the
   first time. **This is the only ordering mistake in the bundle that cannot be undone after the fact**,
   its failure mode being permanent, unrecoverable retention of tool output in a shared schema.
   `10-compliance-erasure.md` before `15-async-idempotency.md`.

## 9. What the adversarial review changed in this file

Four bundle-wide lenses read all twenty one documents against each other and against the tree. Three
corrections landed here, and they are recorded rather than smoothed because a front door that quietly
acquires the right numbers teaches the next reader that the numbers were always right.

**The two companion criticals are 206 lines apart, not six.** The table in section 3 carried "two
criticals six lines apart" for `14-companion.md`. `COVERAGE.md` puts them at
`ai_companion_controller.ts:130` and `:336`, and the production file at `e861abd` agrees: `:130` is the
`handoffPerMinute` clamp in the resolver, `:336` is the
`(this.deps.rateLimiter ?? DISABLED_AI_RATE_LIMITER).check(...)` call in the handoff path. The row now
carries the anchors instead of a distance, because an anchor can be checked and a distance invites the
reader to trust it. `14-companion.md` states the same "six lines apart" in its own opening, one sentence
before it prints `:130` and `:336`, and that document is not this one's to edit.

**Section 8 made a claim any of five files falsified.** It said every rail names the wave it sits in.
Four name no wave at all, `07-tools-hitl.md` says outright that only one of its ten constraints is waved
in `19-execution.md`, and `10-compliance-erasure.md` waves two of its seven invariants. The sentence was
not repaired by pushing wave numbers into the five rails, because their silence is the accurate report:
`19-execution.md` assigns waves 3, 4 and 12 by content rather than by document on purpose, and a rail
that claimed a single wave for invariants landing in different ones would be lying more comfortably.
Section 8 now says where the authority lives and names the placements, so the front door carries the
answer and the rails keep their honesty.

**The count of labelled weak mechanisms was overstated by more than a factor of three.** Section 7 read
"roughly seventy of the invariants' mechanisms are labelled honest weak mechanisms, in those words".
Counted on whitespace-normalised section text, so a line-wrapped occurrence is caught, the phrase
appears in 29 of the 100 invariant sections the thirteen rails ship, plus three re-hosted sections in
`11-host-seams.md` which claims no invariant of its own. Seventy is reachable only by counting invariants
that name a residue in any words, which is the separate and correct claim the same paragraph makes in its
next clause. The direction of that error is the one that matters for trust rather than for safety: it
made the bundle's self-labelling look three times as thorough as it is, and a reader who took it at face
value would assume a weak-mechanism audit had already been done that has not. The two claims are now
stated apart, and only the measured one carries a number.
