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
 * WHAT IT IS NOT. It is not a re-point. `abi-demand.mjs` and `abi-supply.mjs` MEASURE the frozen
 * tree, and pointing them at this root's workspaces is precisely what empties the census: measured
 * in that record, `abi-demand.json` goes from 180 KB to two bytes, after which `build-crosswalk.mjs`
 * renders a table reading zero symbols and zero packages and reports it as a finished migration.
 * Both refuse, and their answer is the committed file. They have exactly one way to run,
 * `--corpus <dir> --print`, which re-derives the measurement and writes nothing: without it the
 * argument that protects the census also makes it unfalsifiable, which the closing round of
 * 2026-09-20 pointed out and which is the position `CLAUDE.md` flags three times as the dangerous
 * one.
 *
 * THE THREE KINDS, AND WHAT DECIDES ONE. A scanner either reads a source corpus, in which case it
 * needs one named and refuses without it; or it reads only artefacts committed beside it, in which
 * case it runs anywhere; or it MEASURES a source corpus and its output IS the committed record of
 * that measurement, in which case running it again against another tree can only destroy it. What
 * decides the kind is the INPUT, and the repair of 2026-09-20 is where that became a rule rather
 * than a habit. `abi-partition.mjs` was HISTORICAL, declared no corpus root at all, and was a pure
 * function of two committed censuses plus a hand-written owner map: a derivation wearing the clothes
 * of a measurement. Treating it as historical took away the only thing that could regenerate its
 * output, so the first boundary decision that moved would have left a generated 25 KB file with
 * nothing able to rewrite it. It is now `build-abi-partition.mjs`, a generator of this bundle, and
 * a HISTORICAL scanner that names no `reads` is a violation rather than a fourth kind.
 */
import { existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

/**
 * Where the caller stood when this module was loaded, captured BEFORE any chdir can happen.
 *
 * A scanner imports this module at its top and calls {@link declareCorpus} on the line after, so
 * this runs first and the value is the repository root a person typed the command in. Everything
 * committed in this bundle is resolved against it and never against the working directory, and the
 * reason is measured. On 2026-09-20 `abi-supply.mjs` read
 * `design/sol-build/_evidence/abi-demand.json` by a bare relative path on line 102, which is AFTER
 * the chdir below has moved the process into the corpus. Against `C:\multitenancy-package` it read
 * that tree's own untracked copy of this bundle and got away with it, because the two copies are
 * byte-identical today by luck. Against any other corpus it dies on a raw ENOENT with exit 1, which
 * this bundle reads as a finding rather than as a refusal. So the re-derivation opened to make a
 * census falsifiable was reading, in the one corpus anybody would point it at, a copy of the census
 * it was re-deriving.
 */
export const REPO_ROOT = process.cwd()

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

/**
 * The exit code of a re-derivation that does NOT match the committed census, and it is a fourth
 * code rather than a reuse of {@link REFUSED} or 1.
 *
 * `--print` exists so a reader can watch a committed number come out of the tree it names. That has
 * exactly two outcomes and they mean opposite things: the census reproduces, or it does not. Folding
 * the second into 1 would put it in the same bucket as an uncaught throw, and the gate that spawns
 * these runs would then have to guess which it was looking at. It guessed wrong in the first draft
 * of this repair, which is why the code exists: a rule that says "exit 1 means a scanner read a path
 * the chdir moved under it" is a docblock making a diagnosis its code cannot make.
 */
export const DIVERGED = 4

/** The flag that lets a HISTORICAL scanner re-derive its census without writing. */
export const PRINT_ONLY = '--print'

/**
 * The flag that takes a census for the FIRST time, and the hole it closes was measured rather than
 * imagined.
 *
 * This fence covered a census's whole life except its beginning. `decide` refused every HISTORICAL
 * run whose committed output was absent, with a message telling the caller to run it from the
 * repository root, so on 2026-09-21 the second census this bundle needed was refused by that
 * message while standing in the repository root, and the refusal named a cause that was not the
 * cause. There was no command that could produce a census that did not exist yet. The two that do
 * exist were committed on 2026-09-08, before any of this, so nothing had ever needed one, and an
 * arrangement with no way in is one a person leaves by hand: a throwaway script with a
 * `writeFileSync` in it, which is precisely the shape rule 8 of `check-evidence-corpus.mjs` exists
 * to make impossible inside this directory.
 *
 * SO BIRTH IS A PATH AND NOT AN EXCEPTION, and it is admitted under the same conditions as a
 * re-derivation plus two of its own: the committed file must NOT exist, and the caller must have
 * typed this flag. A census is born once. Asking for it again over a census that is already here
 * is refused, which is what keeps this from being the write the repair of 2026-09-20 removed.
 */
export const EMIT = '--emit'

/**
 * The exit code of a birth, and it is a fifth code for the same reason {@link DIVERGED} is a
 * fourth: it is a closed outcome that means something no other code means.
 *
 * A birth is not a success in the sense a green run is. The census has been taken and it is not
 * yet anywhere, so the run that produced it has done half of a job that only `take-census.mjs`
 * finishes. Folding it into 0 would make a birth indistinguishable from `IDENTICO` to anything
 * that reads exit codes, and rule 9 reads exit codes.
 */
export const EMITTED = 5

/**
 * The markers around a census on its way out through stdout, which is how the bytes leave a
 * process that owns no write.
 *
 * WHY STDOUT AND NOT A WRITE HERE. `check-evidence-corpus.mjs`'s rule 8 is applied to this module
 * by name: `inspect` reads `corpus.mjs` and requires that it import no writer from `node:fs`, on
 * the argument that if the file holding the choke could write then the whole arrangement is
 * decoration. That argument is right and this repair does not spend it. The bytes are printed with
 * their digest, `take-census.mjs` captures them, checks the digest and performs the single write,
 * and that write lives in a module under `design/sol-build/` where the generator gate already
 * imports every module and asserts what an import does.
 */
export const BIRTH_OPEN = '--- censo ---'
export const BIRTH_CLOSE = '--- fin del censo ---'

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
export function decide(spec, corpus, exists, printOnly = false, emit = false) {
  if (!KINDS.includes(spec.kind)) {
    return { ok: false, reason: `${spec.script}: declares kind "${spec.kind}", which is not one of ${KINDS.join(', ')}` }
  }

  // A FLAG THE SCANNER CANNOT HONOUR IS A TYPO, NOT A NO-OP. Both flags below exist for a
  // HISTORICAL census and mean nothing to the other two kinds, and until 2026-09-21 they were
  // accepted and ignored: `test-audit.mjs --corpus <dir> --print --emit` ran an ordinary scan
  // and exited 0, so a CI job could believe it had taken a census and have taken nothing. That
  // is an absence folded into a value with the flag as the value, which is R6 with this module
  // as the subject. Found by the executor lens of this commit's closing round.
  if (spec.kind !== HISTORICAL && (printOnly || emit)) {
    const given = [printOnly ? PRINT_ONLY : null, emit ? EMIT : null].filter(Boolean).join(' and ')
    return {
      ok: false,
      reason:
        `${spec.script} was given ${given}, and it declares ${spec.kind} rather than ${HISTORICAL}. ` +
        `Those flags re-derive or take a committed census and this scanner has none, so honouring ` +
        `them would be doing nothing while reporting success. Run it without them.`,
    }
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
      // The committed inputs are checked HERE, before the chdir, and they were checked by nothing
      // until 2026-09-20. `abi-partition.mjs` declared two of them and the HISTORICAL branch read
      // only `reads`, so the declaration was decoration; `abi-supply.mjs` read one and declared
      // none at all. Both are resolved against REPO_ROOT from here on, so naming them is the only
      // way to reach one and the chdir cannot redirect it.
      const ungiven = (spec.artefacts ?? []).filter((file) => !exists(file))
      if (ungiven.length > 0) {
        return {
          ok: false,
          reason:
            `${spec.script} reads ${ungiven.join(', ')}, which is not here. Those are artefacts ` +
            `committed in this bundle, read by a path relative to the repository root, so run it ` +
            `from there: node ${spec.script} --corpus <dir> ${PRINT_ONLY}.`,
        }
      }

      // The committed census this run re-derives has to be reachable too, or `publish` compares
      // against a file that is not there and calls the result DIVERGED. Run from anywhere but the
      // repository root, `abi-demand.mjs --print` reported a false divergence instead of refusing,
      // while `abi-supply.mjs` refused correctly for the unrelated reason that it declares an
      // artefact. Found by the closing round of 2026-09-20.
      //
      // AND IT USED TO BE THE SAME CHECK AS THE ONE ABOVE, which is how the absence of a census
      // came to be reported as a caller standing in the wrong directory. Two different situations
      // arrived at one message: a scanner run from somewhere else, which the message fixes, and a
      // census that has never been taken, which no command could fix. They are separated here, and
      // the second one now has a way out rather than a wrong diagnosis. See EMIT.
      const born = exists(join('design/sol-build', spec.output))
      if (emit && born) {
        return {
          ok: false,
          reason:
            `${spec.script} is asked to take ${spec.output} for the first time and that file is ` +
            `already here. A census is born once: after that it is a committed measurement, and a ` +
            `second birth over it is the overwrite this fence exists to prevent, whatever tree it ` +
            `was taken against. Compare instead: node ${spec.script} --corpus <dir> ${PRINT_ONLY}.`,
        }
      }
      if (!emit && !born) {
        return {
          ok: false,
          reason:
            `${spec.script} re-derives ${spec.output} and that census has never been taken, so ` +
            `there is nothing to compare against. Run it from the repository root if the file is ` +
            `there and this says otherwise. To take it for the first time: node ` +
            `design/sol-build/take-census.mjs ${spec.script} --corpus <dir>.`,
        }
      }
      return { ok: true, root: corpus, print: true, emit }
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
  const verdict = decide(
    spec,
    corpusFrom(),
    existsSync,
    process.argv.includes(PRINT_ONLY),
    process.argv.includes(EMIT)
  )
  if (!verdict.ok) {
    console.error(verdict.reason)
    process.exit(REFUSED)
  }
  // BOTH flags are consumed, for the reason `withoutCorpusFlag` gives about `--corpus`: four
  // scanners here read a positional argument of their own, and one left in place was read as a
  // package name on the first run against a real corpus.
  process.argv = process.argv
    .slice(0, 2)
    .concat(withoutCorpusFlag(process.argv.slice(2)).filter((a) => a !== PRINT_ONLY && a !== EMIT))
  if (verdict.root !== undefined) process.chdir(verdict.root)
  return {
    ...verdict,
    artefact: (rel) => artefactPath(spec, rel),
    publish: (value) => publish(spec, value, verdict),
  }
}

/**
 * The absolute path of a committed artefact this scanner DECLARED, resolved against
 * {@link REPO_ROOT}.
 *
 * Refuses an undeclared one, and that is the whole point rather than tidiness: a bare relative
 * string is resolved by the working directory, the working directory is the corpus after the chdir
 * above, and a corpus is a tree somebody else controls. Going through a declared name is the only
 * way to reach a committed file from inside a scanner, so the set of files a scanner can read from
 * this bundle is the set it wrote down.
 */
export function artefactOf(spec, rel) {
  if (!(spec.artefacts ?? []).includes(rel)) {
    return {
      ok: false,
      reason:
        `${spec.script} reads ${rel}, which it did not declare in artefacts. A committed artefact is ` +
        `reachable only by a declared name, because a bare relative path resolves against the ` +
        `corpus once the fence has moved the process into it.`,
    }
  }
  return { ok: true, path: join(REPO_ROOT, rel) }
}

/** {@link artefactOf} with the refusal carried out. Pure above, exits here, so the rule is plantable. */
export function artefactPath(spec, rel) {
  const verdict = artefactOf(spec, rel)
  if (!verdict.ok) {
    console.error(verdict.reason)
    process.exit(REFUSED)
  }
  return verdict.path
}

/**
 * THE CHOKE. A census script hands its value here and has no write of its own.
 *
 * WHY IT IS NOT A FLAG, MEASURED. Until 2026-09-20 the fence decided and handed the decision back:
 * `decide` returned `write: false` and each script carried `if (corpus.write !== false)
 * writeFileSync(...)`. Three scripts re-implemented one contract. `abi-partition.mjs` omitted the
 * guard entirely and its `--print` run overwrote the census in whatever tree it was pointed at,
 * reproduced with a sentinel that came back as 24999 bytes. And the two that carried the guard were
 * correct by accident: the HISTORICAL branch of `decide` refuses every run that is not `--print`,
 * and on a `--print` run the flag is always false, so `corpus.write !== false` could never be true
 * in either of them. One contract, three implementations, and all three were unreachable as
 * written, which is why a reviewer reading two correct-looking files could not see the third.
 *
 * So the write is not guarded here, it is ABSENT. There is no path through this function that
 * writes, for any kind, and the scripts import no writer at all. What it does instead is the thing
 * `--print` was opened for: serialise, hash, and say whether the re-derivation reproduces the
 * committed census, exiting {@link DIVERGED} when it does not.
 *
 * WHAT IT CANNOT DO. It cannot stop a scanner reaching `node:fs` by another name or by a dynamic
 * import. Rule 8 of `check-evidence-corpus.mjs` reads the source for a writer, and rule 9 spawns the
 * run and fingerprints three trees around it; this function is the choke, and those two are what
 * make going around it visible.
 */
export function publish(spec, value, verdict) {
  const rendered = JSON.stringify(value, null, spec.space ?? 1)
  const bytes = Buffer.byteLength(rendered)
  const sha = createHash('sha256').update(rendered).digest('hex')

  // A BIRTH LEAVES THROUGH STDOUT, because this module may not write and that rule is worth more
  // than the convenience of writing here. The digest goes out on the line above the payload so the
  // reader of these bytes can tell whether what it captured is what was rendered, which a pipe on
  // a machine with a different console encoding is not guaranteed to preserve.
  if (verdict?.emit) {
    console.log(`censo ${spec.output}: ${bytes} bytes sha256:${sha}  NACIENDO`)
    console.log(BIRTH_OPEN)
    console.log(rendered)
    console.log(BIRTH_CLOSE)
    process.exitCode = EMITTED
    return
  }

  const committed = join(REPO_ROOT, 'design/sol-build', spec.output)
  if (!existsSync(committed)) {
    // Unreachable through `declareCorpus`, which refuses an unborn census before the scan runs.
    // Kept because `publish` is exported and `check-evidence-corpus.mjs` drives both of its
    // outcomes directly, and because a file deleted between the fence and this line is a state
    // nothing else reports.
    console.log(`censo ${spec.output}: ${bytes} bytes sha256:${sha}  SIN COMMITEAR`)
    process.exitCode = DIVERGED
    return
  }
  const have = readFileSync(committed)
  const haveSha = createHash('sha256').update(have).digest('hex')
  if (haveSha === sha) {
    console.log(`censo ${spec.output}: ${bytes} bytes sha256:${sha}  IDENTICO`)
    return
  }
  console.log(
    `censo ${spec.output}: ${bytes} bytes sha256:${sha}  DIFIERE ` +
      `(commiteado: ${have.length} bytes sha256:${haveSha})`
  )
  process.exitCode = DIVERGED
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
