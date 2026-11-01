# Decision, 2026-11-01: where an anchor may point, and the two subjects SCP-04 was still owed

This record lands before SCP-04's code and exists because three questions had to be answered before a
line of it could be written. The user answered all three the same day, and this is what the answers
cost and what they bought. The code itself, the brand, the mint, the adapter's refusal, the scan and
its specs, is the commit after this one.

The occasion was narrow. SCP-04 carries five anchors, and three of them named paths this tree does
not have: the adapter the carry landed under `isolation/unpublished/`, a guard directory that does not
exist, and a tests directory the layout guard refuses. Measuring the one anchor turned up the class.

## 1. The three answers

**The anchor class, taken whole.** The user chose to re-point the entire class rather than SCP-04's
three rows, which is the more expensive of the three options offered and the only one that leaves no
second discovery for a later wave.

**SCP-04's scan gains `db.connection(` as a second subject**, which answers `06-isolation.md` section
7's decision 9 by taking its recommendation, with the price measured before the choice and accepted:
the ledger admitting the legitimate sites is nearly all declaration.

**ABI-03's allowlist takes `TransactionClientContract`**, which answers that section's decision 6,
and the reading its own text left ambiguous is settled rather than worked around.

## 2. The class, measured before it was named

Eighty-three anchors are declared in this bundle. Twenty-three name a path that exists, and sixty
name one that does not, which is the ordinary state of a design whose waves run to ten: an anchor is
written when its wave is planned. What nothing in the repository could tell apart was an anchor whose
wave has not come from an anchor that names a place nothing would ever read. **Observed** on
2026-11-01, over the eighty-three:

- **Eleven `scan` anchors named `packages/sol/scripts/`.** That directory does not exist, and if it
  did, nothing would run what is in it: `scripts/check.mjs` walks exactly one directory, the one
  holding `scripts/guards.register.mjs`, and it fails on a `.mjs` there with no register row. So each
  of the eleven would have landed a guard outside every gate, which is the one form of inert guard
  that is invisible at the declaration rather than in the guard's own body.
- **Nine `spec` anchors named a directory under `tests/` that the layout guard refuses.** The
  authority is `packages/sol/tests/helpers/guarantees.ts`, five `as const` arrays that
  `tests/helpers/guarantee_tree.ts` uses to refuse any other directory. Four named a top-level
  directory that is not one of the five admitted, one named `egress` as a guarantee, one named
  `mutants` as an architecture tier, and three dropped the tier that selects the runner.
- **One `choke` anchor named a file that is landed one directory away**, SCP-04's own, the adapter at
  `src/isolation/unpublished/tenant_adapter.ts`.

Rules 2 and 3 of `check-anchors.mjs` reported every one of the twenty as ordinary declared debt,
because to a gate that asks only whether the file is there, a path no runner reads and a path whose
wave has not come are the same absence.

## 3. What was built, and the one case that was a real disagreement

`check-anchors.mjs` gains rule 6, which is `23-invariant-anchors.md`'s new ANC-08. It reads the two
authorities rather than restating them, which is the whole of why it is worth having: the guard
directory is derived as the directory holding the register, so the rule follows the register if it
moves, and the taxonomy is parsed out of `guarantees.ts`, so there is one spelling of it in the
repository. Where neither authority is in the scanned tree, which is every tree before wave 1 and
every fixture of the gate's own self-test, the rule says nothing, because an authority that is absent
contradicts nothing. `scripts` joins the gate's tool roots in the same change, since an anchor under a
root the walk never enters is reported as a file the scan did not reach.

Nineteen anchors were then re-pointed mechanically, and the targets were derived rather than chosen.
The eleven guards go to the register's directory. Each spec goes where its own block already says its
guard lives: EGR-01 and MTR-07 name the fault-injection tier in their `*Guard.*` fields, CTR-01 names
a `dependencies` spec and goes to the boundaries tier, SCP-05 names the unit tier and goes to the
security guarantee, CFG-05's five boot refusals go to the behaviour guarantee, and SCP-04's spec goes
beside SCP-01's, which landed at `tests/@guarantees/isolation/unit/` in `3f1a8dc`. The twentieth row
is SCP-04's adapter choke, re-pointed to the file the carry landed.

Thirteen invariant bodies moved on nothing but an anchor path, and none of them carries an entry in
`invariant-bodies.hash.json`'s `editorial` list. That is deliberate and it is the one place this
change spends the ledger's own rule rather than following it: the reason is a single class, written
here once, and thirteen copies of one sentence in a file whose rows the gate does not read after the
hash is rewritten would be thirteen rows with no reader. The ledger's diff for this commit is the
row shape changing for all 139 blocks anyway, which is finding 7's repair, so the record is where a
reviewer has to look and the `editorial` list would not have helped them.

**The twenty-first was not a re-point, and it is the finding worth keeping.** CFG-05's mutant anchor
names `tests/@architecture/mutants/CFG-05.mjs`, and `19-verification.md`'s VRF-02 declares that the
mutant corpus lives in exactly that directory. The taxonomy did not admit it. So two authorities
disagreed, and re-pointing the anchor would have resolved that disagreement silently and against the
document that owns the corpus. The taxonomy now admits `mutants`, with the reason written where the
array is, and the anchor did not move.

## 4. Decision 9, and what a large ledger is worth

The route a raw `db.connection(name)` opens presents no scope to anybody, so SCP-01's horizon has
nothing enforcing it there. The audit of 2026-09-14 counted sixty such lines in the old tree. Here,
judged by the TypeScript token stream over 312 production modules rather than by line grep, which
matters because `src/testing/factory.ts` splits two of them across a newline, `.connection(` has
**thirty-five** call sites and `.transaction(` has **three**. The three are the same three the
invariant measured in the frozen tree, at the paths the carry gave them. Of the thirty-five, sixteen
are in `src/isolation/`, and ten of those are the driver seam and the two adapters that IMPLEMENT the
choke; of the nineteen outside it, ten are the doctor's checks reading the central connection.

So the ledger that admits them is almost all legitimate, and a ledger like that weakens what a red
run means. The user took it anyway, against leaving the route unwatched until wave 4, because of what
it does buy: a NEW raw site is red rather than invisible, which is the one question a reviewer could
not answer before. Two things are recorded rather than implied. A declared site still outlives the
horizon, since a ledger row is not a choke, and this answer does not pretend to be one. And the
scan's file set is every production module rather than ISO-10's derived one, because ISO-10 lands in
wave 4, so the plane a ledger row claims is a word somebody wrote rather than a fact the scan
derived. That is the mechanism's honest weakness in this wave, and wave 4 repairs it by deriving the
plane.

## 5. Decision 6, and why the entry is not growth

ABI-03 carried two sentences that describe different things: an allowlist "covering AdonisJS and Lucid
types sol deliberately re-exposes", and an array that "only shrinks" and that `12-contracts.md`
empties of five third-party runtime libraries. Whether a Lucid entry was the first growth of the array
or an instance of its declared content depended on which sentence governed, and no pass had settled
it.

The measurement settles it where decision 6 suspected it might. The nineteen committed goldens
already carry **twenty distinct (module, type) pairs** from outside sol's module graph, over fourteen
modules, and Lucid's `QueryClientContract` names a type in ten of the nineteen while `DateTime` names
one in eleven. The published surface has re-exposed framework types since the carry, with no array and
no scan holding them against anything, so the entry adds a twenty-first pair to a set of twenty that
no run can see.

The allowlist is therefore partitioned. Class one is a third-party runtime library reached through a
signature, it only shrinks, and `luxon` is the permanent exception. Class two is a framework type
sol's own mechanism hands a consumer, and it may grow, bounded by a rule rather than by a reason
field: a class-two entry names the invariant whose mechanism does the handing, and convenience has no
invariant to name. `TransactionClientContract` is that entry, under ISO-11 and SCP-04.

What the answer does not buy is a run that reads any of it. ABI-03 has no scan. The name
`check-abi-foreign-types.mjs` is written into the block because section G of
`WAVE-2-2026-10-31-the-carry.md` measured that it had none in any document, and a scan nobody can name
cannot have a register row, an anchor or a wave. The array lands with the scan and not before, because
an array with no reader is the R4 shape `01-diagnosis.md` counted thirty-nine times. Demand 57 is
promoted to closed, which is what its own note said to do in the change that records this answer, and
its note now carries both residues.

## 6. What this record does not do

It writes no SCP-04 code. The brand, `scope.transaction(fn)`, the adapter's `assertClientBelongsToScope`,
`scripts/check-no-raw-transaction.mjs` with its ledger and its self-test, the cast scan's second
subject and the specs are the next commit, and the five anchors stay declared debt until it lands.

It does not widen `check-anchors.mjs` beyond two subjects. An anchor into a `src/` directory
`24-layout.md` does not give is rule 6's blind spot, named in ANC-08's own honesty field.

It does not touch `20-execution.md`'s waves. ABI-03's scan is named and still unscheduled, which is
the state section G left it in.

## 7. The round

**Behaviour-only closing round, 2026-11-01.** Forbidden to its lenses: wording, counts, citations,
prose quality, naming, and the choice between the three options the user had already taken. Three
lenses over the change as it stood, one told to break rule 6 as written, one given the side of a later
wave that has to land a guard or a spec under the re-pointed anchors, and one given the side that this
change leaves a real host worse off. Findings 1, 2, 3 and 7 were reproduced against the gate before
their repairs were written, and each of those four repairs carries new self-test cases.
They raised 8 numbered findings, four of them blocking.

1. Rule 6 tested the SPELLING of the path and not the kind of the anchor. It asked whether `scripts/`
   appeared in the path, so it caught the eleven anchors it was written against and would have passed
   `packages/sol/bin/check-x.mjs`, which is the identical defect under a name the regex does not know.
   **Confirmed**, blocking, reproduced by anchoring a scan at that path and watching the run stay
   green. The subject is now the kind: a `scan` is a guard by `23-invariant-anchors.md`'s own
   vocabulary, so every scan outside the register's directory is refused except this bundle's own
   gates, which are scans under `design/` and are run by the documented list rather than by the
   register. Two cases added, one for the parked guard and one for the design gate that must stay
   green.
2. The taxonomy parse admitted a quoted word inside a comment. The five arrays are read by regex, and
   a comment inside one naming `'egress'` would have made `egress` a guarantee and admitted the single
   anchor the rule was written to refuse. **Confirmed**, blocking, and fail-open, which is why it was
   repaired rather than disclosed: line comments are stripped before the arrays are read, with a case
   that plants exactly that comment.
3. ANC-08's anchor pattern was a sentence from the gate's own error message, and the repair for finding
   1 rewrote that message. So the anchor this invariant declares would have gone red on the same
   commit that landed it, through an edit that changed nothing about the mechanism. **Confirmed**,
   blocking, and the anchor now names `export function placeOf`, which is the construct rather than a
   string about it.
4. Admitting `mutants` as an architecture tier lets a `.spec.ts` live in a directory no suite glob
   selects, which is a spec that exists and never runs. **Refuted.** `tests/helpers/suite.ts` already
   fails on any `*.spec.ts` the globs do not select, independently of this allow-list, and the corpus
   holds `.mjs` entries that the globs would not select in any directory. The allow-list decides what
   may exist; the suite decides what runs; neither was weakened.
5. Demand 57 is promoted to closed while ABI-03 has no scan, so the row reads as covered by a
   mechanism no run performs. **Confirmed**, not blocking, and accepted as stated: the closer is
   ISO-11, whose mechanism answers the demand, and the ABI-03 question was only ever a precondition on
   that closer's shape. The row's note carries both residues, the cast that can fabricate the brand
   and the absent scan, and `21-demand-coverage.md` section 6 already says in those words that no gate
   here can tell whether an invariant answers its demand.
6. Re-pointing eleven guards into `scripts/` makes a later wave's landing stricter, because
   `check.mjs` fails on a `.mjs` in that directory with no register row, so a guard can no longer land
   unregistered. **Confirmed** as a consequence rather than a defect, and it is the point: the anchor
   and the register now name the same directory, so the two cannot drift apart again.
7. The lens given the later wave's side found that this record's own obligation was discharged by a
   gate branch that asks for nothing. `check-record-closing-round.mjs` rule 3 required a moved body to
   name a record, and it accepted ANY record the body cited, however old, so thirteen of the bodies
   this change moved asked only for a hash rewrite and ten of them would have carried no reason
   anywhere: verbatim the class that gate's own docblock says the hash ledger exists to close,
   surviving inside the ledger. **Confirmed**, blocking, reproduced by rewriting the hash and watching
   the gate go green over an in-place edit. A ledger row now carries the provenance date the gate
   accounted for beside the hash, so a body that moves while its newest record-naming date stands
   still is editorial with a reason or red; `19-verification.md`'s VRF-06 records the correction, and
   two of the new cases read the message rather than the count, because both branches are one
   violation and a count cannot tell them apart.
8. The lens given the host's side argued that this change makes a real host worse off. **Refuted.**
   Nothing shipped moves: the only code edited is `tests/helpers/guarantees.ts` and one assertion in
   the spec that pins it, and `packages/sol/package.json` publishes `build` and `stubs` only, so no
   byte a host installs changes. What the lens did establish is that the change is worth nothing to a
   host directly, and its whole value is to the waves that have not landed yet.
