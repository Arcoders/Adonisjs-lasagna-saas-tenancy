import { test } from '@japa/runner'
import {
  DEFAULT_SCOPE_HORIZON_MS,
  MAX_SCOPE_HORIZON_MS,
  horizonExpiry,
} from '../../../src/scope/horizon.js'
import { NUMERIC_CONFIG_FIELDS } from '../../../src/boot/numeric_config_fields.js'
import { CONFIG_DEFAULTS } from '../../../src/boot/config_defaults.js'

/**
 * SCP-01's bounds, as the architectural spec `00-foundation.md`'s discipline rule 3 asks for by name:
 * "An invariant coupling two constants gets an architectural spec, not a comment."
 *
 * Two constants are coupled here and a third fact binds them to boot. The default must not exceed the
 * cap, or the shipped default would be a value the host is refused for configuring. The boot bound on
 * `scope.horizonMs` must BE the cap rather than a number that resembles it, which is the other half of
 * rule 3 ("the `MAX_*` imported into config validation"), and the row below the new one was mirroring
 * its own cap by hand until this pass. And the resolved config default must be the constant, so there
 * is one literal per value as `config_defaults.ts` promises in its own docblock.
 */
test.group('SCP-01 horizon bounds', () => {
  test('the default horizon is within the cap', ({ assert }) => {
    assert.isAbove(DEFAULT_SCOPE_HORIZON_MS, 0)
    assert.isAtMost(
      DEFAULT_SCOPE_HORIZON_MS,
      MAX_SCOPE_HORIZON_MS,
      'the shipped default would be a value a host is refused for configuring'
    )
  })

  test('the boot bound on scope.horizonMs is the imported cap', ({ assert }) => {
    const row = NUMERIC_CONFIG_FIELDS.find((f) => f.path === 'scope.horizonMs')
    assert.isDefined(row, 'an unregistered numeric field ships unbounded')
    assert.isTrue(row!.enforce)
    assert.equal(
      row!.max,
      MAX_SCOPE_HORIZON_MS,
      'the boot bound must be the constant, not a number that resembles it'
    )
  })

  test('the resolved config default is the constant', ({ assert }) => {
    assert.equal(CONFIG_DEFAULTS.scope.horizonMs, DEFAULT_SCOPE_HORIZON_MS)
  })

  test('every route into the horizon is clamped by the cap', ({ assert }) => {
    const now = 1_000_000
    // The door asking for more than the cap, which is the route config validation does not cover:
    // `horizonMs` at a door is code in this package and never reaches `assertConfigBounds`.
    assert.equal(horizonExpiry(now, MAX_SCOPE_HORIZON_MS * 10), now + MAX_SCOPE_HORIZON_MS)
    // The host asking for more, which boot refuses, clamped anyway as the backstop for a value that
    // reached the mint some other way.
    assert.equal(
      horizonExpiry(now, undefined, MAX_SCOPE_HORIZON_MS * 10),
      now + MAX_SCOPE_HORIZON_MS
    )
  })

  test('precedence is door, then host, then the default', ({ assert }) => {
    const now = 0
    assert.equal(horizonExpiry(now, 1_000, 2_000), 1_000, 'the door wins')
    assert.equal(horizonExpiry(now, undefined, 2_000), 2_000, 'the host wins over the default')
    assert.equal(horizonExpiry(now, undefined, undefined), DEFAULT_SCOPE_HORIZON_MS)
  })

  test('an unusable request falls back rather than minting an expired scope', ({ assert }) => {
    // `NaN` arithmetic would otherwise make every query refuse with a horizon nobody chose, which
    // reads as an outage rather than as a bound. Zero and negatives are the same class.
    const now = 0
    assert.equal(horizonExpiry(now, Number.NaN), DEFAULT_SCOPE_HORIZON_MS)
    assert.equal(horizonExpiry(now, 0), DEFAULT_SCOPE_HORIZON_MS)
    assert.equal(horizonExpiry(now, -1), DEFAULT_SCOPE_HORIZON_MS)
    assert.equal(horizonExpiry(now, Number.POSITIVE_INFINITY), DEFAULT_SCOPE_HORIZON_MS)
  })
})
