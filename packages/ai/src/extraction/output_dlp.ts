import {
  AI_DLP_MASK,
  AI_DLP_DETECTORS,
  DEFAULT_AI_DLP_ACTION,
  type AiDlpAction,
  type AiDlpDetector,
} from '../config/constants.js'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import type { OutputInspector } from '../stream/output_window.js'

/**
 * The built-in output detectors.
 *
 * Wave 3 decided against shipping a semantic prompt-injection ruleset, on the
 * grounds that a regex claiming to decide "is this an injection" lies about what
 * it can know. That reasoning does not transfer here, and the difference is the
 * whole justification for this module: these five patterns are decidable. A Luhn
 * checksum either passes or it does not; an IBAN's mod-97 either lands on 1 or it
 * does not; three base64url segments either decode to JSON objects or they do
 * not. The false-positive rate is a property of the pattern rather than of the
 * corpus it runs over, which is exactly what a semantic detector cannot say.
 *
 * The counter-example worth keeping in view is a detector set that fails the
 * rule: a `phone` pattern matching any ten digits, a `passport` pattern matching
 * most order numbers, a `dob` pattern matching any date. Run those over a corpus
 * of invoices and they block most responses, which is how a control ends up
 * turned off.
 *
 * Each detector is a pure, total function from a string to the spans it matched.
 * They cannot fail and they cannot be configured, which is precisely why they
 * are built in rather than behind a seam: there is nothing here for a host to
 * own. Anything needing a dictionary, a locale or a model stays the host's
 * through `config.ai.redactOutput`.
 */

/** A half-open `[start, end)` match on the inspected window. */
interface Span {
  readonly start: number
  readonly end: number
}

/** A match with the detector that claimed it, so the counters can be per-detector. */
interface DetectorSpan extends Span {
  readonly detector: AiDlpDetector
}

/** Per-stream detector bookkeeping, read once after the stream to emit telemetry. */
export interface DlpStats {
  /** Spans matched, per detector. Only detectors that fired appear. */
  readonly matches: Map<AiDlpDetector, number>
  /** Set when a match aborted the stream (`onMatch: 'block'`). */
  blocked: boolean
}

/** A fresh, empty stats bag. One per stream. */
export function createDlpStats(): DlpStats {
  return { matches: new Map(), blocked: false }
}

/** The resolved detector policy for one stream. */
export interface DlpPolicy {
  readonly detectors: readonly AiDlpDetector[]
  readonly onMatch: AiDlpAction
}

/**
 * Build the detector stage of the output gate.
 *
 * The novelty rule is the subtle part. A window is `overlap + fragment`, and the
 * overlap was already inspected on the previous pass, so a match lying wholly
 * inside it has already been acted on: under `'block'` the stream would have
 * ended, under `'mask'` the overlap now holds the mask token, and under
 * `'observe'` counting it again would inflate the rate an operator is tuning
 * against. Only a match reaching at least one newly arrived character is a new
 * match.
 */
export function createDlpInspector(
  policy: DlpPolicy,
  tenantId: string,
  stats: DlpStats
): OutputInspector {
  const detectors = policy.detectors
  const action = policy.onMatch

  return ({ overlap, fragment }) => {
    const text = overlap + fragment
    const found: DetectorSpan[] = []
    for (const detector of detectors) {
      for (const span of DETECTORS[detector](text)) {
        if (span.end <= overlap.length) continue
        found.push({ ...span, detector })
      }
    }
    if (found.length === 0) return text

    for (const span of found) {
      stats.matches.set(span.detector, (stats.matches.get(span.detector) ?? 0) + 1)
    }

    if (action === 'observe') return text
    if (action === 'block') {
      stats.blocked = true
      // On the line before the refusal, as the registry discipline requires. The
      // metadata names the detector of the EARLIEST span rather than of whichever
      // detector happens to be first in the config, so two operators with the same
      // corpus and different config orders read the same cause. It is a closed
      // vocabulary of five; the matched text is never anywhere near this call.
      const earliest = found.reduce((a, b) => (b.start < a.start ? b : a))
      emitAiGuardEvent('guard.ai_output_dlp_blocked', {
        tenantId,
        metadata: { detector: earliest.detector },
      })
      return null
    }
    return maskSpans(text, found)
  }
}

/**
 * Replace every matched span with {@link AI_DLP_MASK}. Spans are merged first,
 * because two detectors can claim overlapping ranges (a PAN inside a JWT payload
 * is not a contrived case) and splicing them independently would corrupt the
 * offsets of everything after the first.
 */
function maskSpans(text: string, spans: readonly Span[]): string {
  const sorted = [...spans].sort((a, b) => a.start - b.start || a.end - b.end)
  let out = ''
  let cursor = 0
  for (const span of sorted) {
    if (span.end <= cursor) continue
    const start = Math.max(span.start, cursor)
    if (start > cursor) out += text.slice(cursor, start)
    out += AI_DLP_MASK
    cursor = span.end
  }
  return out + text.slice(cursor)
}

/** Detector implementations, keyed by the closed vocabulary they are declared under. */
const DETECTORS: Record<AiDlpDetector, (text: string) => Span[]> = {
  'pan-luhn': detectPan,
  'iban-mod97': detectIban,
  'private-key-block': detectPrivateKeyBlock,
  'jwt': detectJwt,
  'aws-access-key-id': detectAwsAccessKeyId,
}

/** Every detector name, for the config validator and the specs. */
export const DLP_DETECTOR_NAMES: readonly AiDlpDetector[] = AI_DLP_DETECTORS

/**
 * The action to take, resolved once so the inspector never reads config.
 * `undefined` in, the pinned default out.
 */
export function resolveDlpAction(onMatch: AiDlpAction | undefined): AiDlpAction {
  return onMatch ?? DEFAULT_AI_DLP_ACTION
}

// --- pan-luhn ---

/** Luhn's doubled-digit table, so the hot loop is a lookup rather than a branch. */
const LUHN_DOUBLED = [0, 2, 4, 6, 8, 1, 3, 5, 7, 9] as const
const PAN_MIN_DIGITS = 13
const PAN_MAX_DIGITS = 19

function isDigit(ch: string | undefined): boolean {
  return ch !== undefined && ch >= '0' && ch <= '9'
}

function isAlnum(ch: string | undefined): boolean {
  if (ch === undefined) return false
  return (ch >= '0' && ch <= '9') || (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z')
}

/**
 * Card numbers, by checksum rather than by shape. 13 to 19 digits, optionally
 * written in groups separated by a single space or hyphen, whose Luhn checksum
 * passes and which is not embedded in a longer run of digits.
 *
 * The scan runs from the RIGHT of each digit run, which is what keeps it linear.
 * Luhn doubles alternate digits counted from the last one, so walking leftward
 * from a fixed end lets one running sum answer every candidate length at once;
 * anchoring on the left instead would mean recomputing the whole checksum for
 * each of the seven admissible lengths. The digit-boundary test on both ends is
 * what stops a valid 16-digit subsequence of a 25-digit identifier from reading
 * as a card.
 */
function detectPan(text: string): Span[] {
  const spans: Span[] = []
  for (let end = 0; end < text.length; end += 1) {
    if (!isDigit(text[end]) || isDigit(text[end + 1])) continue
    let sum = 0
    let digits = 0
    let start = -1
    let i = end
    while (i >= 0 && digits < PAN_MAX_DIGITS) {
      const ch = text[i]!
      if (isDigit(ch)) {
        const value = ch.charCodeAt(0) - 48
        sum += digits % 2 === 1 ? LUHN_DOUBLED[value]! : value
        digits += 1
        if (digits >= PAN_MIN_DIGITS && sum % 10 === 0 && !isDigit(text[i - 1])) start = i
        i -= 1
        continue
      }
      // A single separator is allowed only between two digits, so "4111- -1111"
      // and a trailing dash are both ends of the run rather than part of it.
      if ((ch === ' ' || ch === '-') && isDigit(text[i - 1])) {
        i -= 1
        continue
      }
      break
    }
    if (start >= 0) spans.push({ start, end: end + 1 })
  }
  return spans
}

// --- iban-mod97 ---

const IBAN_MIN_CHARS = 15
const IBAN_MAX_CHARS = 34
/** Two letters and two check digits, at a boundary: the only shape an IBAN can start with. */
const IBAN_START = /(?<![A-Za-z0-9])[A-Z]{2}\d{2}/g

/**
 * IBANs, by mod-97 rather than by shape. The bare
 * `[A-Z]{2}\d{2}…` pattern is exactly the kind this module's inclusion rule
 * rejects: it matches a product code as happily as an account number. The
 * ISO 7064 mod-97 check is what earns this detector its place, so the shape is
 * only ever used to find where to run the check.
 *
 * Candidates are grown one character at a time and tested at every admissible
 * length that lands on a real boundary, because an IBAN written in groups of
 * four sits inside a longer run of alphanumerics-and-spaces and a greedy match
 * would swallow the sentence after it.
 */
function detectIban(text: string): Span[] {
  const spans: Span[] = []
  for (const match of text.matchAll(IBAN_START)) {
    const start = match.index
    // The four anchor characters (two letters, two check digits) move to the END
    // under the ISO 7064 rearrangement, so they are folded once here and replayed
    // at each test point rather than re-derived.
    const tail = foldedAnchor(match[0])
    let bodyRemainder = 0
    let length = 0
    let best = -1
    let i = start
    while (i < text.length && length < IBAN_MAX_CHARS) {
      const ch = text[i]!
      if ((ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9')) {
        length += 1
        // Characters 1 to 4 are the anchor and belong at the far end; only the
        // body accumulates here.
        if (length > IBAN_ANCHOR_CHARS) bodyRemainder = foldInto(bodyRemainder, ch.charCodeAt(0))
        if (length >= IBAN_MIN_CHARS && !isAlnum(text[i + 1]) && closes(bodyRemainder, tail)) {
          best = i + 1
        }
        i += 1
        continue
      }
      if (ch === ' ' && isAlnum(text[i + 1])) {
        i += 1
        continue
      }
      break
    }
    if (best >= 0) spans.push({ start, end: best })
  }
  return spans
}

/** Country code plus check digits: the four characters ISO 7064 moves to the end. */
const IBAN_ANCHOR_CHARS = 4

/**
 * ISO 7064 mod-97-10, kept as a RUNNING remainder over the body rather than
 * recomputed from a rebuilt string at every admissible length.
 *
 * The rebuild was the whole cost, and it was a real one rather than a micro
 * optimisation: `AB12 ` repeated is a valid candidate start every five
 * characters and matches nothing, so hostile output made only of those made each
 * fragment re-fold ~34 characters five times per candidate, and the sliding
 * window re-scanned the overlap on every fragment on top of that. Measured at
 * roughly 800ms of blocking event-loop time for one stream that found zero
 * matches. Accumulating instead is O(1) per character, with the six folded
 * anchor digits replayed at each test point.
 *
 * The remainder is streamed rather than materialized for the original reason
 * too: a 34-character IBAN folds to a 40-digit integer, well past what a double
 * holds exactly.
 */
function foldInto(remainder: number, code: number): number {
  if (code >= 65) {
    const folded = code - 55
    const high = (remainder * 10 + Math.floor(folded / 10)) % 97
    return (high * 10 + (folded % 10)) % 97
  }
  return (remainder * 10 + (code - 48)) % 97
}

/** The anchor's four characters folded to their six decimal digits, once per candidate. */
function foldedAnchor(anchor: string): readonly number[] {
  const digits: number[] = []
  for (let i = 0; i < anchor.length; i += 1) {
    const code = anchor.charCodeAt(i)
    if (code >= 65) {
      const folded = code - 55
      digits.push(Math.floor(folded / 10), folded % 10)
      continue
    }
    digits.push(code - 48)
  }
  return digits
}

/** Whether the body remainder plus the trailing anchor lands on 1, the ISO 7064 pass condition. */
function closes(bodyRemainder: number, tail: readonly number[]): boolean {
  let remainder = bodyRemainder
  for (const digit of tail) remainder = (remainder * 10 + digit) % 97
  return remainder === 1
}

// --- private-key-block ---

// The ` BLOCK` suffix is not cosmetic: OpenPGP's armour (RFC 4880) is
// `-----BEGIN PGP PRIVATE KEY BLOCK-----`, where a word follows `KEY`. No
// partition of the `(?:[A-Z0-9]+ )*` prefix can absorb it, because that group
// only consumes tokens terminated by a space and `BLOCK` is followed by a dash.
// Every other armour in common use (RSA, EC, DSA, OPENSSH, ENCRYPTED, bare
// PKCS#8) matches without it, which is exactly what made the gap easy to miss:
// an operator who enabled this detector would have a PGP key stream straight
// through while every key they tested was caught.
const PEM_BEGIN = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g
/** Global so the footer search can start at an offset without slicing the text (see below). */
const PEM_END = /-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g

/**
 * PEM private-key blocks, by structure. The armour is a fixed literal frame, so
 * there is nothing probabilistic here at all.
 *
 * The span runs from the BEGIN header to the END footer when both are in the
 * window, and covers the header alone when they are not. That second case is a
 * stated limit rather than an oversight: a 1.7KB key body streamed across a
 * dozen fragments is wider than any overlap, so under `'mask'` the header is
 * masked and later body fragments carry no header to match. `'block'` is the
 * default action for exactly this reason, and it ends the stream on the header.
 */
function detectPrivateKeyBlock(text: string): Span[] {
  const spans: Span[] = []
  for (const begin of text.matchAll(PEM_BEGIN)) {
    const start = begin.index
    const headerEnd = start + begin[0].length
    // The footer is searched by moving `lastIndex` rather than by slicing. A
    // fragment can legitimately hold several armour blocks, and a slice per
    // header would allocate a copy of the tail for each of them, so hostile
    // output made of nothing but headers would cost quadratic memory.
    PEM_END.lastIndex = headerEnd
    const end = PEM_END.exec(text)
    spans.push({ start, end: end ? end.index + end[0].length : headerEnd })
  }
  PEM_END.lastIndex = 0
  return spans
}

// --- jwt ---

const JWT_CANDIDATE =
  /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]*(?![A-Za-z0-9_-])/g

/**
 * JWTs, by parse rather than by shape. Three dot-separated base64url segments is
 * a shape a file path or a version string can wear; a first segment that decodes
 * to a JSON object carrying an `alg`, followed by a second that decodes to a JSON
 * object, is a structural parse that ordinary text does not pass by accident.
 *
 * Decoding is deliberately tolerant and the parse is what decides: `Buffer`
 * accepts a malformed base64url string and returns whatever it can, so a
 * candidate that is not really a token fails at `JSON.parse` and the detector
 * stays total.
 */
function detectJwt(text: string): Span[] {
  const spans: Span[] = []
  for (const match of text.matchAll(JWT_CANDIDATE)) {
    const [header, payload] = match[0].split('.')
    const headerJson = decodeJsonObject(header)
    if (headerJson === undefined || typeof headerJson.alg !== 'string') continue
    if (decodeJsonObject(payload) === undefined) continue
    spans.push({ start: match.index, end: match.index + match[0].length })
  }
  return spans
}

/**
 * A base64url segment decoded to a plain JSON object, or undefined if it is not one.
 *
 * The one-character pre-filter is sound rather than a heuristic, which is why it
 * belongs in a module whose whole claim is decidability. A JSON object's first
 * byte is `{` (0x7B), whose top six bits are 011110 = 30, and index 30 of the
 * base64 alphabet is `e`. So EVERY base64url encoding of a JSON object starts
 * with `e`, and a segment that does not cannot be one. Skipping the rest costs no
 * true positives and avoids a decode plus a throwing `JSON.parse` for the ~63 out
 * of 64 dotted tokens that were never going to be a JWT, which is the difference
 * between an ordinary scan and one a hostile stream can turn into blocking CPU.
 */
function decodeJsonObject(segment: string | undefined): Record<string, unknown> | undefined {
  if (segment === undefined || segment[0] !== 'e') return undefined
  try {
    const parsed: unknown = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    return parsed as Record<string, unknown>
  } catch {
    return undefined
  }
}

// --- aws-access-key-id ---

const AWS_ACCESS_KEY_ID = /(?<![A-Za-z0-9])(?:AKIA|ASIA|AGPA|AIDA)[A-Z0-9]{16}(?![A-Za-z0-9])/g

/**
 * AWS access key ids: one of four fixed prefixes, then exactly sixteen uppercase
 * alphanumerics, at a boundary. Fixed length and a fixed charset are a structural
 * parse, which is why this one qualifies where a bare `sk-` vendor prefix does
 * not: there is no length and no charset to check after `sk-`, so whether a match
 * is a secret depends entirely on the corpus.
 */
function detectAwsAccessKeyId(text: string): Span[] {
  return [...text.matchAll(AWS_ACCESS_KEY_ID)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
  }))
}
