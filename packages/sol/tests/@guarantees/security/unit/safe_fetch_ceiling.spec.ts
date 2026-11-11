import { test } from '@japa/runner'
import { createServer, type Server } from 'node:http'
import { type AddressInfo } from 'node:net'
import {
  boundedBody,
  readBounded,
  safeFetch,
  SafeFetchError,
  SAFE_FETCH_FAILURE_KINDS,
} from '../../../../src/egress/safe_fetch.js'

/**
 * EGR-01: the byte ceiling, driven against a real socket because nothing else can tell the two
 * layers apart.
 *
 * ## WHY A LISTENER AND NOT A DOUBLE, which is the whole design of this file
 *
 * The audit of 2026-09-14's finding 27 corrected EGR-01 in one place and it is the place that
 * decides how it has to be tested. An earlier reading put the ceiling in a caller-side helper, and
 * the correction is that the pinned transport BUFFERS before it constructs the `Response`: it
 * pushed every chunk into an array and concatenated them, so a ceiling applied by whoever read the
 * body counted bytes the heap was already holding. The invariant's third mutant is explicit that
 * the obvious spec cannot see the difference: "remove the counter from the transport's data loop
 * and keep `readBounded` intact. The two existing mutants stay green, because the helper still
 * refuses, and only the byte-count spec goes red".
 *
 * So the subject is HOW MANY BYTES THE SERVER MANAGED TO WRITE before its socket went, which a
 * double cannot answer and a real listener can. The AI satellite's
 * `security_self_hosted_origins_reach_the_transport.spec.ts` made the same argument first, in its
 * own words: a double proves the argument was passed, and only a socket proves what reached it.
 *
 * ## It is the PINNED path, over http, and that is not a hole in the test
 *
 * A declared origin on `127.0.0.1` goes through `declaredOriginFetch`, which pins exactly like the
 * public path and then drives `node:http`. That is the same `pinnedRequest` the public HTTPS path
 * drives, with one argument different, so the data loop under test here is the data loop in
 * production. What the declaration changes is which addresses are acceptable, never whether the
 * address is pinned.
 *
 * ## What is still owed, and it is a tier rather than a case
 *
 * EGR-01's anchors name `tests/@integration/fault_injection/safe_fetch_ceiling.spec.ts`, and sol's
 * `tests/` holds `@architecture` and `@guarantees` and no `@integration`. What that tier would add
 * is the trusted-host route, which needs a listener with a certificate on an allowlisted hostname.
 * The loopback hatch below covers the other half of the non-pinned machinery, so what is missing is
 * the TLS wiring and not the ceiling's logic.
 */

const CHUNK = 64 * 1024

/**
 * Wait until the server has stopped writing, or until a deadline, and answer either way.
 *
 * A destroyed socket makes the handler give up within a turn or two of the loop, so this settles
 * in about 200ms on a ceiling that works. A socket left alive keeps the handler writing for
 * seconds, so this runs to its cap and the caller asserts on a number far above the threshold,
 * which is the outcome that matters: it never reports a number that is still growing.
 */
async function settled(): Promise<void> {
  let previous = -1
  for (let i = 0; i < 40 && previous !== written; i += 1) {
    previous = written
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

let server: Server
let origin: string
/** Bytes the server managed to write before the socket went. The subject of the first group. */
let written = 0
/** How many bytes the next request's handler should try to write. */
let toWrite = 0

test.group('security: the byte ceiling is counted in the transport', (group) => {
  group.setup(async () => {
    server = createServer((_req, res) => {
      written = 0
      res.writeHead(200, { 'content-type': 'application/octet-stream' })
      const block = Buffer.alloc(CHUNK, 0x61)
      let remaining = toWrite
      const pump = (): void => {
        while (remaining > 0) {
          const size = Math.min(CHUNK, remaining)
          const ok = res.write(block.subarray(0, size))
          // The write is counted whether or not it was flushed, which is the honest side to err
          // on: the assertion below is an UPPER bound on what reached the socket, so counting an
          // optimistic write can only make the test stricter.
          written += size
          remaining -= size
          if (!ok) {
            res.once('drain', pump)
            return
          }
        }
        res.end()
      }
      // A destroyed socket ends the pump; without this the handler keeps writing into a dead
      // connection and the count stops meaning anything.
      res.on('error', () => {
        remaining = 0
      })
      pump()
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

  test('a body past the ceiling is refused with kind too-large', async ({ assert }) => {
    toWrite = CHUNK * 8
    let caught: unknown
    try {
      await safeFetch(origin, { maxBytes: CHUNK, allowedOrigins: [origin] })
    } catch (error) {
      caught = error
    }
    assert.instanceOf(caught, SafeFetchError)
    assert.equal((caught as SafeFetchError).kind, 'too-large')
    assert.isFalse((caught as SafeFetchError).retryable, 'a body does not shrink on a retry')
  })

  test('THE BYTE COUNT: the server does not get to write much past the ceiling', async ({
    assert,
  }) => {
    // THE MUTANT THIS CASE EXISTS FOR, in EGR-01's words: remove the counter from the data loop
    // and keep the helper, and every other case here stays green while this one goes red. What it
    // measures is memory rather than refusal: a ceiling that buffers first and refuses second
    // passes a refusal test and fails this one.
    //
    // THE THRESHOLD IS MEASURED AND NOT CHOSEN, and the residual is not client memory. Run on
    // 2026-11-11 against a 256 MiB body: with the counter the server managed 2_883_584 bytes and
    // the call refused; with the counter removed it wrote all 268_435_456 and the call RETURNED,
    // because the client had buffered a quarter of a gigabyte. That is the ledger's F7 reproduced.
    // The 2.75 MiB that remain are the kernel send buffer plus Node's own high-water mark, they do
    // NOT grow with the body, and they were never in the client's heap: the client read one chunk
    // past the ceiling and destroyed the socket. So the figure below sits an order of magnitude
    // above the real residual and two below the mutant's, which is what makes it a threshold
    // rather than a guess.
    toWrite = CHUNK * 4096
    await assert.rejects(() => safeFetch(origin, { maxBytes: CHUNK, allowedOrigins: [origin] }))

    // WAIT ON THE CONDITION AND NOT ON A CLOCK, which is a correction a mutant paid for. The first
    // version slept 150ms and then asserted, and M2 of the egress campaign survived because of it:
    // with `res.destroy()` removed the server goes on writing for seconds, so a short sleep sampled
    // a number that had not finished growing and read it as a ceiling holding. Settling instead
    // takes about 200ms when the socket really died and runs to the cap when it did not, and either
    // way the figure asserted on is one that stopped moving.
    await settled()
    assert.isBelow(
      written,
      32 * 1024 * 1024,
      `the server wrote ${written} bytes against a ceiling of ${CHUNK}, so the socket was not destroyed in the data loop`
    )
  })

  test('NULL ARM: a body under the ceiling comes through whole', async ({ assert }) => {
    // It has to stay green, and it is what stops the ceiling being a refusal of everything. A
    // campaign over a transport that refused every body would read exactly like a working one.
    toWrite = CHUNK
    const response = await safeFetch(origin, {
      maxBytes: CHUNK * 4,
      allowedOrigins: [origin],
    })
    const body = await readBounded(response, CHUNK * 4)
    assert.lengthOf(body, CHUNK)
  })

  test('a body exactly AT the ceiling is admitted, because the refusal is on the byte past it', async ({
    assert,
  }) => {
    toWrite = CHUNK
    const response = await safeFetch(origin, { maxBytes: CHUNK, allowedOrigins: [origin] })
    assert.lengthOf(await readBounded(response, CHUNK), CHUNK)
  })

  test('the streamed route refuses too, so the option is not read on one mode and ignored on another', async ({
    assert,
  }) => {
    // F38's shape on this very seam is a required option honoured by half the modes. The pinned
    // path streams on request, and the ceiling rides on the web stream there rather than in a data
    // loop, so this is a different mechanism reaching the same refusal.
    toWrite = CHUNK * 8
    const response = await safeFetch(origin, {
      maxBytes: CHUNK,
      streaming: true,
      allowedOrigins: [origin],
    })
    let caught: unknown
    try {
      await readBounded(response, CHUNK * 64)
    } catch (error) {
      caught = error
    }
    assert.instanceOf(caught, SafeFetchError)
    assert.equal((caught as SafeFetchError).kind, 'too-large')
  })

  test('the loopback hatch refuses too, and it goes through the global fetch', async ({
    assert,
  }) => {
    // The third machinery: no data loop and no pin, so the ceiling wraps the body returned by the
    // global `fetch`. Three routes, three mechanisms, one refusal.
    toWrite = CHUNK * 8
    const response = await safeFetch(origin, { maxBytes: CHUNK, allowLoopback: true })
    await assert.rejects(() => readBounded(response, CHUNK * 64))
  })
})

test.group('security: readBounded refuses rather than truncating', () => {
  const bodyOf = (bytes: number) => new Response(new Uint8Array(bytes).fill(0x61), { status: 200 })

  test('a body under the ceiling comes back whole', async ({ assert }) => {
    assert.lengthOf(await readBounded(bodyOf(10), 10), 10)
  })

  test('a body past the ceiling throws and returns NOTHING', async ({ assert }) => {
    // Not a short string. A truncated JSON document that happens to parse is worse than an error,
    // and a silently truncated embeddings response is a silently wrong vector, which is EGR-01's
    // fail posture in its own words.
    let caught: unknown
    try {
      await readBounded(bodyOf(11), 10)
    } catch (error) {
      caught = error
    }
    assert.instanceOf(caught, SafeFetchError)
    assert.equal((caught as SafeFetchError).kind, 'too-large')
  })

  test('a null body reads as the empty string and does not throw', async ({ assert }) => {
    assert.equal(await readBounded(new Response(null, { status: 204 }), 10), '')
  })

  test('boundedBody passes a null body through untouched', ({ assert }) => {
    // Wrapping `null` would turn a legal 204 into a stream that errors on first pull, and a 304
    // the same way.
    const empty = new Response(null, { status: 204 })
    assert.strictEqual(boundedBody(empty, 10), empty)
  })

  test('boundedBody keeps the status and the headers of the response that arrived', async ({
    assert,
  }) => {
    const original = new Response(new Uint8Array(4), {
      status: 418,
      headers: { 'x-thing': 'kept' },
    })
    const wrapped = boundedBody(original, 10)
    assert.equal(wrapped.status, 418)
    assert.equal(wrapped.headers.get('x-thing'), 'kept')
  })
})

test.group('security: the failure taxonomy is an array with the fifth member on it', () => {
  test('too-large is a member, which is EGR-02 and the ordering it argues for', ({ assert }) => {
    // EGR-02 is not a fix, it is an ordering constraint: the union is published and rails are
    // being written against it, so a member added after they ship turns exhaustive maps red in
    // packages that were correct when written.
    assert.include([...SAFE_FETCH_FAILURE_KINDS], 'too-large')
    assert.lengthOf(SAFE_FETCH_FAILURE_KINDS, 5)
  })

  test('a handler keyed on the array is total over the union', ({ assert }) => {
    // The array buys a set a validator can derive and one place to add a sixth member. It is NOT
    // what keeps this map total, which the compiler does over the closed union, and CTR-08 is
    // explicit that overstating that is the easy mistake.
    const remedy: Record<(typeof SAFE_FETCH_FAILURE_KINDS)[number], string> = {
      'refused': 'fix the allowlist',
      'transient': 'try again',
      'tls': 'fix the trust store',
      'aborted': 'nobody failed',
      'too-large': 'raise the ceiling or ask for less',
    }
    assert.deepEqual(Object.keys(remedy).sort(), [...SAFE_FETCH_FAILURE_KINDS].sort())
  })
})
