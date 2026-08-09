import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * The one thing about the pinned resolvers that no test can execute: that
 * production never hands them a resolver of its own.
 *
 * `resolvePinnedHttpsTarget`, `resolvePinnedInternalTarget` and
 * `validateResolvedHostIsPublic` take an injectable `HostResolver`, defaulting to
 * `node:dns`. That injection exists so a spec can observe WHAT NAME WAS ASKED,
 * which is the only way the file's most expensive bug class can be seen at all
 * (see security_pinned_resolver_asks_absolute_name.spec.ts). The safety of that
 * seam rests entirely on production never threading a caller-supplied value into
 * it: a `safeFetch` option that reached the second argument would let the caller
 * decide which addresses the SSRF guard classifies, which is the whole guard.
 *
 * Nothing can execute "no caller can reach this", so it is read off the source.
 * Everything else these resolvers promise is now an executable assertion and was
 * deliberately deleted from here: an earlier version of this file scanned the
 * call sites for the string `.resolve` and for a returned `addresses` field, and
 * an adversarial pass walked past the first in one word. A scan that proves a
 * call site SAYS something can never prove what it MEANS.
 */

const SAFE_FETCH = fileURLToPath(new URL('../../../src/utils/safe_fetch.ts', import.meta.url))

const source = readFileSync(SAFE_FETCH, 'utf8')

test.group('Architectural: the resolver seam is not reachable from a caller', () => {
  test('safeFetch calls the pinned resolvers with the url and nothing else', ({ assert }) => {
    const flat = source.replace(/\s+/g, ' ')
    const calls = flat.match(/resolvePinned(?:Https|Internal)Target\([^)]*\)/g) ?? []

    assert.isAtLeast(
      calls.length,
      2,
      'safe_fetch.ts should still resolve both a public and an internal target; if the ' +
        'pinned paths moved, move this guard with them'
    )

    const injected = calls.filter((call) => !/^resolvePinned\w+Target\(\s*url\s*\)$/.test(call))
    assert.deepEqual(
      injected,
      [],
      'a pinned resolver must be called with the url alone, so it resolves through ' +
        'node:dns and nothing else. Passing a second argument here would let whatever ' +
        'produced it decide which addresses the SSRF guard gets to classify. ' +
        `Offending call(s): ${injected.join(', ')}`
    )
  })

  test('and no safeFetch option carries a resolver into them', ({ assert }) => {
    // The subtler shape of the same mistake: not a second argument at the call
    // site, but a field plumbed through SafeFetchOptions. Scoped to that interface
    // on purpose — `lookup:` appears legitimately further down as the pin handed
    // to node:http, and scanning the whole file would flag it forever.
    const options = /export interface SafeFetchOptions \{[\s\S]*?\n\}/.exec(source)?.[0] ?? ''
    assert.isNotEmpty(options, 'SafeFetchOptions must still exist and be findable')

    const fields = [...options.matchAll(/^\s*(\w+)\??:/gm)].map((m) => m[1])
    assert.isAbove(fields.length, 0, 'SafeFetchOptions should still declare fields')

    const resolverish = fields.filter((f) => /^(resolveHost|lookup|resolver|dns)$/i.test(f ?? ''))
    assert.deepEqual(
      resolverish,
      [],
      'safeFetch must not expose the resolver seam as a caller option. The seam is for ' +
        'observing what DNS was asked in a spec; a caller who can supply it decides ' +
        `which addresses the SSRF guard classifies. Offending field(s): ${resolverish.join(', ')}`
    )
  })

  test('the guard is not inert: it is reading the file it thinks it is', ({ assert }) => {
    assert.isAbove(source.length, 1000, 'src/utils/safe_fetch.ts should not be nearly empty')
    assert.include(source, 'resolvePinnedHttpsTarget', 'the scanned file must still be safeFetch')
    assert.include(source, 'resolvePinnedInternalTarget', 'both pinned paths must still live here')
  })
})
