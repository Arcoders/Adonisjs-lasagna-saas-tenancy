import type { ExtractSchema } from '../../../src/extraction/extract_schema.js'

/**
 * The schemas the corpus is scored against, by the name each expectation file
 * uses in its `schema` field.
 *
 * TRACKED, and deliberately so, even though the documents next to it are not. A
 * `.ts` file under `tests/` is typechecked by the package's own tsconfig, so a
 * git-ignored one would be checked on the maintainer's machine and invisible to
 * CI: a broken import in it would be a local-only red and a silent pass
 * everywhere else. Data can be ignored; code that has to compile cannot.
 *
 * The one below is an example, not a taxonomy. Whoever owns a corpus replaces or
 * extends this map with the schemas their documents are actually read with; the
 * package has no opinion about what an invoice is, here or anywhere else.
 */
export const EVAL_SCHEMAS: Readonly<Record<string, ExtractSchema>> = {
  invoice: {
    name: 'invoice',
    description: 'The header and line items of a supplier invoice',
    schema: {
      type: 'object',
      properties: {
        supplier: { type: 'string' },
        invoiceNumber: { type: 'string' },
        issuedOn: { type: 'string' },
        // Marked `x-exact`, so it travels as a string and is compared digit for
        // digit. This is the mark the whole numeric-fidelity axis exists for: a
        // total that arrives as a JSON number has already lost its cents in the
        // parse, and no scorer can get them back.
        total: { 'type': 'string', 'x-exact': true },
        lines: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              quantity: { 'type': 'string', 'x-exact': true },
              amount: { 'type': 'string', 'x-exact': true },
            },
          },
        },
      },
    },
  },
}
