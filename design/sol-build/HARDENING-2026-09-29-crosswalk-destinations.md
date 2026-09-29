# Hardening, 2026-09-29: the re-derived census placed two symbols at an entry sol deletes, and three things it moved were held by nothing

This record fixes three defects `83c0e1a` left behind, found while re-validating the 368 carry rows
against the crosswalk that commit regenerated. None of them changes an invariant. It lands in its own
commit, before the rows, because the rows are judged against the crosswalk and a defect in the ground
should not ride in the commit that builds on it.

## A. Two symbols placed at `/internal`, and no gate that could say so

The re-derivation of 2026-09-28 made twenty-one symbols visible and decided each of them. Two were
reached only by a dynamic import of the frozen `/internal`, and the owner map in `build-crosswalk.mjs`
placed both at `/internal`, with a comment saying the frozen package already publishes them there.
`03-abi.md` section 3 deletes that entry in a paragraph of its own. So the crosswalk sent two consumers
to a subpath sol does not have, and all fifteen design gates were green.

The reason is one line of `build-carry-manifest.mjs`. It held every destination that is a package
against `SATELLITES`, and it let every destination beginning with `.` or `/` through unread, as though
the first character of a string made it an entry point. The only symptom anywhere was a row two rules
downstream: `src/testing/resolver_baseline.ts` reported as disagreeing with a destination nobody had
questioned.

What changed:

- **The rule has its other half.** Every crosswalk destination that is not a satellite is held against
  the entry set `03-abi.md` section 3 declares, which the generator already read for its rows and never
  for the crosswalk. Its cases are the defect as it was committed, a null mutant that differs from it
  only in the entry's membership, and a destination beginning with `.` that is not the root entry.
  Watched red over the real table before the owner map was touched, which printed the `/internal`
  violation and nothing else about the crosswalk. **The entry set it reads was itself open**, which the
  closing round found and section E carries: the reader matched its row shape anywhere in `03-abi.md`
  and the count bound only downwards, so both were closed in this commit, the reader scoped to section
  3's table and the count, like the crosswalk's, binding in both directions.
- **The two symbols go where their subjects publish.** `createResolverStateBaseline` goes to `/testing`.
  Its one consumer, `satellite-test-kit/src/run_integration_suite.ts:161`, calls it only after a
  `typeof ... === 'function'` test, so an entry that did not carry it would not fail a satellite's
  suite: it would silently drop the resolver backstop from it. `validateResolvedHostIsPublic` goes to
  `/egress`, which is URL validation by that row's own words, and the file declaring it,
  `src/utils/url.ts`, already lands there for `validateExternalHttpsUrl`, so that file no longer reads
  as splitting between two entries.
- **`03-abi.md`'s paragraph deleting `/internal` said nine live symbols and three dependent packages.**
  The re-derived census reads twelve and six. The paragraph now names the three it gained and how each
  was reached, and says that the same re-derivation placed two of them at the entry the paragraph
  deletes.

## B. A MAP row the decision order can never read

`build-crosswalk.mjs` decides a symbol in a fixed order: it leaves with a satellite, or it is withheld,
or the MAP places it. A symbol carrying a MAP line beside a LEAVING or WITHHELD row keeps a line that
decides nothing, and the source reads as though the symbol were placed. Nothing refused it. It matters
now because the rows pass that follows this commit publishes one withheld symbol, and that edit is two
lines, one added and one deleted; with only the first, the symbol stays withheld and the source says
otherwise. It is a violation now. Measured before the rule was written, zero MAP rows are in that state,
so it closes a door rather than reporting a hole.

## C. Three things the re-derivation moved and nobody re-read

1. **An absent subpath printed as an empty token.** A consumer that reaches the built package by a path
   carries `via: 'deep'` and no `subpath` key, and the crosswalk joined `undefined` into its `From`
   column, so five rows read `/sdk ` with a trailing space and nothing to say a second route existed.
   That is R6 in the half of the table a person reads. The column spells it `(deep)` now, a token no
   subpath can be mistaken for, since every subpath begins with `.` or `/`.
2. **`03-abi.md` section 3's sites column.** It was typed once, never re-derived and read by nothing.
   Against the regenerated crosswalk it disagreed in fourteen of seventeen rows, `/sdk` by thirty-six
   sites and `/middleware` by eleven. The column is gone, and `CROSSWALK.md` prints the demand per
   destination from the map it already renders.
3. **The totals sentence above that table.** It said sol publishes 136 symbols across 530 import sites
   and that 130 of 158 had no owner, while the generator it cites printed 161 across 581 and a ceiling
   of 148. It was wrong in kind as well as in number: the generator counts (entry, symbol) pairs, which
   is the incommensurability `INSTRUMENT-2026-09-21-carry-manifest.md` found in the 477, and "publishes"
   was false for the thirteen names the crosswalk withholds. The sentence now names what the generator
   measures and does not restate it, and section 6's "a rename of 136 symbols across 530 import sites"
   points at the crosswalk instead.

The repair for the last two is deletion rather than a new gate on purpose. A count restated beside the
generator that owns it is a copy nobody holds, and the cheapest control over a copy is not having one.

## D. What was watched failing

`_evidence/hardening-2026-09-29/mutate-crosswalk-destinations.mjs` plants eleven defects and requires each
run red with its own message. The first is the defect as `83c0e1a` committed it, a symbol placed at
`/internal` and regenerated, which reaches the manifest's new rule through the rendered table rather than
through the owner map; the last is the closing round's reproduction of the same defect by another door,
a table of deleted entries in `03-abi.md`. Between them: the three forms of a MAP row the decision order
never reads, a withheld symbol, a departing one and a withheld `default:` binding named bare; an empty
placement; the empty token for a deep consumer reinstated; and the four halves of the entry and crosswalk
counts, the reader scoped to its table, the `.` half of the filter, and both counts binding upwards.

**Every mutant runs in a fresh scratch copy of `design/` that is thrown away**, and the harness writes
nothing in the repository. Its first version planted in the live tree and restored afterwards, with a
guard that refused to write a file back unless it still held what was planted, and the closing round
broke it without touching the guard: killed after one plant it left the owner map mutated, and a mutant
whose regeneration failed left `CROSSWALK.md` rewritten. A copy that is discarded needs no restore, which
is why `_evidence/instrument-2026-09-21/round-mutants.mjs` was already built that way.

The manifest's own suite runs the rule's cases, 51 assertions in all, and it counts them now rather than
adding a hand-written number to the size of its case table. That sum was 46 while 50 ran, the same
miscount the layout rule written on 2026-09-25 had already found in this suite, a rule that is
uncommitted until the rows land.
## E. The closing round

**Behaviour-only closing round, 2026-09-29.** Forbidden to its lenses: wording, counts, citations, specs,
evidence scripts. Three lenses over a frozen commit of this change, `bca0c69`, each in its own git
worktree so none could read a tree being edited: one given a side and told to build the strongest case
that the change left a reader, a later wave or a gate worse off, one that ran the generators and gates
with adversarial inputs, and one that ran every downstream reader of the touched files on the inputs
before and after and compared what it derived. Each finding that would move a mechanism was reproduced
here before its repair was written. They raised 6 numbered findings, five from the first two lenses and one mutant the assigned-side lens left alive; the lens over the downstream readers found none, having run each reader before and after and compared what it derived.

1. The entry reader matched its row shape anywhere in `03-abi.md`, and `ENTRY_FLOOR` bound only downwards,
   so a table of deleted entries added under the paragraph that deletes them put `/internal` back in the
   set, and the defect of `83c0e1a` regenerated with every design gate green. **Confirmed**, reproduced
   here (the set grew to twenty), blocking. The reader is scoped to the rows under section 3's header,
   the count binds in both directions, and both halves have a self-test case and a mutant.
2. The MAP shadow rule compared exact keys, so a MAP line `TenantAdapter` beside the WITHHELD line
   `default:TenantAdapter` was silent, the half-publication the rule exists to refuse. **Confirmed**; it
   compares bare names now, and the half-publication is a mutant.
3. The mutation harness planted in the live tree: killed after its first plant it left
   `build-crosswalk.mjs` placing a symbol at `/internal`, and a mutant whose regeneration failed left
   `CROSSWALK.md` rewritten, because the table joined the restore list only after a regeneration that
   succeeded. **Confirmed**; every mutant now runs in a fresh scratch copy of `design/` that is thrown
   away, which is the shape `_evidence/instrument-2026-09-21/round-mutants.mjs` already had.
4. A rename pair with an empty entry, `['', 'x']`, passed the unplaced check, rendered a `To` cell the
   manifest's reader skips, and dropped a row from the cross-check inside a floor of 157 below a table of
   165. **Confirmed**; the generator refuses an empty entry or an empty new name as unplaced, and
   `CROSSWALK_FLOOR` binds both ways at the table's size.
5. A symbol placed at a module entry, `/commands` or `/providers/sol_provider`, passes the new rule, and a
   module entry publishes only its own module, so a consumer re-pointed there reaches nothing unless that
   module declares the symbol; the table's new prose also asserted that those two entries have no row.
   **Confirmed**, non-blocking and not a regression, since the input was green before this change. The
   sentence no longer asserts it. The rule that closes the class is per file, a row's entry derived from
   its destination, and it lands with the rows in the next commit, where a symbol placed at a module entry
   and declared elsewhere puts a row in a directory whose entry disagrees.
6. The rule's filter reads a destination as an entry when it begins with `.` or `/`, and deleting the `.`
   half left the suite green, so `./testing` would escape both halves of the rule. **Confirmed** as a
   surviving mutant; a case plants `./testing` and the mutant is in the harness.

One observation of the assigned-side lens is not a finding of this change and is written down rather
than left: `_evidence/instrument-2026-09-21/round-mutants.mjs` reports one mutant as not planted, because
the condition it anchors on in `build-carry-manifest.mjs` was rewritten on 2026-09-24 when the anchor rule
changed direction. The rule it aimed at is held by three self-test cases of that generator, earlier wave,
later wave and the null, and the harness belongs to the record that cites it, so it is left as the run
it was.

## F. What is left, named

- The same rule does not yet know that a symbol the crosswalk renames, or one a later wave re-declares,
  is not published by its frozen declaration, and it admits a symbol placed at a module entry that the
  module does not declare. All three are questions a row answers and the crosswalk cannot, since the
  crosswalk has no files in it, and they land with the rows, where a row's entry is derived from its
  destination.
- `README.md`'s decisions table still states the cost of the clean ABI redesign as 158 symbols across
  579 sites in eleven packages. It is the cost as it read when the decision was taken, in a section that
  says those decisions are not reopened, so it is left as the record of that moment.
