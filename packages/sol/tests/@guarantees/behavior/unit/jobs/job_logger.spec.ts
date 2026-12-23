import { test } from '@japa/runner'
import app, { setApp } from '@adonisjs/core/services/app'
import type { ApplicationService } from '@adonisjs/core/types'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { AceFactory } from '@adonisjs/core/factories/core/main'
import { jobLogger } from '../../../../../src/jobs/unpublished/job_logger.js'
import { disposeAceKernels, makeAceKernel } from '../../../../helpers/ace_harness.js'

/**
 * Where a tenant job gets its logger, in every state an application can be in.
 *
 * The body was `await import('@adonisjs/core/services/logger')`, and it had two states its docblock
 * did not name. With no application the import rejects and the module system repeats that rejection
 * for the life of the process. With an application that has not booted it RESOLVES with `undefined`
 * under a signature that says `Logger`, so the caller's own `logger.error(...)` throws, and in
 * `failed()` that `TypeError` is what an operator reads instead of the error that failed the job.
 *
 * The states are driven against real applications and not stand-ins, because what the framework does
 * before boot is the fact in question, and the note this repair started from had it wrong: it said
 * that import never settles.
 */
test.group('jobLogger, over the states of an application', (group) => {
  let before: ApplicationService | undefined
  group.each.setup(() => {
    before = app as ApplicationService | undefined
    return () => setApp(before as ApplicationService)
  })
  group.teardown(() => disposeAceKernels())

  const settle = (run: Promise<unknown>) =>
    run.then(
      (value) => ({ kind: 'resolved' as const, value }),
      (error: unknown) => ({ kind: 'rejected' as const, error: String(error) })
    )

  test('with no application it refuses, and says what is missing', async ({ assert }) => {
    setApp(undefined as unknown as ApplicationService)
    const outcome = await settle(jobLogger())
    assert.equal(outcome.kind, 'rejected')
    assert.match((outcome as { error: string }).error, /no initiated application/)
  })

  test('AN APPLICATION THAT HAS NOT BOOTED IS A REFUSAL AND NEVER AN undefined LOGGER', async ({
    assert,
  }) => {
    const root = mkdtempSync(join(tmpdir(), 'sol-job-logger-'))
    try {
      writeFileSync(
        join(root, 'adonisrc.ts'),
        'export default { typescript: true, commands: [], providers: [], preloads: [] }\n'
      )
      writeFileSync(join(root, 'package.json'), JSON.stringify({ type: 'module' }))
      const kernel = await new AceFactory().make(pathToFileURL(`${root}/`))
      await kernel.app.init()
      setApp(kernel.app as unknown as ApplicationService)

      const early = await settle(jobLogger())
      assert.equal(early.kind, 'rejected', 'an unbooted application answered a logger')
      assert.match((early as { error: string }).error, /logger/)

      // AND THE REFUSAL IS NOT REMEMBERED. The same process, the same application, booted: the old
      // body had latched its answer by now and this is the line that could never come back.
      await kernel.app.boot()
      const late = await settle(jobLogger())
      assert.equal(late.kind, 'resolved')
      assert.isFunction((late as { value: { error: unknown } }).value.error)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test('with a booted application it is the application logger and not another one', async ({
    assert,
  }) => {
    const kernel = await makeAceKernel()
    setApp(kernel.app as unknown as ApplicationService)
    assert.strictEqual(await jobLogger(), await kernel.app.container.make('logger'))
  })

  test('a host that swapped its logger is heard, because nothing is held between calls', async ({
    assert,
  }) => {
    const kernel = await makeAceKernel()
    setApp(kernel.app as unknown as ApplicationService)
    const own = { error() {} }
    await jobLogger()
    kernel.app.container.bindValue('logger', own as never)
    assert.strictEqual((await jobLogger()) as unknown, own)
  })
})
