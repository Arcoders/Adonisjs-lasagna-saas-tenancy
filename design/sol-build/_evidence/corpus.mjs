/**
 * The fence between a measurement and the tree it was measured on.
 *
 * WHY THIS EXISTS, MEASURED. Every scanner in this directory was written against the monorepo sol
 * replaces, frozen at `e861abd`, and none of them measures this repository. `README.md` section 4
 * already says so in prose. Run here on 2026-09-20, before wave 1 created anything, six of the
 * twelve threw `ENOENT` and six exited **zero**, four of those printing `paquete: core` or a count
 * of zero over a corpus they never walked. That split is the whole problem: a script that throws is
 * loud and useless, and a script that reports zero is quiet and WRONG, and it is wrong in the exact
 * shape `01-diagnosis.md` calls R6, an absence folded into the same representation as a real answer.
 *
 * AND WAVE 1 IS WHAT TURNS THE LOUD ONES QUIET. `DECISION-2026-09-19-greenfield-execution.md`
 * section D measured that creating `packages/` silences two of the six on its own. Two more are
 * silenced by artefacts wave 1 creates for other reasons: `lint-scope-drift.mjs` reads a root
 * `eslint.config.js`, which this root now has, and would report drift against a hand-written file
 * list that exists in neither tree. So the fence lands in the same commit as the tree that breaks
 * them, which is the only commit in which a person can watch both states.
 *
 * WHAT IT IS NOT. It is not a re-point. `abi-demand.mjs`, `abi-supply.mjs` and `abi-partition.mjs`
 * each END by writing a committed JSON census of the frozen tree, and pointing them at this root's
 * workspaces is precisely what empties the census: measured in that record, `abi-demand.json` goes
 * from 180 KB to two bytes and `abi-partition.json` to 142, after which `build-crosswalk.mjs`
 * renders a table reading zero symbols and zero packages and reports it as a finished migration.
 * Those three refuse, and their answer is the committed file. They have exactly one way to run,
 * `--corpus <dir> --print`, which re-derives the measurement and writes nothing: without it the
 * argument that protects the census also makes it unfalsifiable, which the closing round of
 * 2026-09-20 pointed out and which is the position `CLAUDE.md` flags three times as the dangerous
 * one.
 *
 * THE THREE KINDS, AND WHY THERE IS NO FOURTH. A scanner either reads a source corpus, in which
 * case it needs one named and refuses without it; or it reads only artefacts committed beside it,
 * in which case it runs anywhere; or its output IS a committed artefact of the frozen tree, in
 * which case running it again can only destroy the measurement. A script that fits none of the
 * three is not an evidence script.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'

/** Reads a source corpus. Needs `--corpus <dir>` and refuses without it. */
export const CORPUS = 'corpus'

/** Reads only artefacts committed in this bundle. Runs anywhere, including here. */
export const COMMITTED = 'committed'

/** Its output is a committed measurement of the frozen tree. Never runs again. */
export const HISTORICAL = 'historical'

export const KINDS = [CORPUS, COMMITTED, HISTORICAL]

/** The commit the measurements in this directory were taken at. */
export const FROZEN_AT = 'e861abd'

/** The exit code of the FENCE's refusal, kept distinct from 1 so a refusal is never read as a finding. */
export const REFUSED = 2

/**
 * The exit code of a SUBJECT FLOOR's refusal, and it is deliberately not {@link REFUSED}.
 *
 * The two say different things. The fence says nobody named a corpus; the floor says a corpus was
 * named, or reached some other way, and held nothing the scan recognises. A scanner that reaches
 * its floor on a run where nobody named a corpus has walked PAST the fence, which is what an inert
 * declaration looks like from outside, and with one code for both that was indistinguishable from
 * the fence working.
 */
export const NO_SUBJECT = 3

/** The flag that lets a HISTORICAL scanner run without writing. */
export const PRINT_ONLY = '--print'

/**
 * Where the caller pointed this run, from `--corpus <dir>` or `SOL_EVIDENCE_CORPUS`.
 * Exported so the gate can drive the resolution without spawning.
 */
export function corpusFrom(argv = process.argv.slice(2), env = process.env) {
  const flag = argv.indexOf('--corpus')
  if (flag >= 0 && typeof argv[flag + 1] === 'string' && argv[flag + 1] !== '') {
    return argv[flag + 1]
  }
  const fromEnv = env.SOL_EVIDENCE_CORPUS
  return typeof fromEnv === 'string' && fromEnv !== '' ? fromEnv : undefined
}

/**
 * The pure rule, so the gate can plant every branch without a filesystem or a child process.
 * Returns `{ ok: true, root }` or `{ ok: false, reason }`.
 */
export function decide(spec, corpus, exists, printOnly = false) {
  if (!KINDS.includes(spec.kind)) {
    return { ok: false, reason: `${spec.script}: declares kind "${spec.kind}", which is not one of ${KINDS.join(', ')}` }
  }

  if (spec.kind === HISTORICAL) {
    // ONE way to run one of these, and it writes nothing.
    //
    // The closing round of 2026-09-20 made the case and it is a good one: refusing these even when
    // pointed at the exact tree they measured leaves three load-bearing numbers, among them the
    // 579 import sites `04-crosswalk.md` sizes the whole consumer migration with, re-derivable by
    // no command at all. The argument that protects the census, that running it again can only
    // destroy it, then also makes it unfalsifiable, which is the position `CLAUDE.md` flags three
    // times as the dangerous one. So `--corpus <dir> --print` runs the scan and prints, the write
    // is skipped, and a reader can watch the committed number come out of the tree it names.
    if (printOnly && corpus !== undefined) {
      const absent = (spec.reads ?? []).filter((root) => !exists(join(corpus, root)))
      if (absent.length > 0) {
        return {
          ok: false,
          reason: `${spec.script}: the corpus at ${corpus} has no ${absent.join(', no ')}.`,
        }
      }
      return { ok: true, root: corpus, write: false }
    }
    return {
      ok: false,
      reason:
        `${spec.script} does not run. Its output IS the measurement: ${spec.output} in this bundle, ` +
        `taken against the monorepo sol replaces at ${FROZEN_AT}. Running it here walks a tree that ` +
        `is not the one it measured and overwrites that file with the result, which is how a census ` +
        `of 579 import sites becomes a census of zero and a gate downstream reports a finished ` +
        `migration. Read the committed file, read it at ${FROZEN_AT}, or re-derive it without ` +
        `writing: node ${spec.script} --corpus <dir> --print.`,
    }
  }

  if (spec.kind === COMMITTED) {
    // A COMMITTED scanner reads artefacts of this bundle by a path relative to the repository root,
    // so it has one precondition and it used to be unstated: run from anywhere else it died on a
    // raw `node:fs` ENOENT, which says nothing about what it needed. Declaring them makes the
    // refusal name the file and the place, and makes the kind carry a constraint rather than being
    // the one kind that promises nothing.
    const absent = (spec.artefacts ?? []).filter((file) => !exists(file))
    if (absent.length > 0) {
      return {
        ok: false,
        reason:
          `${spec.script} reads ${absent.join(', ')}, which is not here. It reads artefacts ` +
          `committed in this bundle by a path relative to the repository root, so run it from ` +
          `there: node ${spec.script}.`,
      }
    }
    return { ok: true, root: undefined }
  }

  if (corpus === undefined) {
    return {
      ok: false,
      reason:
        `${spec.script} measures a source corpus and none was named. It reads ${spec.reads.join(', ')}, ` +
        `which belong to the monorepo sol replaces, frozen at ${FROZEN_AT}. This repository is not ` +
        `that tree and never will be. Point it at one: ` +
        `node ${spec.script} --corpus <dir>, or set SOL_EVIDENCE_CORPUS.`,
    }
  }

  const missing = spec.reads.filter((root) => !exists(join(corpus, root)))
  if (missing.length > 0) {
    return {
      ok: false,
      reason:
        `${spec.script}: the corpus at ${corpus} has no ${missing.join(', no ')}. A scan whose roots ` +
        `are absent reports zero over a corpus it never walked, which is the failure this fence ` +
        `exists for rather than a result worth printing.`,
    }
  }

  return { ok: true, root: corpus }
}

/**
 * `argv` with `--corpus <dir>` removed.
 *
 * The flag has to be CONSUMED, and the reason is measured rather than tidy. Four scanners here
 * read a positional argument of their own: `test-audit.mjs`, `specs-that-pin.mjs` and
 * `test-coverage-gap.mjs` take a package name, `abi-report.mjs` takes `--all`. Run as
 * `node test-audit.mjs --corpus <dir>` with the flag left in place, the script read `--corpus` as
 * the package name, walked `packages/--corpus/tests`, found nothing and exited **zero** printing
 * `paquete: --corpus` and `tests: 0`. So the fence written to close the quiet-zero hole opened a
 * new way into it, observed on the first run against a real corpus.
 */
export function withoutCorpusFlag(argv) {
  const out = []
  for (let i = 0; i < argv.length; i++) {
    // EVERY occurrence, not the first. The closing round of 2026-09-20 typed the flag twice and the
    // second pair survived into the scanner's own argv, which read `--corpus` as its package name
    // again. One occurrence removed is the same defect with a narrower entrance.
    if (argv[i] === '--corpus') {
      i++
      continue
    }
    out.push(argv[i])
  }
  return out
}

/**
 * Declare what this scanner reads, and either return the corpus root or refuse.
 *
 * On success for a {@link CORPUS} scanner the process working directory becomes the corpus, so the
 * relative roots each script already walks resolve against it with no other edit. That is
 * deliberate: rewriting nine scanners' path construction to thread a root would be nine chances to
 * change what a committed measurement means, and none of them is the subject of this wave.
 */
export function declareCorpus(spec) {
  const verdict = decide(spec, corpusFrom(), existsSync, process.argv.includes(PRINT_ONLY))
  if (!verdict.ok) {
    console.error(verdict.reason)
    process.exit(REFUSED)
  }
  process.argv = process.argv
    .slice(0, 2)
    .concat(withoutCorpusFlag(process.argv.slice(2)).filter((a) => a !== PRINT_ONLY))
  if (verdict.root !== undefined) process.chdir(verdict.root)
  return verdict
}

/**
 * Refuse a scan that walked nothing.
 *
 * A corpus root can exist and still hold no file the scanner recognises: a package name that does
 * not exist, a tree whose layout moved, a glob that stopped matching. The scan then prints a table
 * of zeroes and exits 0, and every number downstream reads as measured. This is the twelfth form
 * of inert guard and the reason `DECISION-2026-09-19-greenfield-execution.md` requires the five
 * scans of `12-contracts.md` to report the size of the corpus they walked beside their result.
 *
 * Called by each {@link CORPUS} scanner at the point where it knows how many files it has.
 */
export function assertWalked(count, what, script) {
  if (count > 0) return count
  console.error(
    `${script}: walked 0 ${what}. The corpus root exists and holds nothing this scan recognises, ` +
      `so every number it was about to print would be a zero it never measured. Check the corpus ` +
      `and the arguments.`
  )
  process.exit(NO_SUBJECT)
}
