import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * `GET /health/report` runs EVERY registered doctor check, on every request, and it
 * must never grant a check permission to make outbound calls.
 *
 * The registry is shared with the CLI, and satellites register into it. One of them
 * (the AI satellite's `ai_model_endpoint`) probes model endpoints for reachability,
 * which is the right thing to do when a human typed `tenant:doctor` and is waiting.
 * Through this route it would be something else entirely: a monitoring system polling
 * the operator console would turn each poll into one outbound call per configured
 * provider, forever, with no breaker in front of it and nothing metering it. The same
 * shape as an open proxy, pointed at whatever the host configured.
 *
 * `DoctorRunOptions.allowNetworkProbes` defaults to off, so the safe state is what
 * this handler already gets by saying nothing. This guard is here because the way it
 * breaks is somebody adding one field to make a report "more complete", and no test
 * anywhere would go red.
 */

const CONTROLLER = fileURLToPath(new URL('../../../src/admin_controller.ts', import.meta.url))

const source = readFileSync(CONTROLLER, 'utf8')

test.group('Architectural: the health report never reaches the network', () => {
  test('healthReport runs the doctor without granting outbound calls', ({ assert }) => {
    const handler = /async healthReport\([\s\S]*?\n {2}\}/.exec(source)?.[0] ?? ''
    assert.isNotEmpty(handler, 'healthReport must still exist and be findable')

    assert.include(handler, 'doctor.run(', 'the handler must still be the one running the doctor')
    assert.notMatch(
      handler.replace(/\s+/g, ' '),
      /allowNetworkProbes/,
      'the HTTP health report must not grant outbound network calls to doctor checks. ' +
        'A check that dials would then run once per request to this route. If a report ' +
        'genuinely needs a probe, give the operator a command, not a poll target.'
    )
  })

  test('and no other action in this controller grants them either', ({ assert }) => {
    // Scoped to the whole controller rather than the one handler, because the next
    // route that runs the doctor would inherit the exemption of never having been
    // thought about.
    assert.notInclude(
      source,
      'allowNetworkProbes',
      'no admin HTTP action may grant doctor checks outbound network calls'
    )
  })

  test('the guard is not inert: it is reading the file it thinks it is', ({ assert }) => {
    assert.isAbove(source.length, 1000, 'admin_controller.ts should not be nearly empty')
    assert.include(source, 'DoctorService', 'the scanned file must still resolve the doctor')
  })
})
