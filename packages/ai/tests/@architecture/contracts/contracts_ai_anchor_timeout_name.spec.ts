import { test } from '@japa/runner'
import { executeExtension, ExtensionTimeoutError } from '@adonisjs-lasagna/sol/sdk'
import { isTimeoutRejection } from '../../../src/audit/ai_audit_writer.js'

/**
 * The anchor's `timedOut` split rests on the KERNEL's error, not on this package's double.
 *
 * ## Why this spec exists, and A6 asks for it by name
 *
 * `#anchor` counts a rejection as a deadline when the error's `name` contains `Timeout`, read by
 * name rather than by `instanceof` because importing the kernel's error class would value-import
 * the eager core barrel into a module the request path loads. That reading is only sound if the
 * kernel really throws something named that way, and the unit witness drives a DOUBLE: without
 * this pin the `timedOut` assertion would be self-referential, asserting that this package's own
 * double does what this package's own double does.
 *
 * So the pin is against the real `executeExtension`, at the contracts tier, which is where a claim
 * about another package's behaviour belongs.
 */
test.group(
  'contracts: the kernel distinguishes a deadline, which is what makes timedOut derivable',
  () => {
    test('ExtensionTimeoutError carries a name the reader matches', ({ assert }) => {
      const error = new ExtensionTimeoutError(5, 'ai-audit:siem')
      assert.include(error.name, 'Timeout')
      assert.isTrue(
        isTimeoutRejection(error),
        'the writer reads the kernel error by name, so the name is the contract'
      )
    })

    test('and the real runner rejects with it past the deadline', async ({ assert }) => {
      // The kernel's own runner, not a double: a body that never settles is rejected on its
      // deadline, and the rejection is the error the reader above matches.
      let caught: unknown
      try {
        await executeExtension(() => new Promise<never>(() => {}), {
          label: 'ai-audit:probe',
          timeoutMs: 5,
        })
      } catch (error) {
        caught = error
      }
      assert.instanceOf(caught, ExtensionTimeoutError)
      assert.isTrue(isTimeoutRejection(caught))
    })

    test('an ordinary rejection is NOT read as a deadline, which is the other direction', ({
      assert,
    }) => {
      // Without this the reader could answer true for everything and the split would be decoration.
      assert.isFalse(isTimeoutRejection(new Error('siem said no')))
      assert.isFalse(isTimeoutRejection(null))
      assert.isFalse(isTimeoutRejection({ name: 42 }))
    })
  }
)
