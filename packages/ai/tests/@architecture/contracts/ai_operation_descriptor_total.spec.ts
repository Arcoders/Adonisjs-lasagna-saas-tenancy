import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * The maintenance bomb Wave 6 defuses.
 *
 * The idempotency fix only holds while `AiOperationDescriptor` covers everything
 * the client can vary. The failure mode is quiet and slow: someone adds a
 * client-controlled field to `parseChatBody` next year, forgets the descriptor,
 * and silent replays come back with no test going red, because nothing in the
 * suite knows the two are supposed to correspond.
 *
 * So the correspondence is asserted mechanically. Every property of the parsed
 * chat body must be either bound into the operation MAC or listed in
 * {@link NOT_OPERATION_BOUND} with a written reason. Omission has to be a
 * deliberate, reviewed decision, which is the same shape as the threat-matrix
 * guard: you can always opt out, you just cannot do it by accident.
 *
 * Files only (no Ignitor, no DB), so it belongs in the architectural tier.
 */

const PKG_ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const IDEMPOTENCY = PKG_ROOT + 'src/gateway/idempotency.ts'

/**
 * Every request body a cacheable operation parses, with the fields it is allowed
 * NOT to bind into the MAC.
 *
 * One entry per operation that can hold a cache entry, because the maintenance bomb
 * this spec defuses is per-operation: a client-controlled field added to any of
 * these parsers and forgotten in the descriptor is a silent replay, and nothing else
 * in the suite knows the two are supposed to correspond. Each exclusion needs a
 * reason that is a property of the design rather than "we did not get to it".
 */
const BODIES: readonly {
  readonly file: string
  readonly interfaceName: string
  readonly knownFields: readonly string[]
  readonly notOperationBound: Record<string, string>
}[] = [
  {
    file: 'src/gateway/ai_chat_controller.ts',
    interfaceName: 'ChatBody',
    knownFields: ['messages', 'model', 'maxTokens', 'sessionId', 'retrieve'],
    notOperationBound: {
      sessionId:
        'already MACed into the ENTRY KEY as part of the sharing scope (AiIdempotencyScope), ' +
        'so a changed session moves the cache slot rather than conflicting within one',
    },
  },
  {
    file: 'src/gateway/ai_extract_controller.ts',
    interfaceName: 'ExtractBody',
    knownFields: ['schema', 'text', 'images', 'model', 'maxTokens'],
    notOperationBound: {
      text:
        'bound through `messages`: the document text IS the single user turn the descriptor ' +
        'carries, so two different documents already produce two different MACs',
    },
  },
]

const read = (path: string) => readFileSync(path, 'utf8')

/** Top-level property names of an `interface <name> { ... }`, brace-matched. */
function interfaceKeys(source: string, name: string): string[] {
  const start = source.indexOf(`interface ${name}`)
  if (start === -1) return []
  const open = source.indexOf('{', start)
  let depth = 0
  let end = open
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++
    else if (source[i] === '}') {
      depth--
      if (depth === 0) {
        end = i
        break
      }
    }
  }
  const body = source.slice(open + 1, end)
  const keys: string[] = []
  let d = 0
  for (const line of body.split('\n')) {
    const opens = (line.match(/\{/g) ?? []).length
    const closes = (line.match(/\}/g) ?? []).length
    const m = d === 0 ? line.match(/^\s*(?:readonly\s+)?(\w+)\??\s*:/) : null
    if (m) keys.push(m[1]!)
    d += opens - closes
  }
  return keys
}

test.group('AI operation descriptor totality', () => {
  test('every client-supplied body field is bound into the operation MAC', ({ assert }) => {
    const descriptorKeys = interfaceKeys(read(IDEMPOTENCY), 'AiOperationDescriptor')
    assert.includeMembers(
      descriptorKeys,
      ['op', 'model', 'maxTokens', 'messages', 'schema', 'images'],
      'the AiOperationDescriptor interface parse should surface its known fields'
    )
    // The count, so an operation quietly dropped from BODIES cannot leave this test
    // passing over one body while claiming to cover every cacheable one.
    assert.isAtLeast(BODIES.length, 2)

    for (const body of BODIES) {
      const bodyKeys = interfaceKeys(read(PKG_ROOT + body.file), body.interfaceName)
      // Sanity first: a parse that silently returned [] would make the check below
      // pass over an empty set and this spec would guard nothing at all.
      assert.includeMembers(
        bodyKeys,
        [...body.knownFields],
        `the ${body.interfaceName} interface parse should surface its known fields`
      )

      const unbound = bodyKeys.filter(
        (key) => !descriptorKeys.includes(key) && !Object.hasOwn(body.notOperationBound, key)
      )
      assert.deepEqual(
        unbound,
        [],
        `These ${body.interfaceName} fields are client-supplied but reach neither ` +
          'AiOperationDescriptor nor the exclusion list, so reusing one Idempotency-Key across ' +
          `two values of them would silently replay the first answer: ${unbound.join(', ')}`
      )
    }
  })

  test('every allowlisted exclusion carries a real reason', ({ assert }) => {
    for (const body of BODIES) {
      for (const [field, reason] of Object.entries(body.notOperationBound)) {
        assert.isAbove(
          reason.length,
          40,
          `the exclusion of "${body.interfaceName}.${field}" needs a written reason, not a placeholder`
        )
      }
    }
  })

  test('the allowlist cannot outlive the fields it excuses', ({ assert }) => {
    // A stale entry is its own drift: it would silently excuse a field that no
    // longer exists, and hide the day a NEW field of the same name appears.
    for (const body of BODIES) {
      const bodyKeys = interfaceKeys(read(PKG_ROOT + body.file), body.interfaceName)
      const stale = Object.keys(body.notOperationBound).filter((key) => !bodyKeys.includes(key))
      assert.deepEqual(
        stale,
        [],
        `the exclusion list names fields ${body.interfaceName} no longer has: ${stale}`
      )
    }
  })

  test('the cached entry requires an operation MAC, so omission is a compile error', ({
    assert,
  }) => {
    // Wave 6 adds no invariant scan on purpose. Making `op` a required field of
    // CachedAiResponse and a required positional on `lookup` is strictly stronger
    // than a source scan: you cannot write the call without it. This asserts the
    // shape that gives us that, so a later "convenience" default cannot weaken it.
    const source = read(IDEMPOTENCY)
    assert.match(
      source,
      /readonly v:\s*5\b/,
      'the cached entry version must be 5 (v1 carries no operation MAC, v2 no response kind, ' +
        'and a v3 or v4 MAC was computed over a shorter descriptor)'
    )
    assert.match(source, /readonly op:\s*string\s*$/m, 'CachedAiResponse.op must be required')
    assert.match(
      source,
      /async lookup<K extends CachedResponseKind>\(\s*scope: AiIdempotencyScope,\s*opMac: string,/,
      'lookup must take the operation MAC as a REQUIRED positional, never an option'
    )
    // The expectation is the second half of the same guarantee. Typed by the caller
    // rather than inferred from the entry, so a caller that can only write frames
    // cannot be handed a body: the narrowing is the compiler's, not a runtime check
    // someone can forget to write.
    assert.match(
      source,
      /expect: AiCachedResponseExpectation<K>\s*\)\s*:\s*Promise<Extract<CachedAiResponse, \{ kind: K \}> \| null>/,
      'lookup must narrow its return type to the shape the caller declared it can replay'
    )
  })

  test('every operation that can hold an entry names itself in one union', ({ assert }) => {
    // The single fact two places depend on: the operation MAC (so one key across two
    // kinds of ask conflicts instead of replaying) and the conflict guard's metadata
    // (so a 422 says which endpoint it came from). Before this union the metadata was
    // the literal 'chat', which was true only while chat was the sole caller.
    const source = read(IDEMPOTENCY)
    assert.match(
      source,
      /export type AiOperationName =/,
      'the operations that may hold an entry must be one named union'
    )
    assert.match(
      source,
      /readonly op: AiOperationName/,
      'AiOperationDescriptor.op must be that union, not a second inline copy of it'
    )
    assert.notMatch(
      source,
      /metadata: \{ op: '[a-z]+' \}/,
      'the conflict guard must report the operation it was actually looking for, ' +
        'never a hardcoded one'
    )
  })
})
