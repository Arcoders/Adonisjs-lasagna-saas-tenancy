import { test } from '@japa/runner'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import SolProvider from '../../../../src/providers/sol_provider.js'

/**
 * The provider's WIRING, driven end to end in a child process, under both `node_modules` layouts.
 *
 * `assertSingleKernel` is a pure fold and the spec beside this one drives every branch of it, but
 * each of those cases passes the resolver as a literal. The real one is built from the application
 * root at `register()`, so the fold could be perfect while the call that feeds it asked the wrong
 * question, and `20-execution.md` section 2's rule would be gone with every fold case green. That
 * is not hypothetical: the closing round of 2026-09-20 found exactly that, because the first
 * version resolved from sol's own module URL.
 *
 * A source scan is not the answer either: it proves what a call site says, never what it means, and
 * it cannot see a resolution root at all. The only honest observation is a real `register()` in a
 * real process, so these build three applications and read the exit code.
 *
 * THE TWO LAYOUTS ARE THE POINT. Under npm the packages are hoisted and sol sits inside the
 * application's own `node_modules`, so a walk up from sol reaches the application's packages by
 * accident. Under pnpm and yarn sol lives in a store outside the application, and that walk never
 * arrives. A spec that plants the legacy kernel only in the hoisted layout passes against a
 * provider that is fail-open everywhere else, which is what the first version of this file did.
 */

const here = dirname(fileURLToPath(import.meta.url))
const packageRoot = resolve(here, '../../../..')

/**
 * The text with every resolved location blanked, so "the refusal names the package" cannot be
 * satisfied by the path it resolved to.
 */
function withoutLocations(text: string): string {
  return text
    .split(/(\s+)/)
    .map((token) => (token.includes('node_modules') ? '<location>' : token))
    .join('')
}

const DRIVER = `import { pathToFileURL } from 'node:url'
import SolProvider from 'SOL_ENTRY'

const app = { appRoot: pathToFileURL(process.cwd() + '/') }
new SolProvider(app as never).register()
console.log('SENTINEL_REGISTERED')
`

/** The smallest thing Node resolves for a bare specifier: a directory with a manifest that exports. */
function plantLegacyKernel(into: string): void {
  const legacy = join(into, 'node_modules', '@adonisjs-lasagna', 'saas-tenancy')
  mkdirSync(legacy, { recursive: true })
  writeFileSync(
    join(legacy, 'package.json'),
    JSON.stringify({
      name: '@adonisjs-lasagna/saas-tenancy',
      version: '0.3.0',
      type: 'module',
      exports: './index.js',
    }),
    'utf8'
  )
  writeFileSync(join(legacy, 'index.js'), 'export const installed = true\n', 'utf8')
}

/**
 * A throwaway application, with sol's source either inside the application (`hoisted`, what npm
 * builds) or in a store beside it (`isolated`, what pnpm and yarn build), and the package sol
 * replaces either installed in the application or absent.
 */
function scratchRegister(options: { withLegacyKernel: boolean; layout: 'hoisted' | 'isolated' }): {
  status: number
  stderr: string
  stdout: string
} {
  const dir = join(
    packageRoot,
    `.tmp-provider-wiring-${process.pid}-${Math.random().toString(36).slice(2)}`
  )
  try {
    const app = join(dir, 'app')
    mkdirSync(app, { recursive: true })
    writeFileSync(
      join(app, 'package.json'),
      JSON.stringify({ name: 'host', type: 'module' }),
      'utf8'
    )

    const solHome =
      options.layout === 'hoisted'
        ? join(app, 'node_modules', '@adonisjs-lasagna', 'sol')
        : join(dir, 'store', '@adonisjs-lasagna', 'sol')
    mkdirSync(solHome, { recursive: true })
    cpSync(join(packageRoot, 'src'), join(solHome, 'src'), { recursive: true })
    writeFileSync(
      join(solHome, 'package.json'),
      JSON.stringify({ name: '@adonisjs-lasagna/sol', type: 'module' }),
      'utf8'
    )

    if (options.withLegacyKernel) plantLegacyKernel(app)

    // The driver lives in the application and reaches sol by a file URL, so the ONLY thing that
    // differs between the two layouts is where sol's files are, which is the variable under test.
    // A bare absolute Windows path is not a valid ESM specifier, and the first version of this file
    // used one: the child died in the module loader and the assertion read as a refusal it had not
    // produced.
    const entry = pathToFileURL(join(solHome, 'src', 'providers', 'sol_provider.ts')).href
    writeFileSync(join(app, 'drive.ts'), DRIVER.replace('SOL_ENTRY', entry), 'utf8')

    const result = spawnSync(process.execPath, ['--import', 'tsx', join(app, 'drive.ts')], {
      cwd: app,
      encoding: 'utf8',
      env: { ...process.env, FORCE_COLOR: '0' },
    })
    return { status: result.status ?? -1, stderr: result.stderr ?? '', stdout: result.stdout ?? '' }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** An application object with nothing on it but the one thing `register()` reads. */
function appAt(root: string): { appRoot: URL } {
  return { appRoot: pathToFileURL(`${root}/`) }
}

test.group('isolation: the provider reads the application root it was given', () => {
  // These run IN PROCESS, and that is the point rather than a convenience. The child-process cases
  // below prove the refusal end to end, and the closing round of 2026-09-20 measured what they do
  // NOT prove: `register()` executes from a COPIED path that `src/**/*.ts` never matches, so c8
  // attributes it nowhere, `sol_provider.ts` read 0/0/0 forever, and deleting its only spec moved
  // no number at all. A published entry point watched by an instrument that cannot see it is the
  // shape this package exists to make impossible.

  test('it refuses when the application can reach the legacy kernel', ({ assert }) => {
    const root = mkdtempSync(join(tmpdir(), 'sol-provider-'))
    try {
      writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'host', type: 'module' }))
      plantLegacyKernel(root)
      assert.throws(() => new SolProvider(appAt(root) as never).register(), 'sol refuses to boot')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test('it registers when the application cannot', ({ assert }) => {
    const root = mkdtempSync(join(tmpdir(), 'sol-provider-'))
    try {
      writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'host', type: 'module' }))
      assert.doesNotThrow(() => new SolProvider(appAt(root) as never).register())
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test('the two answers come from the application root and from nothing else', ({ assert }) => {
    // The null mutant of the pair above: both would pass against a provider that ignored its
    // argument and resolved from its own module URL, as long as this repository has no legacy
    // kernel installed. Two roots, one planted and one not, in the same process, is what separates
    // them.
    const planted = mkdtempSync(join(tmpdir(), 'sol-provider-a-'))
    const bare = mkdtempSync(join(tmpdir(), 'sol-provider-b-'))
    try {
      for (const root of [planted, bare]) {
        writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'host', type: 'module' }))
      }
      plantLegacyKernel(planted)
      const provider = new SolProvider(appAt(planted) as never)
      assert.throws(() => provider.register(), 'sol refuses to boot')
      assert.doesNotThrow(() => new SolProvider(appAt(bare) as never).register())
    } finally {
      rmSync(planted, { recursive: true, force: true })
      rmSync(bare, { recursive: true, force: true })
    }
  })
})

test.group('isolation: the provider is what runs the refusal', () => {
  test('a hoisted application that can resolve the legacy kernel is refused at register()', ({
    assert,
  }) => {
    const run = scratchRegister({ withLegacyKernel: true, layout: 'hoisted' })

    assert.notEqual(run.status, 0, 'register() must refuse, not warn')
    const output = run.stderr + run.stdout
    assert.include(withoutLocations(output), '@adonisjs-lasagna/saas-tenancy')
    assert.include(output, 'sol refuses to boot')
    assert.notInclude(output, 'SENTINEL_REGISTERED')
  }).timeout(60_000)

  test('an ISOLATED application that can resolve it is refused too', ({ assert }) => {
    // The case the closing round of 2026-09-20 reproduced against the first version, where sol
    // booted clean with both kernels live in one process, exit 0. Under pnpm and yarn this is the
    // ordinary layout rather than an exotic one, so a provider that only refuses when hoisted is
    // fail-open for a large share of the hosts this platform targets.
    const run = scratchRegister({ withLegacyKernel: true, layout: 'isolated' })

    assert.notEqual(run.status, 0, run.stdout + run.stderr)
    const output = run.stderr + run.stdout
    assert.include(withoutLocations(output), '@adonisjs-lasagna/saas-tenancy')
    assert.notInclude(output, 'SENTINEL_REGISTERED')
  }).timeout(60_000)

  test('an application without it registers cleanly, under either layout', ({ assert }) => {
    // The anti-inert half. A provider that always throws satisfies both cases above and is useless,
    // and a `register()` that throws on every host is the one failure mode nobody would ship twice.
    for (const layout of ['hoisted', 'isolated'] as const) {
      const run = scratchRegister({ withLegacyKernel: false, layout })
      assert.equal(run.status, 0, `${layout}: ${run.stderr}`)
      assert.include(run.stdout, 'SENTINEL_REGISTERED')
    }
  }).timeout(90_000)
})
