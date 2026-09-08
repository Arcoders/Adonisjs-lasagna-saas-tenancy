# 23 The invariant ledger: binding every invariant to an artifact that exists

> **Derived:** this document closes audited findings `F14` and `F22`, and records what the refutation of `F27`
> teaches; it claims no range of the two source plans.

Every other document in this bundle decides what must be true. This one decides **what happens when the thing
that was supposed to make it true is never built**. It is the meta-gate, and it is short on purpose: it
restates no domain content, it only binds. Its whole subject is the third column of `08-invariants.md`, the
one that says *held by*, and the fact that today nothing on disk reads it.

That is not a suspicion. It is reproducible in one command, and I reproduced it:

```
$ node check-traceability.mjs --coverage
  walked      3051 source lines · 143 ids · 15 pinned counts · 21 documents (3 derived)
  on disk     21/21 claimed documents present, 27 files in the folder
  graph       8 capabilities · 12 edges · acyclic, one root, every profile closed

PASS — the ledger, the tree and both sources agree.
```

That PASS is printed over a corpus where the wave-1b merge gate demands *"All eight `DB_GUARANTEE_PROOFS`"*
against a twelve-row table, where a heading says *"The sixty-four bombs"* above a table pinned at 66, and
where six of the files sitting in the folder are claimed by no row of any table. It would print exactly the
same PASS if every *held by* cell in the invariant table were blank, because no line of
`check-traceability.mjs` ever opens that column.

---

## 1. What the corpus already binds, and the precise shape of the hole

`check-traceability.mjs` is a good gate. It is worth saying what it does before saying what it does not, because
the temptation this document has to resist is building a second one.

| Check | Where | What it binds | What it is structurally blind to |
|---|---|---|---|
| Tiling | `checkTiling`, [L137-164](./check-traceability.mjs) | every source line is claimed by exactly one doc | nothing about what the doc then says |
| Documents exist | `checkDocuments`, L195-200 | ledger → disk | disk → ledger: a file present and unclaimed |
| Provenance | `checkProvenance`, L174-192 | a doc is claimed or declared derived, never both, never neither | only over docs the ledger already names |
| Identifiers | `checkIdentifiers`, L203-214 | `\bID\b` appears in its assigned doc | that the paragraph around it says anything |
| Pinned counts | `checkCounts`, L217-263 | `dataRows(block).length` equals the pinned number | **every numeral written outside the block**, including inside a cell of the block itself |
| Capability graph | `checkCapabilityGraph`, L278-399 | the DAG in `11-migrations.md` is acyclic, single-rooted, closed | one document's one table |

Two of those blindnesses are the findings this document closes, and they are the same defect at two altitudes.
`checkCounts` compares a table against a number the ledger holds, and never against the sentences that quote
it — so `README.md` §The documents can promise *"the 19 risks"* over a table pinned at 20 while the gate walks
past. And nothing at all compares an *invariant* against the *mechanism* that is supposed to hold it, so the
column that carries the entire argument of this corpus is, to every gate that exists, decoration.

The only apparatus in the bundle that binds a mechanism to an invariant is `DB_GUARANTEE_PROOFS`
(`16-operational-checklist.md` §A), whose `proves: InvariantId` field is the one place in the corpus where an
invariant number is a *type*. It covers what Postgres can hold and nothing else, its twelve rows all sit in
waves 0–1b, and — the part that matters most — the gate that floors it, `db-guarantee-mutation`, reports *"how
many mutations were injected, against `DB_GUARANTEE_PROOFS`"*. A floor whose denominator is the size of its own
source can catch a spec that stopped running. It cannot catch a guarantee nobody wrote down.

**Three moulds already exist in this repository, and this document consumes them rather than inventing a fourth.**

- **`packages/ai/tests/@architecture/docs/ai_threat_vector_coverage_matrix.spec.ts`** — a typed array of rows,
  each naming repo-relative spec paths, every non-null one asserted to exist on disk
  ([:347-361](../../packages/ai/tests/@architecture/docs/ai_threat_vector_coverage_matrix.spec.ts)), and a
  `reason` that is **required** whenever a coverage slot is null ([:380-389](../../packages/ai/tests/@architecture/docs/ai_threat_vector_coverage_matrix.spec.ts)).
  Its third test is the one worth copying most: it compares the matrix against *the published table a reader
  actually gets*, added because the matrix pinned itself against specs and never against the page, so the
  guide *"could (and did) go on citing a count from two waves earlier while every gate stayed green"* ([:363-378](../../packages/ai/tests/@architecture/docs/ai_threat_vector_coverage_matrix.spec.ts)).
- **`packages/ai/tests/@architecture/docs/ai_doc_counts_documented.spec.ts`** — the prose-numeral scanner:
  `countClaims(line, noun)` matches *a number, up to two adjectives, then the noun*
  ([:78-91](../../packages/ai/tests/@architecture/docs/ai_doc_counts_documented.spec.ts)), a `WORDS` table for
  spelled-out numerals ([:43-71](../../packages/ai/tests/@architecture/docs/ai_doc_counts_documented.spec.ts)),
  and an anti-vacuity test asserting the counts are stated *somewhere*, *"because deleting every sentence that
  states a count turns the gate above green while making the page worse"* ([:211-225](../../packages/ai/tests/@architecture/docs/ai_doc_counts_documented.spec.ts)).
- **`scripts/check-readme-counts.mjs`** — and this is the closest mould of the three for `L5`, in the right
  language. It is a **`.mjs` guard over markdown**, already on `scripts/check.mjs`'s `GUARDS` array
  ([:22-23](../../scripts/check.mjs)); it scopes by **declared phrase** (`built-in checks`, `endpoints`,
  `typed events`) rather than scanning every numeral; it derives each number from a **source of truth** (the
  `builtInChecks` array, `router.<verb>(` registrations, exported event classes) rather than from a
  transcription; and it **fails when a claim cannot be found** — `` `${rel}: could not find the "<N> built-in
  checks" doctor claim` `` — which is a per-phrase anti-vacuity floor and is precisely §6's design. Its preamble
  records why it exists: *"Ten built-in checks"* (real: 9), *"36 endpoints"* (real: 39) and *"25 typed events"*
  (real: 28) all shipped stale within days of release. That is `F14` in the tracked half of the repository, and
  the answer is already written; §6 is that answer pointed at a folder of design documents.

Everything below is those three shapes pointed at this corpus. Where a rule already exists next door, it is
cited and reused; where the corpus's `TRACEABILITY.md` §4 already says which counts are pinned, that table is
extended by a column rather than duplicated by a new one.

---

## 2. `InvariantId`, and what the refuted finding teaches about unions

`InvariantId` is used exactly once in this corpus — `DB_GUARANTEE_PROOFS`'s `proves` field — and defined
nowhere. Defining it is the first move, and how it is defined is the whole argument.

**Finding `F27` was refuted, and the refutation is the reason.** It reasoned at length about a `settled_minor`
column arriving in wave 7 outside the `REVOKE UPDATE (balance, held_balance)`, and built a money-loss chain on
it. The column does not exist and is not planned: `11-migrations.md` §6 lists wave 7 as five `CREATE` stubs and
names `0044` as the only stub altering an existing table. The finding was not careless. It was doing the only
thing available to it: a hand-written list of two column names is the *complete description of the set*, so
there is no artifact against which either a missing member or an imagined one shows up as a difference. The
auditor hallucinated a member; the same shape lets an author omit one; **and from inside the union the two are
indistinguishable, because the union is the only account of the world there is.**

The lesson is therefore not "write a longer union". It is: **a hand-written union is safe exactly when it has a
second source it is compared against, and unsafe in proportion to how load-bearing it is without one.** That is
also the standing rule next door, learned from a shipped defect: `ai_audit_writer.ts:78-93` records that the
ops and outcomes were written as `as const` **arrays** rather than an inline union because *"a runtime check
cannot read a type"*, and that the one time they were written twice they drifted, so a REST controller silently
answered `?outcome=intent` with every row in the trail.

So:

```ts
// src/isthmus/invariant_ledger.ts — values, not only a type, because a scan cannot read a type.
// INTERNAL. Not in `exports`, not in `typesVersions`, not in the api-extractor golden.
export const INVARIANT_IDS = [
  '1', '2', '3', /* … */ '33a', '33b', '33c', '34', /* … */ '85',
] as const

export type InvariantId = (typeof INVARIANT_IDS)[number]
```

**`src/isthmus/`, and internal on purpose.** That directory is where this repository keeps guard
registries (`packages/ai/src/isthmus/` holds four of them and nothing else), which is what
`INVARIANT_IDS` and `INVARIANT_LEDGER` are. The two numeric constants of §10 do **not** live there —
they go in `src/constants.ts`, the house location, per the repair round's ownership ruling. And
nothing here reaches the public surface: no `exports` entry, no `typesVersions` entry, no
api-extractor golden line. That is a deliberate refusal, because `00-foundation.md` §5.4 records that
one new public entry trips five anti-drift gates at once, and a ledger of the package's own
invariants has no third-party consumer to justify paying that. If a later document needs
`InvariantId` outside the package, it adds the public entry and pays the five, and says so.

Hand-written, and **pinned in both directions** by `check-conto-invariant-ledger.mjs` against the first cell of
every data row of the `count:invariants` block in `08-invariants.md`: same members, same order. An id in the
document with no array member is red; an array member no row declares is red. The array is append-only under
D7, so the comparison is order-sensitive on purpose — a renumbering shows up as a diff rather than as a set
that still matches.

Order-sensitivity also does the one job nothing else in the corpus does right now. Four sibling documents are
adding invariants under `NEW-<doc>-<letter>` placeholders for the integrator to number. The moment those become
real numbers, this comparison is what stops the integrator assigning `86` twice, skipping `88`, or landing a
row in `08` that never reaches the union.

---

## 3. `INVARIANT_LEDGER`: the total record, and what a row is obliged to say

```ts
/** The five tiers, ordered strongest first. Adding one is a compile error at every consumer. */
export const ENFORCEMENT_TIERS = ['engine', 'compile', 'boot', 'scan', 'prose'] as const
export type EnforcementTier = (typeof ENFORCEMENT_TIERS)[number]

export interface InvariantBinding {
  readonly invariant: InvariantId
  /**
   * EVERY tier that holds it, as a set — not the highest one. Sibling documents
   * already write composite tiers (`2 · compile` + `4 · scan`), so a single member
   * could not render what the corpus already says. Non-empty; order irrelevant.
   * The highest tier is DERIVED from `ENFORCEMENT_TIERS` order, never a second field.
   */
  readonly tier: readonly EnforcementTier[]
  /** Repo-relative paths to what enforces it. Every one is existence-checked on disk. */
  readonly artifact: readonly string[]
  /** Repo-relative paths to the spec(s) that fire it. Existence-checked identically. */
  readonly spec: readonly string[]
  /** The wave that lands it, so a wave gate widens by derivation instead of by transcription. */
  readonly wave: WaveId
  /** REQUIRED when `tier` includes `'engine'`: which DB_GUARANTEE_PROOFS row raises for it. */
  readonly proof: DbGuaranteeId | null
  /** A doctor row that NOTICES the mechanism is gone. Never a tier: it reports, it does not refuse. */
  readonly doctor: DoctorCheckId | null
  /** REQUIRED whenever `artifact` or `spec` is empty, or `proof` is null on an engine row. */
  readonly reason?: string
  /** REQUIRED on a `prose`-ONLY row, and on no other. See below for why the mandate shrank. */
  readonly tierReason?: string
  /** REQUIRED on a `prose`-ONLY row: the procedure a human runs. Existence-checked. */
  readonly runbook?: RunbookAnchor
}

export const INVARIANT_LEDGER: Record<InvariantId, InvariantBinding>

/** Derived, never stored: a second field for the same fact is a second thing that can drift. */
export function highestTier(row: InvariantBinding): EnforcementTier {
  return ENFORCEMENT_TIERS.find((t) => row.tier.includes(t))!
}
```

Five decisions in that shape, each with a reason next to it.

**`Record<InvariantId, …>` rather than an array.** A missing row is a compile error; a duplicate row is a
compile error; and the key union is itself pinned to the document by §2. This is the mould of
`DB_GUARANTEE_PROOFS` and of `COMMAND_GATES`, applied to the one load-bearing table in this corpus that never
got a typed literal while catastrophes, doctor checks, commands, gates and waves all did.

**`artifact` and `spec` are arrays, and both are existence-checked.** The threat matrix learned this the
expensive way: a single string stopped being expressive once one vector attracted several fault specs, and the
existence assertion is what turns a renamed spec into a red gate rather than a silent hole. Invariant 9's
mechanism is *"`REVOKE` + a `SECURITY DEFINER` trigger + single-writer scan + refold spec + `CHECK`"* — five
artifacts. A field that could hold one would have quietly held whichever the author typed first.

**`reason` is required, not optional-with-a-convention.** Copied verbatim from `VectorCoverage.reason`, whose
spec asserts that *a null coverage slot must state why*. An empty `spec` array with no reason does not pass;
an empty one with `reason: 'the property tier lands in wave 4; there is nothing to point at yet'` does, and it
shows up in the debt census of §5 rather than dissolving.

**`doctor` is a field, not a sixth tier.** `08-invariants.md`'s own fail postures already say a doctor check is
**observational**: it reports, it does not refuse. Promoting it to a tier would let a row claim enforcement it
does not have, which is the exact class of overclaim this document exists to remove. So an invariant *held by*
a `CHECK` and *watched by* a doctor row declares `tier: ['engine']` and a `doctor` id; an invariant with only a
doctor row declares `tier: ['prose']` and says so, because a procedure that fires after the money moved is a
procedure.

**`tierReason` and `runbook` are required on a `prose`-only row, and on nothing else.** An earlier draft
demanded `tierReason` on every row whose tier was not `engine` — sixty rows of mandatory free text — and then,
one page later, rejected a cap on prose-tier rows as theatre because *"a self-declared field is satisfied by
relabelling"*. A mandatory free-text field on sixty rows fails that same test, and the review was right to hold
it to it: the constant string *"the engine cannot hold this"* satisfies sixty rows as cheaply as it satisfies
one, and sixty of them is a volume no reviewer reads. So the mandate shrinks to where the field still carries
information and the volume is small enough to be read: the `prose` tier, the declared escape hatch, the one the
census in §4 counts. There it is worth two obligations rather than one — `tierReason` says why nothing
mechanical holds this, `runbook` names the procedure that does, and its anchor's existence is checked. That is
what makes the honesty bound's sentence *"the weakest tier is the most documented"* a property rather than a
wish. A tier drop from `engine` to `compile` is now caught by review and by `L2` (an engine-held guarantee owes
a proof), not by a string nobody reads.

### 3.1 The Tier column, in the notation the corpus already uses

The ledger and `08-invariants.md` are two descriptions of the same fact, which is the drift shape this corpus
denounces everywhere else. Keyword-matching the ledger's tier against the prose of the *held by* cell was
considered and rejected: `Record<EnforcementTier, RegExp[]>` over rich prose is a pattern that means two things
depending on who unescapes it first, and TRACEABILITY §4 already rejected exactly that reasoning for the count
regexes.

An earlier draft prefixed a bare lowercase token into the *held by* cell and asserted
`cell.startsWith(row.tier + ' · ')`. That was a **third notation**, and it was wrong twice over. The corpus
already renders tiers, numbered and bolded, in a **dedicated Tier column**: `22-allocation-arithmetic.md`
writes `**1 · engine**`, `**2 · compile** + **4 · scan**` and `**2 · compile** + **1 · engine**`, and §9 of
this very document writes `**2 · compile** + **4 · scan**` in seven of its own rows. A bare-word prefix cannot
express a composite, so it could not have been satisfied by this document's own invariants — and jamming a
token into a prose cell is exactly the mixing of a machine field with rich text that the paragraph above
rejects.

So `08-invariants.md`'s table **gains a fourth column, `Tier`**, in the corpus's existing rendering:

```
| # | Invariant | Held by | Tier |
|---|---|---|---|
| 9 | **The balance is written by a single writer…** | `REVOKE UPDATE (balance, held_balance)` + a `SECURITY DEFINER` trigger + … | **1 · engine** |
| 30 | **The idempotency key is derived by the recipe…** | scan **scoped by module** + determinism spec | **4 · scan** |
| 33b | **Money tables live where the capability puts them…** | placement config + boot probe | **2 · compile** + **3 · boot** |
```

The render rule is exact and mechanical, and it is the whole of `L4`: a Tier cell is one or more tokens
`**<ordinal> · <name>**` joined by ` + `, where `<ordinal>` is the tier's 1-based position in
`ENFORCEMENT_TIERS` and `<name>` is its member string. `L4` parses the cell into a **set** and asserts
set equality against the row's `tier` array — order-insensitive, no regex over prose, and a cell that does not
parse is a failure rather than a skip. The *held by* cell is left untouched, every existing word in place, so
08's fail-postures paragraph — *"the table's third column is the posture, read structurally"* — keeps meaning
what it meant while the structural reading moves to a column that is actually structural.

The count `invariants | 87 | table-row` is untouched: a column adds no rows.

**How many sibling cells fail to parse is not a number this document writes down, and an earlier draft wrote
one.** It said *"two"* and named them by hand. A hand enumeration over a bundle seven documents wide, written
while all seven were being edited concurrently, is the same defect §2 of this document is about: a count with
no second source. Spot-counting after the repair round found on the order of **twenty**, spread across four
documents, mostly un-numbered tier names and ` · ` where the render rule says ` + `. Whatever the number is
today, it will be a different one by the time the integrator reads this.

So the mechanism is the enumeration. `L4` **is** the thing that finds them: it parses every *tier* cell in
`08-invariants.md` and fails on any cell it cannot resolve to a subset of `ENFORCEMENT_TIERS`, naming the row.
The integrator runs it once the bundle's rows are landed and fixes what it names, which is a list the tool
produces rather than a list a document claims. What this document owes is the render rule and the parser, and
those are above.

**One ruling the parser needs and this document had not made: `spec` and `observational` are not tiers.**
`18-ledger-chain-and-verification.md` writes cells reading `scan / spec` and `boot + observational`, and
neither word is a member of `ENFORCEMENT_TIERS`. Under `L4` as specified those cells are failures, which is
correct behaviour and a useless outcome if nobody has said what they should say instead. They map as follows,
and the mapping follows §3's own ruling that **doctor is a field, not a sixth tier**:

| What a sibling wrote | What it renders as | Why |
|---|---|---|
| `spec` | `4 · scan` | a spec is a test that runs in the build; it is the scan tier by another name |
| `observational` | the tier of the mechanism that observes, plus `doctor: true` on the row | an observation is not an enforcement level. A doctor check that reads a catalogue at runtime is reporting, and the row's tier is whatever actually refuses, which for a purely observational row is `5 · prose` with the doctor field carrying the truth |
| `boot + observational` | `3 · boot`, `doctor: true` | the boot half refuses; the observational half is the doctor row that re-asks afterwards |

The second row is the uncomfortable one and it is the honest one. A guarantee whose only mechanism is a doctor
check refuses nothing, and `INVARIANT_LEDGER`'s whole purpose is to stop a document reading its own
observations as enforcement. Rendering it at `5 · prose` with `doctor: true` says both facts at once: nothing
refuses this, and something watches it.

---

## 4. The seven bindings, each with its floor and its control fixture

Every one is tier **4 · scan**, and the reason is the same for all seven, so it is stated once: the artifacts here
are markdown tables and file paths. Postgres has no opinion about either, so tier 1 is unreachable. TypeScript
cannot read `08-invariants.md`, so the totality of the `Record` is tier 2 but the *binding to the document* is
not. And there is no tier 3: the design corpus is not loaded at runtime, and the package's `files` field ships
no design documents, so there is no boot at which a check could run. A scan holds against what ships through
the build and is silent at runtime, which is exactly the right posture for a claim about documents.

| Id | Direction | What it asserts | Anti-inert floor it **asserts**, red on gap | Control fixture it MUST catch |
|---|---|---|---|---|
| `L1` | array ↔ 08 | `INVARIANT_IDS` equals the first cells of the `count:invariants` block, same members, same order | `ids compared == rows read == INVARIANT_IDS.length`, all three, and > 0 | a fixture table whose rows are `1, 2, 4` against an array of `1, 2, 3, 4` — caught in **both** directions by two fixtures, one dropping the row, one dropping the member |
| `L2` | ledger ↔ `DB_GUARANTEE_PROOFS` | every row whose `tier` includes `'engine'` names a proof key or a dated `reason`; every proof's `proves` is a key whose tier includes `'engine'`; **and a null proof is red once `WAVE_ORDER` puts the row's wave at or before the wave under merge** | `proofs mapped back == engine rows bound − rows with a live dated excuse`, and `excuses expired == 0` | a ledger row with `tier: ['engine'], proof: null, reason: undefined`; a proof whose `proves` names a `scan`-only row; **and a row with `wave: '1a'`, `proof: null` and a reason, evaluated at the wave-2 gate, expecting red** |
| `L3` | ledger → disk | every path in `artifact` and `spec` resolves under the repo root | `paths resolved == paths declared`, and `rows walked == INVARIANT_IDS.length` | a row whose `spec` names `…/behavior_that_was_renamed.spec.ts` |
| `L4` | ledger ↔ 08's Tier column | the Tier cell parses into a set of `**<ordinal> · <name>**` tokens equal to the row's `tier` | `cells parsed == rows read == INVARIANT_IDS.length`; a cell that does not parse is a failure | a fixture row declaring `tier: ['engine']` over a cell reading `**4 · scan**`; and a cell reading `**2 · compile**, backed at **1 · engine**`, expecting a parse failure |
| `L5` | prose → pinned counts | §6 | §6 | §6 |
| `L6` | disk → ledger | §7 | §7 | §7 |
| `L7` | `DOCTOR_CHECKS` → disk | every doctor row's `spec` path resolves, and every `doctor` id named by a ledger row is a key of `DOCTOR_CHECKS` | `doctor specs resolved == Object.keys(DOCTOR_CHECKS).length` | a doctor row whose `spec` names a renamed file; and a ledger row naming a `doctor` id no `DOCTOR_CHECKS` key carries |

**Every floor above is an assertion, not a print, and that is a correction.** An earlier draft headed this
column *"anti-inert floor it prints"* and gave five of the six bindings two integers with nothing comparing
them — and for `L3` the two were incommensurable by construction (87 rows against roughly 150 paths), so no
human read a disagreement out of them either. That is not the house idiom. `GATE_IDS`' floors read *"how many
codes were collected **against** the union size"*, and this document quotes `error-code-coverage`'s *"a code
with no test is red"* approvingly two sections earlier. A printed pair is a statistic; `N == M` or red is a
floor. The `check-ai-invariant-5` story that the earlier draft cited in support argues the opposite of what it
was cited for: those halves diverged because one read the filesystem and the other read a named file, whereas
`L1` and `L3` derive both numbers from one array in one loop and cannot diverge that way — which is precisely
why the third term, `== INVARIANT_IDS.length`, is the one that catches a loop that stopped running.

That is what `scripts/check-ai-invariant-5.mjs`'s preamble is actually about: that guard *named* its target
stub, the file was renamed with an ordinal prefix, `existsSync` went false, `if (stub)` skipped the whole half,
**and the run still printed a success line asserting the two things it had stopped checking**. Seven columns
reached the table in that window. Anchoring every count to `INVARIANT_IDS.length` — a number that comes from
outside the loop — is the shape that would have caught it.

`L1`'s corpus cannot be silently empty by the same rule: reading the block and finding zero data rows is a
failure, never a pass, which is `blockOf` returning null already handled at
`check-traceability.mjs:224-228` and must be handled identically here.

**And the run prints a per-tier census, asserted non-vacuous.** `Record<EnforcementTier, number>` over the
whole ledger, printed every run, with `sum(census) == INVARIANT_IDS.length` asserted — so the honesty bound's
first mitigation is a line the gate computes rather than a sentence. The `prose` entry is the number the
honesty bound is about; it has no cap, deliberately, and §"What this does not buy you" says why.

**`WAVE_ORDER`, because `WaveId` has no order.** `WaveId` is `'R' | '0' | '1a' | '1b' | '2' … '8'`
(`16-operational-checklist.md` §E), a string union, and a naive `wave <= W` compares character codes: `'R'`
(82) sorts *after* `'8'` (56), so the reference wave's rows would be excluded at every gate and included at
none. So the order is declared once, as values:

```ts
// src/isthmus/invariant_ledger.ts
export const WAVE_ORDER = ['R', '0', '1a', '1b', '2', '3', '4', '5', '6', '7', '8'] as const
const waveIndex = (w: WaveId) => WAVE_ORDER.indexOf(w)   // never a string comparison
```

`WAVE_ORDER` is pinned against `WaveId` in both directions by the same `L1`-shaped comparison the invariant ids
get: a member of one that is not a member of the other is red. Two lists of the same eleven strings is a second
list, and the pin is what stops it being a second list that can disagree.

---

## 5. What this does to the fourteen unproven database guarantees, without writing one proof

The audit is right that fourteen invariants whose mechanism names a database object have no `DB_GUARANTEE_PROOFS`
row — 24, 38, 40, 44, 46, 49, 50, 52, 53, 55, 56, 58, 60, 72 — and conservative: 26, 33a and 78 name database
mechanisms too. The proposed fix was to add the rows.

**This document does not add them, on purpose, and the reason is the doctrine.** Writing fourteen mutations and
their SQLSTATEs here would be a second hand-maintained list of what the engine holds, produced by the same
process that produced the first one and with the same failure mode — the one `16`'s honesty bound already names
when it says the point of `DB_GUARANTEE_PROOFS` is being a total `Record` *"rather than a table someone
maintains by hand"*. The rows belong to the documents that own those tables, which is where the mutation and
the expected SQLSTATE can be argued next to the DDL that raises them.

What this document supplies is the mechanism that makes their absence impossible to keep: **`L2`**. Every
engine-tier row must name a `DbGuaranteeId`, so the day invariant 40's immutability trigger is declared
engine-held, it does not compile without a proof. And the escape hatch is dated rather than open:

```ts
'40': {
  invariant: '40', tier: ['engine'], wave: '2',
  artifact: ['packages/conto/stubs/migrations/0021_create_billing_commitments_table.stub'],
  spec: [], proof: null, doctor: null,
  reason: 'The timezone-immutability trigger lands with the commitments table in wave 2; ' +
          'no proof row exists before the DDL it fires against.',
},
```

with one further assertion, and it lives in `L2`'s row of §4 with its own floor and its own control fixture
rather than in this paragraph: **a null `proof` is legal only while `waveIndex(row.wave) > waveIndex(merging)`**.
At wave 2's gate, invariant 40's excuse expires and the gate is red until the proof exists; `L2`'s floor asserts
`excuses expired == 0`, and its third fixture is a row with `wave: '1a'`, `proof: null` and a reason, evaluated
at the wave-2 gate, expecting red. An earlier draft stated this rule in prose and put nothing in any binding —
`L2` asserted only that an engine row *named a proof key or a reason*, which any string satisfies forever. The
debt is visible, shrinking, and dated because a check dates it, not because a sentence says it is dated.

### 5.a The shape of `DbGuaranteeProof`, ruled once

The repair round assigns this document the **shape** of `DbGuaranteeProof`, because it owns the binding
apparatus. Four documents contribute rows and ask for fields. Every ask is ruled on here, once, including the
one where two siblings reached opposite conclusions.

**`wave: WaveId` — granted.** This is the operative half of `F14`. `WAVE_GATES` declares
`mustBeGreen: readonly GateId[]`, so the markdown column is a rendering and the *"All eight"* in the 1b row is
a transcription rather than the gate — that part of the finding is refuted. But `db-guarantee-mutation` as
specified fires against the whole Record, which means either it is red for waves 0–1a on guarantees whose DDL
has not landed, or it is quietly scoped by someone. With `wave` on the row, the gate at wave W asserts set
equality over `{ proofs where waveIndex(wave) <= waveIndex(W) }` — appending a row widens the gate by
derivation, and no number is transcribed anywhere. It uses `WAVE_ORDER`, for the reason §4 gives.

**`kind` gains `'not-null'` and `'foreign-key'` — granted.** `18-ledger-chain-and-verification.md` §3a asks for
both and states the cost of refusal honestly: two of its five rows would carry a `kind` that is approximately
true, and `16`'s honest limit about this literal would get a third and fourth instance rather than a fix.
`21-outbound-containment.md` needs `'foreign-key'` for the same reason and consumes 18's request rather than
filing a second one. A one-line append to an open-outward union is the cheapest possible answer to a missing
kind, and the honesty bound of this document is specifically about missing kinds.

**`'policy'` — granted**, as `17-database-trust-model.md` contributes it: an RLS `WITH CHECK` violation raises
a real SQLSTATE, so its write half is a row in this literal like any other.

**`expect` is NOT widened, and `17` wins.** `17` and `21` reached opposite conclusions and asked for the
decision here. `17` refused the widening on the ground that *"widening `expect` would force every other
consumer to narrow against a value that can never occur for it. Two literals, each total over what it can
actually express."* `21` had widened it to `PgErrorCode | null` for its conditional `UPDATE … WHERE
state='authorized' RETURNING`, whose guarantee is held by matching zero rows and raises nothing, then withdrew
the widening and stated the need instead. **The losing argument, recorded as the round requires:** `21`'s case
is that one literal is easier to gate than two, and it is right that a second literal is a second thing to
keep total — this document spends a page warning about exactly that. What decides it against `21` is that the
two literals are total over *different* things. `DB_GUARANTEE_PROOFS`' contract is *"this mutation raises this
code"*, and `db-guarantee-mutation` injects a mutation and asserts a SQLSTATE. A row whose expected outcome is
`0 rows affected` cannot be run by that harness at all: there is nothing to catch. Widening the field would
make the type admit rows the gate that floors the type cannot execute, which is worse than a second literal —
it is one literal that silently means two things, and the harness would skip the rows it cannot run. So the
row-count guarantees live in `17`'s second literal, and this document owes that literal the same obligations it
puts on this one: a total `Record`, an existence-checked `spec`, and a floor that is an assertion.

**`object` — granted, under that name, and it is a tagged union rather than a `string`.** `21` asked for the
same field under the name `constraintName` and made the same argument (`P0001` already carries three
guarantees, two on the same table, so a proof asserting only the SQLSTATE is green against the wrong trigger);
`18` already writes `object` in five rows and cites invariant 138 for it. **One field, one name**, and the name is
`object`, because `constraintName` is wrong for four of the six catalogues it must cover: a trigger is not a
constraint, an index's name lives in `pg_class` and not in `pg_constraint`, a grant and a column-level
`NOT NULL` have no name at all, and `21`'s own motivating case — `P0001` — is raised by a plpgsql trigger,
which `constraintName` misnames.

But a bare `string` is wrong too, and the review proved it: **a grant is not a named catalogue object.** Verified
on a live server (PostgreSQL 16.14; these are catalogue semantics unchanged since 9.x, but the corpus's floor is
14 and nothing in this repo has ever executed against 14, so read the version as what was run and not as what is
promised): `REVOKE`/`GRANT` leaves no named row anywhere. It is an `aclitem` inside `pg_class.relacl` or
`pg_attribute.attacl`, and the only thing that identifies one is the triple `(grantor, grantee, privilege)`,
which `aclexplode` returns. On the probe table, `attacl` on the granted column read
`{conto_app=w/conto_owner}` and `aclexplode` returned exactly `grantor=conto_owner, grantee=conto_app,
privilege_type=UPDATE`. There is no name to put in a `string`. So the field is shaped like the catalogue:

```ts
export type ProofObject =
  | { readonly catalogue: 'trigger';    readonly schema: string; readonly table: string; readonly name: string }
  | { readonly catalogue: 'constraint'; readonly schema: string; readonly table: string; readonly name: string }
  | { readonly catalogue: 'index';      readonly schema: string; readonly table: string; readonly name: string }
  | { readonly catalogue: 'policy';     readonly schema: string; readonly table: string; readonly name: string }
  /** A grant has no name. It is identified the only way PostgreSQL identifies one. */
  | {
      readonly catalogue: 'grant'
      readonly schema: string
      readonly table: string
      /** `null` = a table-level grant; otherwise the column the privilege is scoped to. */
      readonly column: string | null
      readonly grantee: string
      readonly privilege: 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE'
      /** The guarantee is the ABSENCE of the grant, so the assertion is `= false`. */
      readonly expectHeld: false
    }
  /** A column-level NOT NULL has no name either. It lives in pg_attribute.attnotnull. */
  | {
      readonly catalogue: 'column-not-null'
      readonly schema: string
      readonly table: string
      readonly column: string
    }
```

**The sixth variant exists because `kind: 'not-null'` would otherwise have been granted into a field that
cannot express it.** `18-ledger-chain-and-verification.md` asked for the kind and got it, then found that none
of the first five variants can point at a column-level `NOT NULL`: it is a `pg_attribute.attnotnull` flag, not
a `pg_constraint` row, so it has no name. That is the identical shape as the grant one paragraph above, and it
takes the identical answer: identify it the way PostgreSQL identifies it. Executed on PostgreSQL 14.24, the
corpus floor, the refusal is `23502` with the message
`null value in column "chain_checksum" of relation "billing_transactions" violates not-null constraint`, which
carries the `(schema, table, column)` triple and no name at all.

The alternative offered was to declare every such column as a named table `CHECK (x IS NOT NULL)` and take
`23514`. That is nameable and it is backwards: it reshapes the schema so a proof literal can describe it,
where the literal is the thing that has to fit the schema. It would also have made `kind: 'not-null'` dead on
arrival, one paragraph after granting it.

Every member carries `schema` explicitly, and that is not decoration — §5.1 explains what goes wrong without it.
`DbGuaranteeProof.table` is typed `` `billing_${string}` `` and carries no schema at all, so nothing in the type
forces the question; `object.schema` is where the question gets forced.

**`spec` on `DoctorCheckSpec` — this document adds it, and `L7` is its floor.** Five documents contribute doctor
rows and none of them added the binding, which is how a doctor check with no test gets shipped. `DoctorCheckSpec`
gains `readonly spec: string`, existence-checked exactly as `InvariantBinding.spec` is, and `L7` asserts
`doctor specs resolved == Object.keys(DOCTOR_CHECKS).length` — the `error-code-coverage` shape, red on gap.
Every document contributing a doctor row states the spec path it will carry; this one's is
`packages/conto/tests/@guarantees/integrity/integration/integrity_engine_bindings_effective.spec.ts`.

`object` closes a hole this repository already has: `audit_immutability_control.ts:3-7` checks three trigger
names on `tenant_audit_logs` and nothing else, so `tenant:compliance:report` prints *audit-immutability:
satisfied* **even if the WORM ledger's triggers were dropped**. A money ledger inheriting that shape would
report its own immutability as verified by a control that never looks at it.

### 5.1 The doctor row, which must assert EFFECT and not presence

`conto.engine_bindings_effective` — one row in `DOCTOR_CHECKS`, `severity: 'error'`, `capability: 'ledger'`,
`reads: 'primary'`, `threshold: null`, `runbook: 'runbooks/conto-engine-bindings.md#a-binding-went-inert'`,
`spec: 'packages/conto/tests/@guarantees/integrity/integration/integrity_engine_bindings_effective.spec.ts'`.

An earlier draft named it `conto.engine_bindings_present` and had it ask *"whether the named object is still
there"*. That is the `audit_immutability_control` defect rebuilt inside its own fix, and the review was right
about all four kinds. **Every claim below was executed on a live PostgreSQL (16.14) in a throwaway schema**:

**The rename carries the spec path and the citations with it**, which the repair round did not: it changed
the id in the row and left `integrity_engine_bindings_present.spec.ts` in the two places that name the file,
and left `22-allocation-arithmetic.md` citing the old id. A doctor row whose `spec` names a file nobody wrote
is exactly what `L7` exists to catch, and a rename that stops halfway is how a row gets one. Both were
completed in the integration pass.

| What presence proves | What was actually observed |
|---|---|
| `pg_trigger` row exists | `ALTER TABLE … DISABLE TRIGGER` **keeps the row**; `tgenabled` went `'O'` → `'D'` and the `UPDATE` the trigger existed to refuse then **succeeded** |
| `pg_trigger` row exists and `tgenabled = 'O'` | `SET session_replication_role = 'replica'` left `tgenabled` at `'O'` — **no catalogue change at all** — and the `UPDATE` still succeeded |
| `pg_constraint` row exists | a `CHECK` added `NOT VALID` keeps its row with `convalidated = false`, and the pre-existing violating row (`balance = -50`) **stayed in the table** |
| `pg_index` row exists | an index with `indisready = false` accepted **two identical `(tenant_id, k)` rows**; it enforced nothing |
| `has_column_privilege(...) = true` | wrong polarity: Invariant 77's guarantee is the **absence** of the grant |

So the check asks each catalogue what it actually enforces:

- **triggers**: `pg_trigger.tgname = ?` **and `17-database-trust-model.md` §2.4's predicate**, which is
  `tgenabled IN ('O','A')`, joined through `pg_class`/`pg_namespace` to `object.schema` and `object.table`.
  The predicate is consumed by citation and not written here: the repair round assigned the trigger-state check
  to `17` with the words *"one predicate, one doctor row"*, `18` §7 withdrew its own row for the same reason,
  and this section had nevertheless specified a third form. An earlier draft of this bullet called `'R'` *"also
  enforcing"*, and that is **refuted on the floor**: with the trigger at `'R'` and `session_replication_role`
  at its default `origin`, the `UPDATE` the trigger existed to refuse **succeeded**, balance going 100 to 2
  with no exception, while `'A'` correctly raised. So `ENABLE REPLICA TRIGGER` is a one-statement disable that
  a `'R'`-admitting predicate reads as green, which re-opens the presence-versus-effect hole this whole section
  exists to close. `17` §2.4 carries the executed four-state table;
- **constraints**: `pg_constraint.conname = ?` **and `convalidated = true`**;
- **indexes**: joined `pg_class` ↔ `pg_index` **and `indisvalid AND indisready AND indislive`**. `pg_index` has
  **no name column** — verified: every one of its attributes is an oid, a count or a flag (`indexrelid`,
  `indrelid`, `indnatts`, …), and none of `indname`, `relname` or `name` exists — so a name lookup that does
  not join `pg_class` cannot be written at all. The **number** of those attributes is version-dependent and an
  earlier draft stated it flatly as 21: it is 21 on PostgreSQL 16 and **20 on 14.24**, the corpus floor, because
  `indnullsnotdistinct` arrived in PG 15. The structural claim is what the check rests on and it holds on both;
  the count is the kind of detail that only ever appears in a document to be wrong later. And the flag that matters most is
  `indisready`, not `indisvalid`: with `indisvalid = false` and `indisready = true` the unique index **still
  raised `23505`** on the duplicate, and only `indisready = false` let both rows land. A check that asserted
  `indisvalid` alone would be right about the symptom and wrong about the mechanism, so all three are asserted.
  `indislive` is the one of the three this document asserts without exhibiting: on 14.24 a failed
  `CREATE UNIQUE INDEX CONCURRENTLY` leaves `indisvalid = f`, `indisready = f` and `indislive = **t**`, so the
  failure mode that motivates the other two does not produce a dead index. It stays in the conjunction because
  it is conservative in the safe direction, and it is flagged here rather than left to read as demonstrated;
- **policies**: `pg_policy` joined the same way — noting that RLS set-equality over a capability's tables is
  `17-database-trust-model.md`'s, consumed here, not re-specified;
- **grants**, and this bullet's whole guarantee holds **only under `two-role`**, which is said here rather
  than twenty-five lines further down where an earlier draft put it: `has_column_privilege(<grantee>,
  <schema.table>, <column>, <privilege>) = FALSE`, because the guarantee is the REVOKE, and under
  `single-role` there is no second principal to revoke from and the whole bullet is vacuous. And `= false` alone is not enough, for two reasons both executed live. It reads
  **true** with no grant on the column when the privilege is held at table level, through `PUBLIC`, or through
  `INHERIT` membership in the owner role, and **unconditionally for a superuser** — every one of those was
  observed. So the check additionally asserts `pg_class.relowner <> <app role>`, which is invariant 77's second
  clause (*"it is not the owner of the money tables"*) and which nothing else in the corpus reads. That clause
  is not optional trimming: the owner read `has_column_privilege(...) = true` on the revoked column with no
  grant of any kind, because an owner does not need one.

**`session_replication_role` is the one this check cannot see, and it is named rather than papered over.** It
is a session GUC, not a catalogue fact, so a doctor connection that does not set it reads every trigger as
enforcing while a replication or migration session beside it has them all off. The check therefore also reports
`current_setting('session_replication_role')` **for its own connection** and says in its own message that this
is a property of one session and not of the database. That is a smaller claim than the others and it is written
as one.

**And the check is scoped over every schema the proof's table can live in, not `config.backofficeSchemaName`
alone.** `03-ledger-and-data.md` makes document placement a config choice and `08`'s invariant 33b puts money
tables in the tenant schema, so under `placement: 'tenant'` the triggers holding invariants 24, 46, 53 and 56 —
four of the fourteen §5 names — live in every `tenant_<uuid>` schema. A check bound to one `nspname` would
report *satisfied* without looking at one of them, which is verbatim the `audit_immutability_control` defect
this section cites as its motivation. Executed live: two schemas each carrying a trigger named `t_no_update`, a
lookup scoped to the first returned one row with `tgenabled = 'O'`, while the second sat at `'D'` and was
invisible. So `object.schema` is a field on the proof (§5.a), and the check resolves it per row: the literal
backoffice schema from config for a backoffice-placed table, and the full set of provisioned tenant schemas for
a tenant-placed one. Binding it from config rather than hardcoding `'backoffice'` remains right — the mistake
`audit_immutability_control.ts:29-32` explicitly documents avoiding — it is simply not sufficient on its own.

It is **observational**, and this is the one place the corpus must not round up. An object dropped at 02:00 is
refused by nothing; the doctor notices at the next run. Whether the engine could refuse its own `DROP TRIGGER`
is a question about event triggers and role topology, and it belongs to `17-database-trust-model.md`, which owns
principals and ownership — including the ruling that a `single-role` host makes the application **the**
owner, which is what makes the `relowner` clause above a `two-role` guarantee and nothing more. `17` §1.2 sets
`two-role` as the **default** and refuses boot when the probe disagrees; `single-role` is the acknowledged
relaxation, and an earlier draft of this sentence had those the wrong way round. Under `single-role` the clause
is true and vacuous, and it says so.

---

## 6. `L5` · The prose-numeral pass, and the exemption table that stops it being weakened

The README promises that the gate asserts *"every number written in prose equals the rows, or the numbering
coverage, of the table it counts"*. `checkCounts` compares `dataRows(block).length` to a number that lives in
`TRACEABILITY.md`. It never reads a sentence. Here is every drift that survives today, found by hand and
verified line by line against the pinned counts:

| Where | Written | Pinned | Declared phrase | Caught by `L5`? | Fixed |
|---|---|---|---|---|---|
| `15-maintenance-bombs.md` §1 heading | "The sixty-four bombs" | 66 | `bombs` | yes | the numeral is dropped: the heading is *"The bombs"* |
| `15-maintenance-bombs.md` honesty bound | "Sixty-four bombs is not the complete set" | 66 | `bombs` | yes | "Sixty-six" |
| `README.md` doc table, row 15 | "The 64 ways this design rots" | 66 | `ways this design rots` | yes | "The 66" |
| `README.md` doc table, row 14 | "the 19 risks" | 20 | `risks` | yes | "the 20 risks" |
| `README.md` doc table, row 16 | "The 74 operational items" | 80 | `operational items` | yes | "The 80" |
| `16-operational-checklist.md` §4 lead | "six numbered items and **eight** proofs" | 44 | `proofs` | yes | the numeral is dropped; the literal is the count and the section is a reading of it |
| `16-operational-checklist.md` `WAVE_GATES` row 1b | "All eight \`DB_GUARANTEE_PROOFS\`" | 44 | `DB_GUARANTEE_PROOFS` | yes | the numeral is dropped: *"Every row whose wave has landed"*, which is also the more correct gate |
| `README.md` doc table, row 8 | "All 77, each with the mechanism" | 142 | **none possible** | **no — see below** | the numeral is dropped: *"Every invariant"* |

The audit named four; there are eight. Every "yes" above was executed against the pass of §6.1 as a control
fixture, including both markdown shapes, and every one is caught.

**All eight are now corrected, and the last column is the record of how**, because this table is otherwise a
list of live defects that would read as still open. Four of the eight were fixed by **removing the numeral**
rather than by updating it, and that is a pattern worth naming: a prose count in front of a table that grows is
a maintenance bomb with a fuse the length of the next wave. `L5` catches a wrong number; it cannot catch a
right number that will be wrong in a month. Where the sentence does not need the count to say what it means,
the count comes out. Where it does, it stays and `L5` holds it.

**Two of the pinned figures in that table also moved during the integration pass**, which is the same lesson
one level up: `proofs` went from 12 to 44 and `invariants` from 87 to 142, because documents `17`–`23` landed
their rows. Both numbers are read from the counted blocks rather than transcribed here.

**The last row is struck from what this document claims to close, and the reason matters more than the row.**
`README.md:44` reads *"All 77, each with the mechanism that holds it."* There is no noun phrase in that
sentence — not `invariants`, not anything — so **no declaration can reach it**. An earlier draft declared
`invariants` as its phrase and asserted the row was closed; it was not, because `countClaims` finds nothing on
that line, no claim is found, no exemption is owed, and nothing turns red. Declaring `invariants` would also
have been wrong in a second, worse way: the pinned count `invariants | 87` counts **rows**, while every correct
sentence in the corpus counts **invariants** — `08:9` *"Eighty-five invariants"*, `08:163` *"for 85
invariants"*, `TRACEABILITY:57` *"the 85 invariants"* — and `TRACEABILITY:249` already says so in the count's
own description (*"invariant rows — 85 invariants, but 33 occupies three rows"*). Declaring `invariants` would
have made all three born red, plus `01:34`, `14:47`, `21`'s *"ten invariants"* and this document's own
*"fourteen invariants"*. That is `N13` exactly — the born-red-then-weakened failure §6.1 exists to prevent —
committed by the section that names it. So `invariants` declares `—`: **no prose form**, which is the corpus
saying, in the same table that pins the count, that this number is never legitimately written out in words.
`README.md:44`'s `77` is corrected by hand and named in the residuals; the door stays open on that one
sentence, and this document says so rather than claiming a pass it does not have.

### 6.1 Why the obvious scan is born red, and what to do about it

A scan for *numeral + noun* over this corpus is born red against a pile of sentences that are correct:

| Sentence | Why the number is legitimately not the pinned one |
|---|---|
| `01` L34: *"0 invariants against 14"* | the count of invariants `packages/billing` has today, and AI's count |
| `14` L47: *"the twenty-two invariants of the five designs"* | a different set — the invariants `X.1`–`X.5` introduce |
| `CLOSURE-RECORD` L10: *"seventy-one numbered points"* | deliberately the source's number; the corpus's is 73 |
| `TRACEABILITY` §2: *"§25 Migration inventory by wave: 39 stubs"* | a source section's own title, quoted |
| `18` L497: *"sixty-four hex characters"* | a digest width that happens to collide with a stale bomb count |

A gate born red over correct text is a gate that gets weakened by the first person it inconveniences. That is
`N13` — the invariant-30 clock scan would have been born red against 25 legitimate `Date.now()` calls — and it
is the failure `TRACEABILITY.md` §4 predicts for `grep -riE "pan|cvv"` matching `panel` and `company`. So the
pass is **scoped by declaration**, exactly as invariant 30's scan is scoped by module:

**`TRACEABILITY.md` §4 gains a `Prose` column.** Each pinned count declares the noun phrase(s) a numeral in
front of means *this table*, or `—` for a count with no prose form. `bombs` declares `` `bombs` `ways this
design rots` ``; `db-guarantee-proofs` declares `` `proofs` `DB_GUARANTEE_PROOFS` ``; `checklist-items`
declares `` `operational items` ``; `invariants` declares `—`, for the reason §6 gives. Nothing that is not
declared is scanned. A count with no declared phrase is not a hole: it is the corpus saying, in the same table
that pins the count, that this number is never written out in words.

**The pass is right-anchored on the phrase, and it normalises markdown first.** This is not a stylistic
preference; the obvious mould does not work, and the way it fails is the seventh inert-guard shape this repo has
already met — *checking the SOURCE where what fails is the RENDERING*. `ai_doc_counts_documented.spec.ts:79`
matches `` `\b([\w-]+)\s+(?:[a-z-]+\s+){0,2}${noun}\b` `` — a numeral, then up to two adjectives, then the noun,
scanning left to right. Run against this corpus's actual sentences it fails **two** ways, and both were
executed rather than reasoned about:

| Line | What the mould returns | Why |
|---|---|---|
| `16:73` `**eight** proofs:` | nothing | after the captured token the next character is `*`, not whitespace, so the required `\s+` cannot match |
| `16:379` ``All eight `DB_GUARANTEE_PROOFS` `` | nothing | a backtick sits between the numeral and the noun |
| `15:11` `## 1. The sixty-four bombs` | `"The"` | leftmost-match: `The` + the adjective window swallowing `sixty-four` + `bombs`. `"the"` is not a numeral, so no claim is found — **and this needs no markdown at all** |
| `16:73` after stripping markdown | `"items"` | the same swallow: `items` + `and` + `eight` + `proofs` |

So markdown normalisation alone would have fixed one drift and left the other three. The defect is the
**left-anchored adjective window**, which lets any word stand where the numeral should be. The pass is therefore
inverted: find the declared phrase, then read **backward** from it for the nearest numeral within a two-token
window. Normalisation strips code spans and emphasis only — `` ` `` and `*`, and **not** `_`, because `_` is a
word character in `DB_GUARANTEE_PROOFS` and stripping it silently unmatches every screaming-snake phrase (that
one is itself a control fixture; the first draft of this pass had the bug).

```js
const normalise = (line) => line.replace(/[`*]/g, '')   // NOT `_`
const WINDOW = 2                                        // tokens between numeral and phrase

function claimsFor(line, phrase) {
  const text = normalise(line)
  const re = new RegExp(`\\b${escapeRe(normalise(phrase))}\\b`, 'gi')
  const out = []
  for (const m of text.matchAll(re)) {
    const before = text.slice(0, m.index).trim()
    if (before === '') continue
    for (const token of before.split(/\s+/).slice(-WINDOW).reverse()) {
      const n = numeralOf(token)              // digits, or a WORDS lookup incl. hyphenated compounds
      if (n !== null) { out.push(n); break }
    }
  }
  return out
}
```

`WINDOW = 2` is the whole scoping decision and it is a measured one, not a guess: at 2, *"six numbered items and
**eight** proofs"* still resolves to 8 (the numeral is the second token back) while *"section 4 of the plan
lists the bombs"* stays silent; at 3 the second sentence fires falsely on `4`. The value lives in
`src/constants.ts` as a `DEFAULT_*` / `MAX_*` pair like every other bound (§10).

**`TRACEABILITY.md` gains a §4b, the exemptions.** A sentence that legitimately writes a different number in
front of a declared phrase — the closure record's *"seventy-one points"* is the archetype — takes a row:
`file` · `line` · `phrase` · `number` · `records` · `reason`. The exemptions are audited **in both directions**,
and the mould is `scripts/check-ai-invariant-10.mjs:216-243`, whose three rules transfer intact plus a fourth
this corpus needs:

1. a reason shorter than `DEFAULT_LEDGER_EXEMPTION_REASON_CHARS` is red. **The floor is 20**, and the citation
   is `16-operational-checklist.md:37` item 6, *"Allowlist with a reason of ≥20 characters, and an obsolete
   entry is red"*. An earlier draft used 40, justified it by *"two numbers for one rule is how the rule becomes
   ambiguous"*, and attributed the rule to `00-foundation.md` item 6 — which is *"The coverage floor is a floor,
   not the gate"* and states no reason-length rule at all. Both halves were wrong: 20 is stated five times in
   this bundle (`16:37`, `17:316`, `21:49`, `21:255-256`, `09:106`) and 40 nowhere, so picking 40 *created* the
   ambiguity the sentence warned against, on a citation that does not exist. 40 is the live value in the AI
   guard next door; it is not this corpus's rule, and a threshold justified by a citation to the wrong document
   is a threshold with no source;
2. an exemption whose file no longer exists is red — *"drop the exemption, or fix the path if the module moved"*;
3. an exemption whose **own line** no longer makes the claim it excuses is red, because *"a standing exemption
   re-admits whatever moves in next"*;
4. **an exemption that RECORDS a foreign line is red once that foreign line stops making its claim.** This is the
   rule the corpus needs and the AI guard does not, and it exists because rule 3 alone cannot police a document
   that quotes drift. An exemption row for `23`'s own drift table stands over a line in `23` that literally reads
   *"The sixty-four bombs"* — and always will, because it is a quotation. Correcting `15:11` to *"sixty-six"*
   kills `15`'s exemption and leaves `23`'s untouched and still claiming, so the drift table could go stale with
   every gate green. So a row that quotes another line names it in a `records` field (`file:line`), and rule 4
   re-evaluates **that** line: the day `15:11` is corrected, `23`'s exemption fails too. Rule 4 is what makes
   §6.2's keystone sentence true; without it that sentence is prose.

Without rules 3 and 4 the exemption table becomes the place drift hides, which would leave the corpus worse than
before: an unchecked number is at least visibly unchecked, while an exempted one reads as reviewed.

### 6.2 Three mechanical details that decide whether it works

**Markdown is normalised before matching, and the phrase is normalised with it.** §6.1 has the rule and the
evidence; it is repeated here only because it belongs on the list of things that decide whether the pass works
at all, and the earlier draft's list of "two mechanical details" did not include it. Two of the eight drifts —
the two that are `F14`'s entire evidence — are invisible without it.

**The number-word table must be extended, and it lives in one place.** `ai_doc_counts_documented.spec.ts:43-71`
covers zero through twenty-five plus thirty. This corpus writes *sixty-four*, *seventy-one*, *seventy-two*,
*thirty-seven* and *eighty*, and the drift the audit found is spelled out rather than written in digits in two
of its three occurrences. A `WORDS` table that stops at thirty would find the README's `64` and miss the
heading's `sixty-four` — a pass that catches the easy half of a defect and reports green is worse than none.
The extension is mechanical and, crucially, **it is not a copy**: rather than transcribe the AI spec's table
into a second numeral parser — the drift §2 uses as its central cautionary tale — the pass carries a table of
nineteen units and eight tens and composes hyphenated compounds from them, which is smaller than the list it
would otherwise duplicate and covers `1…99` exactly. Above 99 there is no entry and `numeralOf` returns null;
a spelled-out numeral above the ceiling is a **failure**, not a skip, for the reason §10 gives.

That the two tables now differ is deliberate and is the honest half of this: the AI spec's `WORDS` is a flat
`Record` over its own corpus's vocabulary and stays that. Two parsers would be the defect; one parser that is
not the AI one, with the AI one left alone, is a boundary. If a later wave wants them single-sourced, the
sharing has to go through a real module, and no `scripts/*.mjs` in this repo imports a `.ts` today (§10).

**The pass runs over every `.md` in the folder, including this one, and this one is born loudly red.** A
meta-gate that exempts itself is the first thing a reviewer should distrust, and the cost of that is paid here
rather than waved at. Every numeral this document writes in front of a declared phrase is a **quotation** — of
a live drift in §6's table, of the mould's failure modes in §6.1, of a control fixture in §6.2 — and each one
takes a §4b row whose `records` field names the foreign line it quotes (`15-maintenance-bombs.md:11`,
`16-operational-checklist.md:73`, `:379`) or, for the synthetic fixtures, names the fixture as its own source.
The rows are enumerated by the integrator once the seven documents merge and the line numbers are stable; this
document deliberately does not write their count, because a transcribed total inside the document the pass
scans is the drift the pass exists to catch.

The day one of those drifts is corrected, its exemption here fails **rule 4** — not rule 3, which tests this
document's own line and would pass forever, because a quotation goes on quoting. That is the control fixture
and the ledger of open drift being the same object, and it is an arrangement rule 4 makes real; an earlier
draft claimed it on rule 3 alone, where it did not hold. One quotation needs no exemption at all and is left in
on purpose: `` all **12** `DB_GUARANTEE_PROOFS` `` states the pinned number correctly, so the pass reads it,
compares it, and stays green — which is the calibration `08` asks for when it says a scan that has never been
green over correct text is a scan nobody has calibrated.

**Control fixtures**, in the shape `check-traceability.mjs --self-test` already uses (a `run(fail)` closure and
an `expect` regex). Every one below was executed against the pass as specified before being written down:

| Fixture | Expects |
|---|---|
| `The sixty-four bombs` over a block of 66 rows | `/says 64 .* block holds 66/` |
| `**eight** proofs:` over 12 rows — **the emphasis shape** | `/says 8 .* block holds 12/` |
| ``All eight `DB_GUARANTEE_PROOFS` `` over 12 rows — **the code-span shape** | `/says 8 .* block holds 12/` |
| `the **twenty bombs** shipped` over 66 rows — **a bolded phrase** | `/says 20/` |
| `all **12** `DB_GUARANTEE_PROOFS`` — digits inside emphasis | no error |
| `the maintenance bombs each carry a gate` — no numeral | **no** error |
| `section 4 of the plan lists the bombs` — numeral outside the window | **no** error |
| a phrase whose count declares `—` | **no** error |
| a claim exempted with a 12-character reason | `/reason/` |
| an exemption whose own line now states the correct number | `/no longer/` |
| an exemption whose `records` line now states the correct number | `/no longer/` |
| a spelled-out numeral above the ceiling (`one-hundred`) | `/ceiling/` — a failure, never a skip |

The last three are the ones that matter most: they are the fixtures for the exemption table and for the
ceiling, and a gate whose escape hatch has no control fixture has an escape hatch.

**One artifact of running this over a markdown table, observed rather than predicted.** §6's drift table puts
the pinned number in one cell and the declared phrase in the next, so `| 66 | \`bombs\` |` reads, across the
pipe, as a numeral two tokens before the phrase — and the pass finds a *correct* claim there and passes it.
Every row of that table therefore produces one red (the quoted drift) and one green (the pinned column) on the
same line. It is harmless, because the spurious claim is always right by construction: the number it reads is
the pinned number. It is written down anyway, because the reviewer who runs the pass will see it and should not
have to work out whether it is a bug.

**And the anti-vacuity floor**, copied from the same spec: the pass counts the claims it found and fails at
zero for any declared phrase. Deleting the sentence is not how a count is fixed.

The gate id is `doc-count-bidirectional`, which **already exists** in `GATE_IDS` with the floor *"how many
prose numbers were compared against their table"*. It does not need a new one; it needs the pass that makes it
true. No second gate id is added here.

---

## 7. `L6` · The direction nobody checks: a file on disk that no row claims

`checkDocuments` walks ledger → disk. Nothing walks disk → ledger, and the run at the top of this document
prints the consequence as a statistic rather than as a failure: *"21/21 claimed documents present, 27 files in
the folder"*. The two halves of that line disagree and the gate does not care. The unclaimed files are the
sibling documents being written alongside this one, which is precisely when the hole matters, because a
document that is never registered is a document no count, no identifier inventory and no provenance rule ever
reaches.

The transcript at the top of this document was taken before this file was saved. Running the gate again after
saving it prints `28 files in the folder` against the same `21/21`, still PASS. A document that exists to bind
the corpus to its mechanisms was itself invisible to every gate in it, from the moment it was written, and the
only reason that is known is that the number moved in front of a reader. That is the argument for `L6` in one
paragraph, and it is not a hypothetical.

`checkInventory` closes it. `readdirSync(HERE)` minus a declared ignore list must equal the documents table,
set-for-set:

- reading zero files is a failure, not a pass — the rule `scripts/lib/tracked-files.mjs:75-81` already enforces
  for every tracked-file guard, and it must be restated here because this corpus is **untracked**, so the
  tracked-file helper would return zero for it and the guard cannot borrow that door;
- the ignore list is a table with reasons, audited by the same three rules as §6.1's exemptions, so an entry
  for a file that is gone is red;
- the floor **asserts** `files walked == files claimed + ignored`, red on gap, and both greater than zero — the
  `GATE_IDS` shape, not two printed integers a reader is trusted to compare.

Control fixture: a directory listing containing `24-unclaimed.md` against a documents table that does not name
it, expecting `/unclaimed/`; and an ignore entry for a file not present, expecting `/no longer/`.

---

## 8. Where this gate runs, and why it is worth nothing until it does

`check-traceability.mjs` is on **no chain**. Grepping `scripts/check.mjs`, the root `package.json` and
`.github/workflows/ci.yml` for `traceability` or `conto` returns nothing. It runs when someone remembers, which
means every green in this document's argument is conditional on a habit.

That is the same defect `scripts/check-optional-tiers-in-ci.mjs` exists for, and its preamble states the case
better than a paraphrase: the AI chaos tier *"was added to the root chain and never to the workflow, so for the
whole of its life it ran only on a maintainer's machine and the CI step it was supposed to be part of went
green without it. Nothing could notice, because a list nobody compares is not a list, it is two lists."*

**There are two blockers, and an earlier draft reasoned about the smaller one.** It argued only that the folder
is untracked, so a guard added to the chain today would fail for everyone on a fresh clone. That is true and it
is the easy half. The blocker that decides the design is inside the script this document quotes line by line:
`main()` resolves its sources from `--sources=`, `CONTO_DESIGN_SOURCES`, or `~/.claude/plans`, and when a source
is unreadable it prints *"A coverage check that cannot see the source cannot claim coverage"* and
**`process.exit(1)`** — before any check runs. `TRACEABILITY.md` says those sources *"are frozen and live outside
this repo"*. So committing the folder does not make `--coverage` runnable in CI; it makes it **permanently red
on every fresh clone**, and the only ways out are shipping the two Spanish plan files into the repository or an
env-conditional skip, which is the inertness §8 exists to denounce.

Both halves were executed rather than assumed. `node check-traceability.mjs --self-test` runs green with no
sources at all (*"self-test: 16/16 controls behaved as specified"*) because the self-test branch returns before
the source gate. `CONTO_DESIGN_SOURCES=/nonexistent node check-traceability.mjs --coverage` prints the failure
above and stops.

That split is the answer, and it is what the sequence has to say:

1. the folder is committed (README open decision 1, the user's);
2. **in the same commit**, `check-conto-design.mjs` joins the `GUARDS` array in `scripts/check.mjs` and its CI
   step, chaining **only the source-independent checks**: `check-traceability.mjs --self-test`, plus `L1`–`L7`
   and the `L5`/`L6` passes, every one of which reads the corpus and the package and never the plans;
3. **`--coverage` does not join the chain.** It stays a maintainer target (`npm run conto:coverage`), because
   what it measures is coverage of two files that are not in the repository and cannot be. It is run by whoever
   holds them, at a merge that changes the split;
4. `check-optional-tiers-in-ci.mjs`'s table gains the row that pins step 2 in both directions, and a second row
   that pins step 3 as a declared non-CI target — the same mechanism that exists so a tier cannot be on the root
   chain and absent from the workflow.

**The gap this leaves is named rather than closed:** structural coverage of the sources is checked by nobody on
CI. Line-range tiling, provenance and the source line totals go unverified between maintainer runs. That is a
smaller gap than the one that exists today, where *nothing* runs, and it is a real one — the alternative is an
env-conditional skip that reports green when it checked nothing, which is the exact shape §8 was written
against. Doing 1 without 2 is the state that produced this document.

---

## 9. The invariants this document adds

These were placeholders `NEW-23-a` through `NEW-23-i`; the integration pass assigned them **132–140**, and
under `D7` they are never renumbered and never reused.

| # | Invariant | Held by | Tier |
|---|---|---|---|
| 132 | **Every invariant has exactly one `INVARIANT_LEDGER` row** declaring its tier, its artifacts and its specs, and every declared path exists on disk | total `Record<InvariantId, InvariantBinding>` + `L3` existence walk with two disagreeing floors | **2 · compile** + **4 · scan** |
| 133 | **`INVARIANT_IDS` equals the invariant table's first cells, member for member and in order** | `L1`, both directions, with a control fixture per direction | **4 · scan** |
| 134 | **Every engine-tier invariant names a `DB_GUARANTEE_PROOFS` row**, every proof proves an engine-tier invariant, and a null proof is legal only while its wave is still ahead | `L2` + the wave comparison, so the excuse expires on a date rather than on a decision | **2 · compile** + **4 · scan** |
| 135 | **The invariant table's `Tier` cell parses into exactly the set of tiers its ledger row declares** | `L4`, set equality over parsed `**<ordinal> · <name>**` tokens, never a regex over prose; an unparseable cell is a failure | **4 · scan** |
| 136 | **Every numeral written within two tokens before a declared noun phrase equals the rows of the block it counts**, or carries an exemption with a written reason; an exemption is red once the line it records — its own or a foreign one — stops making the claim | `L5` + the §4b exemption audit in both directions, all four rules + the anti-vacuity floor + markdown normalisation with a control fixture per shape | **4 · scan** |
| 137 | **Every file in the corpus folder is claimed by the documents table or by a reasoned ignore row**, and a run that read zero files is a failure | `L6` set equality + the empty-corpus refusal | **4 · scan** |
| 138 | **Every landed engine-tier guarantee names the catalogue object that holds it, in the shape that catalogue actually uses**, and a proof without one does not compile | required `object: ProofObject` on `DbGuaranteeProof` — a tagged union, because a grant has no name and is identified by `(grantor, grantee, privilege)` | **2 · compile** |
| 139 | **Every doctor check names a spec that exists on disk**, and every `doctor` id a ledger row cites is a `DOCTOR_CHECKS` key | required `spec` on `DoctorCheckSpec` + `L7`, floored at `specs resolved == Object.keys(DOCTOR_CHECKS).length` | **2 · compile** + **4 · scan** |
| 140 | **An engine-tier row's missing proof expires on a wave rather than on a decision** | `L2`'s wave comparison over the declared `WAVE_ORDER`, floored at `excuses expired == 0`, with a wave-`1a` row evaluated at the wave-2 gate as its control fixture | **4 · scan** |

**None of these can be retrofitted cheaply, and none of them is un-retrofittable in the sense
`08-invariants.md` uses**, which is worth saying plainly because the list of six that cannot be retrofitted is
about money already written. Nothing here touches a row. The cost of arriving late is different and smaller: it
is the corpus having accumulated bindings nobody wrote down, so the first run of `L1` and `L3` is a long red.
That is a day of work, not a data migration over money — and it is why the ledger belongs in wave 0, where the
invariant table has 87 rows and almost every one of them still points at nothing.

---

## 10. Configuration and constants

This document introduces **no host-tunable threshold and no config key**, and the absence is deliberate rather
than an omission: everything here is a build-time gate, and a gate a host can lower is not a gate. Three
constants exist, all in **`src/constants.ts`** — the house location, per the repair round's ruling;
`src/isthmus/` holds guard registries, which is where §2's ledger goes and not where a numeric bound goes — as
`DEFAULT_*` / `MAX_*` pairs, all carrying *"Not host-tunable"* in their JSDoc:

| Constant | Default | Max | What it bounds |
|---|---|---|---|
| `DEFAULT_LEDGER_EXEMPTION_REASON_CHARS` | **20** | 200 | the shortest reason an exemption or ignore row may carry, in §6.1 and §7. 20 is `16-operational-checklist.md:37` item 6's rule and the number this bundle states five times; see §6.1 rule 1 for why an earlier draft's 40 was wrong twice over |
| `DEFAULT_LEDGER_NUMERAL_WINDOW` | **2** | 8 | how many whitespace tokens may sit between a numeral and the declared phrase it counts. Measured, not chosen: at 2 the corpus's real drifts all resolve and *"section 4 of the plan lists the bombs"* stays quiet; at 3 that sentence fires falsely |
| `DEFAULT_LEDGER_NUMERAL_WORD_CEILING` | 99 | 999 | the largest spelled-out numeral the pass parses; above it the corpus writes digits, and a claim above the ceiling written in words is a **failure**, not a skip |

**One name per rule.** An earlier draft called the first constant `MIN_EXEMPTION_REASON_CHARS` in §6.1 and
`DEFAULT_LEDGER_EXEMPTION_REASON_CHARS` in §10 — two names for one threshold, in the document whose subject is
what happens when one fact is written down twice.

**The `MAX_*` values, honestly.** `00-foundation.md` §5 item 8 requires every numeric bound to be a
`DEFAULT_*` / `MAX_*` pair *"with the `MAX_*` imported into `validate_config.ts`"* and asserted. There is no
config key here for `assertBoundedInteger` to bound, so on the letter of the convention these `MAX_*` values
have no consumer — and a `MAX_*` with no consumer bounds nothing and satisfies only the shape of the rule. That
was true of the earlier draft and it is stated rather than dressed up. What it buys instead is one real
consumer: the guard asserts its own three defaults against their maxima at start-up and refuses to run if a
future edit puts one out of range, which is a smaller claim than `validate_config.ts` makes and is the largest
one available to a gate with no config surface. If conto later exposes any of the three, the `MAX_*` moves to
`validate_config.ts` and the pair becomes the convention's real shape.

**How the pass gets its numbers on day one, plainly.** An earlier draft claimed *"No threshold is a literal in
a scan. The prose pass reads both from the constants module."* That is unimplementable as specified and it is
withdrawn. The pass is a `.mjs` guard beside an untracked design folder; the constants are a TypeScript module
in `packages/conto`, which does not exist until wave 0; **no `scripts/*.mjs` in this repository imports a
`.ts`**, and the nearest precedent, `check-ai-invariant-10.mjs:219`, hardcodes its `< 40` in the script. So:
until wave 0 lands, the three numbers are **literals at the top of the guard**, in one `const` block with the
table above quoted beside them. When `packages/conto/src/constants.ts` exists, the guard reads them from a
generated `constants.json` emitted by the package build — the only mechanism in this repo that gets a `.ts`
value into a `.mjs` guard — and a fourth control fixture asserts the JSON and the guard's fallback agree, so
the day the generation breaks is a red gate rather than a silent revert to stale literals. Two numbers in a
guard for one wave is a small debt; a sentence claiming they came from somewhere they cannot come from is the
kind of claim this document exists to stop.

---

## Fail postures

| Path | Posture | Why |
|---|---|---|
| An invariant with no `INVARIANT_LEDGER` row | **closed** — it does not compile | the `Record` is total over the pinned union |
| An engine-tier row with no proof and no dated reason | **closed at build**, not at compile | the type cannot express it: `reason?: string` is a plain optional, so `{ tier: ['engine'], proof: null }` with no reason **does** compile. `L3`'s scan is what refuses it, and the same is true of `tierReason?` and `runbook?`, whose required-when semantics only a scan can carry |
| An engine-tier row whose reason has outlived its wave | **closed at the wave gate** | the comparison is `wave ≤ merging wave`, derived, never transcribed |
| A spec path that was renamed | **closed at build time, silent at runtime** | `L3` is a scan; nothing about it reaches a request |
| A prose numeral in front of an undeclared phrase | **open, deliberately** | scoping by declaration is what stops the pass being born red and then weakened (`N13`) |
| A prose numeral in front of a declared phrase, inside emphasis or a code span | **closed** | the line is normalised before matching, with a control fixture per shape |
| A spelled-out numeral above the word ceiling | **closed** — a failure, never a skip | a silent skip above a ceiling is the inert-guard shape this document is about |
| An exemption whose own claim was since corrected | **closed** | rule 3 of the exemption audit; without it the exemption table is where drift hides |
| An exemption that quotes a foreign line since corrected | **closed** | rule 4 and its `records` field; rule 3 alone cannot police a document that quotes drift |
| `README.md:44`'s *"All 77"* | **open, and named** | the sentence contains no noun phrase, so no declaration reaches it; corrected by hand, listed as a residual |
| A corpus file no table claims | **closed** | `L6` set equality, with an empty read counting as failure |
| A doctor check with no spec on disk | **closed** | `spec` on `DoctorCheckSpec` + `L7`, floored against the Record's key count |
| An engine object **disabled** rather than dropped, by `DISABLE TRIGGER` or by `ENABLE REPLICA TRIGGER` | **recorded** | the doctor asserts `tgenabled IN ('O','A')` (`17` §2.4's predicate, which is what makes the replica case visible), `convalidated`, `indisvalid AND indisready AND indislive`; presence alone was the earlier draft's defect, and `<> 'D'` was the repair's |
| An engine object turned off by `session_replication_role` | **open** — reported for the doctor's own session only | it is a session GUC, not a catalogue fact; no catalogue query can see another session's |
| An engine object dropped in production | **recorded** — the doctor notices at the next run | a doctor check reports, it does not refuse; the refusing version is `17`'s question |
| The source-coverage half of `check-traceability.mjs` | **open, and named** | `main()` exits 1 without the plans, which live outside the repo; §8 keeps it off the chain rather than skipping it green |
| The whole gate, before it joins `npm run check` | **open** | it is on no chain; §8 is the sequence that closes it, and step 1 is the user's |

## What this does not buy you

**It does not make a mechanism correct.** `L3` proves a spec file exists at a path. It cannot prove the spec
asserts anything, that it is not `.skip`ped, or that its assertion is the invariant's. That gap is covered
elsewhere by the floors — the emission matrix, `db-guarantee-mutation`, the chaos spec-count floor — and this
document is what makes those floors' denominators come from somewhere other than themselves. It is one link in
that chain, not the chain.

**It does not decide the tier.** Nothing computes whether a tier drop was necessary, and §3 no longer pretends
a mandatory string on sixty rows would have. A row declaring `tier: ['scan']` over a guarantee Postgres could
hold with a `CHECK` compiles and ships, and the only thing standing behind it is a reviewer. On a `prose`-only
row the obligations are real (`tierReason` and a `runbook` whose anchor is existence-checked) and the volume is
small enough that a reviewer reads every one; between `engine` and `scan` there is no mechanism at all, and
saying so is the honest version of what the earlier draft claimed.

**It does not read prose.** `L4` compares a set of tokens in a dedicated column, not an argument. A row whose
Tier cell reads `**1 · engine**` beside a *held by* cell reading *"a trigger we will write"* passes `L4`
cleanly, and is caught — if at all — by `L2` demanding a proof for an engine-tier row, not by anything that
understood the sentence.

**And it does not prove a doctor check works.** `L7` proves a spec file exists at the path a doctor row names.
It cannot prove that spec fires the check, that it is not `.skip`ped, or that the check would go red on a real
inert binding. That is the same limit `L3` has, one table over.

**And it proves nothing about the source plans.** `TRACEABILITY.md`'s own limit stands unchanged: structural
coverage of the sources is not evidence that an argument survived translation.

## Blast radius

**`16-operational-checklist.md`** carries two literals this document reshapes, and it is not the only document
reshaping them. `DbGuaranteeProof` gains `wave` and `object: ProofObject`, its `kind` union gains `'not-null'`,
`'foreign-key'` and `'policy'`, and its `expect` stays `PgErrorCode` — and `17`, `18` and `21` are moving the
same type concurrently (`17` contributes `'policy'` rows and a second literal for row-count outcomes, `18`
contributes five rows and the two `kind` members, `21` contributes rows and asked for the field this document
names `object`). §5.a is the single ruling; the integrator applies one diff to one type, not four.
`DoctorCheckSpec` gains `spec`. An earlier draft said *"two literals outside this document change"* and named
this document as the only one moving them; that was stale on both counts.

**`DOCTOR_CHECKS` and its pinned count.** This document adds one row. `17` alone adds five, and `21` adds
several more. The count is pinned at 15 today, so the merged total is the integrator's to compute — this
document deliberately does not write the arithmetic down, because a transcribed sum in a document that cannot
see the other six is exactly the drift §6 is about. What is certain is that the count **moves**, which is the
pass of §6 firing on its own author on day one, and the correct outcome.

**`08-invariants.md` gains a fourth `Tier` column across 87 rows.** It changes no row, no id and no count, and
it is the one edit here that touches a document this bundle calls settled — so it lands as a single mechanical
commit with the scan in it, never spread across waves, because a half-columned table would make `L4` red for a
reason unrelated to any invariant.

**`TRACEABILITY.md` is in the blast radius, and an earlier draft left it out.** Three edits, and they compound.
§4 gains the `Prose` column (§6.1) and a new §4b for the exemptions. §7's documents table has to grow from 21
rows to 28, which moves `count:documents`, invalidates §1's prose *"21 files: 20 markdown and 1 `.mjs`"* — a
sentence the pass of §6 will itself flag once `documents` declares a phrase — and forces seven new §2b derived
declarations, because `checkProvenance` fails a document that is neither claimed by a line range nor declared
derived. That last one is not optional: the seven repair-round documents claim no source range, so without §2b
rows `checkProvenance` is red for all seven.

The reach beyond the corpus is `scripts/check.mjs` and `ci.yml` in §8's step 2, and that is a three-file edit
whose guard (`check-optional-tiers-in-ci.mjs`) fails hard if two of the three are done — which is the same
"three edits ship in one commit" shape `10-testing.md`'s blast radius already describes for `X1`.

## Honesty bound

**A total `Record` catches a missing row. It cannot catch a missing kind, and here the kinds are the tiers.**
`INVARIANT_LEDGER` is total over `InvariantId`, and `InvariantId` is pinned to the document, so a missing row
and a missing id are both red. What no mechanism in this document can notice is a *sixth* way a guarantee gets
held — a runtime assertion on a request path, an operator alarm, a contractual control at a provider — arriving
in the world and being filed under one of the five because five is what the union offers. That is exactly how
Invariant 14 went unproven: the `kind` union of `DB_GUARANTEE_PROOFS` had no member for a unique constraint, so
the guarantee had nowhere to sit and its absence looked like completeness.

Three things are done about it, and none of them is a fix. Two of the three were sentences with nothing behind
them in an earlier draft, and both now have a field or a floor: the per-tier census is a `Record<EnforcementTier,
number>` that §4's floor list carries, printed every run and asserted to sum to `INVARIANT_IDS.length`, so a
growing number of invariants held by procedure is a number that grows rather than a table nobody totals; and
`runbook` is a real member of `InvariantBinding`, required on a `prose`-only row and existence-checked, so the
weakest tier is the most documented, which is the inverse of how it usually goes. The third stands as it was: a
cap on prose-tier rows was considered and **rejected as theatre**, because a ceiling on a self-declared field is
satisfied by relabelling. That rejection is also what forced §3 to shrink the `tierReason` mandate — a mandatory
free-text field on sixty rows is satisfied by relabelling in exactly the same way, and a document cannot refuse
one and require the other.

**The wave-gate half of `F14` was refuted and is not designed for here.** `WAVE_GATES.mustBeGreen` is
`readonly GateId[]`; the markdown column is a rendering, so *"All eight"* could not have merged wave 1b with
four guarantees unfired. It is a stale sentence a human transcribing the gate would copy, which is a real defect
of a different size, and §6 is scoped to that size.

**And `F27` was refuted outright.** No `MATERIALISED_MONEY_COLUMNS` literal is specified here, because the
column the finding's chain rests on does not exist and is not planned. What survives is the general lesson in
§2, applied to `InvariantId` rather than to a column list.

**`F22`'s second half is closed only for paths already written down, and that is worth saying flatly.** `L3`
asserts that every path already in the ledger resolves on disk. Nothing derives the *expected* artifact set from
anywhere else, so an invariant whose scan was never written is satisfied by `spec: []` plus a reason, and that
reason is checked for existence and never for expiry — unlike the engine-tier reason, which `L2` now dates
against `WAVE_ORDER`. The scan-held invariants `F22` names — 11, 16, 30, 36, 48, 64 and 71 — sit in exactly that
hole. The reason the engine-tier fix does not transfer is that a database guarantee has a second source to be
compared against (the migration that creates the object, and a proof row that fires against it) while a scan has
none: nothing in this repository can say what scans *ought* to exist. Dating the scan reasons the same way would
be the honest partial answer, and it belongs to the wave that writes the scans, not to this document, which
would otherwise be inventing a deadline for work it does not specify.

**Two prose drifts stay open, named.** `README.md:44`'s *"All 77"* has no noun phrase for any declaration to
reach (§6), and `TRACEABILITY.md` §1's *"21 files: 20 markdown and 1 `.mjs`"* becomes wrong the moment the seven
repair-round documents are registered. Both are corrected by hand in the same commit as the ledger; only the
second gets a gate behind it afterwards, and only if `documents` declares a prose phrase.

**The largest limit is still the one in §8, and it grew.** Nothing in this document runs until someone runs it,
and every green above is conditional on a command a human remembers to type — until this folder is committed and
the guard joins the chain, which is a decision the user owns and which no mechanism in this bundle can make for
them. What §8 now also concedes is that even after that decision, one half of `check-traceability.mjs` stays off
CI permanently: `--coverage` reads two source files that live outside this repository, and a check that cannot
see its sources is either red on every fresh clone or skipped green. Choosing "off the chain and named" over
"on the chain and conditional" is the least dishonest of three bad options, not a fix.
