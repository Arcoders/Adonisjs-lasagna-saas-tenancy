#!/usr/bin/env node
/**
 * Item 1 of `20-execution.md`'s wave 2: the carried-diff check, which is the gate that makes a
 * `carried` row of `CARRY-MANIFEST.md` held rather than merely reversible.
 *
 * WHY IT EXISTS, MEASURED RATHER THAN ARGUED. Until this file, nothing in the repository read
 * `carry-ledger.json`. The closing round of `WAVE-2-2026-10-31-the-carry.md` made `isSafeIdentifier`
 * in `src/sdk/identifier.ts`, a ledgered `carried` row, return true for any string, and every design
 * gate, `npm run check`, `gate sol` with its build and typecheck, knip and the whole suite stayed
 * green (finding 3). It re-verdicted `src/utils/crypto.ts` to `rewritten` with the reason
 * `doc-comment` and flipped `||` to `&&` in a key-id MAC comparison, so the comparison stopped being
 * constant time, and the manifest regenerated without complaint (finding 4). It deleted
 * `commands/tenant_seed.ts`, a ledgered `carried` row still named in `commands.json`, and every gate
 * stayed green while `node ace` could no longer load the command (finding 5). The five rules below
 * are those three findings closed, in the order the record's section G names them.
 *
 * THE SIX RULES.
 *   1. Every ledger row REVERSES. Undo the two edits the row records, the specifier rewrites and the
 *      named export MFT-07 forces, and the git blob id of what is left must be the row's `frozenBlob`.
 *      A hand edit anywhere else in the file changes that id. It reverses the body wave 2 LANDED,
 *      which is the tree's body for a row no later wave has declared and `git show` of the landed
 *      commit for one that has, so all 186 rows stay held after wave 3 starts editing them.
 *   2. The ledger's keys are the manifest's `carried` set, IN BOTH DIRECTIONS, and each row's `to` is
 *      the row's destination. A re-verdict to `rewritten` that leaves its ledger row behind is red,
 *      which is what let finding 4 ship a change to a MAC comparison under a reason word.
 *   3. Every landing row's destination EXISTS. A deleted carried file was green before this.
 *   4. `frozenBlob` is held against something that is not the ledger. A self-reported hash is not a
 *      root of trust: forty zeros in that field passed finding 3's reproduction too. The committed
 *      census `_evidence/carry-surface.json` carries a sha256 of each frozen body with CRLF folded to
 *      LF, and rule 12 of `check-evidence-corpus.mjs` pins that census to the instrument that measured
 *      it, so the census is a second artefact and it needs no frozen tree. Where the frozen repository
 *      IS reachable, the blob ids come straight from `git ls-tree e861abd`, which is the root of trust
 *      proper.
 *   5. The mechanical reason words are JUDGED rather than accepted. `build-carry-manifest.mjs` holds
 *      five of the eighteen words against data and takes the rest as typed. A row whose every reason
 *      is mechanical, `doc-comment`, `formatting`, `forced-export` or `published-up`, has a body whose
 *      whole difference from its frozen body is predictable, so it is compared by TypeScript token
 *      stream: comments dropped, specifiers target-mapped, and nothing else admitted but what the
 *      words name. 39 rows qualify today and all 39 are explained. It was 42 until 2026-10-31, when
 *      the thirty lint sites were repaired: three rows that were `doc-comment` alone gained
 *      `abi-rigor`, which is a hand-made type change and therefore not predictable, so they left this
 *      set. That is a loss of machine judgement over three bodies and it is named here rather than
 *      absorbed, because the count moving down is the only visible trace of it.
 *   6. A landing row's body in the TREE is the body wave 2 landed, unless a later wave declares in
 *      `wave-edits.json` that it changed it, and BOTH DIRECTIONS hold: an undeclared edit is red, and
 *      a declaration over a body identical to the landed one is red too, so the list cannot carry a
 *      row that stopped being true. It covers all 280 landing rows rather than the ledger's 186,
 *      because a `rewritten` row has no ledger row and a wave-3 edit to one would otherwise be held
 *      by nothing at all.
 *
 * WHAT WAVE 3 DOES TO THIS GATE, WHICH NO DOCUMENT HAD ANSWERED. Until wave 3 the working tree and the
 * landed state were the same thing, so rule 1 read the tree and nobody had to say which it meant. Wave 3
 * edits carried bodies on purpose: measured on 2026-11-01, 23 of the 186 ledgered rows are in the subject
 * set of waves 3 and 4, so the first lifecycle commit turns rule 1 red. The user took the answer the same
 * day and `wave-edits.json` carries it with the two answers that were refused and why. The one to
 * understand is the cheap one: re-verdicting each edited row to `rewritten` would have been an hour's
 * work, and rule 2 demands that a re-verdicted row's ledger row LEAVES, so those 23 files would have lost
 * their frozen anchor permanently. That is this gate's own hole, licensed rather than closed.
 *
 * THE LANDED BODIES COME FROM GIT AND ARE NOT STORED. One `git ls-tree -r <landedCommit> packages/sol`
 * call answers all 280 rows, and the body of a declared row is a `cat-file` on the id it gives. The
 * argument this file already makes against trusting `frozenBlob` applies to a stored `landedBlob` with
 * more force, since unlike the frozen monorepo the landed commit is part of THIS repository: there is no
 * machine where the strong root is missing and a self-reported hash beside the body it describes would
 * have to do. So where the history is unreachable this gate REFUSES with exit 2 rather than printing a
 * rule it did not run, which is the one place its posture differs from rule 4's.
 *
 * WHAT RULE 4 CANNOT TELL, AND IT IS THE SAME THING THE REST OF THIS BUNDLE SAYS OUT LOUD. With no
 * frozen tree, a body, its `frozenBlob` and the census row can all be rewritten together, and rule 12
 * would then want `census-derivations.json` rewritten as well. That is four coordinated edits across
 * three committed artefacts, every one of them a diff a reviewer reads, which is the footing
 * `invariant-bodies.hash.json`, `census-derivations.json` and `check-isthmus-pillar.mjs` already stand
 * on. It is weaker than the frozen tree and this file does not pretend otherwise: pass `--corpus` and
 * the run says so in its own report.
 *
 * WHY THE SPECIFIER READER IS THE WRITER'S. `specifierSites` comes from `carry-apply.mjs` rather than
 * being written again here. A second, weaker reader beside a tested one is the defect the round of
 * 2026-09-28 found in this bundle, and sharing this one costs nothing a reader should worry about: a
 * site the reader misses is an edit the reversal cannot apply, and a site it invents is a replacement
 * in the wrong place, so either way rule 1 is RED and never green. The judgement of correctness stays
 * with `frozenBlob` and with git.
 *
 * Run:   node scripts/check-carried-diff.mjs [--corpus <dir of the repository at e861abd>]
 *        `--corpus` also reads from SOL_FROZEN_CORPUS, and it widens rules 4 and 5.
 *        `--landed-repo`, or SOL_LANDED_REPO, is the repository holding the commit
 *        `wave-edits.json` pins. It defaults to this one and exists for the mutant campaign,
 *        which runs a copy of this gate inside a scratch tree that is not a repository.
 * Test:  node scripts/check-carried-diff.mjs --self-test
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { PLACEMENT, DESTINATION_ROOT, CARRY_WAVE } from '../design/sol-build/build-carry-manifest.mjs'
import { blobId, relativeSpecifier, resolveFrozen, specifierSites } from '../design/sol-build/carry-apply.mjs'
import { declaredNames } from '../design/sol-build/carry-readers.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const FROZEN_COMMIT = 'e861abd'
const LEDGER = 'design/sol-build/carry-ledger.json'
const CENSUS = 'design/sol-build/_evidence/carry-surface.json'
const WAVE_EDITS = 'design/sol-build/wave-edits.json'

/**
 * The reason words whose whole content is a difference a machine can predict, which is what makes
 * rule 5 possible. `doc-comment` and `formatting` admit no code token at all, `forced-export` admits
 * the `export` keyword `03-abi.md`'s ABI-02 forces, and `published-up` moves a module without
 * touching its body. Every other word of the vocabulary admits an edit only a reader can judge, so a
 * row carrying one is reported as unjudged rather than passed.
 */
export const MECHANICAL_REASONS = ['doc-comment', 'formatting', 'forced-export', 'published-up']

/**
 * Where a declaration went when its module split, which is finding 6 of
 * `WAVE-2-2026-10-31-the-carry.md` closed.
 *
 * `mapTo` in the writer sends a specifier to the new path of the target FILE, and for nine sites the
 * declaration has left that file, so a fresh run writes nine modules that do not compile. The nine
 * committed bodies carry a specifier a hand computed. This is that hand's answer written down, keyed
 * by the frozen target and the name the import clause binds, and {@link checkHomes} holds every entry
 * in both directions: the home must declare the name, and the target's own destination must NOT, so
 * an entry that merely repeats the plain mapping cannot sit here unnoticed.
 *
 * SECTION G SAID `seam-types` AND `split`, AND THE FOURTH TARGET IS NEITHER. `src/services/resolvers/
 * resolver.ts` is `rewritten` for `wave-2-anchor`, so the rule below asks only that a target be a
 * `rewritten` landing row.
 */
export const DECLARATION_HOMES = {
  // WAVE 6 MOVED THIS DECLARATION AGAIN AND THIS ROW DOES NOT FOLLOW IT, which is the whole point of
  // the time base above. CTR-08 moved `FailurePolicy` on to `src/contracts/failure_policy.ts`, and
  // repointing this value was tried on 2026-11-10 and is wrong: the row records where the CARRY sent
  // the symbol, rules 1 and 5 and the homes check all read the LANDED body, and the carry's own
  // specifier rewrite in `resilience_service.ts` re-derives from this value. Pointing it at the new
  // home made rule 5 demand `'../contracts/failure_policy.js'` inside the body wave 2 landed, which
  // reports the tree's state as a fact about the carry: finding 6's defect in the field that exists
  // to close it, and the same class as the hole ISO-01 walked into. The later move is declared where
  // later moves go, in `wave-edits.json`, on the three files whose specifiers changed.
  //
  // IT ALSO SHOWS WHY A BARE RUN IS NOT ENOUGH. The homes check passed with the wrong value, because
  // the new home is a file the landed commit does not have, so it fell through to the tree, where
  // the name is genuinely declared. Only rule 5 saw it, and rule 5 needs `--corpus`.
  'src/types/config.ts': { FailurePolicy: 'src/observability/failure_policy.ts' },
  'src/models/base/isolation_kind.ts': { IsolationKind: 'src/types/isolation_kind.ts' },
  'src/services/bootstrapper_registry.ts': {
    BootstrapperContext: 'src/types/bootstrapper.ts',
    TenantBootstrapper: 'src/types/bootstrapper.ts',
  },
  'src/services/resolvers/resolver.ts': {
    ResolverTrust: 'src/types/resolver.ts',
    TenantResolver: 'src/types/resolver.ts',
    TenantHit: 'src/types/resolver.ts',
    TenantResolveResult: 'src/types/resolver.ts',
  },
}

/** The landing rows of a placement table, as `[frozenPath, row]` pairs. */
export const landingRows = (placement) =>
  Object.entries(placement).filter(([, r]) => r[2] === 'carried' || r[2] === 'rewritten')

/** The destination of a landing row, relative to the package root rather than the repository root. */
const inPackage = (destination) => destination.slice(DESTINATION_ROOT.length)

// ---------------------------------------------------------------------------------------------
// Rule 1: every ledger row reverses to its frozen blob.
// ---------------------------------------------------------------------------------------------

/**
 * Undo the two edits a `carried` row records, in the order the writer applied them.
 *
 * The named export is a tail, so it comes off first and must be the tail exactly. The specifier pairs
 * are consumed IN SITE ORDER, which is the order `rewriteSpecifiers` recorded them in, so a pair that
 * cannot be consumed in that order is reported rather than matched to whichever site happens to carry
 * the same text. Guessing there would turn a ledger this gate cannot read into a blob mismatch whose
 * printed cause is wrong.
 */
export function reverseCarried(body, row) {
  const problems = []
  if (row.namedExport) {
    if (!body.endsWith(row.namedExport)) {
      problems.push(
        `the ledger records an appended named export ${JSON.stringify(row.namedExport)} and the file does not end with it`
      )
    } else {
      body = body.slice(0, body.length - row.namedExport.length)
    }
  }
  const pairs = row.specifiers ?? []
  if (pairs.length > 0) {
    let out = ''
    let cursor = 0
    let k = 0
    for (const site of specifierSites(body)) {
      if (k >= pairs.length) break
      if (site.spec !== pairs[k][1]) continue
      out += body.slice(cursor, site.start) + pairs[k][0]
      cursor = site.end
      k++
    }
    body = out + body.slice(cursor)
    if (k !== pairs.length) {
      problems.push(
        `the ledger records ${pairs.length} specifier edit(s) and only ${k} of them are in the file, in order. ` +
          `The first one missing is ${JSON.stringify(pairs[k][1])}, which the row says was ${JSON.stringify(pairs[k][0])}`
      )
    }
  }
  return { body, problems }
}

/**
 * Whether a wave has DECLARED that it deletes a carried file, and the row that says so.
 *
 * ADDED BY WAVE 6, THE FIRST WAVE THAT DELETES ONE. Until now a later wave could only EDIT a carried
 * body, which rule 6 learned on 2026-11-01, and a destination that was simply gone was red in rules 1
 * and 3 with nothing a diff could say about it. CTR-02 deletes `services/telemetry_service.ts`,
 * because its whole content was an OpenTelemetry wrapper and CTR-01 forbids that specifier anywhere
 * under sol's source: there is no edited body to declare, and re-verdicting the row to `rewritten` is
 * what rule 2 refuses, since that deletes the ledger entry and with it the frozen anchor.
 *
 * SO A DELETION IS A DECLARATION LIKE AN EDIT, with the same two fields and one more, and it is held
 * in BOTH directions for the same reason rule 6 holds an edit both ways: a declared deletion whose
 * file is still there is a licence nobody is using, and it has to leave with the change that brought
 * the file back. What this cannot do is judge whether the deletion was right, which is the same bound
 * `wave-edits.json`'s own header states about an edit.
 */
function declaredDeletion(edits, frozen) {
  const row = Object.hasOwn(edits, frozen) ? edits[frozen] : null
  return row !== null && row.deleted === true ? row : null
}

/** Rule 1 over a whole ledger. `readBody` returns the text at a destination, or null when absent. */
export function checkReversal(ledger, readBody, edits = {}) {
  const violations = []
  let reversed = 0
  let deleted = 0
  for (const [frozen, row] of Object.entries(ledger)) {
    // A DECLARED DELETION IS SKIPPED HERE AND HELD IN RULE 3, and which rule holds which direction
    // is not a detail: this reader is the LANDED body, from `git show` of the pinned commit, where a
    // file a later wave deleted is always still present. So an inverse check here would fire on
    // every honest deletion, which is what it did on its first run. Rule 3 reads the WORKING TREE,
    // so it is the rule that can tell a deleted file from a restored one, and it holds both
    // directions. The same confusion, a rule reading the tree where it meant the landed state, is
    // the one rule 6 was added to fix on 2026-11-01.
    const removal = declaredDeletion(edits, frozen)
    if (removal !== null) {
      deleted++
      continue
    }
    const body = readBody(row.to)
    if (body === null) {
      violations.push(`${frozen}: the ledger says it landed at ${row.to} and there is no file there`)
      continue
    }
    const { body: back, problems } = reverseCarried(body, row)
    if (problems.length > 0) {
      for (const p of problems) violations.push(`${frozen}: ${p}`)
      continue
    }
    const got = blobId(Buffer.from(back, 'utf8'))
    if (got !== row.frozenBlob) {
      violations.push(
        `${frozen}: reversing the ledger's edits gives blob ${got} and the row pins ${row.frozenBlob}. ` +
          `A carried file differs from its frozen body by something the row does not record: either the ` +
          `edit belongs in the body of a \`rewritten\` row with a reason, or it is a change nobody declared`
      )
      continue
    }
    reversed++
  }
  return { violations, reversed, deleted }
}

// ---------------------------------------------------------------------------------------------
// Rule 2: the ledger's keys are the manifest's carried set, in both directions.
// ---------------------------------------------------------------------------------------------

export function checkLedgerKeys(ledger, placement) {
  const violations = []
  const carried = new Set(
    Object.entries(placement)
      .filter(([, r]) => r[2] === 'carried')
      .map(([p]) => p)
  )
  for (const frozen of Object.keys(ledger)) {
    const row = placement[frozen]
    if (!row) {
      violations.push(`${frozen}: has a ledger row and no row in CARRY-MANIFEST.md at all`)
      continue
    }
    if (!carried.has(frozen)) {
      violations.push(
        `${frozen}: has a ledger row and its verdict is \`${row[2]}\`${(row[3] ?? []).length ? ` for ${(row[3] ?? []).join(', ')}` : ''}. ` +
          `Only a \`carried\` row has a ledger entry, so this row was re-verdicted and its entry left behind. ` +
          `A stale entry is what made a declared reason enough to ship an undeclared change`
      )
      continue
    }
    if (ledger[frozen].to !== row[0]) {
      violations.push(
        `${frozen}: the ledger says it landed at ${ledger[frozen].to} and the manifest sends it to ${row[0]}`
      )
    }
  }
  for (const frozen of carried) {
    if (!(frozen in ledger)) {
      violations.push(
        `${frozen}: is \`carried\` and has no ledger row, so nothing holds its body against the frozen one. ` +
          `Either it carries the two admitted edits and the carry records them, or its verdict is \`rewritten\` with a reason`
      )
    }
  }
  return { violations, carried: carried.size }
}

// ---------------------------------------------------------------------------------------------
// Rule 3: every landing row's destination exists.
// ---------------------------------------------------------------------------------------------

export function checkDestinations(placement, exists, edits = {}) {
  const violations = []
  let present = 0
  let deleted = 0
  for (const [frozen, row] of landingRows(placement)) {
    const removal = declaredDeletion(edits, frozen)
    if (exists(row[0])) {
      if (removal !== null) {
        violations.push(
          `${frozen}: wave-edits.json says wave ${removal.wave} DELETED it and there is a file at ` +
            `${row[0]}. The declaration is held in both directions, for the reason the note on ` +
            `declaredDeletion gives: a licence nobody is using has to leave with the change that ` +
            `restored the file`
        )
        continue
      }
      present++
      continue
    }
    if (removal !== null) {
      deleted++
      continue
    }
    violations.push(
      `${frozen}: the row lands at ${row[0]} and there is no file there. A landing row whose file is ` +
        `absent is a file the build no longer holds, and nothing read this before. A wave that deletes ` +
        `it on purpose declares that in design/sol-build/wave-edits.json with "deleted": true, its wave ` +
        `and its reason`
    )
  }
  return { violations, present, deleted }
}

// ---------------------------------------------------------------------------------------------
// Rule 4: frozenBlob held against something that is not the ledger.
// ---------------------------------------------------------------------------------------------

/**
 * The census half, which runs everywhere. `reversedOf` returns the body rule 1 reconstructed, so the
 * two rules read the same bytes and a disagreement between them is impossible by construction.
 *
 * The census digests the frozen content with CRLF folded to LF and records the on-disk byte count
 * separately, because 70 of the frozen files carry CRLF against the `text=auto eol=lf` both trees
 * declare. So the comparison here folds the same way and reconstructs the on-disk count from `crlf`,
 * which is what makes the two artefacts commensurable at all.
 */
export function checkCensusRoot(ledger, census, reversedOf) {
  const violations = []
  let held = 0
  if (census.frozenAt !== FROZEN_COMMIT) {
    violations.push(
      `the census was measured at ${census.frozenAt} and this ledger is against ${FROZEN_COMMIT}, so it is ` +
        `not a root of trust for these rows`
    )
    return { violations, held }
  }
  const byPath = new Map((census.files ?? []).map((f) => [f.path, f]))
  for (const frozen of Object.keys(ledger)) {
    const row = byPath.get(frozen)
    if (!row) {
      violations.push(`${frozen}: has a ledger row and no row in the carry census, which measures all 368 carriable files`)
      continue
    }
    const back = reversedOf(frozen)
    if (back === null) continue // rule 1 has already said why
    const normalised = back.replace(/\r\n/g, '\n')
    const sha = createHash('sha256').update(normalised, 'utf8').digest('hex')
    if (sha !== row.sha256) {
      violations.push(
        `${frozen}: the reversed body digests to ${sha.slice(0, 12)} and the census recorded ${String(row.sha256).slice(0, 12)}. ` +
          `The ledger's own \`frozenBlob\` cannot settle this, because that field is in the same file as the row`
      )
      continue
    }
    const newlines = normalised.split('\n').length - 1
    const onDisk = Buffer.byteLength(normalised, 'utf8') + (row.crlf ? newlines : 0)
    if (newlines !== row.newlines || onDisk !== row.bytes) {
      violations.push(
        `${frozen}: the reversed body is ${onDisk} byte(s) over ${newlines} newline(s) and the census recorded ` +
          `${row.bytes} over ${row.newlines}`
      )
      continue
    }
    held++
  }
  return { violations, held }
}

/** The git half, which runs only where the frozen repository is reachable. */
export function checkGitRoot(ledger, frozenBlobs) {
  const violations = []
  let held = 0
  for (const [frozen, row] of Object.entries(ledger)) {
    const real = frozenBlobs.get(frozen)
    if (!real) {
      violations.push(`${frozen}: has a ledger row and the frozen tree at ${FROZEN_COMMIT} holds no such file`)
      continue
    }
    if (real !== row.frozenBlob) {
      violations.push(
        `${frozen}: the row pins ${row.frozenBlob} and \`git ls-tree ${FROZEN_COMMIT}\` says the frozen blob is ${real}`
      )
      continue
    }
    held++
  }
  return { violations, held }
}

// ---------------------------------------------------------------------------------------------
// Rule 5: the mechanical reason words, judged.
// ---------------------------------------------------------------------------------------------

const isJsDocKind = (kind) => String(ts.SyntaxKind[kind]).startsWith('JSDoc')

/**
 * The TypeScript token stream of a source, comments dropped, each specifier replaced by `mapper`.
 *
 * IT IS A PARSE AND NOT A SCANNER LOOP, WHICH WAS MEASURED HERE RATHER THAN ASSUMED. The first
 * version of this function drove `ts.createScanner` directly, and a bare scanner has no parser to
 * tell it when a template literal resumes: after the `}` of a `${...}` it kept scanning as ordinary
 * code, met the next backtick and swallowed everything to the one after it. On this corpus that put
 * real code and whole doc comments inside single template tokens, so 27 of the 42 rows then qualifying read as
 * differing and a prose rewording inside a doc comment read as a code change. The parser gets the
 * continuation, the regex literals and the JSDoc nodes right, and those are the three shapes
 * `stripComments` is known to be wrong about (finding 11 of the wave-2 record).
 */
export function tokensOf(source, mapper = null) {
  const sites = new Map()
  for (const site of specifierSites(source)) sites.set(site.start, site)
  const sf = ts.createSourceFile('carried.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const out = []
  const walk = (node) => {
    if (isJsDocKind(node.kind)) return
    const kids = node.getChildren(sf)
    if (kids.length > 0) {
      for (const kid of kids) walk(kid)
      return
    }
    if (node.kind === ts.SyntaxKind.EndOfFileToken) return
    let text = node.getText(sf)
    if (node.kind === ts.SyntaxKind.StringLiteral && mapper) {
      const site = sites.get(node.getStart(sf) + 1)
      if (site) {
        const mapped = mapper(site, source)
        if (mapped) text = text[0] + mapped + text[0]
      }
    }
    out.push(`${ts.SyntaxKind[node.kind]} ${text}`)
  }
  walk(sf)
  return out
}

/**
 * The named export MFT-07 appends is one of the two edits EVERY landing row admits, including a
 * `rewritten` one, so it comes off the tree stream before the reasons are judged. It is recognised by
 * shape at the tail and only where the frozen stream does not already end the same way.
 */
export function stripAppendedExport(frozenTokens, treeTokens) {
  const tail = treeTokens.slice(-4)
  const shaped =
    tail.length === 4 &&
    tail[0] === 'ExportKeyword export' &&
    tail[1].endsWith(' {') &&
    tail[2].startsWith('Identifier ') &&
    tail[3].endsWith(' }')
  if (!shaped) return { tokens: treeTokens, appended: null }
  if (frozenTokens.slice(-4).join('\u0000') === tail.join('\u0000')) return { tokens: treeTokens, appended: null }
  return { tokens: treeTokens.slice(0, -4), appended: tail[2].slice('Identifier '.length) }
}

/**
 * Walk two token streams and account for every difference against what the row's reasons admit.
 *
 * `forced-export` admits an inserted `export` keyword, which `03-abi.md`'s ABI-02 forces on a
 * declaration a published signature names. Section G says "an `export` keyword alone" and the
 * measurement is one keyword on six of the seven rows and three on `src/utils/cache.ts`, so the rule
 * is keywords rather than a keyword, and the count is printed.
 *
 * `formatting` admits a trailing comma the formatter drops, which Prettier 3.8.4 does when a move
 * shortens a specifier enough to join a multi-line clause into one line. That is the one row of the
 * 34 this predicate did not explain when the closing round left it, `src/commands/tenant_doctor.ts`.
 */
export function judgeMechanical(frozenTokens, treeTokens, reasons) {
  const admitsExport = reasons.includes('forced-export')
  const admitsComma = reasons.includes('formatting')
  const unexplained = []
  const exports = []
  let commas = 0
  let i = 0
  let j = 0
  while (i < frozenTokens.length || j < treeTokens.length) {
    if (i < frozenTokens.length && j < treeTokens.length && frozenTokens[i] === treeTokens[j]) {
      i++
      j++
      continue
    }
    const inserted =
      j < treeTokens.length && treeTokens[j] === 'ExportKeyword export' && frozenTokens[i] !== 'ExportKeyword export'
    if (admitsExport && inserted) {
      exports.push(treeTokens[j + 1] ?? '(end of file)')
      j++
      continue
    }
    const dropped =
      i < frozenTokens.length &&
      frozenTokens[i].startsWith('CommaToken') &&
      (j >= treeTokens.length || !treeTokens[j].startsWith('CommaToken'))
    if (admitsComma && dropped) {
      commas++
      i++
      continue
    }
    unexplained.push({
      frozen: frozenTokens.slice(i, i + 5),
      tree: treeTokens.slice(j, j + 5),
    })
    break
  }
  return { unexplained, exports, commas }
}

/**
 * The specifier mapping rule 5 compares through, taught the declaration homes of finding 6.
 *
 * `boundNames` reads the names between the braces of the import statement the site belongs to. A
 * default or namespace import binds no name there and falls through to the target file's own
 * destination, which is what the writer does for every site.
 */
export function boundNames(source, specStart) {
  const open = source.lastIndexOf('{', specStart)
  const close = source.lastIndexOf('}', specStart)
  if (open === -1 || close < open) return []
  if (open < source.lastIndexOf('import', specStart)) return []
  return source
    .slice(open + 1, close)
    .split(',')
    .map((part) => part.trim().split(/\s+as\s+/)[0].trim())
    .filter(Boolean)
}

export function makeMapper({ frozenPath, newPath, tree, placement, homes }) {
  return (site, source) => {
    const target = resolveFrozen(tree, frozenPath, site.spec)
    if (!target) return null
    const home = boundNames(source, site.start)
      .map((name) => (homes[target] ?? {})[name])
      .find(Boolean)
    const row = placement[target]
    const own = row && (row[2] === 'carried' || row[2] === 'rewritten') ? inPackage(row[0]) : null
    const mapped = home ?? own
    return mapped ? relativeSpecifier(newPath, mapped) : null
  }
}

/** The rows rule 5 judges: a landing row whose every reason is mechanical. */
export function judgedRows(placement) {
  return landingRows(placement).filter(
    ([, r]) => r[2] === 'rewritten' && (r[3] ?? []).length > 0 && (r[3] ?? []).every((s) => MECHANICAL_REASONS.includes(s))
  )
}

export function checkReasons({ placement, tree, homes, frozenOf, treeOf }) {
  const violations = []
  const explained = []
  for (const [frozen, row] of judgedRows(placement)) {
    if (!frozen.endsWith('.ts')) {
      violations.push(
        `${frozen}: its reasons are all mechanical and it is not TypeScript, so this rule cannot judge it. ` +
          `Give it a reason a reader judges instead`
      )
      continue
    }
    const frozenSource = frozenOf(frozen)
    const treeSource = treeOf(row[0])
    if (frozenSource === null || treeSource === null) continue // rules 3 and 4 have already said why
    const mapper = makeMapper({ frozenPath: frozen, newPath: inPackage(row[0]), tree, placement, homes })
    const a = tokensOf(frozenSource, mapper)
    const { tokens: b, appended } = stripAppendedExport(a, tokensOf(treeSource))
    const verdict = judgeMechanical(a, b, row[3])
    if (verdict.unexplained.length > 0) {
      const first = verdict.unexplained[0]
      violations.push(
        `${frozen}: its reasons are ${row[3].join(', ')} and its body differs from the frozen one by a code ` +
          `token none of them names. Frozen: ${JSON.stringify(first.frozen)}. In the tree: ${JSON.stringify(first.tree)}`
      )
      continue
    }
    explained.push({ frozen, reasons: row[3], appended, exports: verdict.exports.length, commas: verdict.commas })
  }
  return { violations, explained }
}

/**
 * Rule 5's second half: every specifier pair the ledger records is RE-DERIVED from the frozen source
 * through the taught mapping, in site order.
 *
 * THIS IS WHAT CLOSES FINDING 6 RATHER THAN THE TABLE ABOVE. The round measured that nine of the then 190
 * `carried` bodies carry a specifier the writer does not compute, because a hand finished them and
 * nothing wrote down what the hand knew. A table nobody checks would be the same situation with an
 * extra file in it, so the table is held by reproducing every carried row from it: delete an entry and the
 * rows that needed it stop re-deriving, change one and they re-derive to the wrong module.
 *
 * WHAT IT DOES NOT DO, AND THE RECORD SAYS SO TOO. `carry-apply.mjs`'s own `newPathOf` is unchanged,
 * so a re-run of the writer over a clean tree still writes those nine modules the way it always did.
 * What is closed is that the committed bodies now follow from something written down and held, rather
 * than from a hand. Teaching the writer is a separate diff over a tool this repository forbids
 * re-running, and it owes a carry over a scratch tree to be watched at all.
 */
export function checkRederivation({ ledger, placement, tree, homes, frozenOf }) {
  const violations = []
  let rows = 0
  let pairs = 0
  for (const [frozen, row] of Object.entries(ledger)) {
    const source = frozenOf(frozen)
    if (source === null || !frozen.endsWith('.ts')) continue
    const mapper = makeMapper({ frozenPath: frozen, newPath: inPackage(row.to), tree, placement, homes })
    const derived = []
    for (const site of specifierSites(source)) {
      if (!site.spec.startsWith('.')) continue
      const next = mapper(site, source)
      if (!next || next === site.spec) continue
      derived.push([site.spec, next])
    }
    const recorded = (row.specifiers ?? []).map((p) => p.join(' becomes ')).join(', ')
    const got = derived.map((p) => p.join(' becomes ')).join(', ')
    if (recorded !== got) {
      violations.push(
        `${frozen}: the ledger records [${recorded}] and the mapping re-derives [${got}]. A recorded edit ` +
          `that does not follow from the declaration homes is one a hand made and nothing wrote down`
      )
      continue
    }
    rows++
    pairs += derived.length
  }
  return { violations, rows, pairs }
}

// ---------------------------------------------------------------------------------------------
// The declaration homes, held in both directions.
// ---------------------------------------------------------------------------------------------

/**
 * `declaresAt(destination)` returns the names a landing file declares, or null when it is absent.
 *
 * Both directions: the home must declare the name, or the table sends an import at nothing; and the
 * target's own destination must NOT declare it, or the entry is a redundant override sitting where a
 * wrong one would look the same. The second half is what makes each of the eight entries necessary,
 * since a clause binding several names is satisfied by any one of them and a per-name reversal test
 * cannot tell.
 */
export function checkHomes(homes, placement, declaresAt) {
  const violations = []
  let entries = 0
  for (const [target, names] of Object.entries(homes)) {
    const row = placement[target]
    if (!row || row[2] !== 'rewritten') {
      violations.push(
        `${target}: the declaration homes name it and its verdict is \`${row ? row[2] : 'no row'}\`. ` +
          `A declaration leaves its module only where the row is \`rewritten\``
      )
      continue
    }
    const ownNames = declaresAt(row[0])
    for (const [name, home] of Object.entries(names)) {
      entries++
      const homeNames = declaresAt(DESTINATION_ROOT + home)
      if (homeNames === null) {
        violations.push(`${target}#${name}: its home ${home} does not exist`)
        continue
      }
      if (!homeNames.includes(name)) {
        violations.push(`${target}#${name}: its home ${home} declares no ${name}`)
        continue
      }
      if (ownNames !== null && ownNames.includes(name)) {
        violations.push(
          `${target}#${name}: ${row[0]} declares ${name} itself, so this entry overrides a mapping that was ` +
            `already right and would hide a wrong one`
        )
      }
    }
  }
  return { violations, entries }
}

// ---------------------------------------------------------------------------------------------
// Rule 6: the tree is the landed state, unless a later wave declares that it is not.
// ---------------------------------------------------------------------------------------------

/**
 * The declaration's own shape, JUDGED rather than accepted, because every field of it is a licence to
 * stop holding a body and a typo in any of them is a licence granted by accident.
 *
 * A key that is not a landing row is the shape that matters most: `wave-edits.json` is keyed by frozen
 * path like the ledger and the manifest, and a key spelled as a DESTINATION would silently declare
 * nothing while reading as a declaration, which is how `/internal` got back into the entry set through
 * a table of deleted entries in the hardening of 2026-09-29.
 */
export function checkWaveEditShape(declaration, placement) {
  const violations = []
  if (!/^[0-9a-f]{40}$/.test(String(declaration.landedCommit ?? ''))) {
    violations.push(`landedCommit is ${JSON.stringify(declaration.landedCommit)} and it must be a full 40-character commit id`)
  }
  // Held against the generator's own constant rather than merely typed, so the artefact and the table
  // cannot disagree about which wave landed these bodies.
  if (declaration.landedWave !== CARRY_WAVE) {
    violations.push(
      `landedWave is ${JSON.stringify(declaration.landedWave)} and build-carry-manifest.mjs's CARRY_WAVE is ` +
        `${CARRY_WAVE}. These bodies were landed by one wave and the two artefacts name it the same or neither is readable`
    )
  }
  const edits = declaration.edits
  if (edits === null || typeof edits !== 'object' || Array.isArray(edits)) {
    violations.push('edits must be an object keyed by frozen path, and an absent one is written `{}` rather than left out')
    return { violations, declared: 0 }
  }
  const landing = new Set(landingRows(placement).map(([frozen]) => frozen))
  for (const [frozen, edit] of Object.entries(edits)) {
    if (!landing.has(frozen)) {
      violations.push(
        `${frozen}: is declared as edited and it is not a landing row of the manifest. The keys here are ` +
          `FROZEN paths, as in the ledger and the manifest, and never destinations`
      )
      continue
    }
    if (edit === null || typeof edit !== 'object') {
      violations.push(`${frozen}: its declaration is ${JSON.stringify(edit)} and it must be an object carrying a wave and a why`)
      continue
    }
    if (!Number.isInteger(edit.wave) || edit.wave <= declaration.landedWave) {
      violations.push(
        `${frozen}: declares wave ${JSON.stringify(edit.wave)}, and only a wave after ${declaration.landedWave} can ` +
          `edit a landed body. The carry's own edits are the ledger's job and not this list's`
      )
    }
    if (typeof edit.why !== 'string' || edit.why.trim().length === 0) {
      violations.push(`${frozen}: declares no reason. A body that stops being the one wave ${declaration.landedWave} landed says why in the same commit`)
    }
  }
  return { violations, declared: Object.keys(edits).length }
}

/**
 * Rule 6 over every landing row, in both directions.
 *
 * `landed` is the blob id map of the landed commit, keyed by destination. `treeBlobOf` returns the blob
 * id of what is on disk, or null when the file is absent, which rule 3 is what reports: this rule stays
 * silent there rather than saying the same thing twice in words that read like a second defect.
 */
export function checkLandedState({ placement, edits, landed, treeBlobOf }) {
  const violations = []
  let unchanged = 0
  let changed = 0
  for (const [frozen, row] of landingRows(placement)) {
    const destination = row[0]
    const atLanding = landed.get(destination)
    const onDisk = treeBlobOf(destination)
    const declared = Object.hasOwn(edits, frozen) ? edits[frozen] : null
    if (atLanding === undefined) {
      violations.push(
        `${frozen}: lands at ${destination} and the landed commit holds no such file. Either the row's ` +
          `destination moved after the carry, which is a manifest change and not a wave edit, or the ` +
          `pinned commit is not the one that landed these rows`
      )
      continue
    }
    if (onDisk === null) continue
    if (declared === null && onDisk !== atLanding) {
      violations.push(
        `${frozen}: the body at ${destination} is not the one wave ${CARRY_WAVE} landed and no wave declares ` +
          `the change. Add it to design/sol-build/wave-edits.json with its wave and its reason, in the ` +
          `commit that makes the edit`
      )
      continue
    }
    if (declared !== null && onDisk === atLanding) {
      violations.push(
        `${frozen}: wave-edits.json says wave ${declared.wave} changed it and the body at ${destination} is ` +
          `byte for byte the one wave ${CARRY_WAVE} landed. A declaration that stopped being true is a ` +
          `licence nobody is using, and it has to leave with the change that reverted it`
      )
      continue
    }
    if (declared === null) unchanged++
    else changed++
  }
  return { violations, unchanged, changed }
}

// ---------------------------------------------------------------------------------------------
// Wiring.
// ---------------------------------------------------------------------------------------------

/**
 * Every blob id in one `git ls-tree -r` output, by path, in one git call.
 *
 * `strip` is what comes off the front of each path, so the frozen caller keys by the path a manifest
 * row uses, relative to `packages/core/`, and the landed caller keys by the destination a row already
 * carries, relative to the repository root. ONE reader with a parameter rather than a sibling beside
 * it: a second, weaker reader written next to a tested one is the defect the round of 2026-09-28
 * found in this bundle, and the landed half would have been exactly that.
 */
export function blobsFrom(lsTreeOutput, strip = '') {
  const map = new Map()
  for (const line of lsTreeOutput.split('\n')) {
    const m = /^\d+ blob ([0-9a-f]{40})\t(.+)$/.exec(line)
    if (m) map.set(strip ? m[2].replace(strip, '') : m[2], m[1])
  }
  return map
}

/**
 * `resolve` rather than `join`, so an absolute path passed as `--ledger` is read where it is. With
 * `join` a scratch ledger was looked for under the repository root and the run refused, which is the
 * refusal the self-test watched before this line was right.
 */
function readIn(root) {
  return (relative) => {
    const at = resolve(root, relative)
    return existsSync(at) ? readFileSync(at, 'utf8') : null
  }
}

export function run({
  root,
  corpus,
  placement = PLACEMENT,
  homes = DECLARATION_HOMES,
  ledgerPath = LEDGER,
  waveEditsPath = WAVE_EDITS,
  /**
   * The repository holding the landed commit and the declaration that pins it. It defaults to this
   * one and is injectable for the same reason `--root` is: the mutant campaign runs a COPY of this
   * gate inside a scratch tree that is not a repository, so without this knob every one of its
   * mutants would be killed by a refusal rather than by a case, and its null mutant would be red.
   */
  landedRepo = ROOT,
  log = console.log,
}) {
  const read = readIn(root)
  const ledgerText = read(ledgerPath)
  if (ledgerText === null) return { code: 2, refusal: `there is no ${ledgerPath} under ${root}` }
  const censusText = read(CENSUS)
  if (censusText === null) return { code: 2, refusal: `there is no ${CENSUS} under ${root}` }
  // From the LANDED REPOSITORY and not from `root`, for the same reason the landed blobs are: the
  // landed state is a property of the repository that carried these bodies, and `--root` exists to
  // plant files.
  const waveEditsText = readIn(landedRepo)(waveEditsPath)
  if (waveEditsText === null) return { code: 2, refusal: `there is no ${waveEditsPath} under ${landedRepo}` }
  const ledger = JSON.parse(ledgerText)
  const census = JSON.parse(censusText)
  const declaration = JSON.parse(waveEditsText)

  const failures = []
  const say = (line) => log(line)

  const r6a = checkWaveEditShape(declaration, placement)
  failures.push(...r6a.violations.map((v) => `rule 6  ${v}`))
  // A declaration this gate cannot read is not a declaration, and reading past it would let rules 1
  // and 5 pick their body from a field whose shape nobody checked.
  if (r6a.violations.length > 0) return { code: 1, failures }
  const edits = declaration.edits

  /**
   * THE LANDED STATE COMES FROM GIT IN THE LANDED REPOSITORY and never from `root`, which exists so
   * the self-test can plant a scratch tree of FILES. The landed commit is a property of the
   * repository that carried these bodies, which is this one unless `SOL_LANDED_REPO` says otherwise.
   */
  const selfGit = (...args) => execFileSync('git', ['-C', landedRepo, ...args], { maxBuffer: 256 << 20 }).toString('utf8')
  let landed
  try {
    landed = blobsFrom(selfGit('ls-tree', '-r', declaration.landedCommit, DESTINATION_ROOT))
  } catch (error) {
    return {
      code: 2,
      refusal:
        `${landedRepo} does not hold the landed commit ${declaration.landedCommit} that ${waveEditsPath} pins, so the ` +
        `body wave ${CARRY_WAVE} landed cannot be read and rules 1, 5 and 6 have nothing to compare against. ` +
        `This gate refuses rather than reporting a rule it did not run, because unlike the frozen monorepo ` +
        `that commit is part of THIS repository: ${String(error.message).split('\n')[0]}`,
    }
  }
  if (landed.size === 0) {
    return { code: 2, refusal: `${declaration.landedCommit}:${DESTINATION_ROOT} is empty in ${landedRepo}` }
  }

  /**
   * The body wave 2 landed: what is on disk for a row no wave has declared, and the landed commit's
   * own blob for one that has. Rules 1, 5 and the declaration homes all read THIS and not the tree,
   * which is what keeps the carry's claim checkable after wave 3 starts editing carried bodies.
   *
   * A DESTINATION THAT IS NOT A LANDING ROW READS THE LANDED COMMIT TOO, WHENEVER IT HAS ONE, and
   * that arm was missing until wave 4's ISO-01 walked into it. The declaration homes point at files
   * the CARRY created, which have no frozen path and therefore no `wave-edits.json` key: the one
   * sitting under `src/types/isolation_kind.ts` is where the carry sent `IsolationKind` out of
   * `src/models/base/isolation_kind.ts` under its `seam-types` reason. ISO-01 renames that
   * vocabulary to `Plane`, and with this arm absent the homes check read the WORKING TREE for it and
   * reported that the home declares no `IsolationKind`, which is true of the tree and says nothing
   * about the carry. The comment above `checkHomes` already stated the intent in those words, "a
   * declaration home is a fact about where the carry put a symbol, so a wave-3 edit to a declared
   * home must not be able to answer for it"; it was honoured only for destinations that happen to be
   * rows. A destination the landed commit does not have, which is every file a later wave creates,
   * still falls through to the tree, so nothing that used to be judged stops being judged.
   */
  const landedFor = new Map(landingRows(placement).map(([frozen, row]) => [row[0], frozen]))
  const landedCache = new Map()
  const readLanded = (destination) => {
    if (landedCache.has(destination)) return landedCache.get(destination)
    const frozenOfDestination = landedFor.get(destination)
    const isRow = frozenOfDestination !== undefined
    const declared = isRow && Object.hasOwn(edits, frozenOfDestination)
    let value
    if (!isRow) value = landed.has(destination) ? selfGit('cat-file', 'blob', landed.get(destination)) : read(destination)
    else if (!declared) value = read(destination)
    else if (!landed.has(destination)) value = null
    else value = selfGit('cat-file', 'blob', landed.get(destination))
    landedCache.set(destination, value)
    return value
  }

  const reversedCache = new Map()
  const reversedOf = (frozen) => {
    if (reversedCache.has(frozen)) return reversedCache.get(frozen)
    const body = readLanded(ledger[frozen].to)
    const value = body === null ? null : reverseCarried(body, ledger[frozen]).body
    reversedCache.set(frozen, value)
    return value
  }

  const r1 = checkReversal(ledger, readLanded, edits)
  failures.push(...r1.violations.map((v) => `rule 1  ${v}`))
  say(
    `rule 1  reversal: ${r1.reversed} of ${Object.keys(ledger).length} ledger row(s) reverse to their ` +
      `frozen blob, and ${r1.deleted} are declared deleted by a later wave`
  )

  const r2 = checkLedgerKeys(ledger, placement)
  failures.push(...r2.violations.map((v) => `rule 2  ${v}`))
  say(`rule 2  keys: ${Object.keys(ledger).length} ledger row(s) against ${r2.carried} \`carried\` row(s), both directions`)

  const r3 = checkDestinations(placement, (p) => existsSync(resolve(root, p)), edits)
  failures.push(...r3.violations.map((v) => `rule 3  ${v}`))
  say(
    `rule 3  destinations: ${r3.present} of ${landingRows(placement).length} landing row(s) have their ` +
      `file, and ${r3.deleted} are declared deleted`
  )

  const r4a = checkCensusRoot(ledger, census, reversedOf)
  failures.push(...r4a.violations.map((v) => `rule 4  ${v}`))
  say(`rule 4  census root: ${r4a.held} row(s) held against ${CENSUS}, measured at ${census.frozenAt}`)

  // The LANDED body, like rules 1 and 5: a declaration home is a fact about where the carry put a
  // symbol, so a wave-3 edit to a declared home must not be able to answer for it.
  const homesVerdict = checkHomes(homes, placement, (p) => {
    const body = readLanded(p)
    return body === null ? null : declaredNames(body)
  })
  failures.push(...homesVerdict.violations.map((v) => `homes   ${v}`))
  say(`homes   ${homesVerdict.entries} declaration home(s) held in both directions`)

  const r6 = checkLandedState({
    placement,
    edits,
    landed,
    treeBlobOf: (destination) => {
      const body = read(destination)
      return body === null ? null : blobId(Buffer.from(body, 'utf8'))
    },
  })
  failures.push(...r6.violations.map((v) => `rule 6  ${v}`))
  say(
    `rule 6  landed state: ${r6.unchanged} landing row(s) are the body wave ${CARRY_WAVE} landed at ` +
      `${declaration.landedCommit.slice(0, 7)}, and ${r6.changed} declare a later wave's edit, held both ways`
  )

  if (!corpus) {
    say(
      `rule 4  git root: NOT RUN, and rule 5 with it. The frozen repository was not given, so the only thing ` +
        `holding \`frozenBlob\` is the census, which is a second committed artefact and not a root of trust: a ` +
        `body, its row and that census can be rewritten together, with \`census-derivations.json\` after them. ` +
        `Run \`node scripts/check-carried-diff.mjs --corpus <dir of the repository at ${FROZEN_COMMIT}>\``
    )
  } else {
    const git = (...args) => execFileSync('git', ['-C', corpus, ...args], { maxBuffer: 256 << 20 }).toString('utf8')
    let lsTree
    try {
      lsTree = git('ls-tree', '-r', FROZEN_COMMIT, 'packages/core')
    } catch (error) {
      return { code: 2, refusal: `${corpus} is not a repository holding ${FROZEN_COMMIT}: ${String(error.message).split('\n')[0]}` }
    }
    const blobs = blobsFrom(lsTree, 'packages/core/')
    if (blobs.size === 0) return { code: 2, refusal: `${FROZEN_COMMIT}:packages/core is empty in ${corpus}` }

    const r4b = checkGitRoot(ledger, blobs)
    failures.push(...r4b.violations.map((v) => `rule 4  ${v}`))
    say(`rule 4  git root: ${r4b.held} row(s) held against \`git ls-tree ${FROZEN_COMMIT}\` in ${corpus}`)

    const frozenCache = new Map()
    const frozenOf = (frozen) => {
      if (!frozenCache.has(frozen)) {
        frozenCache.set(
          frozen,
          blobs.has(frozen)
            ? execFileSync('git', ['-C', corpus, 'cat-file', 'blob', blobs.get(frozen)], { maxBuffer: 64 << 20 }).toString('utf8')
            : null
        )
      }
      return frozenCache.get(frozen)
    }
    const r5 = checkReasons({ placement, tree: new Set(blobs.keys()), homes, frozenOf, treeOf: readLanded })
    failures.push(...r5.violations.map((v) => `rule 5  ${v}`))
    const withExport = r5.explained.filter((e) => e.exports > 0).length
    const withComma = r5.explained.filter((e) => e.commas > 0).length
    say(
      `rule 5  reasons: ${r5.explained.length} of ${judgedRows(placement).length} mechanical row(s) explained by ` +
        `their words (${withExport} by an \`export\` keyword, ${withComma} by a dropped comma)`
    )

    const r5b = checkRederivation({ ledger, placement, tree: new Set(blobs.keys()), homes, frozenOf })
    failures.push(...r5b.violations.map((v) => `rule 5  ${v}`))
    say(`rule 5  re-derivation: ${r5b.pairs} specifier edit(s) over ${r5b.rows} row(s) follow from the declaration homes`)
  }

  return { code: failures.length > 0 ? 1 : 0, failures }
}

function main(argv) {
  // An empty `SOL_FROZEN_CORPUS` is no corpus and not a path of zero characters, which `??` would have
  // passed straight to `existsSync` and turned into a refusal.
  const fromEnv = process.env.SOL_FROZEN_CORPUS?.trim()
  const corpus = (argv.includes('--corpus') ? argv[argv.indexOf('--corpus') + 1] : null) ?? (fromEnv || null)
  const root = argv.includes('--root') ? argv[argv.indexOf('--root') + 1] : ROOT
  const ledgerPath = argv.includes('--ledger') ? argv[argv.indexOf('--ledger') + 1] : LEDGER
  const waveEditsPath = argv.includes('--wave-edits') ? argv[argv.indexOf('--wave-edits') + 1] : WAVE_EDITS
  // The same trim-and-empty reading as the corpus above, because an all-whitespace variable taken for
  // a path is mutant M40 of this gate's committed campaign and it would arrive here as a refusal
  // naming a directory of zero characters.
  const landedFromEnv = process.env.SOL_LANDED_REPO?.trim()
  const landedRepo =
    (argv.includes('--landed-repo') ? argv[argv.indexOf('--landed-repo') + 1] : null) ?? (landedFromEnv || ROOT)
  if (landedRepo !== ROOT && !existsSync(landedRepo)) {
    console.error(`check-carried-diff: refusing, the landed repository ${landedRepo} does not exist`)
    process.exit(2)
  }
  if (corpus && !existsSync(corpus)) {
    console.error(`check-carried-diff: refusing, --corpus ${corpus} does not exist`)
    process.exit(2)
  }
  const verdict = run({ root, corpus, ledgerPath, waveEditsPath, landedRepo })
  if (verdict.refusal) {
    console.error(`check-carried-diff: refusing, ${verdict.refusal}`)
    process.exit(verdict.code)
  }
  if (verdict.failures.length > 0) {
    console.error(`check-carried-diff: FAIL (${verdict.failures.length})`)
    for (const f of verdict.failures) console.error(`  - ${f}`)
    process.exit(1)
  }
  console.log('check-carried-diff: OK')
}

// ---------------------------------------------------------------------------------------------
// The self-test: every rule planted, watched red, and restored.
// ---------------------------------------------------------------------------------------------

/** A tiny placement table with one row of each verdict, so a case can patch the DATA. */
function fixturePlacement(overrides = {}) {
  return {
    'src/a.ts': ['packages/sol/src/a.ts', 'unpublished', 'carried'],
    'src/b.ts': ['packages/sol/src/b.ts', '/sdk', 'rewritten', ['doc-comment']],
    'src/gone.ts': ['', 'unpublished', 'dropped'],
    'src/left.ts': ['@adonisjs-lasagna/metrics', 'unpublished', 'departs'],
    ...overrides,
  }
}

const FIXTURE_A = "import x from '../c/d.js'\nexport const a = 1\n"
const FIXTURE_LEDGER = {
  'src/a.ts': {
    to: 'packages/sol/src/a.ts',
    frozenBlob: blobId(Buffer.from("import x from './d.js'\nexport const a = 1\n", 'utf8')),
    specifiers: [["./d.js", '../c/d.js']],
    namedExport: null,
  },
}

function selfTest() {
  let cases = 0
  const failures = []
  const say = (label, ok, detail = '') => {
    cases++
    if (!ok) failures.push(`${label}${detail ? ': ' + detail : ''}`)
  }
  const red = (label, verdict, needle) =>
    say(label, verdict.violations.length > 0 && verdict.violations.some((v) => v.includes(needle)), JSON.stringify(verdict.violations))

  // --- rule 1 -------------------------------------------------------------------------------
  const readA = (p) => (p === 'packages/sol/src/a.ts' ? FIXTURE_A : null)
  say('rule 1: a clean row reverses', checkReversal(FIXTURE_LEDGER, readA).violations.length === 0)
  red(
    'rule 1: a hand edit in the body is red',
    checkReversal(FIXTURE_LEDGER, () => FIXTURE_A.replace('= 1', '= 2')),
    'reversing the ledger'
  )
  red(
    'rule 1: a frozenBlob of forty zeros is red',
    checkReversal({ 'src/a.ts': { ...FIXTURE_LEDGER['src/a.ts'], frozenBlob: '0'.repeat(40) } }, readA),
    'reversing the ledger'
  )
  red('rule 1: a missing landing file is red', checkReversal(FIXTURE_LEDGER, () => null), 'there is no file there')
  red(
    'rule 1: a recorded named export that is not the tail is red',
    checkReversal({ 'src/a.ts': { ...FIXTURE_LEDGER['src/a.ts'], namedExport: '\nexport { A }\n' } }, readA),
    'does not end with it'
  )
  red(
    'rule 1: a recorded edit the file does not carry is red',
    checkReversal(
      { 'src/a.ts': { ...FIXTURE_LEDGER['src/a.ts'], specifiers: [['./z.js', '../c/z.js']] } },
      readA
    ),
    'only 0 of them are in the file'
  )
  // THE STITCHED TEXT BETWEEN TWO EDITS, which is the mutant that survived `carry-apply.mjs`'s own
  // suite until 2026-10-31 and corrupted 111 of 280 outputs. A count of edits survives it; the body
  // does not, so this asserts the body.
  const twoEdits = {
    'src/t.ts': {
      to: 'packages/sol/src/t.ts',
      frozenBlob: blobId(Buffer.from("import x from './d.js'\nimport y from './e.js'\nexport const q = 1\n", 'utf8')),
      specifiers: [
        ['./d.js', '../c/d.js'],
        ['./e.js', '../c/e.js'],
      ],
      namedExport: null,
    },
  }
  say(
    'rule 1: two edits reverse and the text between them survives',
    checkReversal(twoEdits, () => "import x from '../c/d.js'\nimport y from '../c/e.js'\nexport const q = 1\n").violations.length === 0
  )
  say(
    'rule 1: reverseCarried undoes the tail before the specifiers',
    reverseCarried(FIXTURE_A + '\nexport { a }\n', { ...FIXTURE_LEDGER['src/a.ts'], namedExport: '\nexport { a }\n' }).body ===
      "import x from './d.js'\nexport const a = 1\n"
  )

  // --- rule 2 -------------------------------------------------------------------------------
  const placement = fixturePlacement()
  say('rule 2: the clean pair holds', checkLedgerKeys(FIXTURE_LEDGER, placement).violations.length === 0)
  red(
    'rule 2: a ledger row re-verdicted to rewritten is red',
    checkLedgerKeys(FIXTURE_LEDGER, fixturePlacement({ 'src/a.ts': ['packages/sol/src/a.ts', 'unpublished', 'rewritten', ['doc-comment']] })),
    'its entry left behind'
  )
  red(
    'rule 2: a carried row with no ledger entry is red',
    checkLedgerKeys({}, placement),
    'has no ledger row'
  )
  red(
    'rule 2: a ledger row with no manifest row at all is red',
    checkLedgerKeys({ 'src/ghost.ts': FIXTURE_LEDGER['src/a.ts'] }, placement),
    'no row in CARRY-MANIFEST.md'
  )
  red(
    'rule 2: a ledger `to` disagreeing with the manifest is red',
    checkLedgerKeys({ 'src/a.ts': { ...FIXTURE_LEDGER['src/a.ts'], to: 'packages/sol/src/elsewhere.ts' } }, placement),
    'the manifest sends it to'
  )

  // --- rule 3 -------------------------------------------------------------------------------
  say('rule 3: the clean set holds', checkDestinations(placement, () => true).violations.length === 0)
  say(
    'rule 3: a dropped and a departing row need no file',
    checkDestinations(placement, (p) => p.startsWith('packages/sol/')).violations.length === 0
  )
  red(
    'rule 3: a deleted landing file is red',
    checkDestinations(placement, (p) => p !== 'packages/sol/src/a.ts'),
    'there is no file there'
  )
  // THE DELETION ARM, added by wave 6 and watched in both directions plus its null mutant. CTR-02
  // deletes a carried module outright, which no wave had done before: the frozen anchor must stay
  // (rule 2 refuses a re-verdict) and the destination is gone for good, so the only honest shape is a
  // declaration. These four cases are what keep the arm from being a hole: an absence nobody declared
  // is still red, and a declaration whose file came back is red too.
  const gone = (p) => p !== 'packages/sol/src/a.ts'
  const removal = { 'src/a.ts': { wave: 6, deleted: true, why: 'CTR-02 replaces the module' } }
  const removed = checkDestinations(placement, gone, removal)
  say(
    'rule 3: a declared deletion needs no file, and is counted as one',
    removed.violations.length === 0 && removed.deleted === 1,
    JSON.stringify(removed)
  )
  red(
    'rule 3: a declared deletion whose file is back is red, which is the other direction',
    checkDestinations(placement, () => true, removal),
    'DELETED it and there is a file at'
  )
  red(
    'rule 3: an absence declared by a row that is an EDIT and not a deletion is still red',
    checkDestinations(placement, gone, { 'src/a.ts': { wave: 6, why: 'edited, not deleted' } }),
    'there is no file there'
  )
  const reversalWithRemoval = checkReversal(FIXTURE_LEDGER, () => null, removal)
  say(
    'rule 1: a declared deletion is skipped there and counted, because that reader is the LANDED body',
    reversalWithRemoval.violations.length === 0 && reversalWithRemoval.deleted === 1,
    JSON.stringify(reversalWithRemoval)
  )

  // --- rule 4 -------------------------------------------------------------------------------
  const frozenBody = "import x from './d.js'\nexport const a = 1\n"
  const censusRow = {
    path: 'src/a.ts',
    bytes: Buffer.byteLength(frozenBody, 'utf8'),
    newlines: 2,
    sha256: createHash('sha256').update(frozenBody, 'utf8').digest('hex'),
    crlf: false,
  }
  const cleanCensus = { frozenAt: FROZEN_COMMIT, files: [censusRow] }
  const reversedOf = () => frozenBody
  say('rule 4: the census root holds', checkCensusRoot(FIXTURE_LEDGER, cleanCensus, reversedOf).violations.length === 0)
  red(
    'rule 4: a body the census does not digest to is red',
    checkCensusRoot(FIXTURE_LEDGER, cleanCensus, () => frozenBody.replace('= 1', '= 2')),
    'the census recorded'
  )
  red(
    'rule 4: a census measured at another commit is not a root',
    checkCensusRoot(FIXTURE_LEDGER, { ...cleanCensus, frozenAt: 'deadbee' }, reversedOf),
    'not a root of trust'
  )
  red(
    'rule 4: a ledger row the census does not carry is red',
    checkCensusRoot(FIXTURE_LEDGER, { frozenAt: FROZEN_COMMIT, files: [] }, reversedOf),
    'no row in the carry census'
  )
  red(
    'rule 4: a byte count the census disagrees with is red',
    checkCensusRoot(FIXTURE_LEDGER, { ...cleanCensus, files: [{ ...censusRow, bytes: censusRow.bytes + 1 }] }, reversedOf),
    'the census recorded'
  )
  // CRLF is the half that makes the two artefacts commensurable, and the census folds it away.
  const crlfBody = frozenBody.replace(/\n/g, '\r\n')
  say(
    'rule 4: a CRLF frozen body is held through the fold',
    checkCensusRoot(
      { 'src/a.ts': { ...FIXTURE_LEDGER['src/a.ts'], frozenBlob: blobId(Buffer.from(crlfBody, 'utf8')) } },
      { frozenAt: FROZEN_COMMIT, files: [{ ...censusRow, bytes: Buffer.byteLength(crlfBody, 'utf8'), crlf: true }] },
      () => crlfBody
    ).violations.length === 0
  )
  const blobs = new Map([['src/a.ts', FIXTURE_LEDGER['src/a.ts'].frozenBlob]])
  say('rule 4: the git root holds', checkGitRoot(FIXTURE_LEDGER, blobs).violations.length === 0)
  red(
    'rule 4: a frozenBlob git disagrees with is red',
    checkGitRoot(FIXTURE_LEDGER, new Map([['src/a.ts', 'a'.repeat(40)]])),
    'says the frozen blob is'
  )
  red('rule 4: a row the frozen tree has no file for is red', checkGitRoot(FIXTURE_LEDGER, new Map()), 'holds no such file')
  // THE TYPE WORD IS WHY THIS READS `blob` AND NOT `\w+`, and asserting the blob alone could not tell:
  // a campaign mutant widened the word and this case still passed, because the tree line it then
  // captured was a key nobody looked at. The size is what holds it.
  const lsTree = blobsFrom(
    `100644 blob ${'b'.repeat(40)}\tpackages/core/src/a.ts\n040000 tree ${'c'.repeat(40)}\tpackages/core/src\n`,
    'packages/core/'
  )
  say(
    'rule 4: ls-tree is read by mode, type and tab, and a tree is not a blob',
    lsTree.get('src/a.ts') === 'b'.repeat(40) && lsTree.size === 1 && !lsTree.has('src'),
    JSON.stringify([...lsTree])
  )
  // THE SAME READER, UNSTRIPPED, is what answers the landed state, so this case is what says the
  // parameter is a parameter rather than a frozen path dressed up.
  const landedTree = blobsFrom(`100644 blob ${'d'.repeat(40)}\tpackages/sol/src/a.ts\n`)
  say(
    'rule 6: the same reader keys by the whole path when nothing is stripped',
    landedTree.get('packages/sol/src/a.ts') === 'd'.repeat(40) && landedTree.size === 1,
    JSON.stringify([...landedTree])
  )

  // --- rule 5: the tokeniser ----------------------------------------------------------------
  say('tokens: a line comment is dropped', tokensOf('const a = 1 // note\n').join(' ') === tokensOf('const a = 1\n').join(' '))
  say('tokens: a doc comment is dropped', tokensOf('/** doc */\nexport const a = 1\n').join(' ') === tokensOf('export const a = 1\n').join(' '))
  // A TEMPLATE LITERAL WITH A SUBSTITUTION, which is where a bare scanner loses the file. Driving
  // `ts.createScanner` directly read the `}` as a close brace and then swallowed from the next
  // backtick to the one after it, which put real code and whole doc comments inside one token.
  const template = 'const a = `x ${b} y`\n/** doc */\nconst c = 1\n'
  say(
    'tokens: a template substitution does not desync the rest of the file',
    tokensOf(template).join(' ') === tokensOf('const a = `x ${b} y`\nconst c = 1\n').join(' ') &&
      tokensOf(template).some((t) => t.startsWith('ConstKeyword')) &&
      !tokensOf(template).some((t) => t.includes('doc'))
  )
  // A REGEX LITERAL HOLDING A QUOTE is finding 11 of the wave-2 record, where `stripComments`
  // desyncs and leaves comments live for the rest of the file. The parser keeps it one token.
  say(
    'tokens: a regex literal holding a quote stays one token',
    tokensOf('const r = /"/g\n// after\nconst s = 2\n').filter((t) => t.startsWith('RegularExpressionLiteral')).length === 1 &&
      !tokensOf('const r = /"/g\n// after\nconst s = 2\n').some((t) => t.includes('after'))
  )
  say(
    'tokens: a mapped specifier replaces the literal and nothing else',
    tokensOf("import x from '../c/d.js'\n", () => './d.js').join(' ') === tokensOf("import x from './d.js'\n").join(' ')
  )
  say(
    'tokens: a string that is not a specifier is left alone',
    tokensOf("const a = '../c/d.js'\n", () => './d.js').join(' ') === tokensOf("const a = '../c/d.js'\n").join(' ')
  )

  // --- rule 5: the judgement ----------------------------------------------------------------
  const toks = (s) => tokensOf(s)
  say(
    'rule 5: a comment-only change is explained by doc-comment',
    judgeMechanical(toks('/** one */\nexport const a = 1\n'), toks('/** two */\nexport const a = 1\n'), ['doc-comment']).unexplained.length === 0
  )
  // FINDING 4's OWN REPRODUCTION: `||` flipped to `&&` under the reason `doc-comment`.
  const flipped = judgeMechanical(toks('const ok = a || b\n'), toks('const ok = a && b\n'), ['doc-comment'])
  say('rule 5: a flipped operator under doc-comment is red', flipped.unexplained.length === 1, JSON.stringify(flipped))
  say(
    'rule 5: an inserted export keyword is explained by forced-export',
    judgeMechanical(toks('interface Q { n: string }\n'), toks('export interface Q { n: string }\n'), ['forced-export']).exports.length === 1
  )
  say(
    'rule 5: the same insertion under doc-comment alone is red',
    judgeMechanical(toks('interface Q { n: string }\n'), toks('export interface Q { n: string }\n'), ['doc-comment']).unexplained.length === 1
  )
  say(
    'rule 5: three inserted export keywords are counted',
    judgeMechanical(
      toks('type A = 1\ntype B = 2\ntype C = 3\n'),
      toks('export type A = 1\nexport type B = 2\nexport type C = 3\n'),
      ['forced-export']
    ).exports.length === 3
  )
  say(
    'rule 5: a dropped trailing comma is explained by formatting',
    judgeMechanical(toks('f(\n  a,\n  b,\n)\n'), toks('f(a, b)\n'), ['formatting']).commas === 1
  )
  say(
    'rule 5: a dropped comma plus a changed token is red',
    judgeMechanical(toks('f(\n  a,\n  b,\n)\n'), toks('f(a, c)\n'), ['formatting']).unexplained.length === 1
  )
  say(
    'rule 5: a dropped comma under doc-comment alone is red',
    judgeMechanical(toks('f(\n  a,\n  b,\n)\n'), toks('f(a, b)\n'), ['doc-comment']).unexplained.length === 1
  )
  const appendedCase = stripAppendedExport(toks('export default class A {}\n'), toks('export default class A {}\nexport { A }\n'))
  say('rule 5: the appended named export comes off the tail', appendedCase.appended === 'A')
  say(
    'rule 5: a named export the frozen body already had is not stripped',
    stripAppendedExport(toks('class A {}\nexport { A }\n'), toks('class A {}\nexport { A }\n')).appended === null
  )
  // A TAIL THAT IS NOT AN EXPORT CLAUSE, AND THE TWO STREAMS DIFFERING, which is the only input on
  // which the shape test decides anything. With both streams equal a mutant that deleted the shape
  // test still returned null, because the second test then matched.
  say(
    'rule 5: an export the tail does not carry is not invented',
    stripAppendedExport(toks('const a = 1\n'), toks('const a = 1\n')).appended === null &&
      stripAppendedExport(toks('const a = 1\n'), toks('const a = 2\n')).appended === null,
    JSON.stringify(stripAppendedExport(toks('const a = 1\n'), toks('const a = 2\n')))
  )

  // --- rule 5: checkReasons as a whole ------------------------------------------------------
  // The parts above are pure and this is the wiring that puts them together: the mapper built per
  // row, the tail stripped, the words judged. A row that is not TypeScript is the one input on which
  // the tokeniser has no business running, and nothing in this corpus is of that shape, so the case
  // is a fixture rather than a measurement.
  const reasonsPlacement = {
    'src/m.ts': ['packages/sol/src/m.ts', '/sdk', 'rewritten', ['doc-comment']],
  }
  say(
    'rule 5: a mechanical row whose comments alone moved is explained',
    checkReasons({
      placement: reasonsPlacement,
      tree: new Set(),
      homes: {},
      frozenOf: () => '/** one */\nexport default class A {}\n',
      treeOf: () => '/** two */\nexport default class A {}\nexport { A }\n',
    }).violations.length === 0
  )
  red(
    'rule 5: a mechanical row whose code moved is red',
    checkReasons({
      placement: reasonsPlacement,
      tree: new Set(),
      homes: {},
      frozenOf: () => 'export default class A {}\n',
      treeOf: () => 'export default class B {}\n',
    }),
    'a code token none of them names'
  )
  red(
    'rule 5: a mechanical row that is not TypeScript is red rather than judged',
    checkReasons({
      placement: { 'src/commands.json': ['packages/sol/src/commands.json', 'unpublished', 'rewritten', ['doc-comment']] },
      tree: new Set(),
      homes: {},
      frozenOf: () => '{ "a": 1 }\n',
      treeOf: () => '{ "a": 2 }\n',
    }),
    'this rule cannot judge it'
  )
  say(
    'rule 5: a row carrying one non-mechanical reason is not judged at all',
    judgedRows({ 'src/s.ts': ['packages/sol/src/s.ts', '/sdk', 'rewritten', ['doc-comment', 'seam']] }).length === 0
  )

  // --- rule 5: the mapper and the bound names -----------------------------------------------
  say("boundNames: a named clause", JSON.stringify(boundNames("import type { A, B as C } from './x.js'\n", 31)) === '["A","B"]')
  say('boundNames: a default import binds nothing in braces', boundNames("import A from './x.js'\n", 20).length === 0)
  // A BRACE THAT BELONGS TO AN EARLIER STATEMENT. Without the `import` guard the search walks back
  // past the import line into whatever braces precede it, and the names it reads there would send a
  // specifier to the home of a declaration the clause never mentioned. No case reached the guard
  // until a campaign mutant removed it and the suite stayed green.
  const beforeBrace = "const o = { a: 1 }\nimport A from './x.js'\n"
  say(
    'boundNames: a brace before the import statement binds nothing',
    boundNames(beforeBrace, specifierSites(beforeBrace)[0].start).length === 0,
    JSON.stringify(boundNames(beforeBrace, specifierSites(beforeBrace)[0].start))
  )
  const mapperPlacement = {
    'src/c/d.ts': ['packages/sol/src/z/d.ts', 'unpublished', 'rewritten', ['seam-types']],
  }
  const mapper = makeMapper({
    frozenPath: 'src/a/q.ts',
    newPath: 'src/z/q.ts',
    tree: new Set(['src/c/d.ts']),
    placement: mapperPlacement,
    homes: { 'src/c/d.ts': { Moved: 'src/types/moved.ts' } },
  })
  const site = specifierSites("import type { Moved } from '../c/d.js'\n")[0]
  say(
    'mapper: a bound name with a home goes to the home',
    mapper(site, "import type { Moved } from '../c/d.js'\n") === '../types/moved.js'
  )
  const plainSite = specifierSites("import type { Other } from '../c/d.js'\n")[0]
  say(
    'mapper: a bound name with no home goes to the target file',
    mapper(plainSite, "import type { Other } from '../c/d.js'\n") === './d.js'
  )
  say(
    'mapper: a target that lands nowhere maps to nothing',
    makeMapper({ frozenPath: 'src/a/q.ts', newPath: 'src/z/q.ts', tree: new Set(['src/c/d.ts']), placement: { 'src/c/d.ts': ['', 'unpublished', 'dropped'] }, homes: {} })(
      site,
      "import type { Moved } from '../c/d.js'\n"
    ) === null
  )

  // --- rule 5: the re-derivation ------------------------------------------------------------
  const rederivePlacement = {
    'src/a/q.ts': ['packages/sol/src/z/q.ts', 'unpublished', 'carried'],
    'src/c/d.ts': ['packages/sol/src/z/d.ts', 'unpublished', 'rewritten', ['seam-types']],
  }
  const rederiveSource = "import type { Moved } from '../c/d.js'\nexport const q = 1\n"
  const rederiveLedger = {
    'src/a/q.ts': { to: 'packages/sol/src/z/q.ts', frozenBlob: 'x', specifiers: [['../c/d.js', '../types/moved.js']], namedExport: null },
  }
  const rederiveArgs = {
    ledger: rederiveLedger,
    placement: rederivePlacement,
    tree: new Set(['src/c/d.ts']),
    homes: { 'src/c/d.ts': { Moved: 'src/types/moved.ts' } },
    frozenOf: () => rederiveSource,
  }
  say('rule 5: a recorded pair that follows from a home re-derives', checkRederivation(rederiveArgs).violations.length === 0)
  say('rule 5: and the pair is counted', checkRederivation(rederiveArgs).pairs === 1)
  // WITHOUT THE HOME the same row re-derives to the target file, which is finding 6's own shape: the
  // tool computed `./d.js` where the committed body says `../types/bootstrapper.js`.
  red('rule 5: the same row without its home is red', checkRederivation({ ...rederiveArgs, homes: {} }), 're-derives [../c/d.js becomes ./d.js]')
  red(
    'rule 5: a recorded pair the mapping does not produce at all is red',
    checkRederivation({
      ...rederiveArgs,
      ledger: { 'src/a/q.ts': { ...rederiveLedger['src/a/q.ts'], specifiers: [['../c/d.js', '../elsewhere/moved.js']] } },
    }),
    'does not follow from the declaration homes'
  )
  red(
    'rule 5: an edit the mapping produces and the ledger does not record is red',
    checkRederivation({ ...rederiveArgs, ledger: { 'src/a/q.ts': { ...rederiveLedger['src/a/q.ts'], specifiers: [] } } }),
    'the ledger records []'
  )
  // A SPECIFIER THAT COMES OUT THE SAME TEXT IS NOT AN EDIT, which is how a file and its target
  // moving together are left alone. Without that test every such site would read as a recorded edit
  // the ledger is missing, and every carried row would go red over nothing.
  const together = {
    ledger: { 'src/a/q.ts': { to: 'packages/sol/src/z/q.ts', frozenBlob: 'x', specifiers: [], namedExport: null } },
    placement: {
      'src/a/q.ts': ['packages/sol/src/z/q.ts', 'unpublished', 'carried'],
      'src/a/b.ts': ['packages/sol/src/z/b.ts', 'unpublished', 'carried'],
    },
    tree: new Set(['src/a/b.ts']),
    homes: {},
    frozenOf: () => "import x from './b.js'\nexport const q = 1\n",
  }
  say(
    'rule 5: a specifier whose text does not change is not a recorded edit',
    checkRederivation(together).violations.length === 0 && checkRederivation(together).rows === 1,
    JSON.stringify(checkRederivation(together))
  )
  // A BARE SPECIFIER IS NOT THIS GATE'S BUSINESS EITHER, and it is the shape the writer's own round
  // was burned by: `resolveFrozen` joins the importer's directory with the specifier, so a package
  // name colliding with a sibling directory resolves into the frozen tree and reads as an edit the
  // ledger is missing. The same test lives in `carry-apply.mjs`'s suite as its twenty-first case.
  const bareImport = {
    ...together,
    tree: new Set(['src/a/c/d.ts']),
    placement: {
      'src/a/q.ts': ['packages/sol/src/z/q.ts', 'unpublished', 'carried'],
      'src/a/c/d.ts': ['packages/sol/src/z/d.ts', 'unpublished', 'carried'],
    },
    frozenOf: () => "import p from 'c/d.js'\nexport const q = 1\n",
  }
  say(
    'rule 5: a bare specifier is not re-derived',
    checkRederivation(bareImport).violations.length === 0,
    JSON.stringify(checkRederivation(bareImport).violations)
  )

  // --- the declaration homes ----------------------------------------------------------------
  const homesPlacement = {
    'src/c/d.ts': ['packages/sol/src/z/d.ts', 'unpublished', 'rewritten', ['seam-types']],
  }
  const declares = (p) =>
    p === 'packages/sol/src/types/moved.ts' ? ['Moved'] : p === 'packages/sol/src/z/d.ts' ? ['default'] : null
  say(
    'homes: a clean entry holds',
    checkHomes({ 'src/c/d.ts': { Moved: 'src/types/moved.ts' } }, homesPlacement, declares).violations.length === 0
  )
  red(
    'homes: a home that does not declare the name is red',
    checkHomes({ 'src/c/d.ts': { Absent: 'src/types/moved.ts' } }, homesPlacement, declares),
    'declares no Absent'
  )
  red(
    'homes: a home that does not exist is red',
    checkHomes({ 'src/c/d.ts': { Moved: 'src/types/nowhere.ts' } }, homesPlacement, declares),
    'does not exist'
  )
  red(
    'homes: an entry whose target still declares the name is red',
    checkHomes({ 'src/c/d.ts': { default: 'src/types/moved.ts' } }, homesPlacement, (p) =>
      p === 'packages/sol/src/types/moved.ts' ? ['default'] : p === 'packages/sol/src/z/d.ts' ? ['default'] : null
    ),
    'overrides a mapping that was already right'
  )
  red(
    'homes: a target that is not a rewritten row is red',
    checkHomes({ 'src/c/d.ts': { Moved: 'src/types/moved.ts' } }, { 'src/c/d.ts': ['packages/sol/src/z/d.ts', 'unpublished', 'carried'] }, declares),
    'A declaration leaves its module only where the row is'
  )

  // --- rule 6 ------------------------------------------------------------------------------
  const LANDED = '4'.repeat(40)
  const declarationOf = (edits, over = {}) => ({ landedCommit: LANDED, landedWave: CARRY_WAVE, edits, ...over })
  const shape = (label, declaration, needle) => red(label, checkWaveEditShape(declaration, fixturePlacement()), needle)

  say('rule 6: an empty declaration is the clean first state', checkWaveEditShape(declarationOf({}), fixturePlacement()).violations.length === 0)
  say(
    'rule 6: a declaration over a landing row of either verdict holds',
    checkWaveEditShape(
      declarationOf({ 'src/a.ts': { wave: 3, why: 'LIF-01' }, 'src/b.ts': { wave: 4, why: 'ISO-12' } }),
      fixturePlacement()
    ).violations.length === 0
  )
  shape('rule 6: a short landedCommit is red', declarationOf({}, { landedCommit: '42441a6' }), 'full 40-character commit id')
  shape('rule 6: a landedWave that is not the carry wave is red', declarationOf({}, { landedWave: CARRY_WAVE + 1 }), "CARRY_WAVE is")
  shape('rule 6: edits left out rather than written `{}` is red', declarationOf(undefined), 'must be an object keyed by frozen path')
  shape('rule 6: an edits array is red', declarationOf([]), 'must be an object keyed by frozen path')
  // THE KEY SPELLED AS A DESTINATION, which is the shape that reads as a declaration and declares
  // nothing. It is the `/internal` defect of 2026-09-29 in this artefact's own vocabulary.
  shape(
    'rule 6: a key spelled as a destination rather than a frozen path is red',
    declarationOf({ 'packages/sol/src/a.ts': { wave: 3, why: 'LIF-01' } }),
    'never destinations'
  )
  shape('rule 6: a declaration over a dropped row is red', declarationOf({ 'src/gone.ts': { wave: 3, why: 'x' } }), 'not a landing row')
  shape('rule 6: a declaration over a departing row is red', declarationOf({ 'src/left.ts': { wave: 3, why: 'x' } }), 'not a landing row')
  shape('rule 6: the carry wave cannot declare its own edit', declarationOf({ 'src/a.ts': { wave: CARRY_WAVE, why: 'x' } }), "the ledger's job")
  shape('rule 6: a wave that is not an integer is red', declarationOf({ 'src/a.ts': { wave: '3', why: 'x' } }), 'only a wave after')
  shape('rule 6: a declaration with no reason is red', declarationOf({ 'src/a.ts': { wave: 3 } }), 'declares no reason')
  shape('rule 6: a reason of whitespace is red', declarationOf({ 'src/a.ts': { wave: 3, why: '   ' } }), 'declares no reason')
  shape('rule 6: a declaration that is not an object is red', declarationOf({ 'src/a.ts': 'wave 3' }), 'carrying a wave and a why')

  const landedMap = new Map([
    ['packages/sol/src/a.ts', 'a'.repeat(40)],
    ['packages/sol/src/b.ts', 'b'.repeat(40)],
  ])
  const state = (edits, treeBlobOf, landed = landedMap) =>
    checkLandedState({ placement: fixturePlacement(), edits, landed, treeBlobOf })
  const asLanded = (p) => landedMap.get(p) ?? null

  const clean = state({}, asLanded)
  say('rule 6: an untouched tree is the landed state', clean.violations.length === 0 && clean.unchanged === 2 && clean.changed === 0, JSON.stringify(clean))
  red('rule 6: an undeclared edit is red', state({}, (p) => (p === 'packages/sol/src/a.ts' ? 'f'.repeat(40) : asLanded(p))), 'no wave declares the change')
  const declaredEdit = state({ 'src/a.ts': { wave: 3, why: 'LIF-01' } }, (p) => (p === 'packages/sol/src/a.ts' ? 'f'.repeat(40) : asLanded(p)))
  say(
    'rule 6: a declared edit is green and counted apart',
    declaredEdit.violations.length === 0 && declaredEdit.changed === 1 && declaredEdit.unchanged === 1,
    JSON.stringify(declaredEdit)
  )
  red(
    'rule 6: a declaration over a body identical to the landed one is red',
    state({ 'src/a.ts': { wave: 3, why: 'LIF-01' } }, asLanded),
    'byte for byte'
  )
  // A `rewritten` row has no ledger row, so rule 1 never sees it: this is the case that says rule 6
  // covers the 280 and not the ledger's 186.
  red(
    'rule 6: an undeclared edit to a `rewritten` row is red too',
    state({}, (p) => (p === 'packages/sol/src/b.ts' ? 'f'.repeat(40) : asLanded(p))),
    'src/b.ts'
  )
  red(
    'rule 6: a destination the landed commit does not hold is red',
    state({}, asLanded, new Map([['packages/sol/src/a.ts', 'a'.repeat(40)]])),
    'the landed commit holds no such file'
  )
  // SILENT WHERE RULE 3 SPEAKS. Two rules naming one absent file reads as two defects, and the
  // campaign over this gate already measured that a doubled message hides which rule found it.
  const absent = state({}, (p) => (p === 'packages/sol/src/a.ts' ? null : asLanded(p)))
  say("rule 6: an absent landing file is rule 3's to report and not this one's", absent.violations.length === 0, JSON.stringify(absent))

  // --- the wiring, spawned ------------------------------------------------------------------
  // THE RULES ABOVE ARE PURE AND THE EXITS ARE NOT, so the cases that matter most spawn this file
  // over the real repository: a self-test that asserts functions and never runs the program is the
  // defect wave 0's closing round removed from two guards and `check.mjs`'s round found again.
  // THE CHILD'S ENVIRONMENT IS CLEARED OF `SOL_FROZEN_CORPUS` ON PURPOSE. Leaving it inherited made
  // the case below depend on whether the developer running the suite happens to have the frozen
  // repository exported, so it passed here and would have failed on the next machine.
  const spawn = (args, env = {}) => {
    const child = { ...process.env, ...env }
    if (!('SOL_FROZEN_CORPUS' in env)) delete child.SOL_FROZEN_CORPUS
    try {
      return { code: 0, out: execFileSync(process.execPath, [join(HERE, 'check-carried-diff.mjs'), ...args], { encoding: 'utf8', stdio: 'pipe', env: child }) }
    } catch (error) {
      return { code: error.status ?? -1, out: (error.stdout ?? '') + (error.stderr ?? '') }
    }
  }
  const bare = spawn([])
  say('spawn: the repository is green with no corpus', bare.code === 0 && bare.out.includes('check-carried-diff: OK'), bare.out.slice(-400))
  say('spawn: the run names the rules it did not run', bare.out.includes('NOT RUN'), bare.out.slice(-200))
  const scratch = mkdtempSync(join(tmpdir(), 'carried-diff-'))
  try {
    // A planted `frozenBlob` of forty zeros, which is finding 3's second half, end to end.
    const ledger = JSON.parse(readFileSync(join(ROOT, LEDGER), 'utf8'))
    const victim = Object.keys(ledger)[0]
    ledger[victim].frozenBlob = '0'.repeat(40)
    const patched = join(scratch, 'patched-ledger.json')
    writeFileSync(patched, JSON.stringify(ledger, null, 2))
    const planted = spawn(['--ledger', patched.split('\\').join('/')])
    say(
      'spawn: a frozenBlob of forty zeros is red end to end',
      planted.code === 1 && planted.out.includes(victim),
      `${planted.code} ${planted.out.slice(-300)}`
    )
    say('spawn: and the census says so too', planted.out.includes('rule 4'), planted.out.slice(-300))
    // ONE SCRATCH TREE FOR FIVE STATES, and the reason is cost rather than tidiness. Each state used
    // to get its own copy of the 280 landing rows, and the mutant campaign runs this whole suite once
    // per mutant: a second tree put 12,600 file copies on a 44-mutant run and the campaign stopped
    // finishing. The states are chained over the one tree instead, each restoring what it changed.
    const root2 = join(scratch, 'root')
    for (const relative of [LEDGER, CENSUS]) {
      mkdirSync(dirname(join(root2, relative)), { recursive: true })
      copyFileSync(join(ROOT, relative), join(root2, relative))
    }
    let copied = 0
    for (const [, row] of landingRows(PLACEMENT)) {
      const from = join(ROOT, row[0])
      if (!existsSync(from)) continue
      mkdirSync(dirname(join(root2, row[0])), { recursive: true })
      copyFileSync(from, join(root2, row[0]))
      copied++
    }
    for (const home of Object.values(DECLARATION_HOMES).flatMap((names) => Object.values(names))) {
      const relative = DESTINATION_ROOT + home
      if (!existsSync(join(root2, relative)) && existsSync(join(ROOT, relative))) {
        mkdirSync(dirname(join(root2, relative)), { recursive: true })
        copyFileSync(join(ROOT, relative), join(root2, relative))
      }
    }
    const rootArg = root2.split('\\').join('/')
    say(
      'spawn: a verbatim copy of every landing row is the landed state and is green',
      spawn(['--root', rootArg]).code === 0,
      `${copied} copied`
    )

    // A DECLARATION HOME IS A FACT ABOUT THE CARRY, so a later wave editing one must not be able to
    // answer for it. Wave 4's ISO-01 renames the vocabulary that one of the eight homes holds, and
    // until then this arm did not exist: a home that is not itself a landing row has no frozen path
    // and therefore no `wave-edits.json` key, so `readLanded` fell through to the WORKING TREE for
    // it and the homes rule reported that the home declares no `IsolationKind`, which is true of the
    // tree and says nothing about the carry.
    //
    // THE VICTIM IS DERIVED, for the reason the next block records about rule 6's: a case that names
    // a file is a case a later wave silently invalidates.
    //
    // AND IT HAS TO BE A HOME THE TREE STILL HAS, which the first derivation did not ask. CTR-08
    // deleted `src/observability/failure_policy.ts`, the first home in the table, so this block
    // emptied a file that was never copied and then threw ENOENT restoring it, and every case below
    // went unrun from that wave until CI first executed this suite. A home a later wave deleted is
    // not left unwitnessed by the condition: it is absent from the scratch tree the case above judges,
    // so that case is the one asserting an absent home is still read at the landed commit.
    const nonRowHome = Object.values(DECLARATION_HOMES)
      .flatMap((names) => Object.entries(names))
      .map(([name, home]) => ({ name, path: DESTINATION_ROOT + home }))
      .find(
        ({ path }) =>
          existsSync(join(ROOT, path)) && !landingRows(PLACEMENT).some(([, row]) => row[0] === path)
      )
    if (nonRowHome === undefined) {
      say('spawn: a declaration home that is not a landing row exists to test', false, 'none found')
    } else {
      writeFileSync(join(root2, nonRowHome.path), 'export const nothingDeclaredHere = 1\n')
      const edited = spawn(['--root', rootArg])
      say(
        'spawn: a non-row declaration home emptied in the tree is still judged at the landed commit',
        edited.code === 0,
        `${nonRowHome.path}#${nonRowHome.name}: ${edited.out.slice(-400)}`
      )
      say(
        'spawn: and the homes rule says it held all eight rather than skipping them',
        /homes {3}\d+ declaration home\(s\) held/.test(edited.out),
        edited.out.slice(-300)
      )
      copyFileSync(join(ROOT, nonRowHome.path), join(root2, nonRowHome.path))
    }

    // RULE 6 END TO END. This is the exact hazard wave 3 walks into, so it is spawned rather than
    // asserted on a function: an edit to a carried body with nothing declaring it.
    //
    // THE VICTIM IS DERIVED AND NOT NAMED, and this file is where that was measured. It used to name
    // `src/middleware/tenant_lifecycle_disposition.ts`, which wave 3 then DECLARED in
    // `wave-edits.json`, so the premise of the next five cases quietly evaporated: planting an edit
    // on a declared row is green by design, and these cases went red at HEAD while
    // `npm run check` stayed green, because the register runs the gates and not their self-tests. A
    // self-test that names a live fact a later wave is going to move is the same defect class as a
    // hard-coded count, so the victim is now the first `carried` row that NOTHING declares, and it
    // keeps being one as long as any such row exists.
    const realEdits = JSON.parse(
      readFileSync(join(process.env.SOL_LANDED_REPO?.trim() || ROOT, WAVE_EDITS), 'utf8')
    ).edits
    const victimRow = landingRows(PLACEMENT).find(
      ([frozen, row]) => row[2] === 'carried' && realEdits[frozen] === undefined
    )
    if (!victimRow) {
      throw new Error(
        'the self-test needs one carried landing row that wave-edits.json does not declare, and ' +
          'every one is now declared. Rule 6 can no longer be exercised end to end from this tree.'
      )
    }
    const victimAt = join(root2, victimRow[1][0])
    writeFileSync(victimAt, readFileSync(join(ROOT, victimRow[1][0]), 'utf8') + '\n// planted by the self-test\n')
    const edited = spawn(['--root', rootArg])
    // THE NEEDLE IS RULE 6'S VIOLATION AND NOT THE WORDS "rule 6", which its own summary line prints
    // on every run. Written the lazy way this case passed with rule 6's undeclared branch disabled,
    // because rule 1 failed the run on its own and the summary carried the words: measured here by
    // planting that mutant, which is M41 of the committed campaign.
    say(
      'spawn: an undeclared wave edit to a carried body is red end to end',
      edited.code === 1 && edited.out.includes('rule 6  ' + victimRow[0]) && edited.out.includes('no wave declares the change'),
      `${edited.code} ${edited.out.slice(-500)}`
    )
    say(
      'spawn: and rule 1 names it too, since the tree is the landed body while nothing declares otherwise',
      edited.out.includes('rule 1  ' + victimRow[0]) && edited.out.includes("reversing the ledger's edits"),
      edited.out.slice(-500)
    )
    const declared = join(scratch, 'declared.json')
    writeFileSync(
      declared,
      JSON.stringify({
        // Through the SAME env-aware path the run uses, so a copy of this gate inside the mutant
        // campaign's scratch root reads the declaration where its landed state actually is.
        landedCommit: JSON.parse(readFileSync(join(process.env.SOL_LANDED_REPO?.trim() || ROOT, WAVE_EDITS), 'utf8')).landedCommit,
        landedWave: CARRY_WAVE,
        why: ['the self-test'],
        // THE REAL DECLARATIONS PLUS THE VICTIM, and not the victim alone. The scratch tree is a copy
        // of the WORKING tree, so every row a later wave has edited is already different from the
        // landed body; a one-entry map would leave all of those undeclared and the run would be red
        // for reasons that have nothing to do with the case. This is the same lesson as the victim
        // above from the other side: what the fixture may replace is the one row it is about.
        edits: { ...realEdits, [victimRow[0]]: { wave: 3, why: 'planted by the self-test' } },
      })
    )
    const declaredArg = declared.split('\\').join('/')
    const withDeclaration = spawn(['--root', rootArg, '--wave-edits', declaredArg])
    // EVERY LEDGER ROW IS ACCOUNTED FOR, which is the claim, and since wave 6 it is a SUM rather
    // than one number: a row a later wave declared deleted is skipped by rule 1 on purpose, because
    // that rule's reader is the landed body where the file is always still present. So the case
    // reads both counts and adds them, which is the same assertion it always made and cannot be
    // satisfied by a row quietly dropping out of both.
    const reversalLine = /rule 1 {2}reversal: (\d+) of (\d+) ledger row\(s\).*?(\d+) are declared deleted/.exec(
      withDeclaration.out
    )
    say(
      'spawn: declaring it is green AND rule 1 accounts for every ledger row from the landed body',
      withDeclaration.code === 0 &&
        reversalLine !== null &&
        Number(reversalLine[1]) + Number(reversalLine[3]) === Number(reversalLine[2]),
      `${withDeclaration.code} ${JSON.stringify(reversalLine?.slice(1))} ${withDeclaration.out.slice(-400)}`
    )
    // The two counts are DERIVED from the fixture rather than written down, for the same reason the
    // victim is: `280 - declared` moves every time a wave declares another row, and a literal here
    // would be a third fact about the live tree waiting to go stale.
    // AND A DECLARED DELETION IS IN NEITHER COUNT, which is wave 6's arm seen from rule 6: that rule
    // returns early on a destination the tree does not have, so a deleted row is not `unchanged` and
    // not `changed`. Derived from the live declarations for the same reason the two counts beside it
    // are: a literal would be a fourth fact about the tree waiting to go stale.
    const declaredDeletions = Object.values(realEdits).filter((row) => row.deleted === true).length
    const declaredCount = Object.keys(realEdits).length + 1 - declaredDeletions
    const landedCount = landingRows(PLACEMENT).length - declaredCount - declaredDeletions
    say(
      'spawn: and rule 6 counts the declared row apart from the landed ones',
      new RegExp(
        `rule 6 {2}landed state: ${landedCount} landing row\\(s\\).*${declaredCount} declare`
      ).test(withDeclaration.out),
      `expected ${landedCount} landed and ${declaredCount} declared: ${withDeclaration.out.slice(-400)}`
    )
    // THE OTHER DIRECTION: put the landed body back and leave the declaration standing, which is the
    // state a reverted wave-3 commit leaves if it forgets the list.
    copyFileSync(join(ROOT, victimRow[1][0]), victimAt)
    const stale = spawn(['--root', rootArg, '--wave-edits', declaredArg])
    say(
      'spawn: a declaration left behind by a reverted edit is red end to end',
      stale.code === 1 && stale.out.includes('byte for byte'),
      `${stale.code} ${stale.out.slice(-400)}`
    )

    // A deleted carried file, which is finding 5, over the same tree now that it is whole again.
    rmSync(join(root2, 'packages/sol/src/commands/tenant_seed.ts'))
    const deleted = spawn(['--root', rootArg])
    say(
      'spawn: a deleted carried file is red over a tree that is otherwise whole',
      deleted.code === 1 && deleted.out.includes('tenant_seed.ts'),
      `${copied} copied, ${deleted.code} ${deleted.out.slice(-400)}`
    )
    say(
      'spawn: and rules 1 and 3 both name it rather than one of them',
      (deleted.out.match(/tenant_seed\.ts/g) ?? []).length >= 2,
      deleted.out.slice(-400)
    )
    // A landed commit this repository does not hold: a refusal with exit 2 rather than a rule that
    // prints NOT RUN, which is the one place this gate's posture differs from rule 4's.
    const noHistory = join(scratch, 'no-history.json')
    writeFileSync(
      noHistory,
      JSON.stringify({ landedCommit: '0'.repeat(40), landedWave: CARRY_WAVE, why: ['the self-test'], edits: {} })
    )
    const refusedCommit = spawn(['--wave-edits', noHistory.split('\\').join('/')])
    say(
      'spawn: a landed commit the repository does not hold is a refusal with exit 2',
      refusedCommit.code === 2 && refusedCommit.out.includes('does not hold the landed commit'),
      `${refusedCommit.code} ${refusedCommit.out.slice(-400)}`
    )
    const badShape = join(scratch, 'bad-shape.json')
    writeFileSync(badShape, JSON.stringify({ landedCommit: '42441a6', landedWave: CARRY_WAVE, edits: {} }))
    const refusedShape = spawn(['--wave-edits', badShape.split('\\').join('/')])
    say(
      'spawn: a declaration whose shape is unreadable fails before any body is chosen',
      refusedShape.code === 1 && refusedShape.out.includes('full 40-character commit id') && !refusedShape.out.includes('rule 1  reversal'),
      `${refusedShape.code} ${refusedShape.out.slice(-400)}`
    )

    // THE WORDING IS THE ASSERTION HERE, because a missing directory would also fail at `git ls-tree`
    // with exit 2 and the word "refusing" in it. A campaign mutant deleted the check that tells a
    // typed path from a directory that is not the frozen repository, and the case could not tell.
    const refused = spawn(['--corpus', join(scratch, 'nothing-here')])
    say(
      'spawn: a corpus that does not exist is refused as missing rather than as not a repository',
      refused.code === 2 && refused.out.includes('does not exist'),
      `${refused.code} ${refused.out}`
    )
    const notARepo = spawn(['--corpus', scratch.split('\\').join('/')])
    say('spawn: a corpus with no frozen commit is a refusal with exit 2', notARepo.code === 2 && notARepo.out.includes('refusing'), `${notARepo.code} ${notARepo.out}`)
    // THE ENVIRONMENT VARIABLE IS READ, proved with a path that cannot exist on any machine rather
    // than with the frozen repository, which this suite must not need.
    const viaEnv = spawn([], { SOL_FROZEN_CORPUS: join(scratch, 'from-the-environment').split('\\').join('/') })
    say(
      'spawn: SOL_FROZEN_CORPUS is read as the corpus',
      viaEnv.code === 2 && viaEnv.out.includes('from-the-environment'),
      `${viaEnv.code} ${viaEnv.out}`
    )
    const emptyEnv = spawn([], { SOL_FROZEN_CORPUS: '   ' })
    say(
      'spawn: an empty SOL_FROZEN_CORPUS is no corpus rather than a path',
      emptyEnv.code === 0 && emptyEnv.out.includes('NOT RUN'),
      `${emptyEnv.code} ${emptyEnv.out.slice(-200)}`
    )
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }

  console.log(`check-carried-diff self-test: ${cases} cases`)
  if (failures.length > 0) {
    for (const f of failures) console.error('FAIL ' + f)
    process.exit(1)
  }
}

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`,
// every guard below reads false and this script exits 0 having examined nothing, which is how
// all 33 of them were silent no-ops while `engines.node` still said `>=24.0.0`. Measured with a
// 24.1.0 binary on 2026-10-31. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else main(process.argv.slice(2))
}
