import { test } from '@japa/runner'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  assertSingleKernel,
  locate,
  resolverFor,
  LEGACY_KERNEL,
} from '../../../../src/boot/single_kernel.js'

/**
 * `20-execution.md` section 2, as a fold over a resolver.
 *
 * The rule it carries is the one that document calls more important than the waves: sol and the
 * kernel it replaces may never both be loaded in one process, because two providers binding the
 * same container singletons is not a conflict that throws but a race whose symptom is intermittent
 * cross-tenant routing. Which guarantee this sits under follows from that symptom, so it is
 * isolation and not behavior.
 *
 * The third case is the one worth reading. A resolver that fails for a reason nobody classified is
 * answering "I do not know", and folding that into "it is not installed" is `01-diagnosis.md`'s R6
 * with a fail-open ending: the boot would pass because the check broke, which is the shape 75 of
 * the old core's 124 defects have.
 */

/**
 * The text with every resolved location blanked.
 *
 * Without this, the assertion that the refusal NAMES the package is satisfied by the path it
 * resolved to, because that path ends in `node_modules/@adonisjs-lasagna/saas-tenancy/...`.
 * Measured rather than reasoned: with every mention of the name deleted from the message and only
 * the location left, this spec stayed green through the mutation twice.
 */
function withoutLocations(text: string): string {
  return text
    .split(/(\s+)/)
    .map((token) => (token.includes('node_modules') ? '<location>' : token))
    .join('')
}

/** The message a refusal produced, or undefined when there was none. */
function refusalFrom(run: () => void): string | undefined {
  try {
    run()
    return undefined
  } catch (error: unknown) {
    return (error as Error).message
  }
}

/** A resolver that finds it, as a host's own resolver behaves inside an application that has both. */
const resolvesTo = (url: string) => () => url

/** A resolver that does not, which is what Node throws for a package that is not installed. */
function notInstalled(): never {
  throw Object.assign(new Error('Cannot find package'), { code: 'ERR_MODULE_NOT_FOUND' })
}

test.group('isolation: sol refuses a process that can reach both kernels', () => {
  test('a host without the legacy kernel boots', ({ assert }) => {
    assert.doesNotThrow(() => assertSingleKernel(notInstalled))
  })

  test('a host with the legacy kernel is refused, loudly and by name', ({ assert }) => {
    const found = 'file:///app/node_modules/@adonisjs-lasagna/saas-tenancy/build/src/index.js'
    const message = refusalFrom(() => assertSingleKernel(resolvesTo(found)))

    assert.isString(message, 'an application that can reach both kernels must be refused')
    // Section 2's fail posture is "loudly, with the package name in the message", and the resolved
    // location is here because the operator's next action is to find which dependency pulled it in.
    // The two are asserted apart, for the reason `withoutLocations` carries.
    assert.include(withoutLocations(String(message)), LEGACY_KERNEL)
    assert.include(String(message), found)
  })

  test('both spellings of "not installed" are absence, and nothing else is', ({ assert }) => {
    // `createRequire().resolve` answers MODULE_NOT_FOUND and the ESM resolver answers
    // ERR_MODULE_NOT_FOUND for the same condition, so the vocabulary carries both.
    const cjsAbsent = () => {
      throw Object.assign(new Error('Cannot find module'), { code: 'MODULE_NOT_FOUND' })
    }
    assert.doesNotThrow(() => assertSingleKernel(cjsAbsent))

    // The fail-open hole. A catch-all would report a clean boot on exactly the host this refuses.
    const nonsense = () => {
      throw new Error('EACCES: permission denied')
    }
    assert.throws(() => assertSingleKernel(nonsense), 'EACCES: permission denied')
  })

  test('a package whose exports refuse a subpath is PRESENT, not absent', ({ assert }) => {
    // `ERR_PACKAGE_PATH_NOT_EXPORTED` is the opposite of absence: the package has to be installed
    // for its own exports map to refuse a subpath. It is a refusal with no location rather than a
    // rethrow, because the operator needs sol's message and not Node's.
    const notExported = () => {
      throw Object.assign(new Error('No "exports" main'), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' })
    }
    const message = refusalFrom(() => assertSingleKernel(notExported))
    assert.isString(message)
    assert.include(withoutLocations(String(message)), LEGACY_KERNEL)
    assert.notInclude(String(message), 'Resolved from')
  })

  test('the specifier asked about is the legacy kernel and nothing else', ({ assert }) => {
    // The null mutant of the cases above: a fold that refused on ANY resolvable package would pass
    // all of them and would refuse every application in existence.
    const asked: string[] = []
    locate((specifier) => {
      asked.push(specifier)
      return notInstalled()
    }, LEGACY_KERNEL)
    assert.deepEqual(asked, [LEGACY_KERNEL])
    assert.equal(LEGACY_KERNEL, '@adonisjs-lasagna/saas-tenancy')
  })

  test('the resolver reads the APPLICATION root, not the directory sol is installed in', ({
    assert,
  }) => {
    // The defect the closing round of 2026-09-20 reproduced, as a unit. `resolverFor` is built from
    // a root, so a package installed under THAT root is found and the same package installed
    // somewhere else is not. Resolving from sol's own module URL, which is what the first version
    // did, asks the second question and answers the first one wrongly under pnpm and yarn.
    const root = mkdtempSync(join(tmpdir(), 'sol-resolver-'))
    try {
      const app = join(root, 'app')
      mkdirSync(join(app, 'node_modules', '@adonisjs-lasagna', 'saas-tenancy'), { recursive: true })
      writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'host', type: 'module' }))
      writeFileSync(
        join(app, 'node_modules', '@adonisjs-lasagna', 'saas-tenancy', 'package.json'),
        JSON.stringify({ name: LEGACY_KERNEL, version: '0.3.0', type: 'module', exports: './i.js' })
      )
      writeFileSync(
        join(app, 'node_modules', '@adonisjs-lasagna', 'saas-tenancy', 'i.js'),
        'export const x = 1\n'
      )

      const elsewhere = join(root, 'store')
      mkdirSync(elsewhere, { recursive: true })
      writeFileSync(
        join(elsewhere, 'package.json'),
        JSON.stringify({ name: 'store', type: 'module' })
      )

      assert.throws(
        () => assertSingleKernel(resolverFor(pathToFileURL(`${app}/`))),
        'sol refuses to boot'
      )
      assert.doesNotThrow(() => assertSingleKernel(resolverFor(pathToFileURL(`${elsewhere}/`))))
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
