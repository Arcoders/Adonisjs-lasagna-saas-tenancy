# The greenfield inventory, 2026-09-19

What this directory holds, what produced it, and what it is not.

## What was run

Eight readers over disjoint slices of this bundle and of the frozen monorepo, each read-only, each
required to anchor every finding to a `file:line` it opened rather than to a summary. Every slice was
given the same three decisions the user took on 2026-09-19 and asked to say, per sentence, what is
false about it in `C:\LASAGNA` today and what it concretely becomes. Eight of eight returned and none
died, counted as eight `started` against eight `result` lines in the run's journal before any result
was read, which is the rule the ninth form of inert guard exists for: a panel that never sat, counted
as a panel that refuted.

| Slice | Blocking | Material | Editorial |
|---|---|---|---|
| `20-execution.md`, the whole file | 15 | 30 | 8 |
| `03-abi.md` and `04-crosswalk.md` | 3 | 10 | 2 |
| `12-contracts.md` and `22-manifest.md` | 2 | 15 | 0 |
| `18-testing.md` and `19-verification.md` | 4 | 13 | 1 |
| `00-foundation.md`, `02-boundary.md`, `11-config-boot.md` | 3 | 11 | 4 |
| `06-isolation.md`, `08-scope.md`, `13-audit-worm.md`, the engine half | 3 | 9 | 2 |
| The gate scripts and `_evidence/` | 7 | 12 | 3 |
| The root of the frozen monorepo | 6 | 8 | 0 |
| **Total** | **43** | **108** | **20** |

`inventory.json` is the whole return, 171 findings and 83 carry items, each with the document, the
line, the quote, what breaks and what it becomes.

## What was verified in the line, by hand, rather than accepted

Five claims were re-run before the record leaned on them, because a panel produces assertions and not
facts. Each has its own file here.

- `g1_crosswalk_reads_frozen_evidence.txt`. `build-crosswalk.mjs --check` reports 157 symbols across
  579 sites in 13 packages and `sin colocar: 0` in a tree with no `packages/` directory at all. It
  reads two committed JSON files and never the tree.
- `g2_baseline_ledger_rows_outside_core.txt`. Three rows of `00-foundation.md` section 3's baseline
  ledger name files that are in `packages/satellite-test-kit/src/` and not in `packages/core`, while
  the first of the three says sol inherits it on day one.
- `g3_entry_count_and_site_column.txt`. The entry-point table of `03-abi.md` section 3 has eighteen
  rows; its acceptance line says the gate reports seventeen entries; the audit of 2026-09-14 says
  seventeen plus `/commands`. And the table's site column sums to 471 against an observed 530.
- `g4_evidence_scripts_at_wave_one.txt`. Ten evidence scripts run here today: six throw `ENOENT` and
  four exit zero reporting `paquete: core` or a count of zero, which is exactly the split the README
  warns about. The new half is what happens at wave 1.
- `g5_instrument_is_a_deliverable.txt`. `check-api-entry-coverage.mjs`, ABI-01's subject, is in
  neither tree: the frozen root holds 75 scripts and the only api-extractor one among them is the
  golden differ. The eleven scripts wave 1 carries are all present there, checked one by one.

## What this inventory is not

It is not an adjudication. Every finding in `inventory.json` is an assertion by a reader, and the
record that acts on it, `DECISION-2026-09-19-greenfield-execution.md`, states which ones it took,
which it refused and which it left open. A finding present here and absent from that record was not
taken, and the record says so rather than leaving the reader to diff two files.

It is not a measurement of the frozen monorepo's contents beyond the paths it cites. Where a reader
counted files or lines in `C:\multitenancy-package`, the count is of the working tree at the time of
the read, which carried thirteen modified paths against `e861abd`.
