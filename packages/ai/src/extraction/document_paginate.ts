import type {
  DocumentPage,
  DocumentPaginator,
  PaginatedDocument,
} from '../config/document_paginator.js'
import { runHostCallback, type HostCallFailure } from '../runtime/host_deadline.js'
import type { AIDocumentsConfig } from '../config/define_config.js'
import {
  DEFAULT_AI_MAX_DOCUMENT_PAGES,
  DEFAULT_AI_MAX_PAGE_CHARS,
  DEFAULT_AI_MAX_DOCUMENT_CHARS,
  DEFAULT_AI_DOCUMENT_PAGINATE_TIMEOUT_MS,
} from '../config/constants.js'

/**
 * Running the host's document paginator, on a leash.
 *
 * The seam is a contract because reading a PDF means a PDF parser, and this
 * package is not acquiring one. What lives here is the half that cannot be
 * delegated: executing somebody else's code inside a request without letting it
 * decide how long the request lasts, and refusing to believe what it hands back.
 *
 * The same two properties `image_prepare.ts` exists for, and they were learned
 * there rather than reasoned out here:
 *
 * A deadline that only cancels is not a deadline. A paginator that ignores its
 * `AbortSignal` and renders on would hold the request, the reservation and the
 * connection for as long as it liked, so the wait is RACED against the deadline
 * rather than delegated to it.
 *
 * Everything coming back is `unknown`, and here it is upstream of a bill twice
 * over: every page is prompt, and an image page is priced by area. A paginator
 * that ignores `maxPages` and returns three hundred of them would have walked
 * straight through the bound the caller set, so the count is re-checked on the
 * way out. So is the text, per page and in total, because "one page" is a claim
 * about structure and not about size: a single page holding four megabytes of
 * extracted text is a prompt nobody meant to send.
 *
 * The one thing NOT re-validated here is the image pages' format. That is
 * deliberate: they go on to the image rail, which proves the media type from the
 * leading bytes, bounds the size and runs the host's preparer. Checking it twice
 * in two places is how the two checks drift apart.
 */

/** The bounds a pagination runs under. Resolved from config by the caller. */
export interface DocumentPaginateSettings {
  /** The most pages to accept. Passed to the paginator AND enforced on its answer. */
  readonly maxPages: number
  /** The most characters one text page may carry. */
  readonly maxPageChars: number
  /** The most characters the whole document may contribute. */
  readonly maxDocumentChars: number
  /** Deadline for the paginator, in ms. */
  readonly paginateTimeoutMs: number
}

/**
 * The resolved bounds. Defaults applied here rather than at each read site, so
 * one place decides them and `validate_config` has already refused anything out
 * of range: a number that reached this function is a number a host wrote and a
 * boot accepted, never one quietly replaced by ours.
 */
export function resolveDocumentSettings(
  documents: AIDocumentsConfig | undefined
): DocumentPaginateSettings {
  return {
    maxPages: documents?.maxPages ?? DEFAULT_AI_MAX_DOCUMENT_PAGES,
    maxPageChars: documents?.maxPageChars ?? DEFAULT_AI_MAX_PAGE_CHARS,
    maxDocumentChars: documents?.maxDocumentChars ?? DEFAULT_AI_MAX_DOCUMENT_CHARS,
    paginateTimeoutMs: documents?.paginateTimeoutMs ?? DEFAULT_AI_DOCUMENT_PAGINATE_TIMEOUT_MS,
  }
}

/** Why a pagination was refused. Metadata only: never a page's content. */
export type DocumentPaginateRejectReason =
  | 'paginator_not_configured'
  // The caller went away while the paginator was running. ITS OWN MEMBER, because
  // `paginator_failed` was the answer for this too and a paginator that was working
  // fine then read as the failing one. This union is CLOSED, so the addition is a
  // compile error at every reader until each has decided what to do with it.
  | 'request_aborted'
  | 'paginator_timeout'
  | 'paginator_failed'
  | 'paginator_returned_junk'
  | 'paginator_exceeded_bound'

/**
 * What came of paginating one document. A discriminated union rather than a
 * `PaginatedDocument` with an optional error, so a caller cannot read the pages
 * of a refusal.
 */
export type DocumentPaginateOutcome =
  | {
      readonly ok: true
      readonly pages: readonly DocumentPage[]
      /** What the paginator said the document holds, when it said anything. */
      readonly totalPages: number | null
    }
  | { readonly ok: false; readonly reason: DocumentPaginateRejectReason; readonly detail: string }

/**
 * Split one document into pages through the host's paginator.
 *
 * There is no no-paginator path, and that is the difference from
 * `prepareImage`. An unprepared image is still an image: the bytes go as
 * uploaded and the model can read them. An unpaginated PDF is a blob this
 * package cannot open at all, so the honest answer is a refusal naming the
 * missing seam rather than a best effort that sends a header to a model.
 */
export async function paginateDocument(options: {
  readonly bytes: Uint8Array
  readonly mediaType: string
  readonly settings: DocumentPaginateSettings
  readonly paginator?: DocumentPaginator | undefined
  readonly signal: AbortSignal
}): Promise<DocumentPaginateOutcome> {
  const { bytes, mediaType, settings, paginator, signal } = options

  if (paginator === undefined) {
    return refuse(
      'paginator_not_configured',
      `a ${mediaType} document needs config.ai.documents.paginator to turn it into pages; ` +
        `this package does not parse documents itself and will not guess at one`
    )
  }

  const call = await runHostCallback({
    parent: signal,
    timeoutMs: settings.paginateTimeoutMs,
    label: 'the document paginator',
    work: (deadline) =>
      paginator.paginate({
        bytes,
        mediaType,
        maxPages: settings.maxPages,
        signal: deadline,
      }),
  })
  if (!call.ok) return refuse(PAGE_REASON_BY_CAUSE[call.cause], call.detail)
  return admitReturnedPages(call.value, settings)
}

/**
 * Why pagination was refused, per cause, total over {@link HostCallFailure}.
 *
 * The same correction `image_prepare.ts` carries, one seam over and from the same
 * copied comment: this site also read both signals and also answered
 * `paginator_failed` for the abort and the throw alike, so the separation it
 * claimed existed only in the sentence. A paginator that was working fine read as
 * the failing one on every counter.
 */
const PAGE_REASON_BY_CAUSE: Record<HostCallFailure, DocumentPaginateRejectReason> = {
  caller_aborted: 'request_aborted',
  seam_deadline: 'paginator_timeout',
  seam_threw: 'paginator_failed',
}

/**
 * Believe nothing that crosses back over the seam.
 *
 * Order matters: the page COUNT first, because it is the cheapest check and the
 * one that bounds all the work below it, then each page's shape, then the
 * running character total. Validating pages before counting them would mean
 * walking three hundred of them to discover there were three hundred.
 */
function admitReturnedPages(
  returned: unknown,
  settings: DocumentPaginateSettings
): DocumentPaginateOutcome {
  if (typeof returned !== 'object' || returned === null) {
    return refuse(
      'paginator_returned_junk',
      'the document paginator resolved with something that is not a PaginatedDocument'
    )
  }
  const candidate = returned as Partial<PaginatedDocument>
  const pages = candidate.pages
  if (!Array.isArray(pages)) {
    return refuse('paginator_returned_junk', 'the document paginator returned no pages array')
  }
  if (pages.length === 0) {
    // Not the same as junk, and worth its own sentence: a document that paginated
    // to nothing is a document the model would be asked about with no content at
    // all, which is a paid call whose answer can only be invented.
    return refuse(
      'paginator_returned_junk',
      'the document paginator returned zero pages, so there would be nothing to read'
    )
  }
  if (pages.length > settings.maxPages) {
    return refuse(
      'paginator_exceeded_bound',
      `the document paginator returned ${pages.length} pages, past the ${settings.maxPages} it ` +
        `was asked for; every page is prompt and an image page is priced by area`
    )
  }

  const admitted: DocumentPage[] = []
  let totalChars = 0
  for (const [index, page] of pages.entries()) {
    if (typeof page !== 'object' || page === null) {
      return refuse('paginator_returned_junk', `page ${index} is not an object`)
    }
    const kind = (page as { kind?: unknown }).kind
    if (kind === 'text') {
      const text = (page as { text?: unknown }).text
      if (typeof text !== 'string') {
        return refuse('paginator_returned_junk', `text page ${index} carries no string`)
      }
      if (text.length > settings.maxPageChars) {
        return refuse(
          'paginator_exceeded_bound',
          `text page ${index} is ${text.length} characters, past the ` +
            `${settings.maxPageChars}-character per-page bound`
        )
      }
      totalChars += text.length
      if (totalChars > settings.maxDocumentChars) {
        return refuse(
          'paginator_exceeded_bound',
          `the pages total more than the ${settings.maxDocumentChars}-character document bound ` +
            `by page ${index}`
        )
      }
      admitted.push({ kind: 'text', text })
      continue
    }
    if (kind === 'image') {
      const bytes = (page as { bytes?: unknown }).bytes
      const mediaType = (page as { mediaType?: unknown }).mediaType
      if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
        return refuse('paginator_returned_junk', `image page ${index} carries no bytes`)
      }
      if (typeof mediaType !== 'string' || mediaType.length === 0) {
        return refuse('paginator_returned_junk', `image page ${index} declares no media type`)
      }
      // The bytes are NOT proved here. They go to the image rail, which reads the
      // leading bytes, holds them to the per-image bound and runs the preparer.
      admitted.push({ kind: 'image', bytes, mediaType })
      continue
    }
    return refuse(
      'paginator_returned_junk',
      `page ${index} declares kind ${JSON.stringify(kind)}; only 'text' and 'image' exist`
    )
  }

  const declaredTotal = candidate.totalPages
  return {
    ok: true,
    pages: admitted,
    // Reported, never guessed. `admitted.length` would be a plausible-looking lie
    // whenever the document was longer than the bound, which is exactly the case
    // a caller needs this number for.
    totalPages:
      typeof declaredTotal === 'number' && Number.isInteger(declaredTotal) && declaredTotal > 0
        ? declaredTotal
        : null,
  }
}

/** A thrown value, as one short line. Never the stack, which can carry a path. */
function describe(error: unknown): string {
  if (error instanceof Error) return error.message
  return typeof error === 'string' ? error : 'a non-Error value'
}

function refuse(reason: DocumentPaginateRejectReason, detail: string): DocumentPaginateOutcome {
  return { ok: false, reason, detail }
}
