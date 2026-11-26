import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'

type Listener = (...args: unknown[]) => void

/**
 * A fake raw `IncomingMessage`: just enough of the listener API for the core
 * `onRequestDisconnect` seam (`on('close')` + `removeListener`), plus an
 * `emitClose()` lever so specs can simulate a client hangup mid-stream.
 */
export class FakeIncomingMessage {
  readonly #listeners = new Map<string, Set<Listener>>()

  on(event: string, listener: Listener): this {
    let set = this.#listeners.get(event)
    if (!set) {
      set = new Set()
      this.#listeners.set(event, set)
    }
    set.add(listener)
    return this
  }

  once(event: string, listener: Listener): this {
    const wrapper: Listener = (...args) => {
      this.removeListener(event, wrapper)
      listener(...args)
    }
    return this.on(event, wrapper)
  }

  off(event: string, listener: Listener): this {
    return this.removeListener(event, listener)
  }

  removeListener(event: string, listener: Listener): this {
    this.#listeners.get(event)?.delete(listener)
    return this
  }

  listenerCount(event: string): number {
    return this.#listeners.get(event)?.size ?? 0
  }

  emitClose(): void {
    for (const listener of [...(this.#listeners.get('close') ?? [])]) {
      listener()
    }
  }
}

/**
 * A fake raw `ServerResponse`: records headers and written chunks, satisfies
 * the SseSink listener surface, and tracks `writableEnded` the way the
 * disconnect latch expects.
 */
export class FakeServerResponse {
  readonly headers: Record<string, string> = {}
  readonly chunks: string[] = []
  flushed = false
  ended = false
  writableEnded = false
  /**
   * The COMMIT POINT, which this fake could not express until R6 (D13-I6) needed it.
   *
   * The real `ServerResponse` sets `headersSent` the moment headers go out, and
   * `renderAiRefusal` reads it to decide whether a refusal can still be rendered as a JSON body
   * or whether the stream already owns the wire. A fake that cannot say so is a fake no witness
   * for that branch can be written against: the first version of R6's commit-point case passed a
   * flushed response to the terminus and watched it render a 503 on top of a streamed frame,
   * which is the exact failure the branch exists to refuse.
   *
   * Both doors set it, the same two the real one has: flushing the headers and writing a body.
   */
  headersSent = false
  writeError: Error | undefined
  /**
   * How many writes succeed before `writeError` starts throwing, for D2-I3(c2).
   *
   * `writeError` alone kills the FIRST write, and a companion stream's first write is
   * its ready frame, so a spec about "a resume FLUSH whose sink rejects" could only be
   * written about the frame before the one it meant. The two are different paths: one
   * throws before the subscribe and one after, and the widened audit arm has to cover
   * both. Added for the same reason `headersSent` was: a fake that cannot express the
   * state is a fake no witness for it can be written against.
   */
  writeFailsAfter = 0

  setHeader(name: string, value: string): void {
    this.headers[name.toLowerCase()] = String(value)
  }

  flushHeaders(): void {
    this.flushed = true
    this.headersSent = true
  }

  write(chunk: string): boolean {
    if (this.writeError && this.chunks.length >= this.writeFailsAfter) throw this.writeError
    this.headersSent = true
    this.chunks.push(chunk)
    return true
  }

  end(): void {
    this.ended = true
    this.writableEnded = true
  }

  on(): this {
    return this
  }

  off(): this {
    return this
  }

  once(): this {
    return this
  }

  get output(): string {
    return this.chunks.join('')
  }
}

export interface FakeHttpContextOptions {
  tenant?: TenantModelContract | null
  body?: unknown
  /** Header map, lower-cased names. */
  headers?: Record<string, string>
  /** A fake @adonisjs/auth principal, read by the default resolvePrincipal. */
  auth?: { user?: { id?: unknown } }
  /** Route params, for the handlers that read one (the ingestion job status route). */
  params?: Record<string, unknown>
}

/**
 * The response facade double: `status(...).send(...)` records what a
 * pre-flight failure answered with, and `response` is the raw fake.
 */
export interface FakeResponseFacade {
  response: FakeServerResponse
  sentStatus: number | undefined
  sentBody: unknown
  /**
   * How many times a body was sent. `sentBody` keeps only the last one, which is
   * enough to say WHAT a request answered and blind to a request answering TWICE.
   * That blindness hid a real defect: a release that sent the answer and only then
   * settled the ledger wrote a second response over the first when the settle threw,
   * and a spec reading the final state saw the second and called it correct. Anything
   * asserting a refusal happened INSTEAD of a delivery must assert this too.
   */
  sends: number
  /** Headers set through the facade (`Retry-After` and friends), lower-cased. */
  sentHeaders: Record<string, string>
  status(code: number): FakeResponseFacade
  send(body: unknown): FakeResponseFacade
  header(name: string, value: string): FakeResponseFacade
}

/** Build a fake HttpContext for controller unit specs. */
export function fakeHttpContext(options: FakeHttpContextOptions = {}) {
  const res = new FakeServerResponse()
  const rawRequest = new FakeIncomingMessage()

  const responseFacade: FakeResponseFacade = {
    response: res,
    sentStatus: undefined,
    sentBody: undefined,
    sends: 0,
    sentHeaders: {},
    status(code: number) {
      this.sentStatus = code
      return this
    },
    send(body: unknown) {
      this.sentBody = body
      this.sends += 1
      return this
    },
    header(name: string, value: string) {
      this.sentHeaders[name.toLowerCase()] = value
      return this
    },
  }

  const ctx = {
    request: {
      tenant: async () => options.tenant ?? null,
      header: (name: string) => options.headers?.[name.toLowerCase()],
      body: () => options.body,
      param: (name: string) => options.params?.[name],
      request: rawRequest,
    },
    response: responseFacade,
    auth: options.auth,
  } as unknown as HttpContext

  return { ctx, res, rawRequest, responseFacade }
}
