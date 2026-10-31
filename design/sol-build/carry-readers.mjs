#!/usr/bin/env node
/**
 * The three readers that decide what reaches what in the frozen package, as a module a test can
 * import and a mutant can break.
 *
 * WHY THEY ARE NOT IN THE SCANNER ANY MORE. They were, inside
 * `_evidence/carry-surface.mjs`, and that file cannot be imported at all: its body calls
 * `declareCorpus` at the top, which chdirs or exits. The closing round of 2026-09-21 took the
 * `export` keyword off them for exactly that reason, correctly, because an export nothing can reach
 * is R4 with three functions as the subject. What that repair left standing is worse than the thing
 * it removed: three regular expressions deciding the reach column of 368 rows, with no way to plant
 * a defect in one and watch a run go red. `take-census.mjs` is the precedent and the shape is the
 * same, a piece of the arrangement moved out of `_evidence/` so that it can be tested.
 *
 * WHAT WAS WRONG WITH THEM, MEASURED. The census committed on 2026-09-21 calls 21 files "reached by
 * nothing at all" and 13 of those are reached. Three causes, and each one is a whole class:
 *
 *   1. The specifier expression was `[^'"\n]*?`, which cannot cross a newline, so a multi-line
 *      import block was invisible. `src/providers/installers/isolation_wiring.ts:3-7` imports three
 *      symbols from `services/isolation/rls_boot_probe.js` across five lines, and the probe read as
 *      an orphan.
 *   2. No dynamic specifier was read at all. `src/providers/multitenancy_provider.ts:88` and `:91`
 *      load `./shutdown_handles.js` and `./shutdown_caches.js` with `await import()`, which is the
 *      provider's whole shutdown path, and both read as orphans.
 *   3. A file reached by NAME was a leaf. The 37 modules `commands.json` names were marked `named`
 *      and their own imports were never walked, so the support modules of six ace commands read as
 *      reached by nothing.
 *
 * A carry that trusted that column would have deleted the provider's shutdown path, the RLS boot
 * probe the isolation wiring calls, and the read-only connection builder.
 *
 * AND THE COMMENT STRIPPER IS NOT TIDINESS. The bound that lets a specifier cross a newline is the
 * statement's own punctuation, and an apostrophe inside a comment in an import block is a quote
 * character to a regular expression. Stripping comments first is what makes the bound honest rather
 * than lucky, and it is the same reason `declaredNames` reads a stripped source: a file whose
 * docblock shows an `export default class Example` is documenting, not declaring.
 *
 * WHAT THESE CANNOT TELL. Whether a specifier resolves, which is the scanner's job and needs the
 * tree. A name assembled from parts, `await import(`./${kind}.js`)`, which no scan of text reaches
 * and which the census's own docblock already states as a limit. And whether a file that nothing
 * reaches is dead, which is a decision and not a measurement.
 *
 * Run:  node design/sol-build/carry-readers.mjs --self-test
 */

/**
 * The source with its comments replaced by spaces of the same length, so every offset a later
 * expression reports is still the offset in the file.
 *
 * It walks the text rather than matching it, because a regular expression cannot tell a `//` inside
 * a string from a comment, and `'https://x'` is in this corpus.
 */
export function stripComments(source) {
  let out = ''
  let i = 0
  const n = source.length
  while (i < n) {
    const c = source[i]
    const next = source[i + 1]
    if (c === '/' && next === '/') {
      while (i < n && source[i] !== '\n') {
        out += ' '
        i++
      }
      continue
    }
    if (c === '/' && next === '*') {
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
        out += source[i] === '\n' ? '\n' : ' '
        i++
      }
      out += i < n ? '  ' : ''
      i += 2
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      const quote = c
      out += c
      i++
      while (i < n) {
        if (source[i] === '\\') {
          out += source[i] + (source[i + 1] ?? '')
          i += 2
          continue
        }
        out += source[i]
        if (source[i] === quote) {
          i++
          break
        }
        i++
      }
      continue
    }
    out += c
    i++
  }
  return out
}

/**
 * The specifiers a file RE-EXPORTS from, which is what decides whether an entry publishes it.
 *
 * Newline tolerant for the same reason as {@link allSpecifiers}: the frozen `/events` barrel writes
 * one `export { default as X } from` per line and the `/services` barrel wraps its lists.
 */
export function reExports(source) {
  const clean = stripComments(source)
  const out = new Set()
  for (const m of clean.matchAll(/export\s+\*\s+(?:as\s+[A-Za-z_$][\w$]*\s+)?from\s*['"]([^'"]+)['"]/g)) out.add(m[1])
  for (const m of clean.matchAll(/export\s+(?:type\s+)?\{[^}]*\}\s*from\s*['"]([^'"]+)['"]/g)) out.add(m[1])
  return [...out]
}

/**
 * The specifiers of the re-export clauses that forward a DEFAULT binding, `export { default as X } from`.
 *
 * WHY THIS IS ITS OWN READER, measured on 2026-09-29. A published module that forwards another module's
 * default under a name, beside a barrel that also carries that module, publishes two DIFFERENT bindings
 * of one name once MFT-07 gives the default its named export: the forwarded one is the module's
 * `default`, and where the default is an expression, `export default x`, that is a separate binding from
 * `x`. Node refuses the import as conflicting star exports while tsc and api-extractor pass, which is
 * what the closing round of the carry rows reproduced for `pgvectorExtensionCheck` in `/health`. A
 * re-export of a named binding is the same binding everywhere and cannot do this, so only the clauses
 * that name `default` are returned.
 */
export function defaultReExports(source) {
  const clean = stripComments(source)
  const out = new Set()
  for (const m of clean.matchAll(/export\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g)) {
    if (/(?:^|[\s,])default(?:\s+as\b|\s*,|\s*$)/.test(m[1])) out.add(m[2])
  }
  return [...out]
}

/**
 * Every specifier a file imports or re-exports, which is what decides whether anything needs it.
 *
 * The head of the statement is bounded by `[^'";]`, which crosses a newline and stops at the quote
 * that opens the specifier or at the semicolon that would end a different statement. A bare
 * `[^'"]` would run from an `export const` line over everything between it and the next import, and
 * `[^'"\n]` was the defect this module exists for.
 */
export function allSpecifiers(source) {
  const clean = stripComments(source)
  const out = new Set()
  for (const m of clean.matchAll(/(?:^|\n)\s*(?:import|export)\s[^'";]*?from\s*['"]([^'"]+)['"]/g)) out.add(m[1])
  for (const m of clean.matchAll(/(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g)) out.add(m[1])
  for (const m of clean.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) out.add(m[1])
  return [...out]
}

/**
 * The exported names a file DECLARES itself, ignoring what it forwards from elsewhere.
 *
 * A DEFAULT EXPORT CARRIES A NAME AND THE FIRST VERSION THREW IT AWAY, recording only `default`.
 * Measured on 2026-09-21 against `CROSSWALK.md`: 54 of the 157 placed symbols were declared by no
 * file the census could see, among them `HookRegistry` and eleven lifecycle events, because
 * `export default class X` is how this corpus writes a service. That repair reached the class and
 * function forms and not the third one, `const X = ...` followed by `export default X`, which left
 * `pgvectorExtensionCheck` as the one placed symbol no census row attributed to a file, recorded as
 * a debt wave 2 would decide by hand. It is read here instead, so the debt closes by measurement.
 */
export function declaredNames(source) {
  const clean = stripComments(source)
  const out = new Set()
  const decl =
    /^export\s+(?:declare\s+)?(?:abstract\s+)?(?:const|let|var|function|async function|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm
  for (const m of clean.matchAll(decl)) out.add(m[1])
  for (const m of clean.matchAll(/^export\s+\{([^}]*)\}\s*$/gm)) {
    for (let part of m[1].split(',')) {
      part = part.trim().replace(/^type\s+/, '')
      if (!part) continue
      const bits = part.split(/\s+as\s+/)
      const name = (bits[1] ?? bits[0]).trim()
      if (name && name !== 'default') out.add(name)
    }
  }
  const defaulted = /^export\s+default\s+(?:abstract\s+)?(?:async\s+)?(?:class|function)\s+([A-Za-z_$][\w$]*)/m.exec(clean)
  if (defaulted) out.add(defaulted[1])
  // `const x = ...` then `export default x`, which is how this corpus writes a doctor check. The
  // identifier is only a declaration of that name if the file declares it, so the binding is
  // required to appear on a `const`, `let`, `var`, `class` or `function` line of the same file.
  const named = /^export\s+default\s+([A-Za-z_$][\w$]*)\s*$/m.exec(clean)
  if (named && new RegExp(String.raw`^(?:const|let|var|class|function|async function)\s+${named[1]}\b`, 'm').test(clean)) {
    out.add(named[1])
  }
  if (/^export\s+default\s/m.test(clean)) out.add('default')
  return [...out].sort()
}

function selfTest() {
  const failures = []
  // COUNTED, and the count is PRINTED, because rule 13 of `check-evidence-corpus.mjs` holds it against a
  // declared floor since 2026-09-28. Before that the rule took an exit code as proof a suite had run, and
  // a module whose entry block is deleted exits 0 for every argument: three lenses reproduced every gate
  // staying green over a module running zero cases.
  let cases = 0
  const say = (label, ok, detail = '') => {
    cases++
    if (!ok) failures.push(`${label}${detail ? `: ${detail}` : ''}`)
    console.log(`${ok ? 'ok  ' : 'FALLA'} ${label}${ok || !detail ? '' : ` (${detail})`}`)
  }
  const has = (list, x) => list.includes(x)

  // stripComments. The property is that every offset survives, because an expression that later
  // reports a position reports it in the file and not in a shortened copy of it.
  const mixed = "a // b\nconst u = 'https://x' /* y\nz */ end\n"
  say('stripping preserves the length of the source', stripComments(mixed).length === mixed.length, `${stripComments(mixed).length} of ${mixed.length}`)
  say('stripping preserves the line count', stripComments(mixed).split('\n').length === mixed.split('\n').length)
  say('a line comment leaves no text behind', stripComments("a // b\nc").split('\n')[0].trim() === 'a')
  say('a block comment keeps its newlines', stripComments('a /* x\ny */ b').split('\n').length === 2)
  say('a string is not a comment', stripComments(`const u = 'https://x'`) === `const u = 'https://x'`)
  say('an apostrophe inside a comment does not open a string', stripComments("// it's\nimport a from 'b'").includes(`'b'`))
  say('an escaped quote does not end the string', stripComments(`const a = 'x\\'y' // c`).startsWith(`const a = 'x\\'y'`))

  // allSpecifiers: the three defects this module was written for
  const multiline = "import {\n  a,\n  b,\n} from '../../services/isolation/rls_boot_probe.js'\n"
  say('a multi-line import block is seen', has(allSpecifiers(multiline), '../../services/isolation/rls_boot_probe.js'))
  say('a dynamic import is seen', has(allSpecifiers("const { x } = await import('./shutdown_handles.js')"), './shutdown_handles.js'))
  say('a bare import is seen', has(allSpecifiers("import './register.js'"), './register.js'))
  say('a single-line import is still seen', has(allSpecifiers("import a from './a.js'"), './a.js'))
  say('a re-export is a specifier too', has(allSpecifiers("export { a } from './a.js'"), './a.js'))
  say('a type-only import is seen', has(allSpecifiers("import type { A } from './types.js'"), './types.js'))
  say(
    'an apostrophe in a comment inside the block does not hide the specifier',
    has(allSpecifiers("import {\n  a, // it's here\n} from './a.js'"), './a.js')
  )
  say(
    'a specifier in a comment is not read',
    !has(allSpecifiers("// import a from './ghost.js'\nimport b from './b.js'"), './ghost.js')
  )
  say(
    'the head does not run from one statement into the next',
    !has(allSpecifiers("export const FROM = 1;\nconst x = 2\nimport a from './a.js'"), '1;\nconst x = 2\nimport a')
  )
  say('a string that mentions import is not a specifier', allSpecifiers(`const s = "import x from 'y'"`).length === 0, JSON.stringify(allSpecifiers(`const s = "import x from 'y'"`)))

  // reExports
  say('export star is a re-export', has(reExports("export * from './a.js'"), './a.js'))
  say('export star as is a re-export', has(reExports("export * as ns from './a.js'"), './a.js'))
  say('a named re-export is one', has(reExports("export { default as A } from './a.js'"), './a.js'))
  say('a plain import is NOT a re-export', reExports("import a from './a.js'").length === 0)
  say('a multi-line named re-export is seen', has(reExports("export {\n  a,\n  b,\n} from './a.js'"), './a.js'))

  // defaultReExports
  say('a forwarded default is seen', has(defaultReExports("export { default as X } from './a.js'"), './a.js'))
  say('a forwarded named binding is not', defaultReExports("export { X } from './a.js'").length === 0)
  say('a multi-line clause forwarding a default is seen', has(defaultReExports("export {\n  default as X,\n  Y,\n} from './b.js'"), './b.js'))
  say('a type clause forwarding a default is seen', has(defaultReExports("export type { default as T } from './c.js'"), './c.js'))
  say('a name that begins with default is not a default', defaultReExports("export { defaultValue } from './e.js'").length === 0)
  say('a forwarded default in a comment is not read', defaultReExports("// export { default as X } from './d.js'").length === 0)
  say('export star does not forward a default and is not returned', defaultReExports("export * from './f.js'").length === 0)

  // declaredNames
  say('a const export is declared', has(declaredNames('export const A = 1'), 'A'))
  say('a default class carries its name', has(declaredNames('export default class Foo {}'), 'Foo'))
  say('a default function carries its name', has(declaredNames('export default function foo() {}'), 'foo'))
  const constDefault = 'const pgvectorExtensionCheck = {}\nexport default pgvectorExtensionCheck\n'
  say('a const bound then default-exported carries its name', has(declaredNames(constDefault), 'pgvectorExtensionCheck'))
  say('a default export always records the word default', has(declaredNames(constDefault), 'default'))
  say(
    'a default export of a name the file does not declare records only default',
    !has(declaredNames('import x from "./x.js"\nexport default x\n'), 'x')
  )
  say('a name inside a docblock is not a declaration', !has(declaredNames('/** export const Ghost = 1 */\nexport const Real = 2'), 'Ghost'))
  say('a re-exported name is not a declaration of this file', !has(declaredNames("export { A } from './a.js'"), 'A'))

  // The mutants: each one is the defect this module was written to make visible.
  const mutants = [
    {
      label: 'the newline-intolerant specifier expression',
      run: () => {
        const out = new Set()
        for (const m of "import {\n  a,\n} from './a.js'".matchAll(/(?:^|\n)\s*(?:import|export)\s[^'"\n]*?from\s*['"]([^'"]+)['"]/g)) out.add(m[1])
        return out.size === 0
      },
    },
    {
      label: 'a reader that ignores dynamic specifiers',
      run: () => {
        const out = new Set()
        for (const m of "await import('./a.js')".matchAll(/(?:^|\n)\s*(?:import|export)\s[^'";]*?from\s*['"]([^'"]+)['"]/g)) out.add(m[1])
        return out.size === 0
      },
    },
    {
      label: 'a declaredNames that drops the default binding name',
      run: () => !/^export\s+default\s+(?:abstract\s+)?(?:async\s+)?(?:class|function)\s+([A-Za-z_$][\w$]*)/m.test(constDefault),
    },
  ]
  for (const m of mutants) say(`mutant is visible: ${m.label}`, m.run() === true)

  console.log(`\n${failures.length === 0 ? `carry-readers: OK (${cases} casos)` : `carry-readers: ${failures.length} FALLO(S) de ${cases}`}`)
  for (const f of failures) console.log(`  - ${f}`)
  return failures.length
}

// GUARDED BY `import.meta.main`, AND IT WAS NOT UNTIL 2026-09-27. Without the guard this module runs its
// suite and calls `process.exit` inside ANY process that imports it while `--self-test` sits in argv, and
// the first importer proved it: `take-census.mjs` began importing `stripComments`, the fence gate imports
// `take-census.mjs`, and `check-evidence-corpus.mjs --self-test` then printed this file's 35 lines and
// exited 0 without running a single one of its own 37 cases. A gate reporting success over a suite it
// never ran is the exact shape this bundle exists to refuse, and it was reachable because a flag meant
// for a command line was read by a module that can be a dependency.
//
// `check-generators-honour-check.mjs`'s rule 2 asserts that importing a module prints nothing and writes
// nothing, and it passed over this file only because its own argv carries no such flag. The spawn in rule
// 11 of the fence is unaffected: there this file IS the entry point.
// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`,
// every guard below reads false and this script exits 0 having examined nothing, which is how
// all 33 of them were silent no-ops while `engines.node` still said `>=24.0.0`. Measured with a
// 24.1.0 binary on 2026-10-31. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main && process.argv.includes('--self-test')) {
  process.exit(selfTest() === 0 ? 0 : 1)
}
