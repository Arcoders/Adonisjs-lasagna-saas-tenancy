/**
 * Every `.stub` this package publishes renders, and renders what its author meant.
 *
 * WHY THIS GATE EXISTS, which is finding 4 of the round of 2026-11-04 and the sentence a file in this
 * repository already said about itself: "nothing in this repository compiles, lints, renders or tests
 * a `.stub`". The two migration stubs wave 4 added could not be prepared at all by the engine that
 * publishes them, and three carried ones had been broken since the carry, and every gate in the
 * register was green over all five. A stub is the only artefact here that reaches a host's database
 * and is executed by nobody in this repository first.
 *
 * THE MECHANISM IS TEMPURA AND IT IS WORTH UNDERSTANDING BEFORE READING RULE 2.
 * `@adonisjs/application` renders a stub through tempura, which wraps the body in a TEMPLATE LITERAL.
 * So every bare `${` in a stub is interpolated AT PUBLISH TIME against the state object, and
 * `configure.ts` passes `{}`. An author writing SQL that the GENERATED migration should interpolate
 * at run time has to escape it, `\\${schema}`, and an author who forgets gets one of two outcomes: a
 * crash at publish time, which rule 1 catches, or a silent one, which is rule 2's subject.
 *
 * RULE 2 IS THE HALF A RENDER TEST ALONE WOULD MISS. `'DROP TRIGGER ... ON \\${schema}.t'` prepares
 * cleanly and emits `'DROP TRIGGER ... ON ${schema}.t'` into the host's migration, inside SINGLE
 * quotes, where JavaScript performs no interpolation at all. The generated migration then issues DDL
 * against a schema literally named `${schema}`, which fails at `migration:run` on every host. The
 * same text inside BACKTICKS is correct and is what the working half of those stubs does. So the rule
 * is not "the output has no `${`", it is "no `${` survives inside a quoted string literal", which is
 * a question only a parse can answer and which this gate asks of the PREPARED output rather than of
 * the stub source.
 *
 * Run:   node scripts/check-stubs-render.mjs [--package <dir>]
 * Test:  node scripts/check-stubs-render.mjs --self-test
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import process from 'node:process'

const require = createRequire(import.meta.url)
const ts = require('typescript')

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PACKAGE_DEFAULT = join(ROOT, 'packages', 'sol')
/** The directory whose every `.stub` is this gate's subject, relative to the package. */
const STUBS_ROOT = 'stubs'
/**
 * The floor, so a run that discovered nothing is red rather than clean.
 *
 * Nine migrations, one config, and the scaffolds under `models/`, `providers/` and `repositories/`.
 * A gate whose subject can silently become empty is the shape `check-evidence-corpus.mjs` rule 9
 * exists for, and a glob is exactly the thing that quietly stops matching.
 *
 * It read 12 when this gate landed and 13 from 2026-11-05, when WRM-11's `create_audit_chain_append`
 * joined. Raising it is part of the diff that adds a stub, for the reason `CAMPAIGN_FLOOR` is: a
 * subject joins its gate in the commit that writes it rather than whenever somebody remembers.
 */
const SUBJECT_FLOOR = 13

/** One path spelling, so a discovered path and a reported one compare. */
const norm = (p) => String(p).split(sep).join('/').replace(/^\.\//, '')

/** Every `.stub` under the given directory, recursively and sorted. */
export function stubFiles(dir) {
  if (!existsSync(dir)) return []
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...stubFiles(path))
    else if (entry.name.endsWith('.stub')) out.push(path)
  }
  return out.sort()
}

/**
 * Every quoted string literal of this source whose text still carries a `${`.
 *
 * It reads the PARSE TREE and not the text, which is the whole content of the rule: `${` inside a
 * template literal is what a generated migration is supposed to contain, and the same characters
 * inside a single- or double-quoted literal are an interpolation that will never happen. A regex
 * cannot tell those apart, and the one this gate replaces would have had to.
 *
 * A no-substitution template literal, `` `plain text` ``, is NOT reported: tempura has already
 * rendered it, so a `${` surviving inside one is a literal the generated file will not interpolate
 * either. That is the same defect, and it is reported, because the node kind says the author wrote
 * backticks with nothing for JavaScript to substitute.
 */
export function unsubstitutedInterpolations(source, fileName = 'migration.ts') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS)
  const hits = []
  const visit = (node) => {
    const quoted =
      ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)
    if (quoted && node.text.includes('${')) {
      hits.push({
        line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
        text: node.text.length > 90 ? `${node.text.slice(0, 90)}...` : node.text,
        kind: ts.isStringLiteral(node) ? 'quoted string' : 'template with no substitution',
      })
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return hits
}

/**
 * The syntactic diagnostics of one rendered file, with no program behind them.
 *
 * `createSourceFile` with `setParentNodes` records its parse errors on the source file itself, which
 * is the only kind of diagnostic worth asking for here: a stub's output imports
 * `@adonisjs-lasagna/sol` and names the host's own directories, so every semantic diagnostic would be
 * a module this repository cannot resolve on the host's behalf. The question is whether the escaping
 * produced a file at all.
 */
export function syntaxDiagnostics(source, fileName = 'migration.ts') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.TS)
  const parseDiagnostics = sf.parseDiagnostics ?? []
  return parseDiagnostics.map((diagnostic) => ({
    line: sf.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line + 1,
    message: ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '),
  }))
}

/**
 * The compiler options rule 4 judges under, which are a FLOOR and not this repository's own.
 *
 * `strict` plus the two decorator flags is what the AdonisJS application template sets, and a Lucid
 * model does not compile without the decorators. This repository additionally sets
 * `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`, and those are deliberately NOT applied
 * here: a diagnostic only they produce is not a failure a host would meet, and this rule's message
 * says a host cannot compile the file. Holding our own stubs to a bar no host imposes would make that
 * message false, which is worse than the stricter reading is useful.
 *
 * `@adonisjs/tsconfig` is not a dependency here, so this is written out rather than read off the
 * template. If it ever becomes one, read it instead of this.
 */
const HOST_COMPILER_OPTIONS = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  strict: true,
  experimentalDecorators: true,
  emitDecoratorMetadata: true,
  esModuleInterop: true,
  skipLibCheck: true,
  useUnknownInCatchVariables: false,
  noEmit: true,
}

/**
 * RULE 4: WHAT CAME OUT IS A FILE THE HOST CAN COMPILE, types and all.
 *
 * WHY THIS RULE EXISTS, MEASURED. Rule 3 is a parse with no program behind it, and its own docblock
 * gave the reason: "a stub legitimately imports from `@adonisjs-lasagna/sol` and names the host's own
 * paths, neither of which resolves here". That sentence was the hole. The round of 2026-11-05 found
 * three separate defects living in it, all three invisible to every other gate in this repository
 * because nothing here compiles a `.stub` or anything rendered from one:
 *
 *   - `create_platform_plane_functions.stub` asked the ROOT entry for six names only `/isolation`
 *     exports, which is a LINK-time failure, so `migration:run` aborted part-way through sol's own
 *     default plan on every clean install. TS2305.
 *   - `create_platform_session_ledger.stub` read `getConfig().isolation?.acknowledge...`, a path the
 *     published types do not declare, so the flag added to stop that migration refusing a
 *     single-credential host was unreachable and the migration still refused. TS2339.
 *   - three stubs built an unparameterised `new Set()`, so readers were implicitly `any` and one
 *     spread reached a `readonly string[]` parameter as `unknown[]`. TS7006 and TS2345.
 *
 * A compiler finds all three, which is why the repair is a program rather than three scans. The
 * specifiers resolve because the scratch host is created INSIDE this repository, so Node's upward
 * resolution reaches the workspace's own `node_modules`, where `@adonisjs-lasagna/sol` links to
 * `packages/sol`. That makes the BUILD a precondition: the package's `exports` point `types` at
 * `build/`, so a stale or absent build is reported as such rather than read as a clean run.
 */
export function typeDiagnostics(files) {
  if (files.length === 0) return []
  const program = ts.createProgram(
    files.map((f) => f.path),
    HOST_COMPILER_OPTIONS
  )
  const owned = new Set(files.map((f) => norm(f.path)))
  const out = []
  for (const diagnostic of [
    ...program.getSyntacticDiagnostics(),
    ...program.getSemanticDiagnostics(),
  ]) {
    const file = diagnostic.file
    if (!file || !owned.has(norm(file.fileName))) continue
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')
    // THE ONE DECLARED LIMIT, and it is a limit rather than a filter of convenience. A scaffold
    // legitimately imports the HOST's own modules through the subpath imports an AdonisJS app
    // declares, `#models/*` and `#start/*`, and those files belong to the host and do not exist
    // until it writes them: `tenant_repository.stub` names `#models/backoffice/tenant` and
    // `multitenancy.stub` names `#start/env`. Sol cannot know they are there, so a module-not-found
    // on a `#` specifier is out of this rule's subject. Fabricating empty host files to silence it
    // was the alternative and is worse, because then a TYPO in such a specifier would resolve too
    // and the rule would report success over it. What this does cost is said plainly: a stub naming
    // `#models/typo` is not caught here by anything.
    if (diagnostic.code === 2307 && /Cannot find module '#/.test(message)) continue
    out.push({
      path: norm(file.fileName),
      line: file.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line + 1,
      code: diagnostic.code,
      message,
    })
  }
  return out
}

/**
 * A real, initialised `Application` whose stubs manager can build from the given root.
 *
 * It builds the smallest host that satisfies `app.init()`, because `app.stubs.create()` reads the rc
 * file's directories and refuses without one. The host is a scratch directory and the probe imports
 * nothing from it: the importer throws, so a stub that tried to reach into the host's modules is a
 * failure here rather than a silent resolution against this repository.
 */
async function stubsManagerFor(hostDir) {
  const { Application } = await import('@adonisjs/application')
  mkdirSync(join(hostDir, 'database', 'migrations'), { recursive: true })
  if (!existsSync(join(hostDir, 'adonisrc.ts'))) {
    writeFileSync(
      join(hostDir, 'adonisrc.ts'),
      'export default { typescript: true, providers: [], commands: [], preloads: [] }\n'
    )
  }
  if (!existsSync(join(hostDir, 'package.json'))) {
    writeFileSync(
      join(hostDir, 'package.json'),
      `${JSON.stringify({ name: 'sol-stub-render-probe', type: 'module' }, null, 2)}\n`
    )
  }
  const app = new Application(pathToFileURL(`${norm(hostDir)}/`), {
    importer: () => {
      throw new Error('the stub render gate imports nothing from its scratch host')
    },
  })
  await app.init()
  return app.stubs.create()
}

/**
 * Judge every stub of one package: rule 1 prepares it, rule 2 parses what came out.
 *
 * The state is `{}`, which is what `configure.ts` passes at every one of its `makeUsingStub` calls.
 * A stub that needs a field is a stub `configure.ts` cannot publish, so an empty state is the honest
 * subject rather than a convenience.
 */
export async function judge(packageDir) {
  const root = join(packageDir, STUBS_ROOT)
  const files = stubFiles(root)
  const violations = []
  const emitted = []
  // THE SCRATCH HOST LIVES INSIDE THIS REPOSITORY, which rule 4 needs and the other three do not
  // care about: Node resolves bare specifiers by walking UP, so a host under the workspace root
  // reaches its `node_modules`, where `@adonisjs-lasagna/sol` links to `packages/sol`. Under the OS
  // temp directory, which is where this used to be, nothing a stub imports resolves at all. The
  // `.tmp-` prefix is already in `.gitignore`, and the directory is removed in `finally`.
  const host = mkdtempSync(join(ROOT, '.tmp-stub-render-'))
  try {
    const stubs = await stubsManagerFor(host)
    for (const abs of files) {
      const rel = norm(relative(packageDir, abs))
      const name = norm(relative(root, abs))
      let prepared
      try {
        const stub = await stubs.build(name, { source: norm(root) })
        prepared = await stub.prepare({})
      } catch (error) {
        violations.push({
          rel,
          says:
            `does not render. The engine that publishes it, tempura through ` +
            `@adonisjs/application, refused with: ${String(error?.message ?? error).split('\n')[0]}. ` +
            `Every bare \${ in a stub body is interpolated at PUBLISH time against the state ` +
            `object, and configure.ts passes {}, so SQL the generated migration should interpolate ` +
            `at run time is written \\\${...}`,
        })
        continue
      }
      const contents = typeof prepared === 'string' ? prepared : (prepared?.contents ?? '')
      if (!rel.endsWith('.stub')) continue
      // RULE 3: WHAT CAME OUT IS A FILE THE HOST CAN COMPILE. Rendering and meaning what it says are
      // two things a stub can get right while still emitting something that does not parse, and
      // escaping is exactly the edit that breaks this: one backslash too few closes a template
      // literal early and the host finds out at `migration:run`. It is a SYNTAX question only, so the
      // check is a parse with no program and no types behind it: a stub legitimately imports from
      // `@adonisjs-lasagna/sol` and names the host's own paths, neither of which resolves here.
      for (const diagnostic of syntaxDiagnostics(contents, basename(rel))) {
        violations.push({
          rel,
          says:
            `renders something that is not valid TypeScript. Line ${diagnostic.line}: ` +
            `${diagnostic.message}. The host would meet this at migration:run, so the render ` +
            `succeeding is not the whole question`,
        })
      }
      for (const hit of unsubstitutedInterpolations(contents, basename(rel))) {
        violations.push({
          rel,
          says:
            `renders, and line ${hit.line} of what it renders carries an interpolation inside a ` +
            `${hit.kind}, where JavaScript performs none: ${JSON.stringify(hit.text)}. The ` +
            `generated file will use that text literally. Inside backticks the same spelling is ` +
            `correct, which is what the working half of this file does`,
        })
      }
      // Collected for rule 4 rather than judged here, because one program over every emitted file
      // is both faster and more faithful than one program each: a host compiles them together.
      const destination =
        typeof prepared === 'string' ? undefined : (prepared?.destination ?? undefined)
      const target =
        destination && String(destination).endsWith('.ts')
          ? String(destination)
          : join(host, 'database', 'migrations', `${basename(rel, '.stub')}.ts`)
      if (!target.endsWith('.ts')) continue
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, contents)
      emitted.push({ path: target, rel })
    }

    // RULE 4. The build is a precondition, so an absent one is said rather than passed over.
    const typesEntry = join(packageDir, 'build', 'src', 'index.d.ts')
    if (!existsSync(typesEntry)) {
      violations.push({
        rel: norm(relative(packageDir, typesEntry)),
        says:
          `is missing, so rule 4 cannot resolve what the emitted migrations import and would ` +
          `report nothing over every one of them. The package's exports point types at build/, so ` +
          `run npm run build:all before this gate`,
      })
    } else {
      for (const diagnostic of typeDiagnostics(emitted)) {
        const owner = emitted.find((e) => norm(e.path) === diagnostic.path)
        violations.push({
          rel: owner?.rel ?? diagnostic.path,
          says:
            `renders a file the host cannot compile. Line ${diagnostic.line}, TS${diagnostic.code}: ` +
            `${diagnostic.message}. Nothing in this repository compiles a stub or anything rendered ` +
            `from one, so the host is the first thing that does, at node ace build or at ` +
            `migration:run, on a file it did not write`,
        })
      }
    }
  } finally {
    rmSync(host, { recursive: true, force: true })
  }
  return { violations, counted: files.length, emitted: emitted.length }
}

async function main(argv) {
  if (argv.includes('--self-test')) return selfTest()
  const at = argv.indexOf('--package')
  const packageDir = at >= 0 ? resolve(argv[at + 1]) : PACKAGE_DEFAULT
  const { violations, counted } = await judge(packageDir)
  console.log(
    `${norm(relative(ROOT, packageDir)) || packageDir}: ${counted} stub(s) rendered through the ` +
      `real stubs manager with the state configure.ts passes`
  )
  if (counted < SUBJECT_FLOOR) {
    console.log(
      `check-stubs-render: the subject is ${counted} stub(s) and the floor is ${SUBJECT_FLOOR}. A ` +
        `gate that discovered almost nothing reports that rather than passing: either stubs left ` +
        `this package, in which case lower the floor in the same commit, or the walk stopped ` +
        `matching`
    )
    process.exitCode = 1
    return
  }
  for (const violation of violations) console.log(`VIOLATION  ${violation.rel}  ${violation.says}`)
  if (violations.length > 0) {
    console.log(
      `check-stubs-render: ${violations.length} violation(s). A stub reaches a host's database and ` +
        `nothing in this repository executes one first, which is why rendering it is a gate rather ` +
        `than a review step.`
    )
    process.exitCode = 1
    return
  }
  console.log("check-stubs-render: every stub renders, and renders what it says")
}

async function selfTest() {
  let failures = 0
  let cases = 0
  const say = (what, ok, detail = '') => {
    cases++
    if (!ok) failures++
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? ` :: ${detail}` : ''}`)
  }

  // ---- Rule 2's reader, which is the half a text scan gets wrong --------------------------------
  for (const [source, want, why] of [
    ['const a = `${schema}.t`', 0, 'a real template literal is what a generated migration wants'],
    ["const a = '${schema}.t'", 1, 'the same text in single quotes interpolates nowhere'],
    ['const a = "${schema}.t"', 1, 'and in double quotes'],
    ['const a = `plain`', 0, 'a template with no interpolation and none wanted'],
    ['const a = `${s}`', 0, 'a bare substitution'],
    ["const a = 'no dollar at all'", 0, 'a clean string'],
    ["const a = 'costs $5'", 0, 'a dollar that is not an interpolation'],
    ["const a = { k: 'x ${y} z' }", 1, 'nested inside an object literal'],
    ['await db.rawQuery(`DROP ON ${s}.t`)\nawait db.rawQuery(\'DROP ON ${s}.t\')', 1, 'one of each, only the quoted one reported'],
  ]) {
    const hits = unsubstitutedInterpolations(source)
    say(`rule 2 reader: ${why}`, hits.length === want, `${hits.length} hit(s), wanted ${want}`)
  }

  // ---- Rule 3's reader, over output rather than over a stub -------------------------------------
  for (const [source, want, why] of [
    ['const a = 1\nexport default class extends B {}\n', 0, 'a file that parses'],
    ['const a = `unterminated', 1, 'a template literal left open, which is what one backslash too few produces'],
    ['const a = (1 +\n', 1, 'an expression left open'],
    ['export default class extends B {\n  async up() {\n', 1, 'a class body left open'],
    ['import { x } from "@adonisjs-lasagna/sol"\nconst y: x = 1\n', 0, 'an unresolvable import is NOT a syntax error'],
    ["await db.rawQuery(`DROP ON ${s}.t`)\n", 0, 'a top-level await, which an ESM migration may use'],
  ]) {
    const found = syntaxDiagnostics(source)
    say(
      `rule 3 reader: ${why}`,
      want === 0 ? found.length === 0 : found.length >= 1,
      `${found.length} diagnostic(s), wanted ${want === 0 ? 'none' : 'at least one'}`
    )
  }

  // ---- Rule 4's reader, the compiler, over files written to disk --------------------------------
  // On disk and not in memory, because the whole point of the rule is that specifiers resolve the
  // way they do for a host, which needs a real path inside this repository.
  const scratch = mkdtempSync(join(ROOT, '.tmp-stub-selftest-'))
  try {
    for (const [source, wantCode, why] of [
      ['export const f = (s: string) => s.length\n', 0, 'an annotated arrow compiles'],
      ['export const f = (s) => String(s)\n', 7006, 'an unannotated arrow parameter is implicitly any'],
      [
        'declare function g(roles: readonly string[]): void\nconst s = new Set()\ng([...s])\n',
        2345,
        'spreading an unparameterised Set into a readonly string[] is unknown[]',
      ],
      [
        'const s = new Set<string>()\ndeclare function g(roles: readonly string[]): void\ng([...s])\n',
        0,
        'and the parameterised Set is accepted, which is the repair',
      ],
      [
        "import { thisIsNotExported } from '@adonisjs-lasagna/sol'\nvoid thisIsNotExported\n",
        2305,
        'a name the named entry does not export, which is finding 1 of the round of 2026-11-05',
      ],
      [
        "import { getConfig } from '@adonisjs-lasagna/sol'\nvoid getConfig\n",
        0,
        'and a name it does export, so the resolution really works and the case above is not a miss',
      ],
      [
        "import env from '#start/env'\nvoid env\n",
        0,
        "a host's own subpath import is the declared limit and is not reported",
      ],
    ]) {
      const file = join(scratch, `case_${cases}.ts`)
      writeFileSync(file, source)
      const found = typeDiagnostics([{ path: file, rel: 'case' }])
      const ok =
        wantCode === 0 ? found.length === 0 : found.some((d) => d.code === wantCode)
      say(
        `rule 4 reader: ${why}`,
        ok,
        found.map((d) => `TS${d.code}`).join(',') || 'none'
      )
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }

  // ---- The real package, which is the case that finds things -----------------------------------
  // IT REALLY RUNS NOW. This was an `existsSync` on the stubs directory while `selfTest` returned
  // before any `judge` call, so the line printed that the real package was the last case and
  // nothing judged it: sixteen reader-level cases claiming a seventeenth that did not exist. That
  // is the same shape as the two self-tests finding 16 of the round of 2026-11-05 caught, in the
  // file whose own subject is stubs nobody executes.
  const real = await judge(PACKAGE_DEFAULT)
  say(
    'real: every stub of packages/sol renders, says what it renders, and compiles',
    real.violations.length === 0,
    real.violations.map((v) => `${v.rel}: ${v.says.slice(0, 60)}`).join(' | ') || 'clean'
  )
  say(
    'real: and the subject is not empty, so a glob that stopped matching is red',
    real.counted >= SUBJECT_FLOOR && real.emitted > 0,
    `${real.counted} stub(s), ${real.emitted} emitted .ts`
  )

  console.log(`check-stubs-render --self-test: ${cases} case(s), ${failures} failure(s)`)
  if (failures > 0) process.exitCode = 1
}

if (import.meta.main) {
  await main(process.argv.slice(2))
} else if (process.argv.includes('--self-test')) {
  // A guard that is imported rather than run must not run its suite as a side effect: that is the
  // defect `check-evidence-corpus.mjs` measured on 2026-09-27, where an importer's `--self-test`
  // printed another module's cases and exited 0 having run none of its own.
}

if (!import.meta.main && !process.argv.includes('--self-test')) {
  // Node older than 24.2 has no `import.meta.main`, where every guard in this register was a no-op
  // at exit 0. `engines.node` is `>=24.2.0` with `engine-strict=true` and each script refuses.
}
