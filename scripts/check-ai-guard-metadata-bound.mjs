/**
 * The guard-metadata bound has ONE name, and no other quantity borrows its numeral.
 *
 * `07-tools-hitl.md` carries this as the first of the five things it closes nothing about: the
 * guard-metadata `slice(0, 64)` was written out at every call site, and "the numeral collides with
 * `MAX_TOOL_DEFS = 64` (`constants.ts`), two facts and one number with only a name between them".
 * The rename is the repair and this is the scan the same sentence asks for, because a name holds
 * until the next contributor writes the numeral again, and nothing in this repository could see
 * that happen.
 *
 * ## WHAT IT MEASURED THAT THE DOCUMENT DID NOT
 *
 * The document counts 27 sites of one fact. Measured at `1990cfd` there are 29 of that fact and
 * THREE of another: `async/batch_offload.ts` and `async/ingestion_offload.ts` bound a payload
 * rejection reason that reaches an `AIException` message, and `egress/model_router.ts` bounds a
 * catalog name before it reaches a sentence. Renaming those three to the guard constant would have
 * asserted they are one quantity, which is the defect this item exists to undo, one level in. So
 * the collision is between THREE facts and not two, and this gate's subject is the one of them that
 * is load-bearing.
 *
 * ## WHY ONE OF THE THREE GOT A NAME AND TWO GOT A DECLARATION
 *
 * `model_router.ts` uses its bound twice in one expression, the comparison and the slice, so the
 * two halves can drift from each other inside one function: that one is `MESSAGE_NAME_MAX_CHARS`,
 * local and unexported. The two `async` sites use theirs once each and nothing else reads them, so
 * naming each would mint a constant with one reader, which is the surface-with-no-demand shape this
 * bundle withdraws elsewhere. They are declared in {@link ADMITTED_BARE} with their reason instead,
 * held in BOTH directions, so a row that stops being needed is as red as an undeclared site.
 *
 * ## THE RULES
 *
 *   1. `AI_GUARD_METADATA_MAX_CHARS` is declared exactly once, in `src/guards/ai_guard_audit.ts`,
 *      as a plain numeric literal. A value derived from another name is what the rename exists to
 *      prevent, so `= MAX_TOOL_DEFS` is the same defect wearing a name.
 *   2. Nothing in the package derives anything FROM it. The reverse direction of rule 1: a second
 *      quantity defined as this one plus or times something re-couples the two facts, which is how
 *      `MAX_LIVE_TOOL_CONFIRMATIONS` came to be a borrowed budget before D4 gave it its own
 *      literal, and `check-ai-invariant-16.mjs` rule 2 is the same rule for that constant.
 *   3. Every `slice(0, <numeral>)` under `packages/ai/src` is either the constant's or declared in
 *      {@link ADMITTED_BARE}. Both directions.
 *   4. Inside an `emitAiGuardEvent(...)` call, a `slice(0, X)` may only bound with the constant. A
 *      new site cannot reach for `MAX_TOOL_DEFS` because it is also 64 and it is in scope.
 *
 * ## WHAT IT CANNOT DO, said rather than implied
 *
 * It cannot tell a bounded metadata value from a short one, so a site that passes an unbounded
 * string is invisible to every rule here. No scan can decide that: the value may already be a
 * bounded brand, a literal, or an id the engine generated. What this gate holds is only that the
 * quantity has one name.
 *
 * WHAT HOLDS THE BOUND ITSELF IS A SPEC AND IT ALREADY EXISTED, which this change measured rather
 * than assumed. `security_ai_guard_emission_matrix.spec.ts` drives every guard id in the registry
 * and asserts that every string value of the dispatched payload is at most the bound, so a site
 * that drops its `slice` is red there and not here. That assertion carried the numeral too, in the
 * one place a rename over `src/` would have missed, and it reads the constant now. The first draft
 * of this docblock cited `check-ai-invariant-11.mjs` for this, which was wrong: that guard's
 * subject is TELEMETRY, span attributes and metric labels, and it never opens a guard payload.
 *
 * Run:  node scripts/check-ai-guard-metadata-bound.mjs [--self-test]
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const SRC = join(ROOT, 'packages', 'ai', 'src')
const NAME = 'AI_GUARD_METADATA_MAX_CHARS'
const HOME = 'packages/ai/src/guards/ai_guard_audit.ts'

/**
 * The bounds a guard payload may carry, which is TWO quantities and not one.
 *
 * Rule 4's first run over the real tree is what said so: two metadata values are bounded at 256
 * rather than 64, the `rules` field of `guard.ai_predicate_failed` and of
 * `guard.ai_extraction_review_required`, and both are `names.join(',')`. A bound over a SET of
 * identifiers is not the bound over one of them, so the list got its own name beside the first
 * instead of an exception row. Which of the two a site reaches for is a reviewer's call, because no
 * scan can tell a `join` from a name, and that is this rule's honest limit rather than a gap.
 */
const BOUNDS = [NAME, 'AI_GUARD_METADATA_LIST_MAX_CHARS']

if (!process.versions.node.split('.').map(Number).every(() => true)) process.exit(2)
{
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 24 || (major === 24 && minor < 2)) {
    console.error(
      `check-ai-guard-metadata-bound: node ${process.versions.node} is below the 24.2.0 floor this ` +
        'repository requires, and `import.meta.main` does not exist here, so this guard would ' +
        'examine nothing and exit 0. Refusing.'
    )
    process.exit(2)
  }
}

/**
 * The bare `slice(0, <numeral>)` sites that are NOT the guard-metadata bound, with the reason.
 *
 * A row is a path and the quantity's subject. Rule 3 holds the set in both directions, so removing
 * a site means deleting its row in the same commit.
 */
export const ADMITTED_BARE = {
  'packages/ai/src/async/batch_offload.ts':
    'the payload rejection reason, which reaches an AIException message and no guard payload',
  'packages/ai/src/async/ingestion_offload.ts':
    'the payload rejection reason, which reaches an AIException message and no guard payload',
}

/** Every `.ts` file under a directory, repo-relative with forward slashes. */
export function sourceFiles(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const at = join(dir, entry)
    if (statSync(at).isDirectory()) {
      out.push(...sourceFiles(at))
      continue
    }
    if (entry.endsWith('.ts')) out.push(relative(ROOT, at).replace(/\\/g, '/'))
  }
  return out
}

/**
 * Comments AND string literals blanked, so a numeral inside a sentence about the numeral is not a
 * site.
 *
 * THE SENTENCE ABOVE WAS THIS FUNCTION'S DOCBLOCK BEFORE IT WAS TRUE OF STRINGS, and B5 of
 * `13-config-boot.md` is what found it: `guards/ai_guard_registry.ts` gained a `reasons` row whose
 * `why` argues, in prose, that `reason.slice(0, 64)` over a nine-member closed union bounded
 * nothing, and rule 3 read that sentence as a bare slice bound and went red over the registry. The
 * intent was already written down here; only comments were covered.
 *
 * It is the same hole D9's `check-ai-no-count-cast.mjs` had and the same answer: the compiler reads
 * six words of text, so a bound inside a string literal is not a bound anywhere, and the repair is
 * a wider strip rather than an admitted-file row. An exemption for this file would have been a door
 * a real bare slice could walk through.
 *
 * ONE PASS AND LENGTH-PRESERVING. A single scanner rather than two regexes, because a `//` inside a
 * string is not a comment and a quote inside a comment does not open a string, and the two cannot
 * be sequenced without one of them being wrong. Length is preserved for every blanked span,
 * including the block comments the previous version collapsed to one space: no rule here reads an
 * offset today, and a strip that changes length cannot be mixed with a parse, which is a defect
 * this repository has already shipped once.
 */
export function stripComments(text) {
  const blank = (span) => span.replace(/[^\n]/g, ' ')
  let out = ''
  let i = 0
  while (i < text.length) {
    const two = text.slice(i, i + 2)
    // NO `[^:]` GUARD, AND ITS REMOVAL IS THE POINT. The old regex needed one because it ran over
    // raw text, where `"a://b"` read as a comment opener; this scanner reaches the opening quote
    // first and blanks the string, so the URL can never be seen as a comment. Keeping the guard
    // would now be strictly worse: a real comment written `cond ? 1 ://why` is preceded by a colon
    // and would survive the strip as code.
    if (two === '//') {
      const end = text.indexOf('\n', i)
      const stop = end === -1 ? text.length : end
      out += blank(text.slice(i, stop))
      i = stop
      continue
    }
    if (two === '/*') {
      const end = text.indexOf('*/', i + 2)
      const stop = end === -1 ? text.length : end + 2
      out += blank(text.slice(i, stop))
      i = stop
      continue
    }
    const quote = text[i]
    if (quote === "'" || quote === '"') {
      // Walk to the closing quote, stepping over a backslash escape as two characters so that
      // `'it\'s 64'` does not close early and leave the rest of the line read as code. Getting
      // that wrong is fail-OPEN, because the blanking would then run past the string and swallow a
      // real `slice(0, 64)` after it, which is what a first version of this did.
      let j = i + 1
      while (j < text.length && text[j] !== quote) j += text[j] === '\\' ? 2 : 1
      const closed = j < text.length
      // Both quotes kept, contents blanked: a reader of the stripped text still sees that a string
      // was there, and rule 4 matches on `slice(0, …)` rather than on a quote. An unterminated
      // string blanks to the end, which is the fail-closed direction for a file that does not parse.
      out += quote + blank(text.slice(i + 1, j)) + (closed ? quote : '')
      i = closed ? j + 1 : j
      continue
    }
    if (quote === '`') {
      // A TEMPLATE'S SUBSTITUTIONS ARE CODE AND ITS CHUNKS ARE NOT, and conflating the two is
      // fail-open. `async/batch_offload.ts` writes
      // `` `payload_unknown_field:${unknown.sort().join(',').slice(0, 64)}` ``, a real bare bound
      // living inside a template, and a first version of this blanked the whole literal and lost
      // it. Rule 3's reverse direction is what said so: ADMITTED_BARE declared the file and the
      // rule reported that it no longer writes the numeral, which is the arm that exists precisely
      // so a strip cannot quietly go blind.
      out += '`'
      i++
      while (i < text.length && text[i] !== '`') {
        if (text[i] === '\\') {
          out += blank(text.slice(i, i + 2))
          i += 2
          continue
        }
        if (text.slice(i, i + 2) === '${') {
          // Kept verbatim, and nested by depth so a substitution containing an object literal or
          // another template closes at the right brace.
          let depth = 0
          let j = i + 1
          for (; j < text.length; j++) {
            if (text[j] === '{') depth++
            else if (text[j] === '}') {
              depth--
              if (depth === 0) break
            }
          }
          const stop = Math.min(j + 1, text.length)
          // Recursed, so a string or a comment INSIDE the substitution is still blanked.
          out += '${' + stripComments(text.slice(i + 2, stop - 1)) + (j < text.length ? '}' : '')
          i = stop
          continue
        }
        out += text[i] === '\n' ? '\n' : ' '
        i++
      }
      if (i < text.length) {
        out += '`'
        i++
      }
      continue
    }
    out += text[i]
    i++
  }
  return out
}

/** Rule 1: the declaration, exactly once, as a literal, in its one home. */
export function auditDeclaration(files) {
  const problems = []
  const declaring = files.filter(({ source }) =>
    new RegExp(`export const ${NAME}\\b`).test(stripComments(source))
  )
  if (declaring.length !== 1) {
    problems.push(
      `rule 1, ${NAME} is exported from ${declaring.length} file(s) and must be exported from ` +
        `exactly one, ${HOME}: ${declaring.map(({ path }) => path).join(', ') || 'none'}`
    )
    return problems
  }
  const [home] = declaring
  if (home.path !== HOME) {
    problems.push(
      `rule 1, ${NAME} is declared in ${home.path} and its home is ${HOME}, the file beside the ` +
        'emitter whose payload it bounds and the one module every call site may import'
    )
  }
  const literal = stripComments(home.source).match(new RegExp(`export const ${NAME}\\s*=\\s*([^\\n]+)`))
  if (!literal || !/^\d[\d_]*\s*$/.test(literal[1])) {
    problems.push(
      `rule 1, ${NAME} is ${literal ? `declared as \`${literal[1].trim()}\`` : 'not assigned'} and ` +
        'must be a plain numeric literal. A value read off another name is the collision this ' +
        'constant exists to undo, with a name in front of it'
    )
  }
  return problems
}

/** Rule 2: nothing derives from it. */
export function auditNoDerivation(files) {
  const problems = []
  for (const { path, source } of files) {
    const stripped = stripComments(source)
    for (const line of stripped.split('\n')) {
      if (!line.includes(NAME)) continue
      if (new RegExp(`export const ${NAME}\\b`).test(line)) continue
      // A SECOND EXPORTED QUANTITY, or ARITHMETIC. Reading the constant is what it is for, so
      // `slice(0, NAME)` and `value.length > NAME` are silent; what is refused is a new number
      // computed from this one, which is the coupling the rename undid.
      const derived =
        new RegExp(`export const \\w+\\s*(:[^=]+)?=\\s*[^\\n]*\\b${NAME}\\b`).test(line) ||
        new RegExp(`\\b${NAME}\\s*[-+*/%]|[-+*/%]\\s*\\b${NAME}\\b`).test(line)
      if (derived) {
        problems.push(
          `rule 2, ${path} defines a second quantity from ${NAME}: ${line.trim()}. A derived ` +
            'constant re-couples two facts that this name separated'
        )
      }
    }
  }
  return problems
}

/**
 * Rule 3: the constant's own VALUE is never written out as a numeral in a slice bound.
 *
 * NARROWED AFTER ITS FIRST RUN OVER THE REAL TREE, which is the finding rather than a retreat. The
 * first version refused every bare `slice(0, <numeral>)` under `packages/ai/src` and reported ten
 * files bounding 5, 10, 40, 120, 200 and 256 characters: a schema name, a reason prefix, a cache
 * key, an argument preview. Those are unrelated quantities with unrelated numerals, and demanding a
 * declaration for each would have turned this gate into a registry of every string bound in the
 * package, which is a ledger nobody can keep honest and a rule whose reds teach nothing.
 *
 * The subject is the numeral this rename FREED, and it is read from the declaration rather than
 * typed, so a retune moves the rule with it: the day the bound becomes 96, writing 96 by hand is
 * the red and 64 stops being in collision with anything. Both directions against the declared set.
 */
export function auditBareSlices(files, admitted = ADMITTED_BARE, value = undefined) {
  const problems = []
  const home = files.find(({ path }) => path === HOME)
  const declared =
    value ??
    stripComments(home?.source ?? '').match(new RegExp(`export const ${NAME}\\s*=\\s*(\\d[\\d_]*)`))?.[1]
  if (declared === undefined) {
    // Rule 1's business, and this rule has no subject without it. Saying so beats scanning for a
    // numeral nobody declared and reporting a clean sheet.
    return [`rule 3, ${NAME} has no numeric declaration to read, so this rule examined nothing`]
  }
  const numeral = new RegExp(`\\.slice\\(\\s*0\\s*,\\s*${declared.replace(/_/g, '_?')}\\s*\\)`, 'g')
  const found = new Set()
  for (const { path, source } of files) {
    const hits = [...stripComments(source).matchAll(numeral)]
    if (hits.length === 0) continue
    found.add(path)
    if (!Object.hasOwn(admitted, path)) {
      problems.push(
        `rule 3, ${path} writes the bound out as the numeral ${declared} in ${hits.length} slice ` +
          `bound(s). Use ${NAME} where the value reaches a guard payload, or declare the file in ` +
          'ADMITTED_BARE with the quantity it actually bounds'
      )
    }
  }
  for (const path of Object.keys(admitted)) {
    if (!found.has(path)) {
      problems.push(
        `rule 3, ADMITTED_BARE declares ${path} and it no longer writes ${declared} in a slice ` +
          'bound. Delete the row: this list only shrinks'
      )
    }
  }
  return problems
}

/**
 * Rule 4: inside a guard emission, every slice bound is this constant.
 *
 * By NAME or by numeral, which is where rule 3's narrowing moved the work. A metadata value bounded
 * with `MAX_TOOL_DEFS`, which is in scope and is also 64, is the collision rebuilt with a name on
 * it; one bounded with a bare 60 is a second quantity nobody declared. Both are the same defect
 * from the only place it matters, which is a payload this package dispatches.
 */
export function auditEmissionBounds(files) {
  const problems = []
  for (const { path, source } of files) {
    const stripped = stripComments(source)
    for (const call of stripped.matchAll(/emitAiGuardEvent\(/g)) {
      const span = balanced(stripped, call.index + call[0].length - 1)
      if (span === null) continue
      for (const slice of span.matchAll(/\.slice\(\s*0\s*,\s*([^),]+?)\s*\)/g)) {
        if (!BOUNDS.includes(slice[1])) {
          problems.push(
            `rule 4, ${path} bounds a guard metadata value with \`${slice[1]}\` inside an ` +
              `emitAiGuardEvent call. A payload's bounds are ${BOUNDS.join(' and ')}, and another ` +
              'name or numeral is how two facts came to be one number in the first place'
          )
        }
      }
    }
  }
  return problems
}

/** The text of the parenthesised call starting at `open`, or null when it does not close. */
export function balanced(text, open) {
  let depth = 0
  for (let at = open; at < text.length; at += 1) {
    if (text[at] === '(') depth += 1
    else if (text[at] === ')') {
      depth -= 1
      if (depth === 0) return text.slice(open + 1, at)
    }
  }
  return null
}

function main() {
  const files = sourceFiles(SRC).map((path) => ({
    path,
    source: readFileSync(join(ROOT, path), 'utf8'),
  }))
  const problems = [
    ...auditDeclaration(files),
    ...auditNoDerivation(files),
    ...auditBareSlices(files),
    ...auditEmissionBounds(files),
  ]
  // THE COUNT IS WHITESPACE-TOLERANT AND IT HAD TO BE CORRECTED, which is worth the comment
  // because the first version read a literal `slice(0, NAME)` and answered 28 over 29 sites. The
  // longer name pushed `tool_gate.ts:104` past the print width, so prettier split the call across
  // four lines, and a count that cannot see a reflow is the shape this bundle keeps measuring: it
  // was found by comparing two readings of the same tree rather than by reading the number.
  const bound = new RegExp(`\\.slice\\(\\s*0\\s*,\\s*${NAME}\\s*\\)`, 'g')
  const perFile = files.map(({ source }) => [...stripComments(source).matchAll(bound)].length)
  const sites = perFile.reduce((total, count) => total + count, 0)
  const uses = perFile.filter((count) => count > 0)
  console.log(
    `check-ai-guard-metadata-bound: ${files.length} AI source file(s), ${sites} site(s) in ` +
      `${uses.length} file(s) bound by ${NAME}, ${Object.keys(ADMITTED_BARE).length} file(s) ` +
      'declared as bounding something else'
  )
  if (problems.length > 0) {
    console.error(`check-ai-guard-metadata-bound: ${problems.length} problem(s).`)
    for (const problem of problems) console.error(`  ${problem}`)
    return 1
  }
  console.log('check-ai-guard-metadata-bound: OK, one name for the guard-metadata bound')
  return 0
}

/**
 * The suite, over fixtures rather than over the tree.
 *
 * Each case plants one violation in a fixture and asserts the rule reports it, plus the null arm
 * for every rule: a file that satisfies it must be silent, because a rule that fires on everything
 * is the empty-grep failure this repository keeps measuring.
 */
function selfTest() {
  let failures = 0
  const check = (title, ok) => {
    if (!ok) {
      failures += 1
      console.error(`  FAIL ${title}`)
    }
  }
  const home = (body) => [{ path: HOME, source: body }]
  const only = (problems, needle) => problems.filter((p) => p.includes(needle))

  check('r1 the declaration in its home as a literal is silent', auditDeclaration(home(`export const ${NAME} = 64\n`)).length === 0)
  check('r1 an underscored literal is silent', auditDeclaration(home(`export const ${NAME} = 1_024\n`)).length === 0)
  check('r1 no declaration fails', auditDeclaration([{ path: HOME, source: 'const x = 1\n' }]).length === 1)
  check(
    'r1 two declarations fail',
    auditDeclaration([
      { path: HOME, source: `export const ${NAME} = 64\n` },
      { path: 'packages/ai/src/other.ts', source: `export const ${NAME} = 64\n` },
    ]).length === 1
  )
  check(
    'r1 the wrong home fails',
    only(
      auditDeclaration([{ path: 'packages/ai/src/config/constants.ts', source: `export const ${NAME} = 64\n` }]),
      'its home is'
    ).length === 1
  )
  check(
    'r1 a derived value fails',
    only(auditDeclaration(home(`export const ${NAME} = MAX_TOOL_DEFS\n`)), 'numeric literal').length === 1
  )
  check(
    'r1 an arithmetic value fails',
    only(auditDeclaration(home(`export const ${NAME} = 32 * 2\n`)), 'numeric literal').length === 1
  )
  check(
    'r1 a commented declaration does not count as one',
    auditDeclaration([{ path: HOME, source: `// export const ${NAME} = 64\n` }]).length === 1
  )

  check('r2 a plain use is silent', auditNoDerivation(home(`const a = s.slice(0, ${NAME})\n`)).length === 0)
  check('r2 the declaration itself is silent', auditNoDerivation(home(`export const ${NAME} = 64\n`)).length === 0)
  check(
    'r2 a comparison is silent',
    auditNoDerivation([{ path: 'packages/ai/src/x.ts', source: `if (v.length > ${NAME}) return\n` }])
      .length === 0
  )
  check(
    'r2 a derived constant fails',
    auditNoDerivation([{ path: 'packages/ai/src/x.ts', source: `const half = ${NAME} / 2\n` }]).length === 1
  )
  check(
    'r2 a second export defined from it fails',
    auditNoDerivation([{ path: 'packages/ai/src/x.ts', source: `export const other = ${NAME}\n` }]).length === 1
  )
  check(
    'r2 a derived constant in a comment is silent',
    auditNoDerivation([{ path: 'packages/ai/src/x.ts', source: `// const half = ${NAME} / 2\n` }]).length === 0
  )

  const admitted = { 'packages/ai/src/async/one.ts': 'a message bound' }
  check(
    'r3 a named bound is silent',
    auditBareSlices([{ path: 'packages/ai/src/x.ts', source: `s.slice(0, ${NAME})\n` }], {}, '64').length === 0
  )
  check(
    'r3 the undeclared numeral fails',
    only(
      auditBareSlices([{ path: 'packages/ai/src/x.ts', source: 's.slice(0, 64)\n' }], {}, '64'),
      'writes the bound out as the numeral 64'
    ).length === 1
  )
  check(
    'r3 a declared one is silent',
    auditBareSlices([{ path: 'packages/ai/src/async/one.ts', source: 's.slice(0, 64)\n' }], admitted, '64')
      .length === 0
  )
  // B5 of `13-config-boot.md` found the hole these four close: the strip blanked comments only, so
  // a sentence ABOUT the numeral written in a string literal read as a bare slice bound. The
  // registry's `reasons` row argues in prose that `reason.slice(0, 64)` over a closed union bounded
  // nothing, and rule 3 went red over it.
  check(
    'r3 a bound inside a string literal is not a bound',
    auditBareSlices(
      [{ path: 'packages/ai/src/x.ts', source: "const why = 'it wrote s.slice(0, 64) and bounded nothing'\n" }],
      {},
      '64'
    ).length === 0
  )
  check(
    'r3 a bound inside a template literal is not a bound either',
    auditBareSlices(
      [{ path: 'packages/ai/src/x.ts', source: 'const why = `s.slice(0, 64)`\n' }],
      {},
      '64'
    ).length === 0
  )
  // The fail-open direction, which is the one that matters: blanking a string must stop AT the
  // closing quote. An escape handled wrong swallows the rest of the line, and a real bare bound
  // after a string with an apostrophe in it would go unseen.
  check(
    'r3 a real bound after a string carrying an escaped quote still fails',
    only(
      auditBareSlices(
        [
          {
            path: 'packages/ai/src/x.ts',
            source: "const why = 'it" + String.fromCharCode(92) + "'s fine'\ns.slice(0, 64)\n",
          },
        ],
        {},
        '64'
      ),
      'writes the bound out as the numeral 64'
    ).length === 1
  )
  check(
    'r3 a real bound after a string containing a comment opener still fails',
    only(
      auditBareSlices(
        [{ path: 'packages/ai/src/x.ts', source: 'const why = "a // b"\ns.slice(0, 64)\n' }],
        {},
        '64'
      ),
      'writes the bound out as the numeral 64'
    ).length === 1
  )
  // Length preservation, held rather than assumed. No rule here reads an offset today, and the
  // previous strip collapsed a block comment to one space, so this pins the property before
  // somebody writes a rule that does.
  check(
    'the strip preserves length',
    ['s.slice(0, 64)', "const a = 'x 64'", '/* 64 */ s.slice(0, 64)', '// 64\ns.slice(0, 64)'].every(
      (source) => stripComments(source).length === source.length
    )
  )
  check(
    'r3 a declaration with no site fails',
    only(
      auditBareSlices([{ path: 'packages/ai/src/async/one.ts', source: 'const x = 1\n' }], admitted, '64'),
      'only shrinks'
    ).length === 1
  )
  check(
    'r3 the numeral inside a comment is not a site',
    auditBareSlices([{ path: 'packages/ai/src/x.ts', source: '// s.slice(0, 64)\n' }], {}, '64').length === 0
  )
  check(
    'r3 ANOTHER quantity is not this rule s business',
    auditBareSlices([{ path: 'packages/ai/src/x.ts', source: 's.slice(0, 256)\n' }], {}, '64').length === 0
  )
  check(
    'r3 the subject follows the declaration',
    only(
      auditBareSlices([{ path: 'packages/ai/src/x.ts', source: 's.slice(0, 96)\n' }], {}, '96'),
      'the numeral 96'
    ).length === 1
  )
  check(
    'r3 the value is read off the home file when none is passed',
    only(
      auditBareSlices([
        { path: HOME, source: `export const ${NAME} = 64\n` },
        { path: 'packages/ai/src/x.ts', source: 's.slice(0, 64)\n' },
      ]),
      'the numeral 64'
    ).length === 1
  )
  check(
    'r3 says it examined nothing when the declaration is unreadable',
    only(auditBareSlices([{ path: HOME, source: `export const ${NAME} = MAX_TOOL_DEFS\n` }]), 'examined nothing')
      .length === 1
  )

  const emission = (bound) =>
    `emitAiGuardEvent('guard.x', {\n  tenantId: t,\n  metadata: { tool: name.slice(0, ${bound}) },\n})\n`
  check(
    'r4 the constant inside an emission is silent',
    auditEmissionBounds([{ path: 'packages/ai/src/x.ts', source: emission(NAME) }]).length === 0
  )
  check(
    'r4 another name inside an emission fails',
    only(auditEmissionBounds([{ path: 'packages/ai/src/x.ts', source: emission('MAX_TOOL_DEFS') }]), 'MAX_TOOL_DEFS')
      .length === 1
  )
  check(
    'r4 a bare numeral inside an emission fails',
    only(auditEmissionBounds([{ path: 'packages/ai/src/x.ts', source: emission('60') }]), '`60`').length === 1
  )
  check(
    'r4 the list bound inside an emission is silent',
    auditEmissionBounds([
      { path: 'packages/ai/src/x.ts', source: emission('AI_GUARD_METADATA_LIST_MAX_CHARS') },
    ]).length === 0
  )
  check(
    'r4 another name OUTSIDE an emission is silent',
    auditEmissionBounds([
      { path: 'packages/ai/src/x.ts', source: 'const named = v.slice(0, MESSAGE_NAME_MAX_CHARS)\n' },
    ]).length === 0
  )
  check(
    'r4 an unclosed call is skipped rather than throwing',
    auditEmissionBounds([{ path: 'packages/ai/src/x.ts', source: 'emitAiGuardEvent(\n' }]).length === 0
  )
  check('r4 balanced reads the call text', balanced('f(a, g(b))', 1) === 'a, g(b)')
  check('r4 balanced answers null on an unclosed call', balanced('f(a, g(b)', 1) === null)

  check(
    'the comment stripper leaves code either side of a block comment',
    // Asserted as the property this case is NAMED for rather than as the exact width. The strip
    // is length-preserving since B5, so a block comment blanks to its own span instead of
    // collapsing to one space, and pinning `'a   b'` made this case a pin on the spacing too.
    /^a {9}b$/.test(stripComments('a /* x */ b'))
  )
  // THIS CASE CHANGED ITS SUBJECT IN B5 AND KEPT ITS PROPERTY. It used to assert that a URL inside
  // a string SURVIVES the strip, which was the only way to express "a `//` after a colon is not a
  // comment" while strings were left alone. Strings are blanked now, so the URL cannot survive; the
  // property it was protecting is that the `//` must not be read as a comment and swallow the rest
  // of the line, which is what the closing quote proves.
  check(
    'a URL inside a string is not read as a comment opener',
    stripComments('const u = "a://b"\ns.slice(0, 64)') === 'const u = "     "\ns.slice(0, 64)'
  )
  check(
    'and a real comment written after a colon is still stripped',
    stripComments('const n = c ? 1 ://why\n2') === 'const n = c ? 1 :     \n2'
  )
  // The template arm, which is the one that was fail-open: a substitution is code and its chunks
  // are not. `async/batch_offload.ts` is the real site this case is derived from.
  check(
    'a template substitution survives the strip while its chunks do not',
    stripComments("`payload:${x.join(',').slice(0, 64)}`") === "`        ${x.join(' ').slice(0, 64)}`"
  )

  const total = 41
  if (failures > 0) {
    console.error(`check-ai-guard-metadata-bound self-test: ${total - failures}/${total} cases passed`)
    return 1
  }
  console.log(`check-ai-guard-metadata-bound self-test: ${total}/${total} cases passed`)
  return 0
}

if (import.meta.main) {
  process.exit(process.argv.includes('--self-test') ? selfTest() : main())
}
