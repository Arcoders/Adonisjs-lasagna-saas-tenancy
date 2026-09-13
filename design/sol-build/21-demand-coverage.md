# 21 Demand coverage: the instrument that can see what the crosswalk structurally cannot

This bundle answers a question the two satellite bundles asked first. `design/core-readiness/`
turned that into a ledger of 68 demands, each anchored, each naming its demander. Nothing in this
bundle maps those 68 rows to the 77 invariants it carried before this document was written.

This document adds that mapping, as a generated table with a gate behind it, and reports what the
mapping found on its first run: **18 of the 68 demands were closed, 17 partially covered, 4
deliberately declined, and 29 open with nothing in the bundle addressing them.**

The 29 were not the finding. The finding is that nothing would have said so.

Those first-run figures are kept rather than overwritten, because they are the baseline DMD-03's ratchet
was measured from, and a document that edits its own baseline to match its current state has stopped
being able to show a regression. The current figures are generated into `DEMAND-COVERAGE.md`. At the
time of writing they read **39 closed, 25 partial, 0 open and 4 declined**: the 29 were routed into
six documents, one of which, `22-manifest.md`, had to be written because its surface existed in the
bundle's index and in no document. Twenty-one of the 29 closed and eight are partial. Section 6 says
what that zero is and is not worth.

## 1. What already ships

The bundle has three generated instruments and they are good ones.

- **`CROSSWALK.md`**, from `build-crosswalk.mjs`, mapping every symbol a consumer imports from core
  to its sol entry point, with the site count each package pays. Its `MAP` is by hand and a symbol
  with no row lands in `?` and is reported, so an unplaced symbol is visible.
- **`INVARIANTS.md`**, from `build-invariants.mjs`, which checks the **body** of each invariant block
  against the section template rather than checking that a document exists. Its own docblock says why:
  a coverage table that maps a claim to a document *name* never notices that the document lost the
  claim, and that had already happened twice in the AI bundle.
- **`BUNDLE-IMPACT.md`**, naming the 70 documents in the three finished bundles that reference a
  moved symbol.

There is a fourth instrument outside this bundle worth naming, because this document copies its
shape and refuses its weakness: **Conto's `check-traceability.mjs`**, which asserts that every defect
id appears somewhere in the corpus.

## 2. The gap

### 2a. The crosswalk's input is blind to the demands that matter most

**Observed.** `build-crosswalk.mjs` reads `_evidence/abi-demand.json`, which is a scan of **what
consumers import from core today**. That input cannot contain a symbol nobody can import, and
"publish X, which is currently unreachable" is the single largest class of demand in the ledger.

**Observed, by status count over the 68 rows:** 13 carry `absent` and 11 carry `exists but is
unreachable`. **Twenty-four of the 68 demands are, by their own status field, invisible to the only
coverage instrument the bundle had.**

**Observed, by spot check.** Fifteen symbols named in demand rows, counted against `CROSSWALK.md`:

| In the crosswalk | Not in the crosswalk |
|---|---|
| `FailurePolicy`, `QuotaReservation` | `isLoopbackUrl`, `wormChecksum`, `stableStringify`, `probeRlsCatalog`, `RlsCatalogRow`, `SatelliteMigrationAlias`, `SatelliteCoverageFloors`, `assertRegistrable`, `compareContractVersion`, `periodToday`, `classifyExtensionOutcome`, `withTenantRls`, `isExactNumeral` |

Thirteen of fifteen. Every one of the thirteen is a symbol a satellite design asked core to publish,
and the reason each is missing from the crosswalk is the same reason it is a demand.

### 2b. What the mapping found once it existed

**Observed**, `DEMAND-COVERAGE.md`, generated, on the first run. The table below is that run, and
its Open column sums to 29, which is why no cell in it is edited as demands close: it is a
measurement with a date, not a status board. The 29 clustered on eight declared surfaces owned by six
documents between them, and the grouping is derived from a declared field rather than typed here. The
rows below merge surfaces that share a document, which is an editorial choice made here and not in
the generated table. Every one of these rows now reads zero in the generated table:

| Surface | Open | Owning document |
|---|---|---|
| Migration publication and the manifest | 8 | `10-platform.md` |
| RLS and the shared plane's engine backstop | 6 | `06-isolation.md` |
| The chain, its serialisation and its sink | 5 | `13-audit-worm.md` |
| Erasure and lifecycle reporting | 3 | `07-lifecycle.md` |
| Extension admission and the failure taxonomy | 4 | `12-contracts.md` |
| Loose primitives and the L2 seam | 3 | `15-egress.md`, `12-contracts.md` |

Two of those clusters deserve naming here because they are not oversights of degree.

**The manifest cluster is a surface this bundle has no section for.** `README.md` says
`10-platform.md` carries "the manifest and the configure kit". That document's body carries the
plugin containment chain and nothing else: the strings `migrationCapabilities`,
`formerPackageNames`, `resolveMigrationStubs` and `tenant_migrations` appear **in no other document
of this bundle**, verified by grep. Eight demands land on a surface the index promises and the
document does not deliver, which is precisely the failure `build-invariants.mjs` was written to catch
one level down, at the invariant, and which nothing catches one level up, at the surface.

**The RLS cluster is a control that exists and was not carried forward.** Core already ships
`probeRlsCatalog`, `assertRowScopeRlsPresent` and `assertRowScopeTablesDeclared`, already checks
`relrowsecurity`, `relforcerowsecurity` and a policy count, and already fails closed when
`rowScopeRls` is claimed with an empty table list. `06-isolation.md` replaces the shared plane's
boundary with a type, which is the right altitude, and leaves the engine-level backstop where it is
without saying so. Six demands ride on publishing and federating it.

### 2c. Mention is not closure, and the precedent is in this repo

Conto's audit of its own traceability gate, in `design/conto-rebuild-handoff/audit-45-findings.md`:

> check-traceability only asserts that a defect id appears in some document, not that it has a
> closure, so T11 is "traced" while being the one T-defect with no mechanism.

That is an inert guard of the purest kind: a gate whose subject is the *appearance of a name*. A
demand-coverage table built the same way would report 68 of 68 traced on the day it was written and
would never move again.

### 2d. An invariant ID has to be unique before any table can key on it

**Observed, and since repaired.** When this document was written the bundle assigned IDs per document
from one or two letters plus a digit, and six of them were ambiguous: `B1`, `B2` and `B3` opened
blocks in both `02-boundary.md` and `17-background.md`, `C1`, `C2` and `C3` in both `04-crosswalk.md`
and `11-config-boot.md`. A coverage table keyed on the bare ID accepts the wrong document's invariant
as closure and says nothing, so this gate keyed on `<document>#<ID>` instead.

That was a workaround at the one table that noticed. The prose had none. The bundle carried 706
references to an invariant ID, of which 78 named the document they meant and 35 pointed at one of the
six, and a reader following one of those 35 had to guess. `23-invariant-anchors.md` replaced the
scheme with `<FAMILY>-<NN>`, where the family is claimed once in `design/invariant-families.json` and
is unique across the whole repository rather than per document. The qualifier is therefore gone from
this gate's key, and `check-invariant-ids.mjs` is what keeps it gone.

## 3. The invariants

**DMD-01. A demand is closed only by an invariant that exists, named by ID.**

*Statement.* `demand-coverage.map.json` gives every ledger row a verdict from the closed set
`closed | partial | absent | declined`. A `closed` verdict must name at least one invariant, and every
named invariant must resolve to a `**<FAMILY>-<NN>.` block in a document of this bundle.

*Altitude.* Replaces the reviewer who reads a demand, remembers a document that sounds related, and
ticks it. It also replaces the failure mode of the traceability gate this repo already has, which is
the same act performed by a script.

*Mechanism.* `build-demand-coverage.mjs` parses invariant blocks with the same regex
`build-invariants.mjs` uses, builds the set of IDs, and fails on any reference that is not in it. The
key is the bare ID because `check-invariant-ids.mjs` makes it unique, which is the difference between
a key that is correct and a key that is qualified enough to survive being wrong.

*Why the pattern becomes inexpressible.* There is no spelling for "this demand is handled" that does
not name a mechanism the bundle contains. A closure pointing at a document that lost its invariant
fails, because the key is the block and not the file.

*Fail posture.* CI failure, never runtime.

*Mutant.* Point a closure at `ZZZ-99`: red. Delete the invariant block a real closure names:
red. Null mutant: point it at a block that exists, green. All three are in `--self-test`.

*Guard.* The script, with `--self-test`, and the corpus entry `19-verification.md`'s VRF-01 requires.

*Additive or breaking.* Additive, two new files and one generated table.

**DMD-02. A demand cannot leave the ledger, or the map, silently.**

*Statement.* Every id in `DEMANDS.md` has exactly one map entry, every map entry names an id the
ledger still has, and a ledger row the parser cannot read into seven columns is a violation rather
than a skipped row.

*Altitude.* Replaces the assumption that the ledger and the map drift together. They have different
authors and different reasons to change, and the two directions fail differently: a demand deleted
from the ledger silently reduces the denominator, and a map entry left behind silently claims
coverage of something nobody asked for any more.

*Mechanism.* A bidirectional set comparison, which is the shape `check-optional-tiers-in-ci.mjs`
already uses and which `19-verification.md` names as the model. The third half is the parser: the
first version of this script wrote `if (cells.length < 7) continue`, which would have dropped a
malformed row **and reported the remaining ones as complete**. The rule is now that an unreadable row
is reported by name.

*Why the pattern becomes inexpressible.* The denominator cannot move without the gate saying so, so
"we closed 90 per cent" cannot be achieved by deleting rows.

*Fail posture.* CI failure.

*Mutant.* Delete a row from `DEMANDS.md`: red. Delete an entry from the map: red. Corrupt a row's
column count: red, naming the row. All three in `--self-test`.

*Guard.* The script.

*Additive or breaking.* Additive.

**DMD-03. The open count is a ratchet with a measured baseline.**

*Statement.* `absentCeiling` is declared in the map, a new `absent` above it fails the run, and the
number may only fall.

*Altitude.* Replaces nothing, and that is the honest description. It does not make anyone close a
demand. It makes the act of adding an unaddressed demand a deliberate edit to a number somebody
reviews, which is what the coverage floors buy and all they buy.

*Mechanism.* A count compared against a declared integer. The baseline was **29, measured**: the
first run declared 27 because that is what the author expected, and the gate refused. The ceiling now
stands at **0**, lowered in the same change that routed the 29, which is the only way the ratchet
means anything: a ceiling that stays put while demands close has measured nothing. At zero the gate
has its sharpest form, because reopening any demand fails the run until somebody raises the number on
purpose. A ceiling that was
guessed and then met would have measured nothing, and the map records that it was refused.

*Why this is honestly weak.* A ratchet on a self-declared number is a weak mechanism. It is the right
strength here, because failing the run on any open demand would make the gate red from birth and it
would be excluded from `npm run check` within a week, which is the outcome `19-verification.md`
records for a verification gate that is not in the gating run.

*Fail posture.* CI failure on an increase, never runtime.

*Mutant.* Add an `absent` entry without raising the ceiling: red.

*Guard.* The script.

*Additive or breaking.* Additive.

**DMD-04. Every demand names the surface that must adopt it, and every surface names its document.**

*Statement.* Each map entry carries a `surface`, every surface resolves through `_surfaceOwner` to a
document of this bundle, and the grouping in any prose is generated from those two fields.

*Altitude.* Replaces a list of clusters written into a document and a second list written into a
table, which is the pair that drifts. It also turns "29 open demands" into eight addressed work
items with an owner each.

*Mechanism.* A required field plus a lookup, with the grouped section of `DEMAND-COVERAGE.md`
generated from it. An unowned surface fails, so a demand cannot be parked in a category nobody holds.

*Why the pattern becomes inexpressible.* A demand cannot be recorded without answering which document
is wrong for not containing it, which is the question that turns a coverage number into a work item.

*Fail posture.* CI failure.

*Mutant.* Remove a `surface`: red. Set one to a surface with no owner: red. Both in `--self-test`.

*Guard.* The script.

*Additive or breaking.* Additive.

## 4. Fix order

**DMD-01 and DMD-02 together, before any wave.** They are the instrument, and `03-abi.md`'s argument applies
unchanged: a gate built after the surface it measures has no baseline and cannot tell a regression
from an inheritance. The 29 open demands were this bundle's inheritance and they were counted before
wave 1 changed anything, which is what makes the current zero a fall rather than an assertion.

**DMD-04 with them**, because the grouping is what routes the 29 to the documents that must adopt them,
and that routing is wave 0's actual output. Without it the number is a fact nobody owns.

**DMD-03 last of the four**, and only once the other three are green. A ratchet declared before the count
is trustworthy pins a number derived from a broken parser, which is worse than no ratchet because it
looks like a baseline.

**The eight surface clusters are not this document's fix order.** Each belongs to its owning
document's wave, and two of them change other documents' orderings:

- The **manifest** cluster has no section in the bundle. It is the largest open cluster, it is what
  both satellite designs need in order to publish their own migrations, and it should become a
  section of `10-platform.md` or its own document before wave 1 rather than being discovered in wave
  10 when six satellites are being created.
- The **RLS** cluster lands in `06-isolation.md`, and its ordering constraint is real: ISO-01 declares a
  model's scope axis, and a declarative RLS list for the shared plane is the engine-level half of the
  same declaration. Landing them apart means declaring the axis twice.

## 5. Acceptance

- `node design/sol-build/build-demand-coverage.mjs --self-test` green, with thirteen cases including
  the null mutant and the splitter's own case. **Green, run.**
- The real run reports 68 demands and exits zero. **Green, run: 18 closed, 17 partial, 29 open,
  4 declined**, which is the first run. **Re-run after the routing: 39 closed, 25 partial, 0 open, 4
  declined, ceiling 0.**
- A closure pointing at an invariant that does not exist fails the run. **Verified by planting it.**
- A demand deleted from `DEMANDS.md` fails the run. **Verified by planting it.**
- Every surface with an open demand names an owning document that exists in the bundle.
- Promoted into `npm run check` when sol's package exists, alongside the other generated tables.

## 6. The honesty bound

- **The verdicts are a reading, not a measurement.** Whether `MTR-04` closes demand 4 is my judgement
  about what the invariant's statement covers, and 68 of those judgements are in the map. The gate
  verifies that a named invariant exists; it cannot verify that it answers the demand. That is the
  same weakness `03-abi.md`'s ABI-04 records for its `@consumers` tag and it is stated here for the same
  reason.
- **The 29 was therefore a floor on the open count, not a measurement of it.** A demand marked
  `closed` on a generous reading is an open demand this table hides. The three most generous
  readings, by my own estimate, were rows 11, 43 and 52.
- **And that weakness is larger now, not smaller.** The open count is zero, which means every row
  that could be wrong is now a `closed` or a `partial` row, and both read as covered. The 29 were
  routed in one pass by a fleet of agents whose drafts were refuted by three adversarial lenses each
  and revised twice; the panel moved three demands from `closed` to `partial` and would have moved
  more had it run a third round. Nothing here was compiled, because there is no code. **The zero
  means every demand names an invariant that exists in this bundle. It does not mean the invariant
  answers the demand**, and no gate in this repository can tell the difference. That is the same
  weakness `03-abi.md`'s ABI-04 records for its `@consumers` tag, and it is now load-bearing rather than
  marginal.
- **The eight `partial` rows are the honest part of the pass and the ones to read first**: 10, 21,
  23, 32, 45, 48, 57 and 68. Each names in its note what its invariant does not reach. A reviewer
  with limited time should spend it there and on the 21 new `closed` rows, not on the original 18.
- **Every count in section 2a is observed** by running the parser and the spot check. The fifteen
  symbols were chosen because they are named in demand rows, not sampled at random, so "thirteen of
  fifteen" is a demonstration and not a rate.
- **The clustering into eight surfaces is mine.** Two rows sit awkwardly: row 24 (exception codes)
  is filed under `taxonomy` and could equally be `platform`, and row 48 (the L2 seam) is filed under
  `contracts` and is arguably `isolation`. The gate does not care; the routing does.
- **This gate has not run in CI.** It runs from the command line, in this directory, against
  untracked files.
- **Nothing here re-verified the demands ledger itself.** Its 68 rows, their anchors and their status
  fields are taken as `design/core-readiness/DEMANDS.md` states them, including the twelve rows it
  marks as lens disagreements.

## 7. Open decisions owned by the user

1. **Settled: the manifest and configure-kit surface became its own document, `22-manifest.md`.**
   The recommendation was its own document, for eight open demands, two satellites blocked on it, and
   a publisher whose failure mode is republishing a stub onto a live table, and folding it into the
   plugin containment document would have buried it under an unrelated finding. It is numbered 22
   rather than inserted beside 10 because renumbering eleven documents would have rewritten about
   ninety cross-references that, at the time, no gate could check. `check-crossrefs.mjs` now checks
   them, so a future renumber is a different decision from this one.
2. **Do the demands routed in that pass gate wave 1, or are they absorbed as each document's wave
   arrives?** The question survives the routing, because routing a demand writes the invariant that
   answers it and not the code. Recommended: absorbed, with two exceptions that gate wave 1, which
   are the two rows the ledger marks `[BLOCKS EXECUTION]`. The rest is real work that does not need
   to happen before the skeleton. The eight `partial` rows are the ones most likely to want their
   residue settled early, since a residue nobody scheduled is how a partial becomes a closed by
   attrition.
3. **Does `absentCeiling` fall on a schedule, or only when a demand is genuinely closed?**
   Recommended: only when closed. A scheduled ratchet trains people to close demands by re-reading
   them generously, which is the failure mode section 6 already names as this table's weakest point.
4. **Should the map's verdicts be reviewed by someone other than their author before wave 1?**
   Recommended: yes, and now more urgently. When this was written the ask was to review the 18
   `closed` rows, because the 29 open ones could not be wrong in the expensive direction. There are
   no open rows left, so every row can now be wrong in that direction, and the 21 rows closed in the
   routing pass are the ones a second reader has never seen.
