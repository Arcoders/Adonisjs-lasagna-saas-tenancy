import { AI_WIRE_FRAME_MAX_CHARS } from '../../config/constants.js'
import { budgetOf, type BudgetedByteSource } from './wire_budget.js'

/** One parsed SSE frame: its event name (default `message`) and joined data. */
export interface SseFrame {
  readonly event: string
  readonly data: string
}

/**
 * Split a byte stream into SSE frames, correctly reassembling a frame that is
 * split across chunk boundaries (the load-bearing property of a streaming
 * parser). Comment lines (`:` heartbeats) are dropped; a frame with no `data:`
 * line is skipped. CRLF and LF line endings are both handled. This is the only
 * place SSE framing lives; each vendor dialect interprets the frames.
 *
 * The parameter is a {@link BudgetedByteSource} and not an
 * `AsyncIterable<Uint8Array>`, which is W1's compile-time half: a plain generator
 * is no longer assignable, so a dialect parser cannot be handed a stream whose
 * reader nobody owns. The pending tail is an `SseFrameBuffer` minted from
 * the source's own budget rather than a local `let buffer = ''`, which is the
 * defect this replaces: the old loop only ever shrank that string when a `\n\n`
 * arrived, so a response carrying no blank line at all grew it to the size of the
 * whole body with every per-frame bound reading green.
 */
export async function* parseSseFrames(source: BudgetedByteSource): AsyncIterable<SseFrame> {
  const decoder = new TextDecoder()
  const pending = budgetOf(source).frameBuffer(AI_WIRE_FRAME_MAX_CHARS)
  // A lone trailing `\r` is held back rather than appended, so a CRLF split across
  // two chunks still normalises. The old loop got this for free by re-running the
  // replace over the WHOLE buffer on every chunk, which is also why the buffer could
  // not be owned by anything; normalising per chunk without this carry would have
  // left `...\r` + `\n...` as a literal CR inside a frame.
  let carry = ''

  for await (const chunk of source) {
    const text = carry + decoder.decode(chunk, { stream: true })
    carry = text.endsWith('\r') ? '\r' : ''
    const ready = carry === '' ? text : text.slice(0, -1)
    pending.append(ready.replace(/\r\n/g, '\n'))
    for (;;) {
      const raw = pending.takeFrame()
      if (raw === undefined) break
      const frame = parseFrame(raw)
      if (frame) yield frame
    }
  }

  // Flush a trailing frame that arrived without its terminating blank line.
  const last = carry + decoder.decode()
  if (last !== '') pending.append(last.replace(/\r\n/g, '\n'))
  const tail = pending.flush().trim()
  if (tail) {
    const frame = parseFrame(tail)
    if (frame) yield frame
  }
}

function parseFrame(raw: string): SseFrame | null {
  let event = 'message'
  const dataLines: string[] = []
  for (const line of raw.split('\n')) {
    if (line.length === 0 || line.startsWith(':')) continue // blank or comment/heartbeat
    if (line.startsWith('event:')) {
      event = line.slice('event:'.length).trim()
    } else if (line.startsWith('data:')) {
      // A single leading space after the colon is stripped, per the SSE spec.
      dataLines.push(line.slice('data:'.length).replace(/^ /, ''))
    }
  }
  if (dataLines.length === 0) return null
  return { event, data: dataLines.join('\n') }
}
