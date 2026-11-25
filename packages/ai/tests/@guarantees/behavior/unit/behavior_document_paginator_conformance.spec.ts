import { test } from '@japa/runner'
import {
  checkDocumentPaginatorBehavior,
  checkDocumentPaginatorConformance,
} from '../../../../src/testing/conformance.js'
import type { DocumentPage, DocumentPaginator } from '../../../../src/config/document_paginator.js'

/**
 * The executable half of the document-paginator contract, and the file K4 (D12-I4) of
 * `12-conformance-and-guards.md` opens with because it did not exist.
 *
 * THAT ABSENCE IS THE FINDING AND IT IS SHARPER THAN THE DEFECT. The control the document
 * publishes is `grep -rln "checkDocumentPaginatorBehavior" packages/ai/tests` returning nothing
 * while the same grep for each of the other three behavioural checkers returns one file. So the
 * determinism comparator was not behind an inert guard: it was behind no guard, and the only way to
 * demonstrate the defect was to write this file first and watch it fail against the shipped
 * comparator.
 *
 * What the shipped comparator did: `samePageShapes` compared `page.kind` and the array length, and
 * nothing else. For a homogeneous document, which is the normal case for a text-extracted or a
 * rasterised PDF, that degrades to a page COUNT comparison. A paginator returning the same five
 * text pages in a different order every run therefore reported nothing, while the whole reason the
 * check exists is that "page 3" has to mean the same thing twice.
 *
 * The two cases below are both the acceptance and neither alone is: the reorder must be caught, and
 * a rasteriser whose byte lengths match while its bytes differ must PASS, because encoders are not
 * bit-reproducible under timestamps and antialiasing and byte identity would false-fail an honest
 * paginator.
 */

/** Five text pages, in the order the argument is given. */
function textPages(order: readonly string[]): readonly DocumentPage[] {
  return order.map((text) => ({ kind: 'text' as const, text }))
}

/**
 * A paginator whose successive answers come from a script.
 *
 * `maxPages` is honoured by slicing, so the bounded call the harness makes third cannot be the
 * thing that produces the problem: every case here has to fail or pass on the determinism
 * comparison alone.
 */
function scripted(runs: readonly (readonly DocumentPage[])[]): DocumentPaginator {
  let call = 0
  return {
    contractVersion: 1,
    paginate: async ({ maxPages, signal }) => {
      if (signal.aborted) throw new Error('aborted')
      const pages = runs[Math.min(call, runs.length - 1)] ?? []
      call += 1
      return { pages: pages.slice(0, maxPages) }
    },
  }
}

const SAMPLE = { bytes: Uint8Array.from([0x25, 0x50, 0x44, 0x46]), mediaType: 'application/pdf' }

test.group('behavior: the document-paginator shape check', () => {
  test('a conformant paginator reports nothing', ({ assert }) => {
    assert.deepEqual(checkDocumentPaginatorConformance(scripted([textPages(['a', 'b'])])), [])
  })

  test('a missing paginate() is named', ({ assert }) => {
    const problems = checkDocumentPaginatorConformance({} as DocumentPaginator)
    assert.lengthOf(problems, 1)
    assert.include(problems[0]!, 'paginate must be a function')
  })

  test('a contract version NEWER than ours is a problem, not a courtesy warning', ({ assert }) => {
    const problems = checkDocumentPaginatorConformance({
      contractVersion: 9,
      paginate: async () => ({ pages: [] }),
    })
    assert.lengthOf(problems, 1)
    assert.include(problems[0]!, 'newer than')
  })
})

test.group('behavior: the document-paginator behavioural suite', () => {
  test('a paginator that does everything right reports nothing', async ({ assert }) => {
    const pages = textPages(['one', 'two', 'three'])
    assert.deepEqual(
      await checkDocumentPaginatorBehavior({
        paginator: scripted([pages, pages, pages]),
        sample: { ...SAMPLE, expectPages: 3 },
      }),
      []
    )
  })

  test('five text pages returned in a different order on the second run is caught', async ({
    assert,
  }) => {
    // THE RED-FIRST CASE. Against `samePageShapes` both runs are five `kind: 'text'` pages, so the
    // comparison is `5 === 5` and this reported nothing at all.
    const problems = await checkDocumentPaginatorBehavior({
      paginator: scripted([
        textPages(['A', 'B', 'C', 'D', 'E']),
        textPages(['B', 'A', 'C', 'D', 'E']),
        textPages(['A', 'B', 'C', 'D', 'E']),
      ]),
      sample: { ...SAMPLE, expectPages: 5 },
    })
    assert.lengthOf(problems, 1)
    assert.include(problems[0]!, 'different pages')
  })

  test('a rasteriser whose bytes differ while its page lengths match PASSES', async ({
    assert,
  }) => {
    // THE ANTI-INERT HALF, and it is why image bytes are deliberately not compared: a rasteriser
    // is not bit-reproducible under encoder timestamps and antialiasing, so byte identity would
    // false-fail a paginator whose pages are the same pages.
    const page = (fill: number): DocumentPage => ({
      kind: 'image',
      bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, fill]),
      mediaType: 'image/png',
    })
    assert.deepEqual(
      await checkDocumentPaginatorBehavior({
        paginator: scripted([
          [page(1), page(2)],
          [page(3), page(4)],
          [page(1), page(2)],
        ]),
        sample: { ...SAMPLE, expectPages: 2 },
      }),
      []
    )
  })

  test('a page count that disagrees with the fixture is named', async ({ assert }) => {
    const problems = await checkDocumentPaginatorBehavior({
      paginator: scripted([textPages(['one', 'two'])]),
      sample: { ...SAMPLE, expectPages: 3 },
    })
    assert.isAbove(problems.length, 0)
    assert.include(problems.join(' '), 'returned 2 pages')
  })

  test('a fixture of one page is refused: a suite that cannot fail is not a suite', async ({
    assert,
  }) => {
    const problems = await checkDocumentPaginatorBehavior({
      paginator: scripted([textPages(['one'])]),
      sample: { ...SAMPLE, expectPages: 1 },
    })
    assert.lengthOf(problems, 1)
    assert.include(problems[0]!, 'expectPages must be at least 2')
  })

  test('a paginator that ignores maxPages is caught', async ({ assert }) => {
    const pages = textPages(['one', 'two', 'three'])
    const problems = await checkDocumentPaginatorBehavior({
      paginator: {
        contractVersion: 1,
        paginate: async ({ signal }) => {
          if (signal.aborted) throw new Error('aborted')
          return { pages }
        },
      },
      sample: { ...SAMPLE, expectPages: 3 },
    })
    // K1 (D12-I1). THE SENTENCE IS PRODUCTION'S NOW, which is the whole of this rail at this
    // seam: the harness reports what a boot or a request path reports rather than its own
    // paraphrase of it. Rewritten in place with the reason rather than quietly relaxed, under
    // discipline rule 9: what may not change is that the mutant for the pattern this case
    // closes still makes it go red.
    // `admitReturnedPages` refuses it, so what arrives is `paginator_exceeded_bound`'s own
    // detail. The harness's version of this check never existed in production's words.
    assert.lengthOf(problems, 1)
    assert.include(problems[0]!, 'returned 3 pages, past the 1 it was asked for')
  })

  test('a paginator that answers an aborted signal with pages is caught', async ({ assert }) => {
    const pages = textPages(['one', 'two'])
    const problems = await checkDocumentPaginatorBehavior({
      paginator: {
        contractVersion: 1,
        paginate: async ({ maxPages }) => ({ pages: pages.slice(0, maxPages) }),
      },
      sample: { ...SAMPLE, expectPages: 2 },
    })
    assert.lengthOf(problems, 1)
    assert.include(problems[0]!, 'already-aborted signal')
  })
})
