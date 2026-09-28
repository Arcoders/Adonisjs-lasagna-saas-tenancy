# Hardening, 2026-09-28: the demand census was blind in five ways, and the round over the commit that pinned it found fourteen blocking defects in the pinning

This is step 1 of the three the panel of 2026-09-25 fixed the order of, and the order is not a
preference: `abi-demand.json` feeds `CROSSWALK.md`, the crosswalk decides rule 4 of the carry manifest,
and rule 4 decides 87 destinations, so taking the 368 rows before the census is re-derived means taking
rows the census will move.

Two subjects, and they are one commit because each exercised the other. The demand census was re-derived
against a repaired reader, which is what first used the provenance arrangement of `aebfc19` in anger. And
a behaviour-only round over `aebfc19` returned 43 findings with 14 blocking, every one reproduced, whose
repairs are here.

## A. What the census could not see

`_evidence/abi-demand.mjs` matched one shape, a static `import ... from '@adonisjs-lasagna/saas-tenancy'`
at statement position. Five classes of real production consumer were invisible to it. Over the frozen
tree the repaired readers find **21 symbols the committed census could not see and lose none**:

1. **A dynamic import of a subpath**, 46 sites. The one that decides a row is
   `packages/reporting/providers/reporting_provider.ts:59`, which subscribes to `MetricsFlushed` through
   `await import('@adonisjs-lasagna/saas-tenancy/events')` inside `ready()`, while `22-manifest.md`'s rule
   5 excludes `/events` from its blind class on the ground that a subscription is a static import.
2. **A deep relative import into the BUILT package**, 13 sites. `benchmarks/src/micro/internal.ts` is a
   whole module of them and its docblock says why: the exports map blocks the subpath, so it goes at the
   emitted files by path. Most re-export a DEFAULT binding, which is MFT-07's subject exactly, and those
   are the first `default:` rows this census has ever carried.
3. **A re-export.** `packages/admin/src/controllers/helpers.ts:11` re-exports `validateExternalHttpsUrl`
   from `/internal`, and its docblock says the symbol is shared between admin and `SsoService`. The panel
   did not name this class; it was found by measuring.
4. **A namespace import**, whose row the old clause parser dropped entirely rather than recording as
   demand on the whole module. Zero occurrences.
5. **A side-effect import.** Zero occurrences. Both are written down because a reader repaired for a
   shape nobody writes changes no number today and stops a row being lost tomorrow.

**The readers live in `demand-readers.mjs`**, outside `_evidence/`, because a module that calls
`declareCorpus` at the top cannot be imported and a matcher inside a scanner is one no test can reach.
That is `carry-readers.mjs`'s shape and its reason, and rule 11 of the fence runs the new module's 34
cases without being told to.

**A row now has two kinds.** A consumer can demand a NAME, which the crosswalk places. It can also demand
a MODULE with no name to place: three hosts' `adonisrc.ts` carry
`() => import('@adonisjs-lasagna/saas-tenancy/commands')` and the same for
`/providers/multitenancy_provider`, which is AdonisJS's own registration array and the measured proof that
those entry points must exist. `DECISION-2026-09-19-greenfield-execution.md` found that sol publishes no
provider subpath at all, so this is the measurement that was missing. A module row carries **no `symbol`
key at all** rather than a null or a marker, by the user's decision of 2026-09-26.

## B. The twenty-one, decided

Three depart with a satellite, five land at an entry point, thirteen are withheld with a reason, and
`sin colocar` is **0**.

The middleware were measured rather than read off their names, and the names would have placed two of
them wrong: `rate_limit_middleware.ts` touches no quota engine and `custom_domain_middleware.ts` touches
no branding, so both stay, while `impersonation_middleware.ts` imports `ImpersonationService` and
`track_metrics_middleware.ts` imports `MetricsService`, so both leave. `MetricsFlushed` is declared in
`src/events/metrics_flushed.ts` and emitted by `src/commands/tenant_metrics_flush.ts`, so the event leaves
with the engine that raises it.

**`WITHHELD` is a decided state and not an absent one**, which is the whole reason it is not `unplaced`.
All thirteen have one reason: their only consumer is `benchmarks`, the old monorepo's harness rather than
a published package, and it reaches them by a path into `packages/core/build/` precisely BECAUSE the
exports map blocks the subpath, because the `/services` barrel re-exports `tenant_logger`, which
top-level-awaits `app.booted()` and throws with no Ignitor. This design's rule is that published surface
with no measured demand is withdrawn; its converse is not that all measured demand is published, least of
all when the demander rounds the exports map on purpose and the reason it does is a defect of sol's own
barrel. Recording the demand is what keeps those files from being withdrawn as dead. Wave 11 rewrites
`benchmarks`. **An unplaced symbol now fails the run**, and a withheld row that no longer applies fails it
too, so the list can only shrink.

## C. What the re-derivation cost downstream, which nobody had counted

- **`abi-supply.mjs` is a third consumer of the demand census** and threw on `r.symbol.replace` at the
  first module row. Two generators had been checked and this one was missed. It was caught by rule 9 of
  the fence, which holds a scanner's exit code against its printed verdict.
- **The scanner's own report folded module rows into a symbol named `undefined`**, so the printed table
  said `/commands` had one symbol. That is R6 in the half a human reads, inside the census being repaired
  for R6. It is two columns now.
- **A third word in a closed vocabulary broke a downstream reader.** Marking a withheld row `withheld` in
  the crosswalk's destination column made `build-carry-manifest.mjs` report that the crosswalk was sending
  symbols to a package wave 10 does not build, because that column means an entry point or a satellite and
  nothing else. Withheld rows have their own section.
- `UNOWNED_CEILING` moves from 130 to 148 and `CROSSWALK.md` from 157 symbols to 165 plus 13 withheld. The
  ceiling rose because the instrument stopped being blind, not because the boundary moved.

## D. The round over `aebfc19`, and the worst of it

Six lenses, each in its own directory, over a clean worktree at the commit so the tree could not move
under them. Every finding went to two adversarial verifiers before it was acted on. 43 raised, 42
survived, 14 blocking, all 14 reproduced. Section F carries them numbered.

**The worst is that a second, weaker reader had been written beside a tested one.** `instrumentOf`
carried its own expression for a question `carry-readers.mjs`'s `allSpecifiers` already answered, with 33
cases and planted mutants, repaired on 2026-09-24 for the very forms the new one missed: a bare
side-effect import, whose module can install a renderer over the serialisation `publish` calls, and a
relative dynamic import, which the docblock DISCLAIMED in prose and left open. Both were reproduced end to
end with the gate exiting 0 over a census that no longer reproduced. Prose is not a control, and a
disclaimer is prose.

**A specifier that resolves to nothing is not a module and no longer blocks.** Refusing over one made a
census unpinnable by every command including the repair the gate itself printed, whose first step deletes
the census. `carry-readers.mjs`'s own fixtures produce two such phantoms, so this was reached on the first
real run after the repair.

**Adoption built its row from what the child printed.** It took the first stdout line matching the
IDENTICO header and copied the digest and the byte count out of that string, never opening a census: one
extra `console.log` and it wrote a row pinning bytes nobody had read, inside the ledger whose whole point
is that a pin means somebody read them. It reads the file now, and a printed line that disagrees with the
file is two measurements and writes nothing.

**Rule 13 proved nothing.** It took an exit code as proof a suite had run, and deleting a module's whole
`if (import.meta.main)` block left every gate green while the summary printed that the writer was tested.
Each module prints its case count now, held against `SIBLING_FLOORS`, and the same rule imports the module
as a DEPENDENCY with `--self-test` in argv and requires silence, which tests the class the guard of
2026-09-27 closed in one file rather than assuming it.

**And what no mechanism closes is written down.** The ledger is a file in the repository, so recomputing a
digest by hand clears rule 12's red with no scanner run, and on a machine without the frozen monorepo that
is the only route from red to green. The cost is raised, since a row carries its whole module list and rule
12 recomputes the digest from it, and what makes the edit answerable is that it is a diff a reviewer reads.
That is the footing `invariant-bodies.hash.json` and `check-isthmus-pillar.mjs` already stand on, and all
three say so now.

## E. What the mutation suite found, and it was three of my own tests

Twenty-one mutants, each planted and restored, with a null run before and after. Three survived and none
was a defect of the mechanism. All three were defects of the test, which is worse, because a case that
cannot fail is a guard that does not exist.

1. **An anchor that was not unique.** `carry-readers.mjs` holds three readers and all three open with the
   same line, so the mutant was planting in `reExports` while I concluded that the census suite had missed
   a stripper nobody had removed. My own manual check made the same mistake. The anchor carries the
   function signature now.
2. **A mutant aimed at the wrong line.** It changed which variable builds the adoption row, and with the
   comparison between the printed line and the file in place that is equivalent code. The guard is the
   comparison, so the comparison is what gets removed.
3. **An impossible expectation.** Removing a shape guard makes the next line dereference what it was
   guarding, so the only manifestation is an exception, not a named case.

**And the suite itself was a writer that did not know it.** It captures three files at start and writes
them back at the end, a run takes about twenty minutes, and the tree was edited during one: the restore
put a twenty-minute-old capture over four repairs, and the only reason it was noticed is that the digests
were compared by hand afterwards. A blind restore is an overwrite wearing the word restore. It now checks
that the file holds what it last planted, and refuses rather than guessing whose bytes matter more.

## F. The closing round

**Behaviour-only closing round, 2026-09-28.** Forbidden to its lenses: wording, counts, citations, specs,
evidence scripts. Six lenses over a clean worktree at `aebfc19`, each in its own directory, with two
adversarial verifiers per finding before any of it was acted on. They raised 22 numbered findings.

1. A module reached by a bare side-effect import was outside the instrument closure, so editing it left
   the census stale with rule 12 green. **Confirmed**; the closure reader is `allSpecifiers` now.
2. A module reached by a relative dynamic import was outside it too, disclaimed in a docblock and refused
   by nothing. **Confirmed**; same repair.
3. A phantom specifier from a template literal made a census unpinnable by every act, including the repair
   the gate printed. **Confirmed**; an unresolvable specifier is reported and does not block.
4. Adoption built its row from the child's stdout and never opened the census. **Confirmed**; it reads the
   file, and a disagreement writes nothing.
5. Rule 13 read an exit code as proof a suite ran, so a module with no entry block passed it.
   **Confirmed**; the printed case count is held against a declared floor.
6. The `import.meta.main` class was closed in one file and open for every other module on the import
   chain. **Confirmed**; the rule imports each module as a dependency with the flag in argv.
7. Rule 13 spawned the writer with the live repository as its working directory and no containment.
   **Confirmed**; both spawns run in the system temp directory.
8. A row whose `instrument` was malformed threw an uncaught TypeError out of the gate instead of failing
   it, taking the violation report, the cleanup and the write tripwire with it. **Confirmed**; `rowOf`
   shape-checks it.
9. A row whose `census_bytes` or `scanner` disagreed with the tree was red forever, because the only act
   that writes a row refused it. **Confirmed**; every field rule 12 checks now has a repair.
10. Every adoption refusal on a path that never reached the comparison stated one specific false cause and
    named a destructive repair. **Confirmed**; the refusal names the cause it found.
11. The ledger is an unpinned trust root: typing a recomputed digest clears the red with no scanner run.
    **Confirmed**, and not closed. The cost is raised and the limit is written where it is read.
12. Nothing held a row's `instrument_sha256` against the row's own module list, so the half a reviewer
    reads carried no guarantee. **Confirmed**; rule 12 recomputes it.
13. No rule walked the ledger's rows, so a row nothing points at passed green. **Confirmed**; a row no
    scanner declares is a violation.
14. `localImports` missed `export * from` and a bare side-effect import, so a sibling could sit inside a
    pinned closure and never reach rule 11. **Confirmed**; it is `allSpecifiers` too.
15. `PINNED_FLOOR` bound only downwards, so a fourth census could be born and dropped with the gate green.
    **Confirmed**; it binds in both directions, which is `UNOWNED_CEILING`'s discipline.
16. The `corpus` field of a row was written by the act and read by no rule, and adoption would replace a
    recorded ref with the absence of one and report success. **Confirmed**; it refuses to forget a ref.
17. Three refusals inside `takeCensus` had no planted case and each was masked by a later one, so removing
    any was invisible. **Confirmed**; each has a case.
18. On a machine without the frozen corpus, the refusal stated a divergence that was never measured and
    instructed a `git rm` of a committed census. **Confirmed**; closed by finding 10's repair.
19. Windows path casing and separators can produce a `rel` that resolves on one platform only. **Confirmed**
    and declared: no specifier in this bundle is in that shape, and section G carries it.
20. Rule 2 of `check-generators-honour-check.mjs` structurally cannot see `_evidence/corpus.mjs`, so the
    import-time class is unmeasured there. **Confirmed** and declared in section G; it is another gate's
    subject.
21. My own prediction that the mutant for the adoption row would be caught by the case for the printed
    line was wrong: with the comparison in place that mutant is equivalent code. **Refuted**.
22. My own prediction that a shape-guard mutant would fail a named case was wrong: removing the guard makes
    the next line throw, so the run is red with no label. **Refuted**.

## G. What is left, named

- Two findings of the round are declared rather than closed, both above: the Windows-casing shape, which no
  specifier here is in, and rule 2 of `check-generators-honour-check.mjs`, whose subject is that gate.
- The remaining non-blocking findings that survived verification and are not in section F were closed by
  the repairs of findings 1 to 18, which is why they are not listed twice.
- Step 2 of the panel's order, the document repairs, and step 3, the 368 rows, are the next two commits.
  The rows are what turns `build-carry-manifest.mjs --check` green: it is red today on 27 layout
  violations, by the design of the commit that landed that rule, and this commit does not touch it.
