// Docs code-fence import gate (Workstream D, test 4).
//
// Extracts every ```ts / ```typescript fence from docs/**/*.md and type-checks it
// against the REAL built package types (NodeNext + decorators, mirroring the repo
// tsconfig). Run AFTER `npm run build:all` so the satellites' build/*.d.ts exist.
//
// What it GATES on: every `@adonisjs-lasagna/*` import in the docs must resolve to a
// real exported symbol. This is the doc-drift that actually breaks a reader's
// copy-paste — a wrong subpath or a renamed/removed export (e.g. importing billing
// events from `/saas-tenancy/events` instead of `@adonisjs-lasagna/billing`).
//
// It ALSO gates on a second, narrower class: a fence that implements or extends one of
// our contracts and gets the shape WRONG. Resolving the import is not enough when the
// page is a "write your own driver/provider" guide — there the fence IS the file the
// reader creates, and a missing abstract member or a mismatched signature is a compile
// error in their app on the first build. These diagnostics name the TYPE
// (`HttpAiProvider`), never the package, so they need their own rule rather than the
// import filter below; the fence must import from `@adonisjs-lasagna/*` for it to apply.
// Measured when the rule was added: 2 hits across 328 fences, both real, zero noise.
//
// What it does NOT gate on: the bodies of didactic fragments. Doc snippets reference
// undeclared placeholders (`order`, `cart`), host-app aliases (`#models/user`), and
// vendor libs the docs don't install; compiling those produces noise, not bugs. So a
// small ambient prelude declares the ubiquitous bindings as `any`, each statement
// fragment is wrapped in a function, and only diagnostics that name an
// `@adonisjs-lasagna/*` module (or the conformance codes above) are treated as failures.
//
// Directive (place on its own line just above a fence):
//   <!-- compile: skip -->   don't compile this fence (an intentionally-old "// Before"
//                            migration example, or one that uses an internal test seam).
//
import ts from 'typescript'
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DOCS = join(ROOT, 'docs')
const TMP = join(ROOT, '.docs-code-tmp')

const COMPILER_OPTIONS = {
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  target: ts.ScriptTarget.ES2022,
  lib: ['lib.es2022.d.ts'],
  strict: true,
  experimentalDecorators: true,
  emitDecoratorMetadata: true,
  useUnknownInCatchVariables: false,
  skipLibCheck: true,
  noEmit: true,
  noUnusedLocals: false,
  noUnusedParameters: false,
  allowJs: false,
  esModuleInterop: true,
  resolveJsonModule: true,
  types: [],
}

// Ambient bindings that doc fragments reference without importing. Declared `any`
// so a fragment compiles, while real imports + explicitly-typed code stay checked.
const PRELUDE = `
export {}
declare global {
  const app: any; const ctx: any; const request: any; const response: any
  const tenant: any; const user: any; const db: any; const trx: any
  const router: any; const middleware: any; const emitter: any; const auth: any
  const config: any; const logger: any; const next: any
}
`

function walk(dir) {
  const out = []
  for (const e of readdirSync(dir)) {
    if (e === '.vitepress' || e === 'public' || e === 'node_modules') continue
    const f = join(dir, e)
    const s = statSync(f)
    if (s.isDirectory()) out.push(...walk(f))
    else if (e.endsWith('.md')) out.push(f)
  }
  return out
}

// Extract fenced ts blocks + the line they start on + any directive just above.
function extractBlocks(md, content) {
  const lines = content.split('\n')
  const blocks = []
  let i = 0
  while (i < lines.length) {
    const open = lines[i].match(/^```(ts|typescript)\b/)
    if (open) {
      const startLine = i + 1
      const body = []
      i++
      while (i < lines.length && !/^```\s*$/.test(lines[i])) body.push(lines[i++])
      // look back past blank lines for a directive comment
      let j = startLine - 2
      while (j >= 0 && lines[j].trim() === '') j--
      const directive = j >= 0 ? (lines[j].match(/<!--\s*compile:\s*(skip|fragment)\s*-->/)?.[1] ?? null) : null
      blocks.push({ md, startLine, code: body.join('\n'), directive })
    }
    i++
  }
  return blocks
}

// Guarded, and the guard is the carry's one behavioural amendment. Importing an unguarded module
// runs its whole body with whatever argv the importer happens to carry, which
// `check-generators-honour-check.mjs` measured here: importing the five carried guards printed 73
// lines between them, and importing the dispatcher ran 1173 lines of a full guard pass. The body
// below is unchanged and deliberately not re-indented, so the diff is this comment plus two lines.
// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`,
// every guard below reads false and this script exits 0 having examined nothing, which is how
// all 33 of them were silent no-ops while `engines.node` still said `>=24.0.0`. Measured with a
// 24.1.0 binary on 2026-10-31. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })
writeFileSync(join(TMP, 'prelude.d.ts'), PRELUDE)

const rootNames = [join(TMP, 'prelude.d.ts')]
const fileMeta = new Map() // tmp file -> { md, startLine }
let total = 0, skipped = 0
for (const md of walk(DOCS)) {
  const content = readFileSync(md, 'utf8')
  const blocks = extractBlocks(md, content)
  blocks.forEach((b, idx) => {
    total++
    if (b.directive === 'skip') { skipped++; return }
    // A block with a top-level import/export is a complete module — compile as-is.
    // A pure-statement fragment is wrapped so top-level statements/await/return are
    // legal and its locals stay block-scoped (and an `export {}` makes it a module).
    const isModule = /^\s*(import|export)\s/m.test(b.code)
    const wrapped = isModule
      ? `${b.code}\n${/^\s*export\s/m.test(b.code) ? '' : 'export {}\n'}`
      : `export {}\nasync function __doc_block__() {\n${b.code}\n}\n`
    const rel = relative(DOCS, b.md).replace(/[\\/]/g, '__').replace(/\.md$/, '')
    const tmp = join(TMP, `${rel}__${idx}.ts`)
    writeFileSync(tmp, wrapped)
    // `ours` decides whether the conformance rule APPLIES (a diagnostic about a type
    // we do not own is not ours to gate). `implementsOurs` is narrower and is what
    // the anti-inert counter measures: a fence that actually declares a class
    // implementing or extending something. Counting `ours` there was wrong and
    // measured 185 fences, nearly every page that imports us, so the counter could
    // never have detected the emptiness it exists to detect.
    const ours = /@adonisjs-lasagna\//.test(b.code)
    fileMeta.set(tmp, {
      md: b.md,
      startLine: b.startLine,
      ours,
      implementsOurs: ours && /\bclass\s+\w+\s+(?:implements|extends)\s/.test(b.code),
    })
    rootNames.push(tmp)
  })
}

const program = ts.createProgram(rootNames, COMPILER_OPTIONS)
const diagnostics = ts.getPreEmitDiagnostics(program)

// Gate only on import errors that name one of OUR packages: module-not-found and
// no-exported-member. Everything else (placeholder vars, vendor libs, body types) is
// the inherent noise of compiling fragments and is intentionally ignored.
const IMPORT_ERROR_CODES = new Set([
  2307, // cannot find module
  2305, // module has no exported member 'X'
  2724, // no exported member named 'X' (did you mean …)
  2614, // no exported member 'X' (use `import type`)
  2306, // file is not a module
])

// "You implemented one of our contracts and got the shape wrong." Unlike the import
// codes, these name the offending TYPE and not the package, so they are matched by code
// against a fence that imports from us rather than by scanning the message text.
const CONFORMANCE_ERROR_CODES = new Set([
  2654, // non-abstract class is missing implementations of inherited abstract members
  2515, // non-abstract class does not implement inherited abstract member
  2420, // class incorrectly implements interface
  2416, // property is not assignable to the same property in the base type
  2739, // type is missing properties required by the implemented type
  2741, // property is missing in type but required in the implemented type
])

const failures = []
// Anti-inert counter: the conformance rule is vacuous unless some fence actually
// implements one of our contracts. If that corpus ever empties (a refactor, a changed
// extraction regex), the rule would pass by having nothing to check — which is the
// silent-green this whole gate exists to prevent.
let conformanceCorpus = 0
for (const meta of fileMeta.values()) if (meta.implementsOurs) conformanceCorpus++

for (const d of diagnostics) {
  if (!d.file) continue
  const meta = fileMeta.get(d.file.fileName.replace(/\//g, '\\')) ?? fileMeta.get(d.file.fileName)
  if (!meta) continue // prelude.d.ts or lib diagnostics
  const msg = ts.flattenDiagnosticMessageText(d.messageText, '\n')
  const isImportDrift = IMPORT_ERROR_CODES.has(d.code) && /@adonisjs-lasagna\//.test(msg)
  const isConformanceDrift = CONFORMANCE_ERROR_CODES.has(d.code) && meta.ours
  if (!isImportDrift && !isConformanceDrift) continue
  const rel = relative(ROOT, meta.md).replace(/\\/g, '/')
  failures.push(`${rel} (fence at line ~${meta.startLine}): TS${d.code} ${msg}`)
}

const checked = total - skipped
console.log(
  `docs code fences: ${total} total, ${skipped} skipped, ${checked} compiled ` +
    `(${conformanceCorpus} implement an @adonisjs-lasagna contract)`
)
if (conformanceCorpus === 0) {
  console.error(
    '\ncheck-docs-code: no fence imports @adonisjs-lasagna/*, so the contract-conformance' +
      '\nrule checked nothing. That is a broken extractor, not a clean docs tree.'
  )
  rmSync(TMP, { recursive: true, force: true })
  process.exit(1)
}
if (failures.length) {
  console.error(`\n${failures.length} broken @adonisjs-lasagna example(s) in docs:\n`)
  for (const f of failures) console.error('  - ' + f)
  console.error(
    '\nFor an import: fix the subpath or the renamed/removed export. For a contract' +
      '\n(TS2654/2515/2420/2416/2739/2741): the fence is the file a reader creates, so it' +
      '\nmust implement the contract it claims — add the missing members or fix the' +
      '\nsignature. For an intentionally-old "// Before" example, mark the fence with' +
      '\n`<!-- compile: skip -->`.'
  )
  rmSync(TMP, { recursive: true, force: true })
  process.exit(1)
}
rmSync(TMP, { recursive: true, force: true })
console.log('All @adonisjs-lasagna imports resolve, and every contract example implements it.')
}
