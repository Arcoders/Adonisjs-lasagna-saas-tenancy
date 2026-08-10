import { test } from '@japa/runner'
import { createServer, type Server } from 'node:http'
import { type AddressInfo } from 'node:net'
import {
  isPinRefusal,
  pinnedLookupAll,
  safeFetch,
  SafeFetchError,
} from '../../../../src/utils/safe_fetch.js'
import { lookup } from 'node:dns/promises'
import {
  allAddressesInternal,
  isInternalAddressLiteral,
  isLoopbackUrl,
  resolvePinnedHttpsTarget,
  resolvePinnedInternalTarget,
} from '../../../../src/utils/url.js'

/**
 * `allowedOrigins`: the operator's declaration that an address is infrastructure
 * they run, and the only thing that makes a self-hosted model server reachable.
 *
 * These run against a real listener on loopback rather than a stubbed transport,
 * because the property under test is precisely that bytes reach a plain-HTTP
 * private address. A double would have proved that the branch was taken and
 * nothing about whether the request completes, and the branch was never the part
 * anybody doubted.
 *
 * The negative half is the more important half. Every one of these origins is
 * refused by the pin today, and must stay refused for any caller that did not
 * name it exactly: a near-miss that got admitted would be the SSRF hole this
 * feature is accused of being.
 */

let server: Server
let origin: string

test.group('safeFetch — operator-declared self-hosted origins', (group) => {
  group.setup(async () => {
    server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end('{"ok":true}')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo
    origin = `http://127.0.0.1:${port}`
  })

  group.teardown(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    )
  })

  test('a declared plain-HTTP loopback origin is reachable', async ({ assert }) => {
    const res = await safeFetch(`${origin}/v1/models`, { allowedOrigins: [origin] })
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { ok: true })
  })

  test('the SAME url without the declaration is still refused by the pin', async ({ assert }) => {
    // The control for the test above: same server, same URL, same process. The
    // only difference is the declaration, so a green pair cannot be explained by
    // anything except the declaration.
    await assert.rejects(() => safeFetch(`${origin}/v1/models`, {}), SafeFetchError)
    try {
      await safeFetch(`${origin}/v1/models`, {})
      assert.fail('expected the pin to refuse an undeclared plain-HTTP loopback url')
    } catch (error) {
      assert.equal((error as SafeFetchError).code, 'url_must_be_https')
    }
  })

  test('an empty list exempts nothing (absent and empty are the same posture)', async ({
    assert,
  }) => {
    try {
      await safeFetch(`${origin}/v1/models`, { allowedOrigins: [] })
      assert.fail('an empty allowedOrigins must not exempt anything')
    } catch (error) {
      assert.equal((error as SafeFetchError).code, 'url_must_be_https')
    }
  })

  test('streaming is honored rather than refused on the declared path', async ({ assert }) => {
    // The pinned path has to be told to hand the body out incrementally, and the
    // trusted-host/loopback hatches reject `streaming` outright. Neither is true
    // here, and a streaming refusal would make the whole feature useless for chat,
    // which passes `streaming: true` on every single call.
    const res = await safeFetch(`${origin}/v1/chat/completions`, {
      method: 'POST',
      allowedOrigins: [origin],
      streaming: true,
    })
    assert.equal(res.status, 200)
    assert.isNotNull(res.body)
  })

  test('a declared origin does not admit a different port on the same host', async ({ assert }) => {
    const { port } = server.address() as AddressInfo
    const neighbour = `http://127.0.0.1:${port + 1}`
    try {
      await safeFetch(`${neighbour}/v1/models`, { allowedOrigins: [origin] })
      assert.fail('a second port on a declared host must not be admitted')
    } catch (error) {
      assert.equal((error as SafeFetchError).code, 'url_must_be_https')
    }
  })

  test('a declared origin does not admit a host that merely extends it', async ({ assert }) => {
    // The suffix trap: a declared `127.0.0.1:<port>` must never admit
    // `127.0.0.1.evil.example:<port>`. Matching is on the parsed origin, so this
    // can only pass by accident if somebody rewrites it as a string prefix test.
    //
    // The extended host is dialled over plain HTTP on purpose. A non-match falls
    // through to the pinned path, which refuses a non-https URL syntactically, so
    // the refusal arrives before any resolution. The earlier version of this test
    // aimed an https URL at a name that does not exist and depended on the machine
    // answering NXDOMAIN promptly; it timed out here on a slow resolver, and would
    // have done the same in CI at some point.
    const { port } = server.address() as AddressInfo
    try {
      await safeFetch(`http://127.0.0.1.evil.example:${port}/v1/models`, {
        allowedOrigins: [origin],
      })
      assert.fail('a host extending a declared one must not be admitted')
    } catch (error) {
      assert.instanceOf(error, SafeFetchError)
      assert.equal(
        (error as SafeFetchError).code,
        'url_must_be_https',
        'the refusal has to come from the pinned path, which is what proves the ' +
          'declaration did not match; any other code means it was admitted and ' +
          'failed later for an unrelated reason'
      )
    }
  })

  test('the declaration is matched as an origin, not as a string', async ({ assert }) => {
    // Same origin written three defensible ways. An operator who writes a trailing
    // slash or capitalises the scheme has not written a different endpoint, and a
    // literal comparison would tell them they had.
    const { port } = server.address() as AddressInfo
    for (const written of [
      `http://127.0.0.1:${port}/`,
      `HTTP://127.0.0.1:${port}`,
      `http://127.0.0.1:${port}`,
    ]) {
      const res = await safeFetch(`${origin}/v1/models`, { allowedOrigins: [written] })
      assert.equal(res.status, 200, `should have matched when written as ${written}`)
    }
  })

  test('two different opaque-scheme urls never match through the "null" origin', async ({
    assert,
  }) => {
    // The inputs matter more than the assertion here, and the first version of
    // this test got them wrong: `not-a-url` and `also-not-a-url` both THROW in the
    // parser, so the match returns false one line earlier and the guard being
    // tested is never reached. Deleting the guard left this green.
    //
    // These two parse. Neither is special-scheme, so `new URL(x).origin` is the
    // literal string "null" for both, and without the guard they compare equal
    // and an unrelated destination is admitted. Asserting the SafeFetchError CODE
    // rather than just the type is what makes it discriminate: admitted, the
    // request escapes to a transport that fails with something else entirely.
    assert.equal(new URL('foo://bar/v1').origin, 'null', 'precondition for this test')
    assert.equal(new URL('baz://qux').origin, 'null', 'precondition for this test')
    try {
      await safeFetch('foo://bar/v1/models', { allowedOrigins: ['baz://qux'] })
      assert.fail('two opaque origins must not compare equal')
    } catch (error) {
      assert.instanceOf(error, SafeFetchError)
      assert.equal((error as SafeFetchError).code, 'url_must_be_https')
    }
  })

  test('an unparseable declaration is inert rather than matching anything', async ({ assert }) => {
    try {
      await safeFetch('not-a-url', { allowedOrigins: ['also-not-a-url'] })
      assert.fail('an unparseable url must not be admitted')
    } catch (error) {
      assert.instanceOf(error, SafeFetchError)
    }
  })

  test('redirects are still never followed on the declared path', async ({ assert }) => {
    const redirector = createServer((_req, res) => {
      res.writeHead(302, { location: 'https://evil.example/' })
      res.end()
    })
    await new Promise<void>((resolve) => redirector.listen(0, '127.0.0.1', resolve))
    const { port } = redirector.address() as AddressInfo
    const redirectOrigin = `http://127.0.0.1:${port}`
    try {
      const res = await safeFetch(`${redirectOrigin}/go`, { allowedOrigins: [redirectOrigin] })
      // `redirect: 'manual'` hands the 3xx back instead of chasing it, so the
      // caller decides. Every caller treats a 3xx as terminal.
      assert.equal(res.status, 302)
    } finally {
      await new Promise<void>((resolve, reject) =>
        redirector.close((err) => (err ? reject(err) : resolve()))
      )
    }
  })

  test('declaring an origin does NOT let a streaming call through the loopback hatch', async ({
    assert,
  }) => {
    // `allowLoopback` is strictly more permissive than a declaration, so passing
    // both used to turn a working streaming call into a hard refusal: the
    // streaming guard fired on the flag before the declared branch was reached.
    // Adding permission must never subtract capability.
    const res = await safeFetch(`${origin}/v1/chat/completions`, {
      method: 'POST',
      allowedOrigins: [origin],
      allowLoopback: true,
      streaming: true,
    })
    assert.equal(res.status, 200)
  })

  test('a declared PUBLIC origin is refused THROUGH safeFetch, not just by the resolver', async ({
    assert,
  }) => {
    // The gate for the whole feature, and it did not exist: reverting
    // declaredOriginFetch to a plain `fetch(url, ...)` left the entire core suite
    // green while restoring the exact defect this design was written to remove.
    // The resolver had tests and the origin matching had tests; the WIRE between
    // them had none, so nothing observed that the declared path consults the
    // internal resolver at all.
    try {
      await safeFetch('http://8.8.8.8/v1/chat/completions', {
        method: 'POST',
        headers: { authorization: 'Bearer sk-canary' },
        allowedOrigins: ['http://8.8.8.8'],
      })
      assert.fail('a declared PUBLIC origin must never be dialed')
    } catch (error) {
      assert.instanceOf(error, SafeFetchError)
      assert.equal((error as SafeFetchError).code, 'url_not_internal')
    }
  })

  test('a declared cloud-metadata origin is refused THROUGH safeFetch', async ({ assert }) => {
    try {
      await safeFetch('http://[fd00:ec2::254]/latest/meta-data/', {
        allowedOrigins: ['http://[fd00:ec2::254]'],
      })
      assert.fail('the AWS IPv6 metadata endpoint must never be dialed')
    } catch (error) {
      assert.equal((error as SafeFetchError).code, 'url_not_internal')
    }
  })

  test('a declared name is reachable even when its first record is not listening', async ({
    assert,
  }) => {
    // `localhost` answers ::1 first on a dual-stack host while Ollama, vLLM and
    // TGI bind 127.0.0.1 only, so pinning one arbitrary record made the flagship
    // documented URL unreachable and reported it to the operator as an SSRF
    // block. The whole validated set is pinned instead. On an IPv4-only machine
    // this passes trivially, which is fine: it is the dual-stack machines it
    // exists for.
    const { port } = server.address() as AddressInfo
    const named = `http://localhost:${port}`
    const res = await safeFetch(`${named}/v1/models`, { allowedOrigins: [named] })
    assert.equal(res.status, 200)
  })

  test('the Host header carries the port, and compression stays off', async ({ assert }) => {
    // Host without the port was correct for as long as this code only dialed 443.
    // A model server on 8000 behind a vhost-routing proxy has nothing to route on.
    let seen: { host?: string | undefined; encoding?: string | undefined } = {}
    const echo = createServer((req, res) => {
      seen = {
        host: req.headers.host,
        encoding: req.headers['accept-encoding'] as string | undefined,
      }
      res.writeHead(200).end('{}')
    })
    await new Promise<void>((resolve) => echo.listen(0, '127.0.0.1', resolve))
    const { port } = echo.address() as AddressInfo
    const echoOrigin = `http://127.0.0.1:${port}`
    try {
      await safeFetch(`${echoOrigin}/v1/models`, { allowedOrigins: [echoOrigin] })
      assert.equal(seen.host, `127.0.0.1:${port}`)
      assert.equal(seen.encoding, 'identity')
    } finally {
      await new Promise<void>((resolve, reject) =>
        echo.close((err) => (err ? reject(err) : resolve()))
      )
    }
  })

  test('allowLoopback with streaming and NO declaration still refuses, as before', async ({
    assert,
  }) => {
    // The control for the test above. The existing rule is untouched for every
    // caller that does not declare an origin.
    try {
      await safeFetch(`${origin}/x`, { allowLoopback: true, streaming: true })
      assert.fail('the streaming/loopback combination must still be refused')
    } catch (error) {
      assert.equal((error as SafeFetchError).code, 'streaming_unsupported_mode')
    }
  })

  /**
   * Refusing to dial and failing to connect arrive as ONE class, and telling them
   * apart is `retryable`'s whole job.
   *
   * Callers reached for `instanceof SafeFetchError` because it reads like the
   * question they are asking, and it is not: it answered "this endpoint is blocked,
   * permanently, fix your config" for a box that was merely switched off. Asserted
   * against a real socket on both sides, because a double that throws whatever the
   * test author imagined is exactly how the wrong model survived four call sites.
   */
  test('a connection the pin allowed and could not complete is NOT a refusal', async ({
    assert,
  }) => {
    // A port the OS just handed out and immediately gave back, so nothing is on it.
    const closed = await new Promise<number>((resolve) => {
      const s = createServer()
      s.listen(0, '127.0.0.1', () => {
        const { port } = s.address() as AddressInfo
        s.close(() => resolve(port))
      })
    })
    const dead = `http://127.0.0.1:${closed}`

    try {
      await safeFetch(`${dead}/x`, { allowedOrigins: [dead] })
      assert.fail('nothing is listening there')
    } catch (error) {
      assert.instanceOf(error, SafeFetchError)
      assert.isTrue((error as SafeFetchError).retryable, 'a refused connection is transient')
      assert.isFalse(
        isPinRefusal(error),
        'the guard dialed this address; it did not refuse it, and a caller must be able to tell'
      )
    }
  })

  test('and an address the pin would never dial IS a refusal', async ({ assert }) => {
    // The other side of the same predicate. Cloud metadata is refused whatever the
    // operator declares, and that refusal will be just as true on the next attempt.
    try {
      await safeFetch('http://169.254.169.254/latest/meta-data/', {
        allowedOrigins: ['http://169.254.169.254'],
      })
      assert.fail('the pin must refuse cloud metadata')
    } catch (error) {
      assert.instanceOf(error, SafeFetchError)
      assert.isFalse((error as SafeFetchError).retryable)
      assert.isTrue(isPinRefusal(error))
    }
  })

  test('and neither a foreign error nor a plain one is ever a refusal', async ({ assert }) => {
    for (const value of [new Error('boom'), 'a string', null, undefined, { code: 'blocked' }]) {
      assert.isFalse(isPinRefusal(value), String(value))
    }
  })
})

/**
 * The requirement that makes the declaration safe rather than a hole: a declared
 * origin has to BE internal.
 *
 * Without it the feature is a general-purpose way around the pin, because nothing
 * stops an operator from declaring a public vendor and shipping the API key over
 * cleartext HTTP across the internet. With it, declaring a public endpoint buys
 * nothing, so there is no reason to do it: HTTPS to a public address already
 * works and never needed declaring.
 *
 * The trap this set exists to nail down: "not public" is NOT the rule. 169.254.169.254
 * is link-local, so "not public" would hand out the cloud metadata endpoint, which
 * is the single address every SSRF exploit is aimed at.
 */
test.group('resolvePinnedInternalTarget — a declared origin must be internal', () => {
  test('loopback and the private ranges are admitted and pinned', async ({ assert }) => {
    for (const url of [
      'http://127.0.0.1:8000/v1',
      'http://10.1.2.3:8000/v1',
      'http://172.16.0.5:8000/v1',
      'http://192.168.1.50:8080/v1',
      'https://10.1.2.3:8443/v1',
      'http://[::1]:8000/v1',
      'http://[fc00::1]:8000/v1',
    ]) {
      const target = await resolvePinnedInternalTarget(url)
      assert.isObject(target, `${url} should be admitted, got ${JSON.stringify(target)}`)
    }
  })

  test('a PUBLIC address is refused even when declared: this is the cleartext defense', async ({
    assert,
  }) => {
    // The exact shape of the finding this rule exists for: declare a public
    // vendor, point baseUrl at it over plain HTTP, and the Authorization header
    // crosses the internet in the clear. Boot cannot see it (the hostname does
    // not resolve until call time), so the transport is where it has to die.
    assert.equal(await resolvePinnedInternalTarget('http://8.8.8.8/v1'), 'url_not_internal')
    assert.equal(await resolvePinnedInternalTarget('https://1.1.1.1/v1'), 'url_not_internal')
  })

  test('cloud metadata is refused by name AND by range, declared or not', async ({ assert }) => {
    // Link-local is not public, so a "must not be public" rule would ADMIT this.
    assert.equal(
      await resolvePinnedInternalTarget('http://169.254.169.254/latest/meta-data/'),
      'url_not_internal'
    )
    assert.equal(
      await resolvePinnedInternalTarget('http://metadata.google.internal/'),
      'url_blocks_metadata'
    )
    assert.equal(await resolvePinnedInternalTarget('http://metadata/'), 'url_blocks_metadata')
    assert.equal(await resolvePinnedInternalTarget('http://[fe80::1]/'), 'url_not_internal')
  })

  test('carrier-grade NAT and the reserved ranges are somebody else network', async ({
    assert,
  }) => {
    assert.equal(await resolvePinnedInternalTarget('http://100.64.0.1:8000/'), 'url_not_internal')
    assert.equal(await resolvePinnedInternalTarget('http://0.0.0.0:8000/'), 'url_not_internal')
    assert.equal(await resolvePinnedInternalTarget('http://224.0.0.1:8000/'), 'url_not_internal')
  })

  test('a numeric-encoded host is judged on what it really is, not how it is spelled', async ({
    assert,
  }) => {
    // Node's URL parser canonicalises every one of these before anything here
    // sees them (verified: 2130706433, 0x7f000001, 0177.0.0.1 and 127.1 all
    // become 127.0.0.1; 0x08080808 becomes 8.8.8.8). So the disguise buys
    // nothing in either direction, which is the property worth pinning: the
    // decimal spelling of a public address is still refused, and the decimal
    // spelling of loopback is admitted because it genuinely IS loopback.
    assert.equal(await resolvePinnedInternalTarget('http://0x08080808:8000/'), 'url_not_internal')
    assert.equal(await resolvePinnedInternalTarget('http://16843009:8000/'), 'url_not_internal')
    assert.isObject(await resolvePinnedInternalTarget('http://2130706433:8000/'))
    assert.isObject(await resolvePinnedInternalTarget('http://3232235777:8000/'))
  })

  test('only http and https, and the pin keeps the ORIGINAL hostname', async ({ assert }) => {
    assert.equal(await resolvePinnedInternalTarget('ftp://10.0.0.1/'), 'url_must_be_http_or_https')
    const target = await resolvePinnedInternalTarget('http://localhost:8000/v1')
    assert.isObject(target, 'localhost resolves internally on every machine that runs this suite')
    if (typeof target === 'string') return
    // The Host header and (over TLS) the SNI stay on the name the operator wrote,
    // while the connection goes to the one validated address. Same discipline as
    // the public pinned path.
    assert.equal(target.hostname, 'localhost')
    assert.isTrue(isInternalAddressLiteral(target.address))
  })

  test('AWS IPv6 instance metadata is refused even though it lives inside ULA', async ({
    assert,
  }) => {
    // fd00:ec2::254 is inside fc00::/7, so a rule phrased as "loopback or private"
    // admits the one address every SSRF exploit is aiming at. The IPv4 endpoint is
    // link-local and excluded by range; this one has to be named. Every spelling,
    // because an operator's DNS could answer with the expanded form.
    for (const written of [
      'http://[fd00:ec2::254]/latest/meta-data/',
      'http://[fd00:ec2:0:0:0:0:0:254]/',
      'http://[FD00:EC2::254]:80/',
      'https://[fd00:ec2::254]/',
    ]) {
      assert.equal(
        await resolvePinnedInternalTarget(written),
        'url_not_internal',
        `${written} must not be dialable`
      )
    }
    assert.isFalse(isInternalAddressLiteral('fd00:ec2::254'))
    assert.isFalse(isInternalAddressLiteral('[fd00:ec2:0:0:0:0:0:254]'))
    // A neighbouring ULA is somebody's legitimate network and stays reachable, so
    // this is a named address rather than a confiscated prefix.
    assert.isTrue(isInternalAddressLiteral('fd00:ec2::255'))
    assert.isTrue(isInternalAddressLiteral('fd00:ec3::254'))
  })

  test('the pin carries the WHOLE validated set through to the connection', ({ assert }) => {
    // Deterministic on purpose, and it replaces a test that only looked like it.
    // The earlier version compared `resolvePinnedInternalTarget('http://localhost')`
    // against `lookup('localhost', { all: true })` and called itself resolver-
    // independent; it is not. On a one-record resolver — an IPv4-only CI container,
    // which is what actually runs this suite — `lengthOf(1, 1)` and the sorted
    // deepEqual both pass with the regression (`addresses: [records[0]]`) in place.
    // It discriminated only on a dual-stack developer machine, i.e. exactly not
    // where it was claimed to.
    //
    // `pinnedLookupAll` is the mechanism the set exists to feed, so drive it with a
    // set this test owns and nothing has to be true about the host.
    const pinned = [
      { address: '127.0.0.1', family: 4 },
      { address: '10.0.0.5', family: 4 },
      { address: '::1', family: 6 },
    ]
    const lookupFn = pinnedLookupAll(pinned)

    let all: Array<{ address: string; family: number }> | undefined
      // Node >= 20 calls a custom lookup with `{ all: true }` and requires the array.
    ;(lookupFn as unknown as Function)(
      'ignored.example',
      { all: true },
      (_e: unknown, r: never) => {
        all = r as unknown as Array<{ address: string; family: number }>
      }
    )
    assert.deepEqual(
      all,
      pinned,
      'every validated record has to reach the connection, or a name whose first ' +
        'record is not listening reads to the operator as an SSRF block'
    )

    // And the legacy single-address shape still answers with the first record, so
    // the Happy-Eyeballs contract is honoured in both directions.
    let single: string | undefined
    ;(lookupFn as unknown as Function)(
      'ignored.example',
      {},
      (_e: unknown, address: string) => void (single = address)
    )
    assert.equal(single, '127.0.0.1')
  })

  test('and both resolvers hand back that set, not one member of it', async ({ assert }) => {
    // The resolving half, which can only be observed against whatever the machine's
    // resolver says. Kept because it is the only end-to-end proof, and honest about
    // being decisive only when `localhost` answers on more than one record; the
    // test above is the part that holds on every machine.
    const records = await lookup('localhost', { all: true })
    const target = await resolvePinnedInternalTarget('http://localhost:1/')
    assert.isObject(target, 'localhost must resolve on any machine running this suite')
    if (typeof target === 'string') return
    assert.isArray(target.addresses)
    assert.deepEqual(
      [...target.addresses!].map((a) => a.address).sort(),
      records.map((r) => r.address).sort(),
      'the internal resolver must return every record it validated'
    )
    // `addresses` is absent by construction for a literal, which is the branch the
    // machine's own resolver can prove. The public path's RESOLVING branch is
    // covered offline in security_pinned_resolver_asks_absolute_name.spec.ts,
    // which injects the resolver instead of asking the machine.
    const literal = await resolvePinnedHttpsTarget('https://1.1.1.1/')
    assert.isObject(literal, 'a public IP literal is a valid pinned target')
    if (typeof literal === 'string') return
    assert.equal(literal.address, '1.1.1.1')
    assert.isUndefined(
      literal.addresses,
      'a literal IS the set, so there is nothing to carry alongside it'
    )
    const loopback = await resolvePinnedHttpsTarget('https://localhost/')
    assert.isString(loopback, 'localhost is not a public target; this is the control')
  })

  test('every resolved record has to be internal, not just the first', async ({ assert }) => {
    // The split-horizon defense, tested on the helper because stubbing DNS would
    // be testing the stub. Narrowing this to addresses[0] passed the entire core
    // suite before this existed.
    assert.isTrue(allAddressesInternal([{ address: '127.0.0.1' }, { address: '10.0.0.5' }]))
    assert.isFalse(
      allAddressesInternal([{ address: '10.0.0.5' }, { address: '203.0.113.9' }]),
      'one public record poisons the whole name'
    )
    assert.isFalse(
      allAddressesInternal([{ address: '203.0.113.9' }, { address: '10.0.0.5' }]),
      'and the order must not matter'
    )
    assert.isFalse(allAddressesInternal([]), 'an empty answer fails closed, not vacuously true')
    assert.isFalse(allAddressesInternal([{ address: '10.0.0.5' }, { address: 'fd00:ec2::254' }]))
  })

  test('isInternalAddressLiteral answers false for a hostname, not true', async ({ assert }) => {
    // Fail-closed: a name is a DNS question, and a helper that guessed would let
    // the boot-time check disagree with the transport.
    assert.isFalse(isInternalAddressLiteral('vllm.internal'))
    assert.isFalse(isInternalAddressLiteral('localhost'))
    assert.isTrue(isInternalAddressLiteral('127.0.0.1'))
    assert.isTrue(isInternalAddressLiteral('::1'))
    assert.isTrue(isInternalAddressLiteral('[fc00::1]'))
    assert.isFalse(isInternalAddressLiteral('169.254.169.254'))
    assert.isFalse(isInternalAddressLiteral('8.8.8.8'))
  })

  test('a trailing root-label dot does not walk past a by-name check', async ({ assert }) => {
    // The URL parser keeps the root label on a NAME, so every literal comparison
    // against 'localhost' and the two metadata hosts was one character from being
    // bypassed. Normalised once in the shared host helper rather than at each of
    // the comparisons.
    assert.equal(
      await resolvePinnedInternalTarget('http://metadata.google.internal./'),
      'url_blocks_metadata'
    )
    assert.equal(await resolvePinnedInternalTarget('http://metadata./'), 'url_blocks_metadata')
    // `0.0.0.0.` is here for completeness rather than as a dot case: the parser
    // canonicalises a NUMERIC host and folds the dot itself, so no trailing dot
    // ever reaches this comparison. The load-bearing cases are the names.
    assert.equal(await resolvePinnedInternalTarget('http://0.0.0.0./'), 'url_not_internal')
    // And the public classifier, which is what the AI boot check delegates to.
    assert.equal(await resolvePinnedHttpsTarget('https://localhost./'), 'url_blocks_loopback')
    assert.equal(
      await resolvePinnedHttpsTarget('https://metadata.google.internal./'),
      'url_blocks_metadata'
    )
    // The loopback escape hatch judges by name too, and it decides whether a
    // request gives up the pin entirely. `localhost.` is loopback, so matching it
    // is the answer that agrees with the hatch's documented scope; before the
    // normalisation it fell through and was refused as non-https instead. Pinned
    // here because it is the one by-name comparison a mutation could revert with
    // every other assertion in this file still green.
    assert.isTrue(isLoopbackUrl('http://localhost./'))
    assert.isTrue(isLoopbackUrl('http://localhost/'))
    assert.isFalse(isLoopbackUrl('http://localhost.evil.example./'))
    // A declared loopback name still works with or without the dot. Driven through
    // a resolver this test owns: `localhost.` is NOT resolvable everywhere (glibc
    // answers ENOTFOUND for the absolute form while Windows resolves it), and
    // asserting against the machine's resolver made this green here and red on the
    // Linux runner CI actually uses.
    const loopbackRecords = [{ address: '127.0.0.1', family: 4 }]
    assert.isObject(
      await resolvePinnedInternalTarget('http://localhost.:1/', async () => loopbackRecords)
    )
  })
})
