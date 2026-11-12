import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { walkTsFiles } from '../../helpers/walk_ts_files.js'
import { HOST_PARSE_REJECTIONS, admitHostParsedArgs } from '../../../src/tools/tool_input.js'

const SRC = fileURLToPath(new URL('../../../src', import.meta.url))

/** Every `.ts` under `src`, as `{ path, source }` with comments blanked. */
function sources(): { path: string; source: string }[] {
  const out: { path: string; source: string }[] = []
  for (const full of walkTsFiles(SRC)) {
    const text = readFileSync(full, 'utf8')
    const bare = text
      .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
      .replace(/\/\/[^\n]*/g, '')
    out.push({ path: full.slice(SRC.length + 1).replace(/\\/g, '/'), source: bare })
  }
  return out
}

/** Call sites of `needle`, as `path:line`, with the declaration line excluded. */
function callSites(needle: string, declaredBy: RegExp): string[] {
  const hits: string[] = []
  for (const { path, source } of sources()) {
    const lines = source.split('\n')
    lines.forEach((line, index) => {
      if (!line.includes(needle)) return
      if (declaredBy.test(line)) return
      hits.push(`${path}:${index + 1}`)
    })
  }
  return hits
}

/**
 * D4-I8's choke point, verified rather than asserted.
 *
 * `07-tools-hitl.md` section 6 lists this as "provable by grep", and a property provable by
 * grep that nothing greps is a property that rots. The reason it matters here and not only as
 * tidiness: the whole of D4-I8 is that a host hook's return passes through ONE door which
 * admits or refuses and never repairs. A second invocation of `tool.parseInput`, or a second
 * caller of `validateToolInput` that skipped the door, would make the invariant false while
 * every test of the door itself stayed green.
 *
 * It lives in the architecture tier rather than in a `scripts/` guard on purpose. T3 already
 * owns `check-ai-invariant-18.mjs`, T8 is given no scan by section 6, and the bundle punishes a
 * second guard holding what another already could. What a spec buys over a guard is that the
 * cadence runs it either way; what it costs is that it is not in `npm run check`, which is
 * stated rather than hidden.
 */
test.group('boundaries | a host parseInput return passes through one door', () => {
  test('tool.parseInput is invoked at exactly one site', ({ assert }) => {
    const sites = callSites('.parseInput(', /parseInput\?:/)
    assert.deepEqual(
      sites,
      ['tools/tool_input.ts:' + String(sites[0]?.split(':')[1] ?? '')],
      `tool.parseInput must be invoked once, in tool_input.ts: ${sites.join(', ')}`
    )
    assert.lengthOf(sites, 1)
  })

  test('validateToolInput has exactly one production caller', ({ assert }) => {
    // The barrel's `export { validateToolInput }` is an export and not a call, so it is
    // excluded by shape rather than by an allowlist somebody has to maintain.
    const sites = callSites('validateToolInput(', /^\s*export function validateToolInput\($/)
    const calls = sites.filter((site) => !site.startsWith('tools/index.ts'))
    assert.lengthOf(
      calls,
      1,
      `validateToolInput must have one production caller: ${calls.join(', ')}`
    )
    assert.isTrue(calls[0]?.startsWith('tools/tool_executor.ts'), `found at ${calls[0]}`)
  })

  test('admitHostParsedArgs is reached from exactly one site', ({ assert }) => {
    const sites = callSites('admitHostParsedArgs(', /^export function admitHostParsedArgs\(/)
    assert.lengthOf(sites, 1, `the door must have one caller: ${sites.join(', ')}`)
  })

  test('deepSanitize no longer touches the parseInput RETURN', ({ assert }) => {
    // One call in `tool_input.ts`, and it is the one applied to the model's parsed arguments
    // BEFORE the host sees them. The second call, applied to what the host handed back, is the
    // repair D4-I8 deleted: it answered `{}` for an async validator's promise and flattened a
    // `Date` to `{}` at any depth, both silently. A reader restoring it "for safety" is the
    // regression this row exists for.
    const file = sources().find((entry) => entry.path === 'tools/tool_input.ts')
    assert.isDefined(file)
    const calls = (file?.source.match(/deepSanitize\(/g) ?? []).length
    assert.equal(calls, 1, 'deepSanitize must be applied to the INPUT only')
  })

  test('the door refuses every shape its vocabulary names, and admits a plain object', ({
    assert,
  }) => {
    // Anti-inert for the four rows above: they are all about WHERE the code is, and a door
    // wired into one place that admits everything satisfies every one of them.
    const refused: unknown[] = [
      Promise.resolve({}),
      { then: (resolve: (v: unknown) => void) => resolve({}) },
      [{ a: 1 }],
      'a string',
      42,
      new Date(),
      { when: new Date() },
      { nested: { deeper: new Map() } },
      JSON.parse('{"__proto__":{"bad":1}}'),
      { wrapper: JSON.parse('{"__proto__":{"bad":1}}') },
    ]
    for (const value of refused) {
      let threw = false
      try {
        admitHostParsedArgs(value)
      } catch {
        threw = true
      }
      assert.isTrue(threw, `must refuse ${Object.prototype.toString.call(value)}`)
    }

    const admitted = { a: 1, b: [1, 2, { c: null }], d: { e: 'x' } }
    assert.strictEqual(admitHostParsedArgs(admitted), admitted, 'admitted unchanged, same object')

    // A null-prototype object is plain JSON data too, and `JSON.parse` cannot produce one, so
    // the only way it arrives is a host that built it deliberately. Admitted, and the row is
    // here because the obvious `getPrototypeOf(v) === Object.prototype` check alone refuses it.
    const bare = Object.assign(Object.create(null) as Record<string, unknown>, { a: 1 })
    assert.strictEqual(admitHostParsedArgs(bare), bare)
  })

  test('the rejection vocabulary is closed and every member is reachable', ({ assert }) => {
    // A reason nobody can produce is a reason nobody maintains. Each is driven by the value
    // that produces it, so a member kept after its arm went away is a red run.
    const produced = new Set<string>()
    const byReason: [string, unknown][] = [
      ['a_thenable', Promise.resolve({})],
      ['an_array', [1]],
      ['not_an_object', 'nope'],
      ['an_exotic_object', { when: new Date() }],
      ['a_dangerous_key', JSON.parse('{"__proto__":{"bad":1}}')],
    ]
    for (const [reason, value] of byReason) {
      try {
        admitHostParsedArgs(value)
        assert.fail(`${reason} should have been refused`)
      } catch {
        produced.add(reason)
      }
    }
    assert.deepEqual([...produced].sort(), [...HOST_PARSE_REJECTIONS].sort())
  })
})
