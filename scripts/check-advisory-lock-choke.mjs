#!/usr/bin/env node
/**
 * EGR-07's choke: every advisory lock sol takes goes through the allocator.
 *
 * ## THREE HOLES, EACH WITH ITS OWN CLOSER, AND NONE IS ANOTHER'S SECOND FENCE
 *
 * A number is not an `AdvisoryLockKey`, so an unallocated key has no unbranded spelling and the
 * COMPILER closes that one. A lock taken as a string in a raw query is invisible to the compiler,
 * and rule 1 here closes it. A cast or a hand-written type predicate reaches the brand without an
 * owner and is invisible to both, and rule 2 closes that. The compiler cannot see a lock hidden in
 * SQL text, this scan cannot see a key minted under the wrong owner, and neither sees a provenance
 * laundered through a cast.
 *
 * ## RULE 1 MATCHES CASE-INSENSITIVELY AND THAT IS NOT A FLOURISH
 *
 * The pattern is `pg_(try_)?advisory`, which is what catches `pg_try_advisory_xact_lock`, the
 * spelling sol's own code actually wrote and which the literal `pg_advisory` does not contain. An
 * earlier draft of this rule keyed on that literal and would have been inert on the one statement
 * the reconcile doctor had.
 *
 * ## THE SUBJECT IS STATED SO NOBODY HAS TO ALLOWLIST IT LATER
 *
 * Sol's compiled source and its migrations: `.ts`, `.js` and `.sql` under `packages/sol/src` and
 * `packages/sol/database`. NOT design documents, which carry the literal by the dozen in this
 * bundle, and not the satellites, which `15-egress.md`'s honesty bound settles in its own words:
 * "in sol's own repository these scans are boundaries; in a satellite's they are rules that bundle
 * adopts". **Measured on 2026-12-05 and recorded rather than smuggled in**: `packages/ai` takes
 * THREE single-key advisory locks that no document names, at `audit/ai_audit_writer.ts:812` and
 * `retrieval/vector_store_service.ts:263` and `:530`, so the collision this invariant is about is
 * live between that package and sol until it adopts the allocator. Widening this subject today
 * would open a red this wave cannot close, which is the allowlist-on-day-one shape in reverse.
 *
 * ## WHAT IT CANNOT TELL
 *
 * A statement assembled from fragments passes every rule, and so does a key minted under the wrong
 * owner, which is a judgement rather than a scan. And rule 1 is believed only when
 * `check-no-control-bytes.mjs` is green, which `15-egress.md`'s acceptance list states: the failure
 * discipline rule 13 describes is a scan that reads matched line content over a file grep calls
 * binary, and a count of files and a count of lines both still answer.
 *
 * Run:   node scripts/check-advisory-lock-choke.mjs
 * Suite: node scripts/check-advisory-lock-choke.mjs --self-test
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'

const ROOT = resolve(import.meta.dirname, '..')

/** The one module that may emit an advisory lock statement. */
export const CHOKE_MODULE = 'packages/sol/src/isolation/advisory_lock.ts'

/** The module that declares the brand, which is the only place its spellings may appear. */
export const MINT_MODULE = 'packages/sol/src/sdk/advisory_lock_key.ts'

/** The brand rule 2 protects. */
export const BRAND = 'AdvisoryLockKey'

/** Any advisory lock function, in either family. Case-insensitive, which is the point. */
const ADVISORY_CALL = /pg_(try_)?advisory/gi

/** The three ways to reach the brand without an allocated owner. */
export const BRAND_SPELLINGS = [
  new RegExp(`\\bas\\s+${BRAND}\\b`, 'g'),
  new RegExp(`<\\s*${BRAND}\\s*>`, 'g'),
  new RegExp(`\\bis\\s+${BRAND}\\b`, 'g'),
]

/** Blank comments, keeping line numbers, because prose about the rule is not a use of it. */
export function stripComments(source) {
  return source
    .split('\n')
    .map((line) => {
      const t = line.trim()
      return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') ? '' : line
    })
    .join('\n')
}

/** The judgement over `{ path, code }` rows, pure so the self-test can hand it fixtures. */
export function judge(files) {
  const violations = []
  const emitters = []

  for (const file of files) {
    const code = stripComments(file.code)

    ADVISORY_CALL.lastIndex = 0
    const calls = [...code.matchAll(ADVISORY_CALL)]
    if (calls.length > 0) {
      emitters.push({ path: file.path, count: calls.length })
      if (file.path === MINT_MODULE) {
        // THE MINT MAY CARRY A DECLARED ROW'S STATEMENT AND NOTHING ELSE, which this gate's own
        // first run decided. EGR-08 asks each foreign row to carry "the exact statement that meets
        // it", so the text of Lucid's migration lock is DATA in the pure module, and a rule that
        // admitted the whole file would admit a raw lock hiding beside it. The admitted position is
        // a `statement:` property, so the row's declaration passes and a lock written anywhere else
        // in that file is reported with a message of its own.
        const lines = code.split('\n')
        for (const call of calls) {
          const line = code.slice(0, call.index).split('\n').length
          if (/^\s*statement:/.test(lines[line - 1] ?? '')) continue
          violations.push(
            `rule 1: ${MINT_MODULE}:${line} names an advisory lock function outside a declared ` +
              `row's \`statement:\` property. The allocation table may DECLARE a foreign party's ` +
              `statement; it may not emit one, and prose about a lock belongs in a comment, where ` +
              `this rule does not read it.`
          )
        }
      } else if (file.path !== CHOKE_MODULE) {
        const line = code.slice(0, calls[0].index).split('\n').length
        violations.push(
          `rule 1: ${file.path}:${line} emits an advisory lock statement (${calls.length} ` +
            `occurrence(s)), and ${CHOKE_MODULE} is the only module that may. A lock taken as a ` +
            `string in a raw query is invisible to the compiler, which is why this rule exists.`
        )
      }
    }

    if (file.path === MINT_MODULE) continue
    for (const pattern of BRAND_SPELLINGS) {
      pattern.lastIndex = 0
      for (const match of code.matchAll(pattern)) {
        const line = code.slice(0, match.index).split('\n').length
        violations.push(
          `rule 2: ${file.path}:${line} reaches \`${BRAND}\` through \`${match[0].trim()}\`, so a ` +
            `key with no allocated owner carries the brand. Mint through \`advisoryLockKey\`.`
        )
      }
    }
  }

  // RULE 3: EXACTLY ONE EMITTER, which is the half rule 1 cannot state. Rule 1 reports the modules
  // that are not the choke; a tree where NOTHING emits a lock passes it, and that is either a
  // deleted choke or a renamed one, with every caller's serialisation gone and this gate cheerful.
  const chokeEmits = emitters.some((e) => e.path === CHOKE_MODULE)
  if (files.some((f) => f.path === CHOKE_MODULE) && !chokeEmits) {
    violations.push(
      `rule 3: ${CHOKE_MODULE} emits no advisory lock statement at all, so the choke is empty and ` +
        `rule 1 is a ban with nothing behind it.`
    )
  }
  if (files.length === 0) {
    violations.push('rule 4: the corpus is empty, so this gate judged nothing.')
  }
  return { violations, emitters }
}

/** Sol's compiled source and its migrations, which is the subject EGR-07 states. */
export function realFiles() {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean)
    .filter((p) => /^packages\/sol\/(src|database)\//.test(p))
    .filter((p) => /\.(ts|js|sql)$/.test(p))
    .filter((p) => !p.includes('/build/'))
  return tracked.map((path) => ({ path, code: readFileSync(join(ROOT, path), 'utf8') }))
}

function selfTest() {
  let cases = 0
  let failures = 0
  const say = (name, ok) => {
    cases += 1
    if (!ok) {
      failures += 1
      console.error(`  FAIL  ${name}`)
    }
  }

  const choke = [
    'const fn = ADVISORY_FUNCTIONS.transaction[contention]',
    "await client.rawQuery(`SELECT ${fn}(?, hashtext(?)) AS ok`, [key.classId, key.scope])",
    "await client.rawQuery('SELECT pg_advisory_unlock(?, hashtext(?))', [a, b])",
  ].join('\n')

  const base = {
    files: [
      { path: CHOKE_MODULE, code: choke },
      { path: MINT_MODULE, code: 'export function advisoryLockKey(o, s) { return x as AdvisoryLockKey }' },
      { path: 'packages/sol/src/audit/chain.ts', code: "takeAdvisoryLock(trx, advisoryLockKey('audit_chain', k), o)" },
    ],
  }
  const red = (patch, needle) => judge(patch.files ?? base.files).violations.some((v) => v.includes(needle))
  const green = (patch) => judge(patch.files ?? base.files).violations.length === 0

  say('the clean fixture is green', green({}))

  // RULE 1, and the second case is the spelling an earlier draft of this rule missed.
  say(
    'a raw lock outside the choke is red',
    red(
      {
        files: [
          ...base.files,
          { path: 'packages/sol/src/x.ts', code: "client.rawQuery('select pg_advisory_lock(1)')" },
        ],
      },
      'rule 1'
    )
  )
  say(
    "the `try` family is caught, which the literal `pg_advisory` does not contain",
    red(
      {
        files: [
          ...base.files,
          {
            path: 'packages/sol/src/x.ts',
            code: "client.rawQuery('select pg_try_advisory_xact_lock(1)')",
          },
        ],
      },
      'rule 1'
    )
  )
  say(
    'it matches case-insensitively, because SQL does not care',
    red(
      {
        files: [
          ...base.files,
          { path: 'packages/sol/src/x.ts', code: "client.rawQuery('SELECT PG_ADVISORY_LOCK(1)')" },
        ],
      },
      'rule 1'
    )
  )
  say(
    'a migration carrying one is red too, which is why the subject includes .sql',
    red(
      {
        files: [...base.files, { path: 'packages/sol/database/m.sql', code: 'SELECT pg_advisory_lock(1);' }],
      },
      'rule 1'
    )
  )
  say(
    'the message names the line',
    judge([
      ...base.files,
      { path: 'packages/sol/src/x.ts', code: "\n\nclient.rawQuery('select pg_advisory_lock(1)')" },
    ]).violations.some((v) => v.includes('packages/sol/src/x.ts:3'))
  )
  say(
    'prose about the rule in a comment is not an emission',
    green({
      files: [
        ...base.files,
        { path: 'packages/sol/src/x.ts', code: '// never write pg_advisory_lock here\nexport const a = 1' },
      ],
    })
  )

  // RULE 2, the provenance holes the compiler cannot see.
  say(
    'a cast to the brand outside the mint is red',
    red(
      {
        files: [
          ...base.files,
          { path: 'packages/sol/src/x.ts', code: 'const k = 0x4c41 as unknown as AdvisoryLockKey' },
        ],
      },
      'rule 2'
    )
  )
  say(
    'the angle-bracket spelling is red',
    red(
      { files: [...base.files, { path: 'packages/sol/src/x.ts', code: 'const k = <AdvisoryLockKey>n' }] },
      'rule 2'
    )
  )
  say(
    'a second type predicate over the brand is red',
    red(
      {
        files: [
          ...base.files,
          { path: 'packages/sol/src/x.ts', code: 'function isKey(n: unknown): n is AdvisoryLockKey { return true }' },
        ],
      },
      'rule 2'
    )
  )
  say('the mint may spell its own brand', green({}))

  // RULE 3, which is the half rule 1 cannot state.
  say(
    'a choke that emits nothing is red, so a deleted allocator is not a clean run',
    red({ files: [{ path: CHOKE_MODULE, code: 'export const nothing = 1' }, base.files[1]] }, 'rule 3')
  )
  say('an empty corpus is red', red({ files: [] }, 'rule 4'))

  // THE LAST CASES ARE THE REAL PACKAGE.
  if (!existsSync(join(ROOT, CHOKE_MODULE))) {
    say('the real choke module is present', false)
  } else {
    const files = realFiles()
    const real = judge(files)
    say(
      `the real package is clean (${real.violations.join(' | ') || 'no violations'})`,
      real.violations.length === 0
    )
    say(
      `the real choke emits (${real.emitters.map((e) => `${e.path} x${e.count}`).join(', ') || 'nothing'})`,
      // TWO MODULES NAME A LOCK FUNCTION AND THAT IS THE DESIGN, which this case had to learn: the
      // choke emits, and the allocation table DECLARES Lucid's statement in a foreign row, because
      // EGR-08 asks each row to carry the exact statement that meets it. Rule 1 is what holds the
      // second one to a `statement:` property; this case holds that no THIRD module appears.
      real.emitters.some((e) => e.path === CHOKE_MODULE) &&
        real.emitters.every((e) => e.path === CHOKE_MODULE || e.path === MINT_MODULE)
    )
    say(`the real corpus is not empty (${files.length} file(s))`, files.length > 100)
  }

  console.log(`check-advisory-lock-choke --self-test: ${cases} case(s), ${failures} failure(s)`)
  return failures === 0 ? 0 : 1
}

if (import.meta.main) {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 24 || (major === 24 && minor < 2)) {
    console.error(
      `check-advisory-lock-choke: node ${process.versions.node} does not have import.meta.main, so this guard would exit 0 having examined nothing. Needs >=24.2.0.`
    )
    process.exit(2)
  }

  if (process.argv.includes('--self-test')) process.exit(selfTest())

  if (!existsSync(join(ROOT, CHOKE_MODULE))) {
    console.error(
      `check-advisory-lock-choke: refusing, ${CHOKE_MODULE} is missing, so there is no choke to judge`
    )
    process.exit(2)
  }

  const files = realFiles()
  const { violations, emitters } = judge(files)
  console.log(
    `check-advisory-lock-choke: ${files.length} file(s) of packages/sol judged, ` +
      `${emitters.length} module(s) emitting an advisory lock statement`
  )
  for (const violation of violations) console.error(`VIOLATION  ${violation}`)
  if (violations.length > 0) {
    console.error(`check-advisory-lock-choke: ${violations.length} violation(s)`)
    process.exit(1)
  }
  console.log(
    'check-advisory-lock-choke: every advisory lock sol takes is emitted by the allocator, and the brand is minted nowhere else'
  )
}
