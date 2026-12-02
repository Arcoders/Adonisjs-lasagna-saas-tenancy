#!/usr/bin/env node
/**
 * Every tracked file's WORKING TREE line endings agree with the blob git holds for it.
 *
 * WHY THIS EXISTS, and it is a rule two sessions of wave 8 paid for rather than a precaution.
 * `.gitattributes` says `* text=auto eol=lf`, so git normalises on the way in and checks out LF.
 * A script that reads a tracked file with Python's `open(p, 'r')` and writes it back with
 * `open(p, 'w')` translates `\r\n` to `\n` on the read and `\n` to `\r\n` on the write, so a file
 * that was LF comes back CRLF IN ITS ENTIRETY. `git diff` shows the intended change and nothing
 * else, because the normalisation on commit undoes the damage before the blob is written, and the
 * COMMITTED state is therefore always correct. What is wrong is the tree, and the tree is what a
 * scanner reads.
 *
 * THE DEFECT IS NOT COSMETIC, because this repository has guards that anchor on multi-line text and
 * read the working tree. `check-mutant-campaigns.mjs` went red on 2026-12-02 over
 * `round-2026-11-03/kill-iso10-mutants.mjs`, which anchors four mutants on text containing `\n`:
 * every one of those newlines had become `\r\n` in the tree, so four LIVE mutants were reported
 * MISSING over code that was present and unchanged, in a file whose own diff was clean. The
 * diagnosis cost more than the repair. `packages/sol/tests/fixtures/worm/canonical-golden.txt` is
 * declared `-text` in `.gitattributes` for the same reason stated from the other side: WRM-08's
 * golden compares a `Buffer` read from disk against a `Buffer` this build renders, and one
 * translated byte would make a correct build report a serialisation change, which is the false
 * accusation of tampering that invariant's fail posture calls the worst outcome available.
 *
 * WHAT IT HOLDS. One rule over `git ls-files --eol`: for every tracked file git treats as text, the
 * endings in the working tree are the endings in the index. A file declared `-text` is never a
 * violation whatever its tree says, because `-text` is the declaration that git must leave its bytes
 * alone and the golden depends on exactly that. A file git reads as binary (`i/none`) has no endings
 * to disagree about. The rule is symmetric on purpose: a CRLF tree over an LF blob is the shape
 * measured above, and an LF tree over a CRLF blob is the same hidden rewrite in the other direction.
 *
 * THE MEASUREMENT THAT MADE IT A GUARD RATHER THAN A PRACTICE. CLAUDE.md carries the sibling rule
 * about byte-level edits and says of the campaign rule beside it that nothing enforces it and nothing
 * can. That is true of a plant overlapping a gate and it is NOT true here, because
 * `git ls-files --eol` reports both sides of the comparison and costs one process. Run over this tree
 * on 2026-12-02 it reported FIFTY tracked files disagreeing with their own blobs, not the two the
 * commit before had repaired: 41 wholly CRLF and 9 MIXED, among them `scripts/guards.register.mjs`,
 * `design/sol-build/wave-edits.json`, `packages/sol/raw-transaction.debt.json`,
 * `packages/sol/src/audit/platform_audit.ts`, `package.json`, `package-lock.json` and `knip.json`.
 * So the two files the last commit restored were the two that happened to break something, and the
 * class was forty-eight files wider than the repair. All fifty were re-materialised from the index,
 * which produces no diff at all, and that is the whole shape of the fix: the committed content is
 * already right.
 *
 * WHAT IT CANNOT DO. It compares endings and says nothing about content, so a script that rewrote a
 * file's text in some other lossy way passes here. It cannot see an untracked file, which is correct,
 * since an untracked file has no blob to disagree with. And it reports the disagreement without
 * naming its cause: a text-mode write, an editor setting and a tool that rewrites a config are the
 * same row, which is why the repair is always the same command and is printed with the refusal.
 *
 * THE REPAIR, and it is safe because it is a checkout rather than an edit:
 *
 *   git ls-files --eol | grep -E "w/(crlf|mixed)" | sed 's/.*attr\/[^\t]*\t//' > files.txt
 *   while IFS= read -r f; do rm -f "$f"; done < files.txt && git checkout -- $(cat files.txt)
 *
 *   node scripts/check-worktree-eol.mjs
 *   node scripts/check-worktree-eol.mjs --self-test
 */
import { execFileSync } from 'node:child_process'

const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 24 || (major === 24 && minor < 2)) {
  console.error(
    `check-worktree-eol: Node ${process.versions.node} is below the 24.2.0 floor this repository ` +
      `declares. 33 guards test \`import.meta.main\`, which begins to exist in 24.2.0, so below it a ` +
      `guard exits 0 having examined nothing. Refusing rather than passing.`
  )
  process.exit(2)
}

/**
 * Endings git will not touch and this rule therefore has nothing to say about. `-text` is a
 * declaration, so it is admitted by name rather than by an allowlist of paths: a second byte golden
 * joins the exemption by declaring itself in `.gitattributes`, where a reader of that file sees it.
 */
const UNJUDGED = new Set(['none', '-text'])

/**
 * Parse one line of `git ls-files --eol`. The format is three space-padded fields and then a TAB and
 * the path, and the path is taken from the TAB rather than by splitting on whitespace, because a
 * tracked path may contain spaces.
 */
export function parseRow(line) {
  const tab = line.indexOf('\t')
  if (tab < 0) return null
  const path = line.slice(tab + 1)
  const fields = line.slice(0, tab).trim().split(/\s+/)
  const index = fields.find((f) => f.startsWith('i/'))
  const work = fields.find((f) => f.startsWith('w/'))
  if (index === undefined || work === undefined) return null
  return { path, index: index.slice(2), work: work.slice(2) }
}

/** Judge parsed rows, as a pure function, so the self-test needs no repository. */
export function violationsIn(rows) {
  const out = []
  for (const row of rows) {
    if (row === null) continue
    if (UNJUDGED.has(row.index) || UNJUDGED.has(row.work)) continue
    if (row.index === row.work) continue
    out.push(
      `${row.path}: the index holds ${row.index.toUpperCase()} and the working tree has ` +
        `${row.work.toUpperCase()}, so this file's diff hides a rewrite of every line in it`
    )
  }
  return out
}

/**
 * Read the repository. A failure here is NOT a pass: "I could not ask git" and "git says the tree
 * agrees" are different answers and folding them together is the R6 shape this repository is named
 * after, so it refuses with exit 2 the way `check-traceability.mjs` does about a source it cannot
 * see.
 */
function readRows() {
  let stdout
  try {
    stdout = execFileSync('git', ['ls-files', '--eol'], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
  } catch (error) {
    console.error(
      `check-worktree-eol: \`git ls-files --eol\` did not answer (${
        error instanceof Error ? error.message : String(error)
      }). That is not the same answer as a tree whose endings agree, so this refuses with exit 2 ` +
        `rather than reporting a clean run it did not make.`
    )
    process.exit(2)
  }
  return stdout.split('\n').filter((line) => line.length > 0).map(parseRow)
}

/**
 * Build one line in git's own shape: three SPACE-padded columns and then a TAB and the path. The
 * fields are space-separated and only the path is behind a tab, which the first version of this
 * helper got backwards. It wrote tabs between the columns, every shaped case then parsed as a row
 * with no `w/` field, and five cases read green over a judgement that had examined nothing while
 * the two cases carrying git's literal output passed. The witness was wrong and the parser was
 * right, which is this wave's rule about suspecting the witness first, met from the cheap side.
 */
const row = (index, work, path, attr = 'text=auto eol=lf') =>
  `i/${index}`.padEnd(8) + `w/${work}`.padEnd(8) + `attr/${attr}`.padEnd(24) + `\t${path}`

const CASES = [
  ['an LF blob with an LF tree passes', [row('lf', 'lf', 'src/a.ts')], 0],
  [
    'an LF blob with a CRLF tree fails, which is the text-mode write',
    [row('lf', 'crlf', 'src/a.ts')],
    1,
    'src/a.ts',
  ],
  [
    'an LF blob with a MIXED tree fails, which is the half-rewritten file',
    [row('lf', 'mixed', 'src/a.ts')],
    1,
  ],
  [
    'a CRLF blob with an LF tree fails too, because the rule is symmetric',
    [row('crlf', 'lf', 'src/a.ts')],
    1,
  ],
  ['a CRLF blob with a CRLF tree passes, since the two agree', [row('crlf', 'crlf', 'src/a.ts')], 0],
  [
    'a `-text` declaration is never a violation, which is what the byte golden rests on',
    [row('-text', '-text', 'tests/fixtures/worm/canonical-golden.txt', '-text')],
    0,
  ],
  [
    'a `-text` blob whose tree reads CRLF is still not a violation, because git was told to leave it alone',
    [row('-text', 'crlf', 'tests/fixtures/worm/canonical-golden.txt', '-text')],
    0,
  ],
  ['a binary file has no endings to disagree about', [row('none', 'none', 'docs/logo.png', '')], 0],
  [
    "a binary blob with a text tree is not this rule's subject either",
    [row('none', 'lf', 'docs/logo.png', '')],
    0,
  ],
  [
    'the path is taken from the TAB, so a path with spaces is reported whole',
    [row('lf', 'crlf', 'design/a file with spaces.md')],
    1,
    'design/a file with spaces.md',
  ],
  [
    'git\'s own output for the register as it was found on 2026-12-02 fails, verbatim',
    ['i/lf    w/crlf  attr/text=auto eol=lf   \tscripts/guards.register.mjs'],
    1,
    'scripts/guards.register.mjs',
  ],
  [
    'git\'s own output for it after the repair passes, which is the null arm of the case above',
    ['i/lf    w/lf    attr/text=auto eol=lf   \tscripts/guards.register.mjs'],
    0,
  ],
  [
    'a line with no TAB is not a row and is skipped rather than reported',
    ['i/lf w/crlf attr/ no-tab-here'],
    0,
  ],
  [
    'a line with no `w/` field is skipped, because half a comparison is not a disagreement',
    ['i/lf    attr/text=auto eol=lf   \tsrc/a.ts'],
    0,
  ],
  [
    'fifty files report fifty rows, so the count is the subject and not a sample',
    Array.from({ length: 50 }, (_, i) => row('lf', 'crlf', `src/f${i}.ts`)),
    50,
  ],
  [
    'a clean tree with every shape in it reports nothing',
    [
      row('lf', 'lf', 'src/a.ts'),
      row('-text', '-text', 'tests/fixtures/worm/canonical-golden.txt', '-text'),
      row('none', 'none', 'docs/logo.png', ''),
    ],
    0,
  ],
]

function selfTest() {
  let failures = 0
  for (const [name, lines, expected, expectedPath] of CASES) {
    const violations = violationsIn(lines.map(parseRow))
    let ok = violations.length === expected
    if (ok && expectedPath !== undefined) {
      ok = violations.length > 0 && violations[0].startsWith(`${expectedPath}:`)
    }
    if (!ok) failures++
    console.log(
      `${ok ? 'ok   ' : 'FAIL '} ${name}  (violaciones: ${violations.length}, esperadas: ${expected})`
    )
  }
  console.log(`\ncheck-worktree-eol --self-test: ${CASES.length} caso(s), ${failures} fallo(s)`)
  process.exit(failures === 0 ? 0 : 1)
}

if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  const rows = readRows()
  const violations = violationsIn(rows)
  for (const v of violations) console.log(`VIOLACION  ${v}`)
  if (violations.length > 0) {
    console.log(
      `\nRepair, which produces NO diff because the committed content is already right:\n` +
        `  git ls-files --eol | grep -E "w/(crlf|mixed)" > /tmp/eol.txt\n` +
        `  (take each path after the TAB, delete the file, then \`git checkout --\` it)\n` +
        `A script that edits a tracked file opens it 'rb' and writes it 'wb'.`
    )
  }
  const judged = rows.filter(
    (row) => row !== null && !UNJUDGED.has(row.index) && !UNJUDGED.has(row.work)
  ).length
  console.log(
    `check-worktree-eol: ${rows.length} fichero(s) trackeado(s), ${judged} juzgado(s) como texto, ` +
      `${violations.length} violacion(es).`
  )
  process.exit(violations.length === 0 ? 0 : 1)
}
