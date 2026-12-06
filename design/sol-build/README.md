# sol: building the kernel

`sol` is the new name for what is today `packages/core`. This directory is the design for building
it fresh at version `0.0.0`, rather than repairing core in place, and for deleting core once sol
carries the platform.

This file is the front door. Ten minutes here should tell you what you are holding, what has been
decided and by whom, what is measured and what is merely read, and what this bundle does not promise.

## 1. What this is, in one paragraph

A kernel design, sized on measured evidence. Core is 35,447 lines across 346 files. It publishes 634
symbols through twenty entry points, of which four are gated and 460 are imported by nobody. Two
finished satellite rebuild designs are waiting on it, an inventory pass found 124 defects and 68
demands against it, and a separate plan from three weeks earlier proposes extracting eight of its
features into satellites. Sol is the answer to a question none of those three documents asks
directly: **if you knew all of that before writing the first line, what would you build?**

## 2. The three decisions the user made, and what they cost

These were settled before any document here was written. They are not open, and a document that
re-argues them is wrong.

| Decision | Chosen | What it costs |
|---|---|---|
| **Where the quota rail lives** | The contract in sol, the engine outside. Sol publishes `QuotaReservation`, the reserve, settle and release signatures, a runtime parser and the failure vocabulary, with zero implementation. A `quotas` satellite owns the Redis counters, `tenant_plans`, and both plan-derived middlewares. | Sol publishes a contract it does not itself call. `14-metering.md` carries the argument that this is an ABI and not a dead abstraction, and the mechanism that keeps it honest. |
| **What else leaves** | Six of the eight extraction candidates become satellites: metrics, webhooks, branding, feature flags, impersonation, compliance. **Audit stays in sol.** | The `CapabilityRegistry` still gets its first-party exercise, through metering rather than through audit. `02-boundary.md` carries why audit is the one that cannot leave. |
| **The public surface** | Clean ABI redesign. Sol publishes what a kernel should publish, and the nine satellites adapt. | 158 symbols across 579 production import sites in eleven packages have to be re-pointed, and both finished satellite bundles are written against the old surface. `04-crosswalk.md` exists entirely because of this decision. |

## 3. Where to start reading

`DEMAND-COVERAGE.md` first if you are about to execute rather than review. It is the shortest answer
to "is this bundle finished". When the mapping was first built it reported 29 of the 68 demands with
nothing in the bundle addressing them, spread over eight surfaces that six documents owned between
them. Those 29 have since been routed: **every demand now names an invariant, and the open count is
zero.** That is a smaller claim than it sounds, and section 6 says why. Twenty-one of the 29 closed;
the other eight are `partial`, meaning an invariant exists and answers part of the ask, with the
residue written down. Read the partial list before believing the zero, because a partial row is the
one that reads as covered. Two of the original eighteen `closed` rows, 11 and 43, were lowered to
`partial` by the audit of 2026-09-14, row 57 was promoted to `closed` on 2026-11-01 when the
ABI-03 allowlist question it waited on was answered, and row 48 was promoted on 2026-11-20 when
CTR-09's `shared-only` mode landed with the consumer its guard field waited for, so the split now
reads 39 closed and 25 partial, and the gate
reports a row whose closer lives outside the document owning its surface, five of which are declared.

`21-demand-coverage.md` carries how that was measured and why no other table in this bundle could
have shown it.

The dated records sit beside the documents and are read after them, newest last, and each one
corrects the one before it in at least one place. There is no count here on purpose: it was six for
long enough to be wrong by four, and `check-record-closing-round.mjs` prints how many there are on
every run. **The newest is `DECISION-2026-12-06-satellite-layout.md` and it is the one to read first if you are
about to touch a wave-10 row**: it decides where all 62 `departs` rows land inside their package as
five placement rules, and what makes it a control rather than a paragraph is rule 9 of
`scripts/check-satellite-carried-diff.mjs`, which derives each destination instead of reading it off
the row. Below it, **`WAVE-9-2026-12-05-the-egress-floor.md` is the one to read first if you are
about to execute a kernel wave**: it closes `15-egress.md`, `16-health-doctor.md` and
`17-background.md`, and its section A carries the one finding a reader needs before touching wave 10,
that six of sixteen invariants had their statement ALREADY SATISFIED with an acceptance line that was
false on the day it was written. **AND THIS SENTENCE NAMED A SEPTEMBER RECORD AS THE NEWEST UNTIL
2026-12-05**, through nine wave records, which is the second time this one paragraph has gone stale
in exactly the way it admits to below and the reason the next person to add a record should edit it
here rather than trust it. Below the wave records,
`DECISION-2026-09-29-carry-rows.md` takes the 368 rows of `CARRY-MANIFEST.md` against a layout it
had to correct first, and every
`rewritten` row names why. Below it, `HARDENING-2026-09-29-crosswalk-destinations.md` repairs the crosswalk
the rows are judged against, and `HARDENING-2026-09-28-demand-census.md` and
`HARDENING-2026-09-27-census-provenance.md` re-derive the demand census and pin every census to the
instrument that produced it. This paragraph named the layout record below them as the newest for four
records after it stopped being so. `DECISION-2026-09-24-carry-layout.md` lands `24-layout.md`, the authority every destination in `CARRY-MANIFEST.md`
cites, and repairs the two gates the layout could not be honest without: `check-anchors.mjs` had no
word for a file that arrives before its mechanism, which is what a carry of 265 files is, and
`build-carry-manifest.mjs` refused every carried row landing on a later wave's anchored path.
`DECISION-2026-09-24-carry-verdicts.md` is the record below it, because it is what a pass at the 368 verdicts found underneath them: the
destination column rests on no committed authority, so sol's `src` layout is written before any row
and lands in the commit after it; `departs` becomes a fourth verdict, because three folded "nothing
lands anywhere" into "lands in a package wave 10 builds"; MFT-07 extends to every published entry at
a cost of 36 modules; and the census was wrong about thirteen files in the direction that deletes
live code, among them the provider's entire shutdown path.
`INSTRUMENT-2026-09-21-carry-manifest.md` is the one below it, which lands `CARRY-MANIFEST.md`, the
table wave 2's carry is taken
against, with all 368 of its rows undecided, and whose own closing round raised fourteen
findings of which six are blocking and two are defects the files carrying them cite themselves as
having removed. `WAVE-1-2026-09-20-root-and-skeleton.md` and
`HARDENING-2026-09-20-evidence-fence.md` are the two below it, the workspace root and the repair of
the fence this instrument then found a hole in.
`DECISION-2026-09-19-greenfield-execution.md` is the plan the waves execute,
because it re-points `20-execution.md` from the monorepo it was written for to this repository, which
has no `packages/core` in it and no workspace root until wave 1 builds one. It also names two guards
in this bundle that report a finished migration over a tree with no consumer in it, and it leaves two
decisions open in its section J. `AUDIT-2026-09-14.md` is the
pre-implementation audit, with its execution recorded in its section R and the cross-tenant review's
corrections to it in its section S. `REVIEW-2026-09-16-cross-tenant.md` validated an architecture
report on cross-tenant analytics and the three-plane model claim by claim, found that the backoffice
backstop made the default on 2026-09-15 had no door for a legitimate read across tenants and that
nothing said who owns it, and added `08-scope.md`'s SCP-05, `06-isolation.md`'s ISO-13, ISO-14 and
ISO-15, and `13-audit-worm.md`'s WRM-10 and WRM-11, with its evidence in
`_evidence/review-2026-09-16/`. `HARDENING-2026-09-17-review-debt.md` paid that review's own debt,
restated ISO-15 in a permitted form, added ISO-16, and then had its own closing round find six blocking
defects in it, four of them one mistake in four places: a boot refusal with no flag on a state a real
host cannot leave. `DECISION-2026-09-18-mint-and-read.md` is the panel that record asked for over
`08-scope.md`'s decision 10; it declined the construct on the table, corrected the premise that ranked
it first, and bound a cross-tenant read to a designated connection instead, with its evidence in
`_evidence/decision-10-2026-09-18/`. `DECISION-2026-09-18-referential-integrity.md` is the panel that
record's own closing round asked for over `06-isolation.md`'s decisions 16 and 17; it took the
reference half as ISO-17, declined the uniqueness half after three of its five lenses broke it on sol's
own audit chain, answered decision 16 by refusing the recommendation that decision carried, and
measured that the engine redacts what the oracle leaks and that the cascade destroys the row of
whoever planted it, with its evidence in `_evidence/decision-17-2026-09-18/`. `check-crossrefs.mjs` resolves every record-shaped name inside a
backtick span, and every `_evidence/` path, in every markdown file of the bundle.

Then `00-foundation.md`, in full, whatever you intend to touch. Three of its parts change how everything
else reads: the baseline ledger of controls that already work and must be carried across rather than
reinvented, the discipline rules, and the catalogue of constructs that actually force something under
**sol's** compiler settings, which are not the AI package's.

Then `01-diagnosis.md`. It answers the question that decides the shape of the work, which is not
"what is broken" but "what kind of thing went wrong", and its answer is the reason this is a build
and not a repair campaign.

Then `02-boundary.md`, which is the only document that can tell you whether the thing you are about
to design belongs in sol at all.

Then the one surface you own. Each is executable alone and follows the same seven-part template, set
out at the end of `00-foundation.md`.

`20-execution.md` before writing code, for the wave your surface sits in and the orderings that
cannot be reversed, and `DECISION-2026-09-19-greenfield-execution.md` beside it, because that document
was written for a different repository and five of its waves do not mean here what they say.
`_evidence/MEASUREMENTS.md` whenever you want to disagree with a number.

`23-invariant-anchors.md` before you write a new invariant, or when you cannot find an old one.

### How to find an invariant

An ID is `<FAMILY>-<NN>`. The family is three letters, claimed once in
`design/invariant-families.json`, unique across the whole repository, and it names the document its
invariants live in. So the ID is an address rather than a label:

```bash
grep -rn 'ISO-09' design/          # the block, and every line that cites it
grep -rl 'ISO-' design/            # every document that touches isolation
```

`INVARIANTS.md`'s first table maps every family to its domain and its document, and its ledger gives
each invariant a `document:line`. Before this scheme the ID was one or two letters plus a digit
assigned per document, six IDs meant two different things each, and 35 of the bundle's 706 citations
could not be followed without guessing. `23-invariant-anchors.md` section 2 carries the measurement.

## 4. The documents

| Document | What it carries | State |
|---|---|---|
| `00-foundation.md` | The constitution: direction, the baseline ledger, the discipline, the forcing constructs verified against sol's own config, the honesty bound, the section template. | written |
| `01-diagnosis.md` | Why a build and not a repair. The two root families at 60 per cent, and the four structural conditions in core that let them recur. | written |
| `02-boundary.md` | The membership test: what is kernel, what is satellite, and the argument for the three decisions in section 2. | written |
| `03-abi.md` | The published surface: 158 demanded symbols against 634 published, the entry-point set, versioning, and the instrument that has to exist before anything else. | written |
| `04-crosswalk.md` | Every core symbol a consumer imports, mapped to its sol name, per package, with the two satellite bundles' affected documents named. | written |
| `05-identity.md` | Tenant identity and resolution. | written |
| `06-isolation.md` | Connection routing, the base models, the drivers, and the shared-schema boundary. | written |
| `07-lifecycle.md` | Status, disposition, and the floor background work does not have. | written |
| `08-scope.md` | Activation, context propagation, bootstrappers, and escape. | written |
| `09-isthmus.md` | Guards and seals. | written |
| `10-platform.md` | Surfaces, capabilities, the plugin scope, and extension execution. | written |
| `11-config-boot.md` | What config admits and what boot derives. | written |
| `12-contracts.md` | Tracer, cache, queue and breaker behind sol's own interfaces, and `dependencies: {}`. | written |
| `13-audit-worm.md` | The audit floor and the one hash chain. | written |
| `14-metering.md` | The quota ABI, with no engine behind it. | written |
| `15-egress.md` | Outbound fetch, URL handling, envelopes, secrets and the rate limiter. | written |
| `16-health-doctor.md` | Probes, readiness and the doctor. | written |
| `17-background.md` | Jobs, commands and scheduled work. | written |
| `18-testing.md` | The testing surface sol publishes and the guarantee tree. | written |
| `19-verification.md` | The mutant corpus, and turning this bundle's readings into observations. | written |
| `20-execution.md` | The waves, the irreversible orderings, and the cutover that deletes core. | written |
| `21-demand-coverage.md` | The 68 demands mapped to the invariants that answer them, and the gate that refuses closure by a name that resolves to nothing. | written |
| `22-manifest.md` | The satellite manifest, the configure kit, and the migration publication seam. Numbered 22 because it arrived last, not because it is read last: it belongs beside `10-platform.md` and renumbering eleven documents would have rewritten references no gate could then check. | written |
| `23-invariant-anchors.md` | The layer under the invariants: the ID scheme, the four gates that keep it, and how an invariant reaches the code that enforces it once code exists. Read it before writing a new invariant. | written |
| `24-layout.md` | Where a file lives in sol: twenty-seven directories, nine placement rules in order, and how a frozen path becomes a sol path. Numbered 24 for the reason 22 is numbered 22. It carries no invariant family, because its subject is a decision and the invariants that constrain it live in `03-abi.md`, `22-manifest.md` and `02-boundary.md`. Read it before taking a row of `CARRY-MANIFEST.md`. | written |
| `CROSSWALK.md` | 166 symbols mapped to their sol entry point, plus 12 withheld with a reason. | **generated** |
| `BUNDLE-IMPACT.md` | The 72 documents in the three finished design bundles that name a moved symbol. | **generated** |
| `INVARIANTS.md` | All 140 invariants, addressed to the line, with a completeness check on each BLOCK, not on the document name, and the debt named per field. | **generated** |
| `DEMAND-COVERAGE.md` | The 68 demands from `design/core-readiness/`: 39 closed, 25 partial, 0 open, 4 declined, with the open ones grouped by the document that must adopt them. | **generated** |
| `CARRY-MANIFEST.md` | The 368 files of the package frozen at `e861abd` that wave 2 has to decide about, each with its destination under `packages/sol`, its entry point or the word unpublished, and one of carried, rewritten, dropped or departs, the fourth added 2026-09-24 so that a file leaving for a package wave 10 builds stops reading as a file nothing needs. 0 have no row today: the 368 were taken on 2026-09-29 by `DECISION-2026-09-29-carry-rows.md`, 280 landing, 62 departing and 26 dropped, and each `rewritten` row names why. | **generated** |

`_evidence/` holds the scanners, the JSON they produce, and `MEASUREMENTS.md`, which records what
was run and what it returned. **Almost all of them read `packages/core`, which this repository does
not contain**, because the measurements were taken in the monorepo sol replaces. Until 2026-09-20
that was a paragraph rather than a mechanism, and half of them ran here and printed zeroes that read
like measurements. Each one now declares what it reads and the fence in `_evidence/corpus.mjs`
refuses it: `check-evidence-corpus.mjs` is the gate over that arrangement, it prints how many
scanners it found against a floor that only shrinks, and it RUNS them rather than reading their
source. The censuses are committed answers. One is re-derived with
`node <scanner> --corpus <dir> --print`, which writes nothing and says whether it still reproduces,
and one is taken for the first time with `take-census.mjs`, which is the only write in the
arrangement.

## 5. What is different about this bundle

Its two predecessors close with the same sentence: nothing was run, every status is read from source.
That bound is not a formality. It is how `design/ai-rebuild/` shipped three premises that turned out
to be false, and how the core inventory reported an open plan collision that one of the two satellite
bundles had already closed in writing.

So this bundle marks each load-bearing claim as **observed** or **read**, and every observed claim
has a script in `_evidence/` that reproduces it. Nineteen claims are observed, and two instruments are
verified by planting a mutant and watching them go red. Four of the observations corrected a
number that both input documents carried, and one of them, the seven files carrying raw NUL bytes
that grep silently refuses to read, appears in neither input and explains how a verification pass can
report green over files it never opened.

That does not make this bundle right. It makes the parts that are wrong findable by running something
rather than by re-reading the same source a third time.

`21-demand-coverage.md` is the first thing that found one by running it. The bundle had three
generated tables and none of them could see whether the 68 demands it exists to answer were answered,
because the only one that maps demand to answer, `CROSSWALK.md`, is generated from what consumers
import from core **today**, and twenty-four of the 68 demands ask for a symbol nobody can import. The
mapping it added reported 29 open on its first run, and the gate behind it refuses the failure mode
this repo has already shipped once: Conto's `check-traceability.mjs` asserts that a defect id appears
in some document, and its own audit found a defect that was "traced" while having no mechanism at
all. Those 29 have since been routed into six documents, one of which, `22-manifest.md`, had to be
written because the surface it covers existed in this index and in no document. The gate is what made
that findable, and the ceiling it ratchets is now zero, so a demand cannot quietly reopen.

## 6. What this bundle does not promise

- **It is not a rewrite from zero.** Section 3 of `00-foundation.md` is a ledger of controls that
  already ship and work, and carrying them across unchanged is the majority of sol's content by
  volume. The build is new; most of the code is not.
- **It does not make the platform secure.** It moves several boundaries from a regular expression
  over one method name to a type, which is a real improvement and not a guarantee.
- **No claim about core was verified by planting a mutant.** Where a document says a guard would stay
  green with a defect present, that is a reading of the guard's source. `19-verification.md` owns
  converting those into observations, and it is the first work item, not a footnote. What has been
  planted and watched go red is narrower and is only about this bundle's own instruments: the ABI
  gate's warning rule, and the twenty self-test cases of `build-demand-coverage.mjs`, each planted
  against a patched input in `--self-test`. Section 5's count is of those, not of claims about core.
  One gate is different in kind: `check-anchors.mjs` had five mutants planted against the real tree
  rather than against a patched input, because its subject, this bundle's own gate scripts, is the
  only subject that exists here. Four turned it red and the null left it green. Six more were planted
  on 2026-09-15 for its awaiting outcome, five against a copy and one against a staged tree; ANC-04
  in `23-invariant-anchors.md` lists them and `_evidence/step-0c/anchors-awaiting/RESULT.md` carries
  the run.
- **Line numbers drift.** They are from `e861abd` plus uncommitted design work. Anchors are given as
  file plus symbol wherever the symbol is stable enough to find by search.
- **The design is committed and the code is not.** This directory and the three beside it landed in
  `3026443`. There is still no source code in this repository, so every `packages/...` path in these
  documents names the monorepo sol replaces, and no claim here has been compiled.
