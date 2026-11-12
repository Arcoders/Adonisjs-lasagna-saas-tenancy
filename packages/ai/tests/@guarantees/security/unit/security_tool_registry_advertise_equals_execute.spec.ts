import { test } from '@japa/runner'
import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import {
  actionRefusalFor,
  advertisedTools,
  assertActionAllowed,
  mintToolRegistry,
  resolveKnownTool,
  resolveToolRegistry,
} from '../../../../src/tools/tool_gate.js'
import {
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import { MAX_TOOL_DEFS } from '../../../../src/config/constants.js'
import type { AIToolHostDefinition, AIToolsConfig } from '../../../../src/config/define_config.js'

const tenant = { id: 't1' } as unknown as TenantModelContract
const ctx = {} as unknown as HttpContext

function readTool(name: string): AIToolHostDefinition {
  return { name, description: name, inputSchema: {}, handler: async () => ({}) }
}

function actionTool(name: string, over: Partial<AIToolHostDefinition> = {}): AIToolHostDefinition {
  return { ...readTool(name), mode: 'action', summarizeArgs: () => `do ${name}`, ...over }
}

const ACTIONS_ON: AIToolsConfig = { actionTools: { enabled: true } }
const ACTIONS_OFF: AIToolsConfig = { actionTools: { enabled: false } }

/**
 * An action tool with no summarizer, built by OMITTING the field rather than setting it
 * `undefined`: `exactOptionalPropertyTypes` is on repo-wide and refuses the second, which is
 * the stricter and the correct reading of an optional member.
 */
function actionToolNoSummary(name: string): AIToolHostDefinition {
  return { ...readTool(name), mode: 'action' }
}

/** A host with no types, which is the only way to reach the auto-execute arm now. */
function untypedAutoExecute(name: string): AIToolHostDefinition {
  return { ...actionTool(name), requiresConfirmation: false } as unknown as AIToolHostDefinition
}

/**
 * "Advertised if and only if executable", which was FALSE before D4-I3 in two independent ways
 * and no spec could see either.
 *
 * The first is the cap. It ran in `advertisedTools` and nowhere else, so a tool past
 * `MAX_TOOL_DEFS` was never named to the model and `resolveKnownTool` still found it: a model
 * that learned the name any other way, or a client crafting the call, reached a handler the
 * operator had been told was over the limit. A matrix driving a single tool cannot see that,
 * which is why the cap rows here resolve sixty-five.
 *
 * The second is the predicate. The filter re-derived the rule from two of its three clauses and
 * omitted `requiresConfirmation`, so a tool the executor refuses was advertised, the model
 * proposed it, and the user was shown a failure the operator could have prevented. Both halves
 * are one function now, `actionRefusalFor`, and the tests below assert the BICONDITIONAL rather
 * than each side separately: for every row, advertised membership and executability agree.
 *
 * WHY THE BICONDITIONAL IS NOT ENOUGH, MEASURED RATHER THAN REASONED. Delete the
 * `requiresConfirmation` clause from the shared predicate and the agreement row stays GREEN,
 * because both readers then admit the tool and the two sides still agree. Agreement is cheap
 * once there is one function; what it cannot say is that the one function refuses the right
 * things. So `the predicate is what both sides read` carries an ABSOLUTE expected answer per
 * row, and it is the test that reddens on that plant. Do not delete it as redundant: it is the
 * half the agreement row cannot cover, and it was watched going red where the agreement row did
 * not.
 */
test.group('security | the tool registry advertises exactly what it will execute', (group) => {
  let captured: { id: string; metadata?: Record<string, unknown> }[] = []

  group.each.setup(() => {
    captured = []
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
    __setAiGuardDispatcherForTests(async (payload) => {
      captured.push(payload as unknown as { id: string; metadata?: Record<string, unknown> })
    })
  })

  group.each.teardown(() => {
    __setAiGuardDispatcherForTests(undefined)
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
  })

  test('a tool past the cap is neither advertised NOR executable', async ({ assert }) => {
    const many = Array.from({ length: MAX_TOOL_DEFS + 1 }, (_, i) => readTool(`t${i}`))
    const registry = await resolveToolRegistry(ctx, tenant, { registry: many })

    assert.lengthOf(registry.tools, MAX_TOOL_DEFS, 'the cap runs in the resolver now')
    assert.lengthOf(advertisedTools(registry, {}), MAX_TOOL_DEFS)

    // The half that was live before D4-I3: this threw nothing and returned the tool.
    assert.throws(
      () => resolveKnownTool(registry, `t${MAX_TOOL_DEFS}`, tenant.id),
      /unknown tool/,
      'a tool past the cap must not be executable'
    )
    // And the tool one below the cap still is, so the refusal is the cap and not everything.
    assert.equal(
      resolveKnownTool(registry, `t${MAX_TOOL_DEFS - 1}`, tenant.id).name,
      `t${MAX_TOOL_DEFS - 1}`
    )
  })

  test('the drop past the cap is announced and never silent', async ({ assert }) => {
    const many = Array.from({ length: MAX_TOOL_DEFS + 3 }, (_, i) => readTool(`t${i}`))
    await resolveToolRegistry(ctx, tenant, { registry: many })
    await new Promise((resolve) => setImmediate(resolve))

    const overCap = captured.filter((event) => event.metadata?.reason === 'registry_over_cap')
    assert.lengthOf(overCap, 1, 'exactly one event, carrying the count')
    assert.equal(overCap[0]?.metadata?.dropped, 3)
    assert.equal(overCap[0]?.metadata?.cap, MAX_TOOL_DEFS)
  })

  test('a registry inside the cap announces nothing', async ({ assert }) => {
    // The anti-inert half. An event emitted on every resolve would make the row above pass
    // over a rule that never fires, which is the shape this package has been burned by.
    await resolveToolRegistry(ctx, tenant, { registry: [readTool('a'), readTool('b')] })
    await new Promise((resolve) => setImmediate(resolve))
    assert.lengthOf(
      captured.filter((event) => event.metadata?.reason === 'registry_over_cap'),
      0
    )
  })

  test('advertised membership and executability agree on every row', ({ assert }) => {
    const rows: { why: string; tool: AIToolHostDefinition; cfg: AIToolsConfig }[] = [
      { why: 'a read tool, actions off', tool: readTool('r'), cfg: ACTIONS_OFF },
      { why: 'a read tool, actions on', tool: readTool('r'), cfg: ACTIONS_ON },
      { why: 'a well-formed action tool, actions on', tool: actionTool('w'), cfg: ACTIONS_ON },
      { why: 'a well-formed action tool, actions off', tool: actionTool('w'), cfg: ACTIONS_OFF },
      { why: 'an action tool with no config at all', tool: actionTool('w'), cfg: {} },
      {
        why: 'an action tool with no summarizer',
        tool: actionToolNoSummary('w'),
        cfg: ACTIONS_ON,
      },
      {
        why: 'an untyped host turning confirmation off, the clause the old filter omitted',
        tool: untypedAutoExecute('w'),
        cfg: ACTIONS_ON,
      },
    ]

    for (const row of rows) {
      const registry = mintToolRegistry([row.tool])
      const advertised = advertisedTools(registry, row.cfg).some((t) => t.name === row.tool.name)

      let executable = true
      try {
        assertActionAllowed(
          resolveKnownTool(registry, row.tool.name, tenant.id),
          tenant.id,
          row.cfg
        )
      } catch (error) {
        assert.instanceOf(error, AIException, `${row.why}: the refusal must be typed`)
        executable = false
      }

      assert.equal(
        advertised,
        executable,
        `${row.why}: advertised ${advertised} and executable ${executable} must agree`
      )
    }
  })

  test('the predicate is what both sides read, and a read tool never consults the config', ({
    assert,
  }) => {
    // Falsiness still means "allowed", which is what lets neither reader be widened into
    // always-true by inverting a test, and it is asserted rather than assumed.
    assert.isNull(actionRefusalFor(readTool('r'), undefined))
    assert.isNull(actionRefusalFor(readTool('r'), ACTIONS_OFF))
    assert.equal(actionRefusalFor(actionTool('w'), ACTIONS_OFF), 'kill_switch_off')
    assert.equal(actionRefusalFor(actionTool('w'), undefined), 'kill_switch_off')
    assert.equal(actionRefusalFor(actionToolNoSummary('w'), ACTIONS_ON), 'no_args_summary')
    assert.equal(actionRefusalFor(untypedAutoExecute('w'), ACTIONS_ON), 'auto_execute_unsupported')
    assert.isNull(actionRefusalFor(actionTool('w'), ACTIONS_ON))
  })

  test('each refusal carries its own message and the kill switch is no longer the fallback', ({
    assert,
  }) => {
    // `kill_switch_off` had NO row in the table and was served the deleted `default` text,
    // which happens to read correctly, so nothing could tell a reason somebody chose from one
    // somebody forgot. Each of the three now answers a message naming its own rule.
    const messages = new Set<string>()
    for (const [tool, cfg] of [
      [actionTool('w'), ACTIONS_OFF],
      [actionToolNoSummary('w'), ACTIONS_ON],
      [untypedAutoExecute('w'), ACTIONS_ON],
    ] as [AIToolHostDefinition, AIToolsConfig][]) {
      try {
        assertActionAllowed(tool, tenant.id, cfg)
        assert.fail('the action should have been refused')
      } catch (error) {
        assert.instanceOf(error, AIException)
        const message = (error as AIException).message
        assert.isAbove(message.length, 0)
        messages.add(message)
      }
    }
    assert.lengthOf([...messages], 3, 'three refusals, three distinct messages')
  })
})
