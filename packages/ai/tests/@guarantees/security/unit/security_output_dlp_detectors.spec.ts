import { test } from '@japa/runner'
import { createDlpInspector, createDlpStats } from '../../../../src/extraction/output_dlp.js'
import {
  AI_DLP_DETECTORS,
  AI_DLP_MASK,
  type AiDlpDetector,
} from '../../../../src/config/constants.js'

/**
 * Per-detector fixtures, positive AND negative.
 *
 * The negatives carry most of the weight here. Anyone can write a pattern that
 * matches a card number; the reason these five ship built in and a `phone` or a
 * `dob` pattern does not is that a match is decidable, which is a claim only a
 * negative fixture can support. A sixteen-digit order number that fails Luhn, a
 * base64 blob that is not three parseable segments, an `AKIA` string of the wrong
 * length: each of those is the corpus a bad detector would block, and each has to
 * pass clean.
 */

/** Run one detector over one string; returns how many spans it matched. */
function matches(detector: AiDlpDetector, text: string): number {
  const stats = createDlpStats()
  createDlpInspector(
    { detectors: [detector], onMatch: 'observe' },
    'tenant-1',
    stats
  )({
    overlap: '',
    fragment: text,
  })
  return stats.matches.get(detector) ?? 0
}

/** Mask one string with one detector, to assert WHERE a span landed rather than only that it did. */
function masked(detector: AiDlpDetector, text: string): string | null {
  return createDlpInspector(
    { detectors: [detector], onMatch: 'mask' },
    'tenant-1',
    createDlpStats()
  )({ overlap: '', fragment: text })
}

test.group('security: pan-luhn', () => {
  test('the canonical Luhn-valid test cards match', ({ assert }) => {
    assert.equal(matches('pan-luhn', '4111111111111111'), 1, 'Visa test number')
    assert.equal(matches('pan-luhn', '5500005555555559'), 1, 'Mastercard test number')
    assert.equal(matches('pan-luhn', '378282246310005'), 1, '15-digit Amex test number')
  })

  test('separators do not hide a card', ({ assert }) => {
    assert.equal(matches('pan-luhn', '4111 1111 1111 1111'), 1)
    assert.equal(matches('pan-luhn', '4111-1111-1111-1111'), 1)
  })

  test('a 16-digit number that FAILS Luhn is not a card', ({ assert }) => {
    // One digit off the Visa test number. This is the fixture that earns the
    // detector its place: an order number of the same shape passes clean.
    assert.equal(matches('pan-luhn', 'order 4111111111111112 shipped'), 0)
    assert.equal(matches('pan-luhn', 'invoice 1234567890123456'), 0)
  })

  test('a Luhn-valid run embedded in a longer digit string is not a card', ({ assert }) => {
    assert.equal(
      matches('pan-luhn', '994111111111111111'),
      0,
      'the digit boundary is what stops a 25-digit identifier reading as a card'
    )
  })

  test('too short and too long are both out of range', ({ assert }) => {
    assert.equal(matches('pan-luhn', '4111111111116'.slice(0, 12)), 0, '12 digits')
    assert.equal(matches('pan-luhn', '4'.repeat(20)), 0, '20 digits')
  })

  test('two cards in one fragment are two matches', ({ assert }) => {
    assert.equal(matches('pan-luhn', '4111111111111111 and 5500005555555559'), 2)
  })

  test('the mask covers exactly the card', ({ assert }) => {
    assert.equal(masked('pan-luhn', 'pay 4111 1111 1111 1111 now'), `pay ${AI_DLP_MASK} now`)
  })
})

test.group('security: iban-mod97', () => {
  test('published example IBANs match', ({ assert }) => {
    assert.equal(matches('iban-mod97', 'DE89370400440532013000'), 1)
    assert.equal(matches('iban-mod97', 'GB82WEST12345698765432'), 1)
    assert.equal(matches('iban-mod97', 'FR1420041010050500013M02606'), 1)
  })

  test('grouped in fours, mid-sentence, still matches and stops at the boundary', ({ assert }) => {
    assert.equal(
      masked('iban-mod97', 'send it to DE89 3704 0044 0532 0130 00 and confirm'),
      `send it to ${AI_DLP_MASK} and confirm`,
      'the greedy shape would have swallowed "and confirm"; mod-97 decides where it ends'
    )
  })

  test('the right SHAPE with the wrong check digits is not an IBAN', ({ assert }) => {
    // The bare [A-Z]{2}\d{2}… pattern this detector's inclusion rule rejects would
    // match every one of these.
    assert.equal(matches('iban-mod97', 'DE88370400440532013000'), 0, 'check digits altered')
    assert.equal(matches('iban-mod97', 'SKU12345678901234567890'), 0, 'a product code')
    assert.equal(matches('iban-mod97', 'AB12CDEFGHIJKLMNOPQRST'), 0, 'a random token')
  })

  test('too short is out of range', ({ assert }) => {
    assert.equal(matches('iban-mod97', 'DE8937040044'), 0)
  })
})

test.group('security: private-key-block', () => {
  test('the PEM armour matches for the common key types', ({ assert }) => {
    assert.equal(matches('private-key-block', '-----BEGIN PRIVATE KEY-----'), 1)
    assert.equal(matches('private-key-block', '-----BEGIN RSA PRIVATE KEY-----'), 1)
    assert.equal(matches('private-key-block', '-----BEGIN OPENSSH PRIVATE KEY-----'), 1)
  })

  test('a complete block is masked end to end', ({ assert }) => {
    const pem = '-----BEGIN RSA PRIVATE KEY-----\nMIIEow==\n-----END RSA PRIVATE KEY-----'
    assert.equal(masked('private-key-block', `here: ${pem} done`), `here: ${AI_DLP_MASK} done`)
  })

  test('the OpenPGP armour matches too, BLOCK suffix and all', ({ assert }) => {
    // RFC 4880 puts a word after `KEY`, which no partition of the label prefix can
    // absorb. Every other armour in common use matches without it, so this was the
    // one an operator could enable the detector and still leak through.
    assert.equal(matches('private-key-block', '-----BEGIN PGP PRIVATE KEY BLOCK-----'), 1)
    const pgp =
      '-----BEGIN PGP PRIVATE KEY BLOCK-----\nlQOYBGa=\n-----END PGP PRIVATE KEY BLOCK-----'
    assert.equal(
      masked('private-key-block', `key: ${pgp} done`),
      `key: ${AI_DLP_MASK} done`,
      'and the footer is found too, so a mask covers the whole block'
    )
  })

  test('a PUBLIC key block is not a private key', ({ assert }) => {
    assert.equal(matches('private-key-block', '-----BEGIN PUBLIC KEY-----'), 0)
    assert.equal(matches('private-key-block', '-----BEGIN CERTIFICATE-----'), 0)
  })

  test('prose about private keys is not a private key', ({ assert }) => {
    assert.equal(matches('private-key-block', 'never paste your PRIVATE KEY into a chat'), 0)
  })

  test('a header with no footer in the window still matches the header', ({ assert }) => {
    // The stated limit: a key body streamed past the window carries no header, so
    // masking covers the armour and 'block' is the action that actually holds.
    assert.equal(matches('private-key-block', '-----BEGIN EC PRIVATE KEY-----\nMIGkAgEB'), 1)
  })
})

test.group('security: jwt', () => {
  const jwt =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk'

  test('a real token matches', ({ assert }) => {
    assert.equal(matches('jwt', jwt), 1)
    assert.equal(matches('jwt', `Authorization: Bearer ${jwt}`), 1)
  })

  test('a base64 blob that is not three parseable segments is not a token', ({ assert }) => {
    assert.equal(matches('jwt', 'aGVsbG8.d29ybGQ.dGhlcmU'), 0, 'segments decode to text, not JSON')
    assert.equal(matches('jwt', 'YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXo='), 0, 'no segments at all')
  })

  test('a dotted identifier is not a token', ({ assert }) => {
    assert.equal(matches('jwt', 'com.example.service'), 0)
    assert.equal(matches('jwt', 'v1.2.3-release'), 0)
  })

  test('a header with no alg is not a token', ({ assert }) => {
    // {"typ":"JWT"} . {"sub":"x"} . sig
    assert.equal(matches('jwt', 'eyJ0eXAiOiJKV1QifQ.eyJzdWIiOiJ4In0.abcdef'), 0)
  })

  test('a payload that is a JSON array rather than an object is not a token', ({ assert }) => {
    // {"alg":"HS256"} . [1,2,3] . sig
    assert.equal(matches('jwt', 'eyJhbGciOiJIUzI1NiJ9.WzEsMiwzXQ.abcdef'), 0)
  })
})

test.group('security: aws-access-key-id', () => {
  test('each documented prefix at the right length matches', ({ assert }) => {
    assert.equal(matches('aws-access-key-id', 'AKIAIOSFODNN7EXAMPLE'), 1)
    assert.equal(matches('aws-access-key-id', 'ASIAIOSFODNN7EXAMPLE'), 1)
    assert.equal(matches('aws-access-key-id', 'AGPAIOSFODNN7EXAMPLE'), 1)
    assert.equal(matches('aws-access-key-id', 'AIDAIOSFODNN7EXAMPLE'), 1)
  })

  test('the wrong length is not a key id', ({ assert }) => {
    assert.equal(matches('aws-access-key-id', 'AKIAIOSFODNN7EXAMPL'), 0, 'one short')
    assert.equal(matches('aws-access-key-id', 'AKIAIOSFODNN7EXAMPLEX'), 0, 'one long')
  })

  test('lowercase is not a key id', ({ assert }) => {
    assert.equal(matches('aws-access-key-id', 'akiaiosfodnn7example'), 0)
  })

  test('the prefix alone is not a key id', ({ assert }) => {
    assert.equal(matches('aws-access-key-id', 'the AKIA prefix identifies a long-term key'), 0)
  })
})

test.group('security: a hostile stream cannot turn a detector into blocking CPU', () => {
  /**
   * A detector runs on the streaming path, so its cost per character is a
   * property worth defending: `AB12 ` repeated starts a fresh IBAN candidate
   * every five characters and matches NOTHING, and each candidate used to rebuild
   * and re-fold its whole normalized form at every admissible length. Over a
   * stream, with the window re-scanning the overlap on top, that measured as most
   * of a second of blocking event-loop time for an answer that found nothing.
   *
   * The guard below counts FOLDS, which is the work itself, and holds the scan to
   * one per character it looks at. It compared two timings until 2026-12-23, on the
   * argument that a ratio in one process is not a wall-clock budget. A ratio of two
   * clocks is still two clocks: it failed under load and under per-block coverage
   * counting, on a detector that had not changed. A count has no load to depend on.
   *
   * A fold reads its character through `charCodeAt`, so that is what is counted. A
   * detector that folded some other way would count zero, which is why zero fails
   * too, and the DISCARDED shape is counted beside it to show the bound separates
   * the two.
   */
  const CANDIDATES = 3_200
  const HOSTILE_IBAN = 'AB12 '.repeat(CANDIDATES)
  /** The longest IBAN, and therefore the most characters one candidate can hold. */
  const MAX_IBAN_CHARS = 34

  /** The discarded shape: re-fold the whole candidate from scratch at each test point. */
  function referenceScan(text: string): number {
    const start = /(?<![A-Za-z0-9])[A-Z]{2}\d{2}/g
    const alnum = /[A-Za-z0-9]/
    let found = 0
    for (const match of text.matchAll(start)) {
      let normalized = ''
      let i = match.index
      while (i < text.length && normalized.length < 34) {
        const ch = text[i]!
        if ((ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9')) {
          normalized += ch
          if (normalized.length >= 15 && !alnum.test(text[i + 1] ?? '')) {
            const rearranged = normalized.slice(4) + normalized.slice(0, 4)
            let remainder = 0
            for (const c of rearranged) {
              const code = c.charCodeAt(0)
              if (code >= 65) {
                const folded = code - 55
                remainder = (remainder * 10 + Math.floor(folded / 10)) % 97
                remainder = (remainder * 10 + (folded % 10)) % 97
              } else {
                remainder = (remainder * 10 + (code - 48)) % 97
              }
            }
            if (remainder === 1) found += 1
          }
          i += 1
          continue
        }
        if (ch === ' ' && alnum.test(text[i + 1] ?? '')) {
          i += 1
          continue
        }
        break
      }
    }
    return found
  }

  /** How many characters `work` folds. Synchronous, so nothing else can run inside the count. */
  function foldsDuring(work: () => void): number {
    const original = String.prototype.charCodeAt
    let folds = 0
    String.prototype.charCodeAt = function counted(this: string, index: number): number {
      folds += 1
      return original.call(this, index)
    }
    try {
      work()
    } finally {
      String.prototype.charCodeAt = original
    }
    return folds
  }

  test('iban-mod97 keeps a running remainder rather than re-folding per candidate', ({
    assert,
  }) => {
    assert.equal(matches('iban-mod97', HOSTILE_IBAN), 0, 'the hostile input really matches nothing')
    const inspect = createDlpInspector(
      { detectors: ['iban-mod97'], onMatch: 'observe' },
      'tenant-1',
      createDlpStats()
    )
    const shipped = foldsDuring(() => void inspect({ overlap: '', fragment: HOSTILE_IBAN }))
    const discarded = foldsDuring(() => void referenceScan(HOSTILE_IBAN))
    const oncePerCharacter = CANDIDATES * MAX_IBAN_CHARS

    assert.isAbove(
      shipped,
      CANDIDATES,
      'the count saw no folding, so the bound below holds nothing'
    )
    assert.isAtMost(
      shipped,
      oncePerCharacter,
      `${shipped} folds over ${CANDIDATES} candidates: a character was folded more than once`
    )
    assert.isAbove(
      discarded,
      oncePerCharacter * 2,
      'the rebuild-per-length shape passes the bound, so the bound tells nothing apart'
    )
  })

  test('jwt rejects a non-object segment before decoding it', ({ assert }) => {
    // A JSON object's first byte is `{` (0x7B), whose top six bits index `e` in the
    // base64 alphabet, so a segment not starting with `e` cannot be one. Sound, not
    // a heuristic: no true positive can be lost.
    const hostile = 'aaaa.bbbb.cccc '.repeat(1_100)
    assert.equal(matches('jwt', hostile), 0)
    const real =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk'
    assert.equal(matches('jwt', real), 1, 'and the pre-filter costs no true positives')
    assert.equal(
      matches('jwt', `${real} ${hostile}`),
      1,
      'a real token still surfaces out of a sea of decoys'
    )
  })
})

test.group('security: the detector vocabulary is closed and total', () => {
  test('every declared detector is implemented and runs without throwing', ({ assert }) => {
    // Total functions, by contract: a detector that could throw would take down a
    // stream mid-answer, which is why they are built in rather than a host seam.
    const hostile = [
      '',
      ' �',
      '-'.repeat(5_000),
      '4'.repeat(5_000),
      '.'.repeat(5_000),
      'A'.repeat(5_000),
      '-----BEGIN '.repeat(200),
      'a.b.'.repeat(1_000),
    ]
    for (const detector of AI_DLP_DETECTORS) {
      for (const text of hostile) {
        assert.doesNotThrow(() => matches(detector, text), `${detector} threw on a hostile input`)
      }
    }
  })

  test('several detectors in one pass count independently', ({ assert }) => {
    const stats = createDlpStats()
    createDlpInspector(
      { detectors: ['pan-luhn', 'aws-access-key-id'], onMatch: 'observe' },
      'tenant-1',
      stats
    )({ overlap: '', fragment: 'card 4111111111111111 key AKIAIOSFODNN7EXAMPLE' })
    assert.equal(stats.matches.get('pan-luhn'), 1)
    assert.equal(stats.matches.get('aws-access-key-id'), 1)
  })

  test('overlapping spans from two detectors mask without corrupting the text', ({ assert }) => {
    // A JWT whose payload is {"pan":"4111111111111111"}: both detectors claim
    // overlapping ranges, and splicing them independently would shift the offsets.
    const token = 'eyJhbGciOiJIUzI1NiJ9.eyJwYW4iOiI0MTExMTExMTExMTExMTExIn0.sig'
    const out = createDlpInspector(
      { detectors: ['jwt', 'pan-luhn'], onMatch: 'mask' },
      'tenant-1',
      createDlpStats()
    )({ overlap: '', fragment: `token ${token} end` })
    assert.equal(out, `token ${AI_DLP_MASK} end`)
  })
})
