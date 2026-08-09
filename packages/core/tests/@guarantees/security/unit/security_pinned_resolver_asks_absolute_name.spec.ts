import { test } from '@japa/runner'
import {
  hostForms,
  resolvePinnedHttpsTarget,
  resolvePinnedInternalTarget,
  validateResolvedHostIsPublic,
  type HostResolver,
} from '../../../../src/utils/url.js'

/**
 * What the pinned resolvers ASK DNS, asserted by asking a resolver this file owns.
 *
 * This is the third attempt at guarding one bug class, and the first that can
 * actually see it. The class: the resolvers normalise a hostname before resolving
 * it, and the normalisation that is right for comparing names against
 * `localhost` / `metadata` is wrong for `getaddrinfo`. Stripping the root label
 * turns an absolute FQDN into a search-list-relative query, which inside a
 * cluster resolves to a different machine.
 *
 * Attempt one shipped the bug. Attempt two was a source scan asserting the call
 * site says `.resolve` — and an adversarial pass defeated it in one word by
 * redefining `.resolve` to equal `.match`: every assertion green, every gate
 * green, and the bug back. Reading the call site can never prove what the call
 * MEANS, so the resolver is injected and the question is asked directly.
 *
 * The two scenarios below are the two that cost real money: a webhook delivered
 * to an in-cluster impostor, and an API key delivered to the wrong internal host.
 */

/**
 * A resolver that behaves like glibc inside a Kubernetes pod: `ndots` unmet, so a
 * RELATIVE name tries the search list first, while a name with a root label is
 * asked absolutely and never suffixed.
 */
function clusterResolver(zone: Record<string, Array<{ address: string; family: number }>>) {
  const asked: string[] = []
  const search = ['team.svc.cluster.local', 'svc.cluster.local', 'cluster.local']

  const resolveHost: HostResolver = async (hostname) => {
    asked.push(hostname)
    if (hostname.endsWith('.')) {
      const absolute = zone[hostname.slice(0, -1)]
      if (absolute) return absolute
      throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' })
    }
    for (const suffix of search) {
      const suffixed = zone[`${hostname}.${suffix}`]
      if (suffixed) return suffixed
    }
    const bare = zone[hostname]
    if (bare) return bare
    throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' })
  }

  return { resolveHost, asked }
}

test.group('the pinned resolvers ask DNS for the name the caller wrote', () => {
  test('the two host forms are not the same string', ({ assert }) => {
    // The one-word mutation that defeated the previous guard: `resolve: match`.
    // Everything else in this file depends on these two differing, so it is
    // asserted before any of it.
    assert.equal(hostForms('Hooks.Partner.Example.').resolve, 'hooks.partner.example.')
    assert.equal(hostForms('Hooks.Partner.Example.').match, 'hooks.partner.example')
    assert.notEqual(
      hostForms('a.b.').resolve,
      hostForms('a.b.').match,
      'the resolution form must keep the root label the comparison form drops'
    )
    // A name without a root label is the same either way, and brackets come off both.
    assert.equal(hostForms('a.b').resolve, 'a.b')
    assert.equal(hostForms('a.b').match, 'a.b')
    assert.equal(hostForms('[::1]').resolve, '::1')
    assert.equal(hostForms('[::1]').match, '::1')
  })

  test('a webhook target written absolutely is not answered by the cluster', async ({ assert }) => {
    // The public path, which is what webhook delivery and OIDC discovery use.
    const { resolveHost, asked } = clusterResolver({
      'hooks.partner.example': [{ address: '93.184.216.34', family: 4 }],
      'hooks.partner.example.team.svc.cluster.local': [{ address: '10.96.0.42', family: 4 }],
    })

    const target = await resolvePinnedHttpsTarget(
      'https://hooks.partner.example./receive',
      resolveHost
    )

    assert.deepEqual(asked, ['hooks.partner.example.'], 'the root label must survive to the query')
    assert.isObject(target, 'the operator’s real receiver must be reachable')
    if (typeof target === 'string') return
    assert.equal(target.address, '93.184.216.34')
    // Host header and SNI stay on the name as written, dot included.
    assert.equal(target.hostname, 'hooks.partner.example.')
  })

  test('and dropping the root label hands that delivery to an in-cluster impostor', async ({
    assert,
  }) => {
    // The regression stated as the outcome rather than the mechanism: this is what
    // the same call returns when the resolver is asked relatively. It is not a
    // failure the operator can read — the delivery is refused as private.
    const { resolveHost } = clusterResolver({
      'hooks.partner.example': [{ address: '93.184.216.34', family: 4 }],
      'hooks.partner.example.team.svc.cluster.local': [{ address: '10.96.0.42', family: 4 }],
    })

    const relative = await resolvePinnedHttpsTarget(
      'https://hooks.partner.example/receive',
      resolveHost
    )
    assert.equal(
      relative,
      'url_blocks_private',
      'the search list answers a relative name with a cluster address, which the pin ' +
        'then refuses — the operator sees an SSRF block for a host that is not private'
    )
  })

  test('a declared self-hosted model server is dialled at the operator’s box', async ({
    assert,
  }) => {
    // The internal path, and the more dangerous half: both candidate addresses are
    // RFC1918, so the range check admits either one. Asking relatively delivers the
    // Authorization header to a different in-cluster service, silently.
    const { resolveHost, asked } = clusterResolver({
      'vllm.internal': [{ address: '10.20.30.40', family: 4 }],
      'vllm.internal.team.svc.cluster.local': [{ address: '10.96.0.7', family: 4 }],
    })

    const target = await resolvePinnedInternalTarget(
      'http://vllm.internal.:11434/v1/chat/completions',
      resolveHost
    )

    assert.deepEqual(asked, ['vllm.internal.'])
    assert.isObject(target)
    if (typeof target === 'string') return
    assert.equal(
      target.address,
      '10.20.30.40',
      'the API key must go to the box the operator declared, not to whatever the ' +
        'cluster search list answers with — both are private, so nothing refuses it'
    )
  })

  test('the resolving guard asks absolutely too', async ({ assert }) => {
    const { resolveHost, asked } = clusterResolver({
      'hooks.partner.example': [{ address: '93.184.216.34', family: 4 }],
      'hooks.partner.example.team.svc.cluster.local': [{ address: '10.96.0.42', family: 4 }],
    })

    assert.isNull(
      await validateResolvedHostIsPublic('https://hooks.partner.example./x', resolveHost)
    )
    assert.deepEqual(asked, ['hooks.partner.example.'])
  })

  test('a name written without a root label is not given one', async ({ assert }) => {
    // The inverse mistake: normalising toward absolute would change which record
    // answers for every deployment that relies on its search list on purpose.
    const { resolveHost, asked } = clusterResolver({
      'internal-api.team.svc.cluster.local': [{ address: '10.96.0.9', family: 4 }],
    })

    const target = await resolvePinnedInternalTarget('http://internal-api:8080/v1', resolveHost)
    assert.deepEqual(asked, ['internal-api'])
    assert.isObject(target)
    if (typeof target === 'string') return
    assert.equal(target.address, '10.96.0.9')
  })

  test('both resolvers pin every validated record, not the first', async ({ assert }) => {
    // Now assertable offline on BOTH paths, which is what the injected resolver
    // bought. The public path had no fixture at all before this and was covered
    // only by a regex over the return statement.
    const publicRecords = [
      { address: '93.184.216.34', family: 4 },
      { address: '93.184.216.35', family: 4 },
      { address: '2606:2800:220:1::1', family: 6 },
    ]
    const publicTarget = await resolvePinnedHttpsTarget(
      'https://many.example/x',
      async () => publicRecords
    )
    assert.isObject(publicTarget)
    if (typeof publicTarget === 'string') return
    assert.deepEqual([...publicTarget.addresses!], publicRecords)
    assert.equal(publicTarget.address, '93.184.216.34', 'the first record is still the pin')

    const internalRecords = [
      { address: '::1', family: 6 },
      { address: '127.0.0.1', family: 4 },
    ]
    const internalTarget = await resolvePinnedInternalTarget(
      'http://localhost:11434/v1',
      async () => internalRecords
    )
    assert.isObject(internalTarget)
    if (typeof internalTarget === 'string') return
    assert.deepEqual([...internalTarget.addresses!], internalRecords)
  })

  test('a record neither resolver can classify fails closed on both', async ({ assert }) => {
    // Unreachable through node:dns, which only ever answers with addresses, and
    // asserted anyway because the two paths used to disagree: the internal one
    // refused an unclassifiable record while the public one read it as safe and
    // pinned it. Sibling guards that answer differently about the same input are
    // how the next hole gets argued into place.
    assert.equal(
      await resolvePinnedHttpsTarget('https://odd.example/x', async () => [
        { address: 'not-an-address', family: 4 },
      ]),
      'url_dns_failure'
    )
    assert.equal(
      await resolvePinnedInternalTarget('http://odd.internal/v1', async () => [
        { address: 'not-an-address', family: 4 },
      ]),
      'url_not_internal'
    )
    // And an answer with no records at all is a refusal, not a vacuous pass.
    assert.equal(
      await resolvePinnedHttpsTarget('https://empty.example/x', async () => []),
      'url_dns_failure'
    )
    assert.equal(
      await resolvePinnedInternalTarget('http://empty.internal/v1', async () => []),
      'url_dns_failure'
    )
  })

  test('a record outside the allowed range still poisons the whole name', async ({ assert }) => {
    // The split-horizon defense, now provable on the public path too: one private
    // record among public ones must refuse, and one public record among private
    // ones must refuse the declared origin.
    assert.equal(
      await resolvePinnedHttpsTarget('https://split.example/x', async () => [
        { address: '93.184.216.34', family: 4 },
        { address: '169.254.169.254', family: 4 },
      ]),
      'url_blocks_link_local'
    )
    assert.equal(
      await resolvePinnedInternalTarget('http://split.internal/v1', async () => [
        { address: '10.0.0.5', family: 4 },
        { address: '203.0.113.9', family: 4 },
      ]),
      'url_not_internal'
    )
  })
})
