import { test } from '@japa/runner'
// The I7 guard is a repo-root script (it runs in `npm run check`); import its pure
// auditor to exercise the rule that a tool handler runs inside `tenancy.run(tenant)`,
// with the ambient scope re-asserted BEFORE the bind, behind a default-deny registry
// and a per-call authorization.
import { auditToolScoping } from '../../../../../scripts/check-ai-invariant-7.mjs'

const EXECUTOR = 'packages/ai/src/tools/tool_executor.ts'
const GATE = 'packages/ai/src/tools/tool_gate.ts'

/** A minimal executor source holding I7 correctly: assert, THEN bind. */
const goodExecutor = `
  const scope = await authorizeToolScope(ctx, tenant, t, toolsConfig)
  assertActiveToolScope(this.deps.activeScopeTenantId(), tenant.id)
  result = await this.deps.runScoped(tenant, async () => t.handler(args, context))
`

/**
 * A minimal gate source holding I7's default-deny.
 *
 * It USED to be `if (!toolsConfig) return []`, and D4-I3 is why it is not. The guard's third
 * rule pinned that literal, so the line going away when the resolver gained its branded mint
 * and a single exit turned the gate red over a refactor while the invariant stayed true. The
 * rule holds the PROPERTY now, which is where the tools come from: every source the resolver
 * feeds to `add(` is reached off `toolsConfig`.
 */
const goodGate = `
export async function resolveToolRegistry(ctx, tenant, toolsConfig) {
  add(toolsConfig?.registry)
  return mintToolRegistry(out)
}
`

const ok = (executor = goodExecutor, gate = goodGate) =>
  auditToolScoping([
    { path: EXECUTOR, source: executor },
    { path: GATE, source: gate },
  ])

test.group('architectural: I7 tool-scoping guard', () => {
  test('the real shape passes', ({ assert }) => {
    assert.deepEqual(ok(), [])
  })

  test('a handler awaited outside runScoped is an I7 violation', ({ assert }) => {
    const problems = ok(`
      const scope = await authorizeToolScope(ctx, tenant, t, toolsConfig)
      assertActiveToolScope(this.deps.activeScopeTenantId(), tenant.id)
      result = await t.handler(args, context)
    `)
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /MUST run inside the active tenancy scope/)
  })

  test('the re-assert INSIDE the bind is caught as the tautology it is', ({ assert }) => {
    // This is the headline case, and the reason the guard checks ORDER rather than
    // presence: reading the active scope after runScoped binds it compares the
    // just-set scope to itself, so the check passes forever while checking nothing.
    // A presence-only scan would happily green-light this.
    const problems = ok(`
      const scope = await authorizeToolScope(ctx, tenant, t, toolsConfig)
      result = await this.deps.runScoped(tenant, async () => {
        assertActiveToolScope(this.deps.activeScopeTenantId(), tenant.id)
        return t.handler(args, context)
      })
    `)
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /must be called BEFORE runScoped/)
    assert.match(problems[0]!, /tautology/)
  })

  test('a deleted re-assert is an I7 violation', ({ assert }) => {
    const problems = ok(`
      const scope = await authorizeToolScope(ctx, tenant, t, toolsConfig)
      result = await this.deps.runScoped(tenant, async () => t.handler(args, context))
    `)
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /no assertActiveToolScope/)
  })

  test('a dropped per-call authorization is an I7 violation', ({ assert }) => {
    const problems = ok(`
      assertActiveToolScope(this.deps.activeScopeTenantId(), tenant.id)
      result = await this.deps.runScoped(tenant, async () => t.handler(args, context))
    `)
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /authorized per call/)
  })

  test('a registry that falls back instead of denying is an I7 violation', ({ assert }) => {
    const problems = ok(
      goodExecutor,
      `
export async function resolveToolRegistry(ctx, tenant, toolsConfig) {
  add(toolsConfig?.registry)
  add(AMBIENT_TOOLS)
  return mintToolRegistry(out)
}
`
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /AMBIENT_TOOLS, which is not the host/)
  })

  test('a resolver with no source at all is an I7 violation, not a pass', ({ assert }) => {
    // The direction the old spelling could not see. `if (!toolsConfig) return []` said nothing
    // about what happened BELOW it, so a resolver rewritten to read anything at all passed as
    // long as that one line survived. A rule over the sources has to refuse an empty set or it
    // reports success over a resolver it never read.
    const problems = ok(
      goodExecutor,
      `
export async function resolveToolRegistry(ctx, tenant, toolsConfig) {
  return mintToolRegistry(out)
}
`
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /feeds nothing to/)
  })

  test('a Set.add is not a tool source', ({ assert }) => {
    // The first spelling of the rule matched `seen.add(tool.name)` and reported `tool.name` as
    // an ambient tool set: the right alarm for the wrong fact, and the kind of false positive
    // that gets a rule deleted rather than fixed.
    const problems = ok(
      goodExecutor,
      `
export async function resolveToolRegistry(ctx, tenant, toolsConfig) {
  const seen = new Set()
  seen.add(tool.name)
  add(toolsConfig?.registry)
  return mintToolRegistry(out)
}
`
    )
    assert.lengthOf(problems, 0)
  })

  test('a comment describing the rule does not satisfy it', ({ assert }) => {
    // The guard must read code, not prose: a file that only TALKS about calling
    // assertActiveToolScope before runScoped is not enforcing anything.
    const problems = ok(`
      // assertActiveToolScope(active, tenant.id) is called before runScoped binds.
      const scope = await authorizeToolScope(ctx, tenant, t, toolsConfig)
      result = await this.deps.runScoped(tenant, async () => t.handler(args, context))
    `)
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /no assertActiveToolScope/)
  })

  test('a moved executor fails loudly rather than silently passing', ({ assert }) => {
    // If the file is renamed, the guard must go red so someone updates it. A scan
    // that finds nothing and reports OK is worse than no scan at all.
    const problems = auditToolScoping([{ path: GATE, source: goodGate }])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /missing/)
  })
})
