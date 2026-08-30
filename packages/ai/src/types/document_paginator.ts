/**
 * The host seam that turns a multi-page document into pages a model can read.
 *
 * A contract and not an implementation, for the same reason `ImagePreparer` is
 * one and with even less room for argument: reading a PDF well means a PDF
 * parser, and a PDF parser is one of the larger attack surfaces a program can
 * choose to own. This package has no native dependencies, no parser, and is
 * keeping it that way. **No PDF parser goes into this package, ever.** The host
 * installs whatever it already trusts — pdfium, poppler, a rendering service —
 * and the satellite keeps the parts that are bounds rather than parsing: how many
 * pages will be looked at, how much text is allowed through, and whether what
 * came back is what it claims to be.
 *
 * WHAT A PAGE IS, and the asymmetry is deliberate. A text page carries text. An
 * image page carries BYTES AND A MEDIA TYPE, and nothing else — no width, no
 * height, no promise about the format. That is not an oversight and it is not
 * laziness about the type: an image page is then admitted by the SAME image rail
 * every uploaded picture goes through, which proves the format from the leading
 * bytes, holds it to the configured per-image bound, and hands it to the host's
 * `ImagePreparer` for orientation and metadata. Asking the paginator to declare a
 * geometry would have created a second, weaker way for pixels to reach a model.
 * One rail, entered from two places.
 *
 * WHAT THIS SEAM MUST NOT BE USED TO DO: fetch. The bytes arrive already; a
 * paginator that dereferences a URL inside a document is doing SSRF on the
 * satellite's behalf, and the package's own fetch is pinned precisely so that
 * cannot happen. Render what you were given.
 */

/** The contract version this seam is at. A host declares it to opt into the compat check. */
export const DOCUMENT_PAGINATOR_CONTRACT_VERSION = 1

/** What the paginator is asked to do. A named-options object, so a field can be added later. */
export interface DocumentPaginateRequest {
  /** The document as uploaded, already inside the configured byte bound. */
  readonly bytes: Uint8Array
  /** The media type the caller declared for the document. */
  readonly mediaType: string
  /**
   * The most pages the caller will look at.
   *
   * Passed in rather than left to the implementation because it is the caller who
   * pays: every page is prompt, and an image page is priced by area. An
   * implementation that returns more than this has its answer refused, so
   * rendering them was wasted work — stop at this number.
   */
  readonly maxPages: number
  /**
   * The composed abort. It fires on the pagination deadline and on client
   * disconnect, and the implementation must stop work and release when it does.
   * Rendering a two-hundred-page PDF nobody is waiting for is how a box runs out
   * of memory under a retry storm.
   */
  readonly signal: AbortSignal
}

/**
 * One page. A discriminated union rather than an object with two optional halves,
 * so a consumer cannot read text off a page that carries pixels.
 */
export type DocumentPage =
  | { readonly kind: 'text'; readonly text: string }
  | {
      readonly kind: 'image'
      readonly bytes: Uint8Array
      /**
       * What the bytes are. Checked against the leading bytes by the image rail,
       * so a wrong answer here is refused rather than believed.
       */
      readonly mediaType: string
    }

/** What the paginator hands back. */
export interface PaginatedDocument {
  /** The pages, in reading order, at most `maxPages` of them. */
  readonly pages: readonly DocumentPage[]
  /**
   * How many pages the document actually has, when the implementation knows.
   *
   * Optional because not every format makes it cheap to answer, and useful
   * because it is the only way a caller can tell "this document has three pages"
   * from "this document has three hundred and you are reading the first three".
   * The satellite reports it; it never guesses it.
   */
  readonly totalPages?: number | undefined
}

/**
 * The seam itself. Versioned and run with a deadline, like every host callback
 * this package executes, so a paginator that hangs fails the request rather than
 * holding a reservation open for the length of its TTL.
 */
export interface DocumentPaginator {
  /**
   * The contract version this paginator was built against. Absent registers with
   * a one-time "unversioned" warning, never a failure.
   */
  readonly contractVersion?: number | undefined
  paginate(request: DocumentPaginateRequest): Promise<PaginatedDocument>
}
