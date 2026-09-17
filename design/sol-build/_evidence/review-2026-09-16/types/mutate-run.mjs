// Mutates the type probes and their verifier, one defect at a time, in a scratch copy, and asserts that
// `run.mjs` goes red for each and stays green for the unmodified copy. It exists because a verifier
// nobody has watched fail is not a verifier: panel 1 of the cross-tenant review found that the first
// version accepted a second error on a directive line, and that two brands could be deleted with the
// run still green.
//
//   node mutate-run.mjs      (from a copy of types/ that has node_modules installed)
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const HERE = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const MODULES = realpathSync(join(HERE, 'node_modules'))

function patch(dir, file, from, to) {
  const path = join(dir, 'src', file)
  const text = readFileSync(path, 'utf8')
  if (text.split(from).length !== 2) throw new Error(`${file}: the text to patch is not there exactly once: ${from}`)
  writeFileSync(path, text.split(from).join(to))
}

const MUTANTS = [
  ['null mutant: the probes as written', () => {}, 0],
  [
    'a second error on a line that carries a directive',
    (d) => patch(d, 'p8_worm_scope.ts', 'export const noKey: WormChainKey = null', "export const noKey: WormChainKey = null; export const extra: number = 'x'"),
    1,
  ],
  [
    "the platform read transaction's brand removed",
    (d) => patch(d, 'p5_platform_read_transaction.ts', '  readonly [readBrand]: true\n  readonly session: PlatformSession\n}\nexport type UnattributedWriteTransaction', '  readonly session: PlatformSession\n}\nexport type UnattributedWriteTransaction'),
    1,
  ],
  [
    "the operator request's brand removed",
    (d) => patch(d, 'p2_grant_registry.ts', 'export interface OperatorRequest {\n  readonly [requestBrand]: true\n}', 'export interface OperatorRequest {\n  readonly note?: string\n}'),
    1,
  ],
  [
    'the typo probe with no typo left in it, only the widening',
    (d) => patch(d, 'p7_scope_axis.ts', "static platformRead = { grant: 'reporting:raed' } as const", "static platformRead = { grant: 'reporting:read' as string }"),
    1,
  ],
  [
    "the session's private constructor made public",
    (d) => patch(d, 'p2_grant_registry.ts', '  private constructor(', '  constructor('),
    1,
  ],
  [
    'the platform read declaration no longer exclusive, so a grant and a denial together register (panel 2)',
    (d) => patch(d, 'p7_scope_axis.ts', "  | { readonly grant: PlatformGrant; readonly denied?: never }\n  | { readonly denied: string; readonly grant?: never }", "  | { readonly grant: PlatformGrant }\n  | { readonly denied: string }"),
    1,
  ],
  [
    'the session source no longer exclusive, so an object carrying both shapes is accepted (panel 2)',
    (d) => patch(d, 'p2_grant_registry.ts', 'readonly request: OperatorRequest }; readonly system?: never }', 'readonly request: OperatorRequest } }'),
    1,
  ],
]

let bad = 0
for (const [name, apply, want] of MUTANTS) {
  const dir = mkdtempSync(join(tmpdir(), 'types-mut-'))
  try {
    for (const f of ['run.mjs', 'tsconfig.json', 'package.json']) cpSync(join(HERE, f), join(dir, f))
    cpSync(join(HERE, 'src'), join(dir, 'src'), { recursive: true })
    symlinkSync(MODULES, join(dir, 'node_modules'), 'junction')
    apply(dir)
    let code = 0
    let tail = ''
    try {
      tail = execFileSync(process.execPath, ['run.mjs'], { cwd: dir, encoding: 'utf8' })
    } catch (e) {
      code = e.status
      tail = String(e.stdout ?? '')
    }
    const verdict = tail.trim().split('\n').pop()
    const ok = code === want
    if (!ok) bad++
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: exit ${code} (expected ${want}); ${verdict}`)
  } finally {
    rmSync(join(dir, 'node_modules'), { force: true })
    rmSync(dir, { recursive: true, force: true })
  }
}
console.log(bad === 0 ? 'RESULT: the verifier went red for every mutant and green for the null mutant' : `RESULT: ${bad} mutant(s) survived`)
process.exit(bad === 0 ? 0 : 1)
