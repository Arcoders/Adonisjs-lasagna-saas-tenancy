# The runs behind `HARDENING-2026-09-20-evidence-fence.md`

Every number that record states about a defect came from one of the runs below, taken on 2026-09-20
against `C:\LASAGNA` at `3072f4d` with the frozen monorepo at `C:\multitenancy-package`, `e861abd`,
`packages/core` clean. Each one is re-runnable, and the two that touch a census do their work in a
copy so the committed bytes are never the subject of an experiment.

`reproduce-the-write.mjs` is the instrument for the first defect and it is kept because its first
version was wrong in the way the repair is about. That version compared the output file's content
hash before and after, saw no change, and reported `WROTE? no`. The run had written: it wrote the
same bytes back. A content hash cannot see an idempotent overwrite and neither can a size, which is
exactly why the gate's own `fingerprint` could not have caught this defect either. The version here
detects the write two ways that do not share that blind spot, a sentinel and a modification time,
and prints both.

## 1. The unguarded write, and the shape that hid it

```
node design/sol-build/_evidence/fence-2026-09-20/reproduce-the-write.mjs

### A. census in place, identical bytes written back
  exit               : 0
  bytes  24999 -> 24999
  mtime moved        : true
  still the sentinel : false
  VERDICT            : THE --print RUN WROTE

### B. sentinel in its place
  exit               : 0
  bytes  22 -> 24999
  mtime moved        : true
  still the sentinel : false
  VERDICT            : THE --print RUN WROTE
```

A is the case a size fingerprint and a content hash both miss. B is the same write made undeniable.

## 2. The frozen tree carries a copy of this bundle, so the chdir'd read got away with it

```
git -C C:/multitenancy-package status --porcelain
...
?? design/sol-build/
   design/sol-build/_evidence/abi-demand.json
   design/sol-build/_evidence/abi-partition.json
   design/sol-build/_evidence/abi-supply.json
```

`declareCorpus` moves the process into the corpus, so a committed artefact read by a bare relative
path is read out of the corpus. Against the one corpus anybody points these at, that read resolves,
because the frozen tree carries an untracked copy of this bundle whose censuses are byte-identical
to this repository's today by luck rather than by anything holding them so.

## 3. The self-test counted itself wrong, in three places with three values

```
grep -c "  say(" design/sol-build/check-evidence-corpus.mjs      ->  11
grep -n "de 12\|12 casos" design/sol-build/check-evidence-corpus.mjs
  385:    console.error(`\ncheck-evidence-corpus --self-test: FALLA (${failures.length} de 12)`)
  388:  console.log('\ncheck-evidence-corpus --self-test: OK (12 casos)')
node design/sol-build/check-evidence-corpus.mjs --self-test | tail -1
  check-evidence-corpus --self-test: OK (12 casos)
```

Eleven cases ran. The script said twelve. `CLAUDE.md` said twelve and
`WAVE-1-2026-09-20-root-and-skeleton.md` said nine.

## 4. No historical census had a subject floor

```
for f in design/sol-build/_evidence/*.mjs; do printf "%-26s %s\n" "$(basename $f)" \
  "$(grep -c 'assertWalked(' $f)"; done

abi-demand.mjs             0
abi-partition.mjs          0
abi-report.mjs             0
abi-supply.mjs             0
background-floor.mjs       2
backoffice-models.mjs      1
backoffice-reach.mjs       1
command-coverage.mjs       2
corpus.mjs                 1
lint-scope-drift.mjs       4
specs-that-pin.mjs         1
test-audit.mjs             1
test-coverage-gap.mjs      2
```

Fourteen floors across the eight CORPUS scanners and none across the four the `--print` path admits.

## 5. The partition re-derives byte-identically, which is what lets it stop being a measurement

```
node design/sol-build/build-abi-partition.mjs --check
simbolos: 158   sol: 136 en 530 sitios   se van: 22 en 49 sitios
sin duenio: 130 (techo 130)
exit=0
```

`abi-partition.json` is a pure function of the committed demand census and a hand-written owner map,
so it reproduces in this repository with no corpus and no frozen tree. That is the fact the move
rests on: a file that reproduces here is a generated file, and a generated file needs a generator
whose `--check` something judges.

The `130` is the other half. Its docblock said for three months that a symbol with no row in the
owner map fails the run, and the line was `OWNER[e.symbol] ?? 'sol'` followed by a counter that
refused nothing. 130 of the 158 partitioned symbols are assumed to be sol's by exactly the default
`02-boundary.md` names as how core's boundary was built.

## 6. The two remaining censuses re-derive IDENTICO against the tree they measured

```
node design/sol-build/_evidence/abi-demand.mjs --corpus C:/multitenancy-package --print
censo _evidence/abi-demand.json: 180187 bytes sha256:7eee755f62a711df9be1e7bb979175a03914234214123403ddb8947dcb96f43f  IDENTICO
TOTAL PRODUCCIÓN (src): 158 símbolos / 579 sitios
TOTAL TODO (src + tests): 174 símbolos / 930 sitios

node design/sol-build/_evidence/abi-supply.mjs --corpus C:/multitenancy-package --print
censo _evidence/abi-supply.json: 17782 bytes sha256:e273e50b30ee33a58beb2bc40eb1206aeb36a7ede6b22b2fa091a92e6c311054  IDENTICO
TOTAL publicado: 634   nunca importado: 460

git status --porcelain design/sol-build/_evidence/*.json
(nothing)
```

This is the claim `WAVE-1-2026-09-20-root-and-skeleton.md` made for three files without producing it
for any, and its own finding 44 recorded that it had re-derived one. Two of the three now print a
line a reader reproduces instead of a sentence a reader believes, and the third was never a census.

## 7. The gate after the repair

```
node design/sol-build/check-evidence-corpus.mjs
scanners: 11   ejecutados sin corpus: 11   corridas --print: 2
exit=0

node design/sol-build/check-evidence-corpus.mjs --self-test
... 21 ok lines ...
check-evidence-corpus --self-test: OK (21 casos)
```

Cases 16, 17 and 18 are the three that had never existed: a subject floor on a constant in a
HISTORICAL scanner, a write on the `--print` path, and a committed artefact read by a bare relative
path after the chdir. Each was watched going red against a patched copy before the case was kept,
and 18b is the null half, the two real censuses passing rule 9 over their own fixtures.

## 8. One red that was not a defect, kept because it is a property worth knowing

A run of the gate went red with `el arbol REAL cambio durante esta corrida, que no deberia poder
ocurrir`. Nothing in the bundle had done it: an unrelated edit to `MEASUREMENTS.md` was running in
another process while the gate held its before-and-after fingerprint of the real tree. The tripwire
is sensitive to any concurrent write, whatever its source, and its message says what it saw without
naming a culprit. That is the correct behaviour for what it guards and it is written down here
rather than rediscovered.
