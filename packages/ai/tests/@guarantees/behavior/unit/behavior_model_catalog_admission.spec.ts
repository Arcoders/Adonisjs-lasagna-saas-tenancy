import { test } from '@japa/runner'
import { admitModelCatalog, catalogRowKey } from '../../../../src/egress/model_catalog.js'
import {
  MAX_AI_CATALOG_LIST_ENTRIES,
  MAX_AI_CATALOG_STRING_CHARS,
  MAX_AI_MODEL_CATALOG_ENTRIES,
} from '../../../../src/config/constants.js'

/**
 * What the package will and will not route on, after the host's resolver has
 * answered.
 *
 * Every rule here exists because the alternative is a wrong decision made
 * confidently. An entry with no id becomes a request to the empty string. A
 * duplicated id makes which row wins depend on the order somebody typed them in,
 * which is the same as saying the routing is not deterministic. A status the
 * package does not know is a model whose end-of-life nobody is tracking. None of
 * these produce an error at the point they are written, which is why they are
 * checked at the point they are read.
 *
 * The other half of the design is that a bad ENTRY refuses the whole CATALOG.
 * Routing on the subset that happened to parse would quietly move a tenant to a
 * different model, at a different price, and nothing anywhere would say so.
 */

const good = { id: 'm-1', provider: 'claude', capabilities: ['tools'], status: 'active' }

const reasonOf = (returned: unknown): string => {
  const outcome = admitModelCatalog(returned)
  return outcome.ok ? 'ok' : outcome.reason
}

test.group('behavior: what the model catalog admits', () => {
  test('a well-formed catalog is admitted', ({ assert }) => {
    const outcome = admitModelCatalog({ models: [good] })
    assert.isTrue(outcome.ok)
    assert.lengthOf(outcome.ok ? outcome.models : [], 1)
  })

  test('a shape that is not a catalog is refused as junk from the seam', ({ assert }) => {
    assert.equal(reasonOf(null), 'resolver_returned_junk')
    assert.equal(reasonOf('models'), 'resolver_returned_junk')
    assert.equal(reasonOf({}), 'resolver_returned_junk')
    assert.equal(reasonOf({ models: 'm-1' }), 'resolver_returned_junk')
  })

  test('an empty catalog and a broken resolver are different answers', ({ assert }) => {
    assert.equal(reasonOf({ models: [] }), 'catalog_empty')
  })

  test('a catalog past the walk bound is refused rather than silently truncated', ({ assert }) => {
    const many = Array.from({ length: MAX_AI_MODEL_CATALOG_ENTRIES + 1 }, (_, index) => ({
      ...good,
      id: `m-${index}`,
    }))
    assert.equal(reasonOf({ models: many }), 'catalog_too_large')
    // The bound itself is admissible, so the refusal is off-by-one honest.
    assert.equal(reasonOf({ models: many.slice(0, MAX_AI_MODEL_CATALOG_ENTRIES) }), 'ok')
  })

  test('an entry with no id is refused: it would become a request to the empty string', ({
    assert,
  }) => {
    assert.equal(reasonOf({ models: [{ ...good, id: undefined }] }), 'entry_invalid')
    assert.equal(reasonOf({ models: [{ ...good, id: '' }] }), 'entry_invalid')
  })

  test('an entry with no provider is refused: nothing could dial it', ({ assert }) => {
    assert.equal(reasonOf({ models: [{ ...good, provider: undefined }] }), 'entry_invalid')
  })

  test('capabilities must be a list, and an empty one is a real declaration', ({ assert }) => {
    assert.equal(reasonOf({ models: [{ ...good, capabilities: undefined }] }), 'entry_invalid')
    assert.equal(reasonOf({ models: [{ ...good, capabilities: 'tools' }] }), 'entry_invalid')
    assert.equal(reasonOf({ models: [{ ...good, capabilities: [1] }] }), 'entry_invalid')
    // A model that claims nothing is routable for nothing, which is a posture a
    // host is allowed to hold. It is written [] rather than left out.
    assert.equal(reasonOf({ models: [{ ...good, capabilities: [] }] }), 'ok')
  })

  test('a status the package cannot act on is refused, not treated as active', ({ assert }) => {
    for (const status of ['active', 'preview', 'deprecated', 'sunset']) {
      assert.equal(reasonOf({ models: [{ ...good, status }] }), 'ok', status)
    }
    assert.equal(reasonOf({ models: [{ ...good, status: 'activee' }] }), 'entry_invalid')
    assert.equal(reasonOf({ models: [{ ...good, status: undefined }] }), 'entry_invalid')
  })

  test('statusOn must be a day that exists, not merely one shaped like a date', ({ assert }) => {
    assert.equal(reasonOf({ models: [{ ...good, statusOn: '2027-01-01' }] }), 'ok')
    assert.equal(reasonOf({ models: [{ ...good, statusOn: '2027-02-31' }] }), 'entry_invalid')
    assert.equal(reasonOf({ models: [{ ...good, statusOn: '01/01/2027' }] }), 'entry_invalid')
    assert.equal(reasonOf({ models: [{ ...good, statusOn: 20270101 }] }), 'entry_invalid')
  })

  test('the token limits are positive integers when stated at all', ({ assert }) => {
    assert.equal(reasonOf({ models: [{ ...good, maxOutputTokens: 4096 }] }), 'ok')
    assert.equal(reasonOf({ models: [{ ...good, maxOutputTokens: 0 }] }), 'entry_invalid')
    assert.equal(reasonOf({ models: [{ ...good, maxInputTokens: -1 }] }), 'entry_invalid')
    assert.equal(reasonOf({ models: [{ ...good, maxInputTokens: 1.5 }] }), 'entry_invalid')
    // Absent is a real answer: an unstated window is not a bound this package invents.
    assert.equal(reasonOf({ models: [good] }), 'ok')
  })

  test('acceptedFormats are media types, and they are lower-cased once here', ({ assert }) => {
    const outcome = admitModelCatalog({
      models: [{ ...good, acceptedFormats: ['IMAGE/PNG', 'image/JPEG'] }],
    })
    assert.isTrue(outcome.ok)
    assert.deepEqual(outcome.ok ? outcome.models[0]!.acceptedFormats : [], [
      'image/png',
      'image/jpeg',
    ])
    assert.equal(reasonOf({ models: [{ ...good, acceptedFormats: 'image/png' }] }), 'entry_invalid')
  })

  test('two rows for one id ON ONE PROVIDER are refused: whichever won would depend on typing order', ({
    assert,
  }) => {
    assert.equal(
      reasonOf({ models: [good, { ...good, capabilities: ['vision'] }] }),
      'duplicate_model'
    )
  })

  test('a routing identity is the pair, and the separator cannot be written into either half', ({
    assert,
  }) => {
    // One producer of a routing identity, which is W5's whole mechanism on this half: the dedupe
    // and any later reader cannot disagree about what "the same row" means. The separator is a NUL
    // rather than a colon because both halves are host-authored strings, and a provider called
    // `a` serving `b:c` and a provider called `a:b` serving `c` must not collide.
    assert.notEqual(
      catalogRowKey({ provider: 'a', id: 'b:c' }),
      catalogRowKey({ provider: 'a:b', id: 'c' })
    )
    assert.equal(
      catalogRowKey({ provider: 'claude', id: 'm-1' }),
      catalogRowKey({ provider: 'claude', id: 'm-1' })
    )
  })

  test('two rows for one id on DIFFERENT providers are two routable models', ({ assert }) => {
    // W5, and the shape the old spec could not seed: its duplicate was a same-provider spread.
    // An OpenAI-compatible mirror of the same weights is the ordinary way a second provider
    // serves one id, and the id-only dedupe refused the whole catalog over it, with a message
    // arguing that the winner would depend on write order. That argument is wrong about this
    // case and the message said so against itself: the tie-break at the end of `compare` makes
    // the outcome deterministic whatever order they were written in.
    //
    // A deliberate loosening of a fail-closed default, taken by the user on 2026-11-20.
    const outcome = admitModelCatalog({
      models: [good, { ...good, provider: 'openai-compatible' }],
    })
    assert.isTrue(outcome.ok)
    assert.lengthOf(outcome.ok ? outcome.models : [], 2)
  })

  test('a string leaf past its ceiling refuses the row, and the ARRAY ELEMENT is a leaf', ({
    assert,
  }) => {
    // THE MUTANT THAT MATTERS, in the invariant’s own words. The container had a bound and the
    // leaves did not, so a `capabilities` array of LENGTH ONE carrying five megabytes in its
    // only element passed every container bound there was. The element is a leaf.
    const huge = 'x'.repeat(5_000_000)
    assert.equal(reasonOf({ models: [{ ...good, capabilities: [huge] }] }), 'entry_too_large')
    assert.equal(reasonOf({ models: [{ ...good, id: huge }] }), 'entry_too_large')
    assert.equal(reasonOf({ models: [{ ...good, provider: huge }] }), 'entry_too_large')
    assert.equal(reasonOf({ models: [{ ...good, acceptedFormats: [huge] }] }), 'entry_too_large')
  })

  test('a leaf exactly at the ceiling is admitted, so the bound is a ceiling and not a decade', ({
    assert,
  }) => {
    const exact = 'x'.repeat(MAX_AI_CATALOG_STRING_CHARS)
    assert.isTrue(admitModelCatalog({ models: [{ ...good, id: exact }] }).ok)
    assert.equal(reasonOf({ models: [{ ...good, id: exact + 'x' }] }), 'entry_too_large')
  })

  test('both lists are bounded in LENGTH too, so short strings cannot carry the megabyte', ({
    assert,
  }) => {
    // The other axis of the same defect: bounding each element and leaving the array unbounded
    // moves the same memory into a list of short words.
    const many = Array.from({ length: MAX_AI_CATALOG_LIST_ENTRIES + 1 }, (_, at) => `c-${at}`)
    assert.equal(reasonOf({ models: [{ ...good, capabilities: many }] }), 'entry_too_large')
    assert.equal(reasonOf({ models: [{ ...good, acceptedFormats: many }] }), 'entry_too_large')
  })

  test('a refusal detail never carries the raw id, however long it is', ({ assert }) => {
    // `admitEntry` interpolated `row.id` RAW into seven messages, so a row carrying a megabyte
    // in its id put that megabyte into a detail string which reaches an operator’s log and,
    // through `model_catalog_invalid`, towards a caller. The id is clipped once now, into a
    // local every message reads.
    const long = 'y'.repeat(200)
    const outcome = admitModelCatalog({ models: [{ ...good, id: long, provider: 42 }] })
    assert.isFalse(outcome.ok)
    const detail = outcome.ok ? '' : outcome.detail
    assert.notInclude(detail, long, 'the whole id reached the message')
    assert.include(detail, 'y'.repeat(64), 'and the clipped head of it did')
    assert.include(detail, '\u2026', 'with the ellipsis that says it was cut')
  })

  test('one bad row refuses the whole catalog rather than being dropped', ({ assert }) => {
    // The alternative is a typo quietly changing which model serves a tenant.
    assert.equal(
      reasonOf({ models: [good, { ...good, id: 'm-2', status: 'retired' }] }),
      'entry_invalid'
    )
  })

  test('what the router ranks is what was checked, not the object the host handed over', ({
    assert,
  }) => {
    const hostile = {
      ...good,
      capabilities: ['tools'],
      somethingElse: 'not a catalog field',
    }
    const outcome = admitModelCatalog({ models: [hostile] })
    assert.isTrue(outcome.ok)
    const entry = outcome.ok ? outcome.models[0]! : undefined
    assert.notProperty(entry, 'somethingElse')
    // Rebuilt, so a later mutation of the host's own array cannot reach the router.
    hostile.capabilities.push('vision')
    assert.deepEqual(entry!.capabilities, ['tools'])
  })
})
