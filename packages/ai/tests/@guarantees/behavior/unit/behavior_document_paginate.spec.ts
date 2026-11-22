import { test } from '@japa/runner'
import {
  paginateDocument,
  resolveDocumentSettings,
  type DocumentPaginateSettings,
} from '../../../../src/extraction/document_paginate.js'
import type {
  DocumentPage,
  DocumentPaginator,
  PaginatedDocument,
} from '../../../../src/config/document_paginator.js'

/**
 * The executor's job is to disbelieve the seam. Every test below is a way a
 * working-looking paginator costs money or sends nonsense to a model, and none of
 * them can be caught by reading the host's code, because the host's code is not
 * ours to read.
 *
 * The bounds matter more here than on the image rail: an image is one thing with
 * one price, while a document expands into N pages, and every page is prompt.
 */

const SETTINGS: DocumentPaginateSettings = {
  maxPages: 3,
  maxPageChars: 50,
  maxDocumentChars: 100,
  paginateTimeoutMs: 50,
}

const BYTES = new Uint8Array([1, 2, 3, 4])

/** A paginator that answers with whatever it is told to. */
function paginator(answer: unknown, capture?: { request?: unknown }): DocumentPaginator {
  return {
    async paginate(request) {
      if (capture) capture.request = request
      return answer as PaginatedDocument
    },
  }
}

function run(
  impl: DocumentPaginator | undefined,
  settings: DocumentPaginateSettings = SETTINGS,
  signal = new AbortController().signal
) {
  return paginateDocument({
    bytes: BYTES,
    mediaType: 'application/pdf',
    settings,
    paginator: impl,
    signal,
  })
}

const textPage = (text: string): DocumentPage => ({ kind: 'text', text })

test.group('document pagination: the seam is required', () => {
  test('no paginator refuses by name rather than best-guessing', async ({ assert }) => {
    const outcome = await run(undefined)
    assert.isFalse(outcome.ok)
    if (outcome.ok) return
    assert.equal(outcome.reason, 'paginator_not_configured')
    // The difference from the image rail, and it should be visible in the message:
    // an unprepared image still reads, an unparsed PDF does not.
    assert.include(outcome.detail, 'config.ai.documents.paginator')
  })

  test('the request carries the bound, so a paginator can stop early', async ({ assert }) => {
    const capture: { request?: unknown } = {}
    await run(paginator({ pages: [textPage('a')] }, capture))
    const request = capture.request as { maxPages?: number; mediaType?: string }
    // Passed IN as well as enforced on the way out. Enforcing only on return would
    // mean the host renders three hundred pages and then has them thrown away.
    assert.equal(request.maxPages, SETTINGS.maxPages)
    assert.equal(request.mediaType, 'application/pdf')
  })
})

test.group('document pagination: nothing that comes back is believed', () => {
  test('a non-object answer is junk', async ({ assert }) => {
    for (const answer of [null, undefined, 42, 'pages']) {
      const outcome = await run(paginator(answer))
      assert.isFalse(outcome.ok, `${JSON.stringify(answer)} should be refused`)
    }
  })

  test('zero pages is refused, and not as junk-shaped-object', async ({ assert }) => {
    const outcome = await run(paginator({ pages: [] }))
    assert.isFalse(outcome.ok)
    if (outcome.ok) return
    // A paid call whose answer could only be invented. Worth its own message.
    assert.include(outcome.detail, 'nothing to read')
  })

  test('more pages than asked for is a bound violation, not a truncation', async ({ assert }) => {
    const outcome = await run(paginator({ pages: [1, 2, 3, 4].map((n) => textPage(`p${n}`)) }))
    assert.isFalse(outcome.ok)
    if (outcome.ok) return
    assert.equal(outcome.reason, 'paginator_exceeded_bound')
    // Deliberately NOT silently sliced to maxPages: quietly accepting the first
    // three would leave a paginator that ignores its bound in production forever,
    // and the next thing it ignores might be the deadline.
  })

  test('a page over the per-page character bound is refused', async ({ assert }) => {
    const outcome = await run(paginator({ pages: [textPage('x'.repeat(51))] }))
    assert.isFalse(outcome.ok)
    if (outcome.ok) return
    assert.equal(outcome.reason, 'paginator_exceeded_bound')
  })

  test('pages under the per-page bound can still bust the document bound', async ({ assert }) => {
    // The reason both bounds exist. Three 40-character pages are each fine and
    // together are 120, past the 100 the document is allowed to contribute.
    const outcome = await run(
      paginator({
        pages: [textPage('x'.repeat(40)), textPage('y'.repeat(40)), textPage('z'.repeat(40))],
      })
    )
    assert.isFalse(outcome.ok)
    if (outcome.ok) return
    assert.equal(outcome.reason, 'paginator_exceeded_bound')
    assert.include(outcome.detail, 'document bound')
  })

  test('an unknown page kind is refused rather than skipped', async ({ assert }) => {
    const outcome = await run(paginator({ pages: [{ kind: 'video', src: 'x' }] }))
    assert.isFalse(outcome.ok)
    if (outcome.ok) return
    assert.equal(outcome.reason, 'paginator_returned_junk')
  })

  test('a text page with no string, and an image page with no bytes, are junk', async ({
    assert,
  }) => {
    const bad = [
      { kind: 'text' },
      { kind: 'text', text: 123 },
      { kind: 'image', mediaType: 'image/png' },
      { kind: 'image', bytes: new Uint8Array(), mediaType: 'image/png' },
      { kind: 'image', bytes: new Uint8Array([1]) },
    ]
    for (const page of bad) {
      const outcome = await run(paginator({ pages: [page] }))
      assert.isFalse(outcome.ok, `${JSON.stringify(Object.keys(page))} should be refused`)
    }
  })

  test('an image page passes through WITHOUT its format being proved here', async ({ assert }) => {
    // These bytes are not a PNG. Accepting them here is correct and load-bearing:
    // the image rail proves the format from the leading bytes, bounds the size and
    // runs the preparer. A second format check in this module is how two checks
    // drift apart, and the weaker one wins.
    const outcome = await run(
      paginator({
        pages: [{ kind: 'image', bytes: new Uint8Array([9, 9, 9]), mediaType: 'image/png' }],
      })
    )
    assert.isTrue(outcome.ok)
  })
})

test.group('document pagination: totalPages is reported, never guessed', () => {
  test('a declared total comes through', async ({ assert }) => {
    const outcome = await run(paginator({ pages: [textPage('a')], totalPages: 42 }))
    assert.isTrue(outcome.ok)
    if (!outcome.ok) return
    assert.equal(outcome.totalPages, 42)
  })

  test('no usable total is null, not the page count', async ({ assert }) => {
    for (const total of [undefined, null, 0, -1, 1.5, 'many']) {
      const outcome = await run(
        paginator({ pages: [textPage('a'), textPage('b')], totalPages: total })
      )
      assert.isTrue(outcome.ok)
      if (!outcome.ok) continue
      // `pages.length` would be a plausible-looking lie in exactly the case this
      // number is needed for: a document longer than the bound.
      assert.isNull(outcome.totalPages, `totalPages ${JSON.stringify(total)} should read null`)
    }
  })
})

test.group('document pagination: the deadline is raced, not delegated', () => {
  test('a paginator that ignores its signal still loses', async ({ assert }) => {
    const stubborn: DocumentPaginator = {
      async paginate() {
        // Never resolves, and never looks at the signal. This is the whole reason
        // the wait is a race: a delegated cancel would hang here forever, holding
        // the request and its reservation.
        return new Promise<PaginatedDocument>(() => {})
      },
    }
    const outcome = await run(stubborn)
    assert.isFalse(outcome.ok)
    if (outcome.ok) return
    assert.equal(outcome.reason, 'paginator_timeout')
  }).timeout(5_000)

  test('a caller abort is reported as the caller, not as a broken paginator', async ({
    assert,
  }) => {
    const controller = new AbortController()
    const slow: DocumentPaginator = {
      async paginate() {
        return new Promise<PaginatedDocument>(() => {})
      },
    }
    const pending = run(slow, { ...SETTINGS, paginateTimeoutMs: 5_000 }, controller.signal)
    controller.abort()
    const outcome = await pending
    assert.isFalse(outcome.ok)
    if (outcome.ok) return
    // Separated so an operator does not go chasing a paginator that was fine, and
    // the REASON is where that separation has to land. This read `'paginator_failed'`
    // until X2, which is this case's own title denied by its own expectation: the
    // reason is what a host switches on and what a counter groups by, so only the
    // English ever told the two apart.
    assert.equal(outcome.reason, 'request_aborted')
    assert.include(outcome.detail, 'went away')
  })

  test('a throwing paginator is reported with its message and no stack', async ({ assert }) => {
    const angry: DocumentPaginator = {
      async paginate() {
        throw new Error('poppler exploded')
      },
    }
    const outcome = await run(angry)
    assert.isFalse(outcome.ok)
    if (outcome.ok) return
    assert.equal(outcome.reason, 'paginator_failed')
    assert.include(outcome.detail, 'poppler exploded')
    // A stack can carry a filesystem path, which is a deployment detail.
    assert.notInclude(outcome.detail, '.ts:')
  })
})

test.group('document pagination: the resolved settings', () => {
  test('absent config is the documented defaults, not zero', async ({ assert }) => {
    const settings = resolveDocumentSettings(undefined)
    assert.equal(settings.maxPages, 10)
    assert.equal(settings.maxPageChars, 20_000)
    assert.equal(settings.maxDocumentChars, 120_000)
    assert.equal(settings.paginateTimeoutMs, 15_000)
  })

  test('a host number is taken as written, because the boot already bounded it', async ({
    assert,
  }) => {
    const settings = resolveDocumentSettings({ maxPages: 1, paginateTimeoutMs: 999 })
    assert.equal(settings.maxPages, 1)
    assert.equal(settings.paginateTimeoutMs, 999)
    // The unset ones still default rather than becoming undefined.
    assert.equal(settings.maxPageChars, 20_000)
  })
})
