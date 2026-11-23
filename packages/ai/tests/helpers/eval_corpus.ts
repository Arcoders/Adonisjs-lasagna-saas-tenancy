import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import {
  admitImageBytes,
  admitPreparedPart,
  readImageDimensions,
  imageDigest,
} from '../../src/images/image_gate.js'
import { resolveVisionSettings } from '../../src/images/image_gate.js'
import type { AdmittedImagePart } from '../../src/images/image_gate.js'
import type { EvalComparison } from '../../src/testing/eval_score.js'

/**
 * Loading the evaluation corpus, and deciding whether there is one.
 *
 * The split on disk is the benchmarks split, for the same reason: what a human
 * decided is tracked, what a machine produced is not.
 *
 *   expected/*.json   TRACKED. The right answer, reviewed, in code review.
 *   expected/floors.json  TRACKED. The bar each family has to clear.
 *   golden/           GIT-IGNORED. The documents themselves.
 *
 * The documents are ignored because they are somebody's invoices. A corpus worth
 * scoring against is made of real papers with real names and real amounts on
 * them, and a public repository is the last place those belong. The consequence
 * is stated rather than hidden: this tier can only ever run where the corpus is,
 * so its green in a fork's CI means "skipped", and `REQUIRE_EVAL_SET=1` is what a
 * job that owns a corpus sets to make that green mean something.
 *
 * Everything read off disk is rebuilt field by field from `unknown`. These files
 * are hand-written, so the realistic failure is a typo, and a typo that reaches
 * the scorer as `undefined` scores as a model failure: it would report the model
 * missing a field that the expectation forgot to state.
 */

const EVALS_ROOT = new URL('../@integration/evals/', import.meta.url)
const EXPECTED_DIR = fileURLToPath(new URL('expected/', EVALS_ROOT))
const GOLDEN_DIR = fileURLToPath(new URL('golden/', EVALS_ROOT))

/** The bar one family has to clear. Declared by whoever owns the corpus, never by us. */
export interface EvalFloor {
  readonly minPrecision: number
  readonly minRecall: number
}

/** One document, its expected answer, and the file that holds it. */
export interface EvalCase {
  /** The expectation file's base name, used in failure messages. */
  readonly name: string
  readonly family: string
  readonly schema: string
  /** The document file, resolved under `golden/`. */
  readonly documentPath: string
  readonly value: unknown
  readonly comparisons: Readonly<Record<string, EvalComparison>> | undefined
}

/** What the tier found on disk. */
export type EvalCorpus =
  | {
      readonly ready: true
      readonly cases: readonly EvalCase[]
      readonly floors: ReadonlyMap<string, EvalFloor>
    }
  | { readonly ready: false; readonly reason: string }

/**
 * Read the corpus, or say why there is none.
 *
 * "No corpus" is a skip and "a broken corpus" is a failure, and the two are kept
 * apart deliberately. A missing directory is the normal state of a machine that
 * does not own the documents; a malformed expectation is a mistake somebody made
 * and wants to hear about, and reporting it as "no corpus" would hide it behind
 * the same skip that CI already tolerates.
 */
export function loadEvalCorpus(): EvalCorpus {
  if (!existsSync(EXPECTED_DIR)) {
    return { ready: false, reason: `no expectations directory at ${EXPECTED_DIR}` }
  }
  if (!existsSync(GOLDEN_DIR)) {
    return { ready: false, reason: `no golden-set directory at ${GOLDEN_DIR}` }
  }

  const files = readdirSync(EXPECTED_DIR)
    .filter((file) => file.endsWith('.json') && file !== 'floors.json')
    .sort()
  if (files.length === 0) {
    return { ready: false, reason: `no expectation files in ${EXPECTED_DIR}` }
  }

  const cases = files.map((file) => readCase(join(EXPECTED_DIR, file), file))
  const floors = readFloors()

  // Fail-closed on an unfloored family. A family that is scored but not asserted
  // makes the tier a report rather than a gate, and a report cannot go red: the
  // run would pass having watched a model get worse.
  const missing = [...new Set(cases.map((c) => c.family))].filter((f) => !floors.has(f))
  if (missing.length > 0) {
    throw new Error(
      `eval corpus: no floor declared for family ${missing.map((f) => `"${f}"`).join(', ')}. ` +
        `Every family in the corpus needs a minPrecision and a minRecall in ` +
        `expected/floors.json; a family that is scored but never asserted turns this ` +
        `tier into a report that cannot fail.`
    )
  }

  return { ready: true, cases, floors }
}

/** Read and rebuild one expectation file. */
function readCase(path: string, name: string): EvalCase {
  const raw: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error(`eval corpus: ${name} must contain a JSON object`)
  }
  const record = raw as Record<string, unknown>

  const document = requireString(record.document, `${name}.document`)
  const family = requireString(record.family, `${name}.family`)
  const schema = requireString(record.schema, `${name}.schema`)
  if (!Object.hasOwn(record, 'value')) {
    throw new Error(
      `eval corpus: ${name} declares no "value"; an absent expectation is not an empty one`
    )
  }

  // The document name is joined, never interpolated into a path that could leave
  // the directory: these files are hand-written and a stray `../` would read
  // whatever it names.
  if (document.includes('/') || document.includes('\\') || document.includes('..')) {
    throw new Error(
      `eval corpus: ${name}.document must be a plain file name inside golden/, got "${document}"`
    )
  }
  const documentPath = join(GOLDEN_DIR, document)
  if (!existsSync(documentPath)) {
    throw new Error(
      `eval corpus: ${name} names the document "${document}", which is not in golden/. ` +
        `The expectations are tracked and the documents are not, so a reviewed expectation ` +
        `outliving its file is the normal way this drifts.`
    )
  }

  return {
    name,
    family,
    schema,
    documentPath,
    value: record.value,
    comparisons: readComparisons(record.comparisons, name),
  }
}

function readComparisons(
  raw: unknown,
  name: string
): Readonly<Record<string, EvalComparison>> | undefined {
  if (raw === undefined) return undefined
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error(`eval corpus: ${name}.comparisons must be an object of path -> comparison`)
  }
  const out: Record<string, EvalComparison> = {}
  for (const [path, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value !== 'exact' && value !== 'normalized') {
      throw new Error(
        `eval corpus: ${name}.comparisons["${path}"] must be "exact" or "normalized", got ` +
          `${JSON.stringify(value)}. There is no third mode on purpose.`
      )
    }
    out[path] = value
  }
  return out
}

function readFloors(): ReadonlyMap<string, EvalFloor> {
  const path = join(EXPECTED_DIR, 'floors.json')
  if (!existsSync(path)) return new Map()
  const raw: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('eval corpus: floors.json must contain a JSON object of family -> floor')
  }
  const out = new Map<string, EvalFloor>()
  for (const [family, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new Error(`eval corpus: floors.json["${family}"] must be an object`)
    }
    const floor = value as Record<string, unknown>
    out.set(family, {
      minPrecision: requireRatio(floor.minPrecision, `floors.json["${family}"].minPrecision`),
      minRecall: requireRatio(floor.minRecall, `floors.json["${family}"].minRecall`),
    })
  }
  return out
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`eval corpus: ${field} must be a non-empty string`)
  }
  return value
}

function requireRatio(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(
      `eval corpus: ${field} must be a number between 0 and 1, got ${JSON.stringify(value)}`
    )
  }
  return value
}

/** Media types this tier reads off disk, by extension. The bytes are still proved. */
const IMAGE_EXTENSIONS = new Map([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.gif', 'image/gif'],
])

/** A document as the turn builder wants it: text, pictures, or both. */
export interface EvalDocument {
  readonly text: string | undefined
  readonly images: readonly AdmittedImagePart[]
}

/**
 * Read one document off disk.
 *
 * An image goes through the SAME admission the controller runs, so a corpus file
 * whose extension lies about its bytes is refused here exactly as a request would
 * be. Extensions decide only which media type is DECLARED; `admitImageBytes`
 * decides what it actually is, and disagreement is an error.
 */
export function readEvalDocument(documentPath: string): EvalDocument {
  const dot = documentPath.lastIndexOf('.')
  const extension = dot < 0 ? '' : documentPath.slice(dot).toLowerCase()
  const declared = IMAGE_EXTENSIONS.get(extension)
  if (declared === undefined) {
    return { text: readFileSync(documentPath, 'utf8'), images: [] }
  }

  const bytes = new Uint8Array(readFileSync(documentPath))
  const settings = resolveVisionSettings(undefined)
  const admission = admitImageBytes({ bytes, declaredMediaType: declared, settings })
  if (!admission.ok) {
    throw new Error(
      `eval corpus: ${documentPath} was refused by the image gate: ${admission.detail}`
    )
  }
  const dimensions = readImageDimensions(bytes, admission.mediaType)
  if (dimensions === null) {
    throw new Error(`eval corpus: ${documentPath} has no readable geometry`)
  }
  // M1. The second half of the admission, and adding it is what makes the claim in this function's
  // docblock TRUE rather than nearly true: it already said an image "goes through the SAME
  // admission the controller runs", and before M1 that was `admitImageBytes` alone while the
  // controller also ran a geometry test. Now the one function is both, so a corpus file past a
  // pixel ceiling is refused here exactly as a request would be, and the branded part is what
  // `buildExtractTurns` takes.
  const admitted = admitPreparedPart({
    image: {
      kind: 'image',
      mediaType: admission.mediaType,
      bytes,
      width: dimensions.width,
      height: dimensions.height,
      digest: imageDigest(bytes),
    },
    settings,
    sofar: [],
  })
  if (!admitted.ok) {
    throw new Error(
      `eval corpus: ${documentPath} was refused by the image admission: ${admitted.detail}`
    )
  }
  return { text: undefined, images: [admitted.part] }
}
