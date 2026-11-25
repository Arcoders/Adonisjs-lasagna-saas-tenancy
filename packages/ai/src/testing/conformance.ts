import type { AIProviderContract } from '../config/ai_provider_contract.js'
import type { AIEmbeddingProviderContract } from '../config/ai_embedding_contract.js'
import type { ImagePreparer, PreparedImage } from '../config/image_preparer.js'
import {
  DOCUMENT_PAGINATOR_CONTRACT_VERSION,
  type DocumentPage,
  type DocumentPaginator,
  type PaginatedDocument,
} from '../config/document_paginator.js'
import { IMAGE_PREPARER_CONTRACT_VERSION } from '../config/image_preparer.js'
import type { OutputParser } from '../config/output_parser.js'
import { OUTPUT_PARSER_CONTRACT_VERSION } from '../config/output_parser.js'
import type { ModelCatalogResolver } from '../config/model_catalog.js'
import { MODEL_CATALOG_CONTRACT_VERSION } from '../config/model_catalog.js'
import { admitModelCatalog } from '../egress/model_catalog.js'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import {
  BUILTIN_AI_IMAGE_SIGNATURES,
  compareDeclaredGeometry,
  matchImageSignature,
} from '../images/image_gate.js'

/**
 * A pure conformance check every AI provider must pass, shipped so satellite
 * authors can gate their own provider in a unit spec: assert the returned list
 * is empty. It checks the load-bearing shape (a name, the streaming capability
 * the registry gates on, and the two required methods) without a network.
 *
 * Tool / function calling (`capabilities.tools`) is an OPTIONAL capability that
 * adds no new required method: a provider serves tools through the same
 * `stream()`, so this only type-checks the flag when present. A provider that
 * omits it (or sets it `false`) is conformant and simply serves no tools.
 */
export function checkAIProviderConformance(provider: AIProviderContract): string[] {
  const problems: string[] = []
  if (typeof provider.name !== 'string' || provider.name.length === 0) {
    problems.push('provider.name must be a non-empty string')
  }
  if (provider.capabilities?.streaming !== true) {
    problems.push(
      'provider.capabilities.streaming must be true (the registry presence gate rejects otherwise)'
    )
  }
  if (
    provider.capabilities?.tools !== undefined &&
    typeof provider.capabilities.tools !== 'boolean'
  ) {
    problems.push('provider.capabilities.tools, when present, must be a boolean')
  }
  if (typeof provider.verifyConfig !== 'function') {
    problems.push('provider.verifyConfig must be a function')
  }
  if (typeof provider.stream !== 'function') {
    problems.push('provider.stream must be a function')
  }
  return problems
}

/**
 * The embedding-provider mirror of {@link checkAIProviderConformance}: the
 * load-bearing shape (a name, the embedding capability, and the two required
 * methods) without a network, so a satellite author can gate a custom
 * embedding backend in a unit spec by asserting the returned list is empty.
 */
export function checkAIEmbeddingProviderConformance(
  provider: AIEmbeddingProviderContract
): string[] {
  const problems: string[] = []
  if (typeof provider.name !== 'string' || provider.name.length === 0) {
    problems.push('provider.name must be a non-empty string')
  }
  if (provider.capabilities?.embedding !== true) {
    problems.push('provider.capabilities.embedding must be true')
  }
  if (typeof provider.verifyConfig !== 'function') {
    problems.push('provider.verifyConfig must be a function')
  }
  if (typeof provider.embed !== 'function') {
    problems.push('provider.embed must be a function')
  }
  return problems
}

/**
 * The shape half of the image-preparer contract, checked without an image: the
 * method is there and the declared contract version is one this package knows.
 *
 * A version NEWER than ours is a problem rather than a courtesy warning. It means
 * the preparer was written against a contract this build has never seen, and the
 * one thing a satellite must not do with a seam it does not understand is call
 * it and believe the answer.
 *
 * See {@link checkImagePreparerBehavior} for the half that matters more. A
 * preparer can pass everything here and still return a sideways document.
 */
export function checkImagePreparerConformance(preparer: ImagePreparer): string[] {
  const problems: string[] = []
  if (typeof preparer !== 'object' || preparer === null) {
    return ['preparer must be an object with a prepare() method']
  }
  if (typeof preparer.prepare !== 'function') {
    problems.push(
      'preparer.prepare must be a function ({ bytes, mediaType, signal }) => Promise<PreparedImage>'
    )
  }
  const version = preparer.contractVersion
  if (version !== undefined) {
    if (!Number.isInteger(version) || version < 0) {
      problems.push('preparer.contractVersion, when declared, must be a non-negative integer')
    } else if (version > IMAGE_PREPARER_CONTRACT_VERSION) {
      problems.push(
        `preparer.contractVersion ${version} is newer than this package's ` +
          `${IMAGE_PREPARER_CONTRACT_VERSION}; upgrade the satellite rather than calling a seam it cannot read`
      )
    }
  }
  return problems
}

/**
 * The shape half for a document paginator: is this object the seam it claims to
 * be, and is its declared version one this satellite can read.
 *
 * Synchronous and cheap, so a host can call it at boot beside the config it just
 * wrote, before any document exists to try it on.
 */
export function checkDocumentPaginatorConformance(paginator: DocumentPaginator): string[] {
  const problems: string[] = []
  if (typeof paginator !== 'object' || paginator === null) {
    return ['paginator must be an object with a paginate() method']
  }
  if (typeof paginator.paginate !== 'function') {
    problems.push(
      'paginator.paginate must be a function ' +
        '({ bytes, mediaType, maxPages, signal }) => Promise<PaginatedDocument>'
    )
  }
  const version = paginator.contractVersion
  if (version !== undefined) {
    if (!Number.isInteger(version) || version < 0) {
      problems.push('paginator.contractVersion, when declared, must be a non-negative integer')
    } else if (version > DOCUMENT_PAGINATOR_CONTRACT_VERSION) {
      problems.push(
        `paginator.contractVersion ${version} is newer than this package's ` +
          `${DOCUMENT_PAGINATOR_CONTRACT_VERSION}; upgrade the satellite rather than calling a seam it cannot read`
      )
    }
  }
  return problems
}

/** The document a behavioral conformance run is given to work with. */
export interface DocumentPaginatorFixtures {
  readonly paginator: DocumentPaginator
  /**
   * A multi-page document the paginator is expected to read, and how many pages
   * it holds. Required, because a behavioral suite with nothing to paginate would
   * return an empty problem list having verified nothing.
   *
   * `expectPages` is what makes the `maxPages` check real: without knowing the
   * document is longer than the bound, a paginator that ignores the bound and one
   * that simply had fewer pages look identical.
   */
  readonly sample: {
    readonly bytes: Uint8Array
    readonly mediaType: string
    /** How many pages this document actually has. Must be at least 2. */
    readonly expectPages: number
  }
}

/**
 * The behavioral half: hand the paginator a real document and check what comes
 * back.
 *
 * Every assertion corresponds to a way a working-looking paginator costs money or
 * loses meaning with no sign of it:
 *
 *  - `maxPages` ignored is a bill for a fifty-page contract somebody meant to
 *    read one page of. It is checked by asking for ONE page of a document known
 *    to have more, which is the only version of this check that can fail.
 *  - Pages that do not come back the same way twice make "page 3" meaningless
 *    downstream. What is checked is that the same bytes paginate the same way, by
 *    comparing the ANSWER and not its type tag: knowing the correct order is
 *    impossible from here, and detecting that two runs DISAGREE about it is
 *    trivial from the values already in hand.
 *  - A signal ignored means a disconnected client's document keeps rendering.
 *
 * Async, because none of that can be established by looking at the object.
 */
export async function checkDocumentPaginatorBehavior(
  fixtures: DocumentPaginatorFixtures
): Promise<string[]> {
  const { paginator, sample } = fixtures
  const problems: string[] = [...checkDocumentPaginatorConformance(paginator)]
  if (problems.length > 0) return problems

  if (!Number.isInteger(sample.expectPages) || sample.expectPages < 2) {
    return [
      'fixtures.sample.expectPages must be at least 2: a one-page document cannot demonstrate ' +
        'that maxPages is honoured, and a suite that cannot fail is not a suite',
    ]
  }

  const full = await paginateOrExplain(paginator, sample, sample.expectPages, problems, 'full')
  if (full !== null) {
    if (full.pages.length !== sample.expectPages) {
      problems.push(
        `paginating with maxPages=${sample.expectPages} returned ${full.pages.length} pages; ` +
          `the fixture says the document has ${sample.expectPages}`
      )
    }
    for (const [index, page] of full.pages.entries()) {
      problems.push(...checkPageShape(page, index))
    }

    // Determinism. Two runs of the same bytes must agree, or nothing downstream
    // can rely on "page 3" meaning the same thing twice.
    const again = await paginateOrExplain(paginator, sample, sample.expectPages, problems, 'repeat')
    if (again !== null && !samePages(full.pages, again.pages)) {
      problems.push(
        'paginating the same document twice produced different pages; order and count must be ' +
          'deterministic or "page 3" means nothing'
      )
    }
  }

  // The bound, asked for in the one way that can fail.
  const bounded = await paginateOrExplain(paginator, sample, 1, problems, 'bounded')
  if (bounded !== null && bounded.pages.length > 1) {
    problems.push(
      `paginating with maxPages=1 returned ${bounded.pages.length} pages; every page is prompt ` +
        `and an image page is priced by area, so the bound is a bound on money`
    )
  }

  // The signal. An already-aborted request must not come back with work done.
  const aborted = AbortSignal.abort()
  try {
    const ignored = await paginator.paginate({
      bytes: sample.bytes,
      mediaType: sample.mediaType,
      maxPages: sample.expectPages,
      signal: aborted,
    })
    if (Array.isArray(ignored?.pages) && ignored.pages.length > 0) {
      problems.push(
        'paginate() resolved with pages for an already-aborted signal; a disconnected client ' +
          'must stop the work, not merely be ignored by it'
      )
    }
  } catch {
    // Throwing on an aborted signal is the correct behaviour.
  }

  return problems
}

/** One returned page, checked against the union the contract declares. */
function checkPageShape(page: DocumentPage, index: number): string[] {
  if (typeof page !== 'object' || page === null) return [`page ${index} is not an object`]
  if (page.kind === 'text') {
    return typeof page.text === 'string' ? [] : [`text page ${index} carries no string`]
  }
  if (page.kind === 'image') {
    const problems: string[] = []
    if (!(page.bytes instanceof Uint8Array) || page.bytes.length === 0) {
      problems.push(`image page ${index} carries no bytes`)
    }
    if (typeof page.mediaType !== 'string' || page.mediaType.length === 0) {
      problems.push(`image page ${index} declares no media type`)
    }
    return problems
  }
  const kind = (page as { kind?: unknown }).kind
  return [`page ${index} declares kind ${JSON.stringify(kind)}; only text and image exist`]
}

/**
 * Two runs agree on the pages they returned, in sequence.
 *
 * K4 (D12-I4). `samePageShapes` compared `page.kind` and the length and nothing else, which for a
 * homogeneous document, the normal case for a text-extracted or a rasterised PDF, degrades to a
 * page COUNT comparison: five text pages in a different order every run reported nothing. The
 * values were already in hand at the call site, so comparing them is not a new capability.
 *
 * THE SWITCH HAS NO `default:` ARM AND THE CALLBACK CARRIES A RETURN ANNOTATION, and the second
 * half is part of the mechanism rather than a formatting choice. Written the natural way,
 * `left.every((page, index) => …)`, the callback's return type is INFERRED, a third `DocumentPage`
 * kind falls out of the switch as `undefined`, and the outer `: boolean` annotation does not reach
 * in to stop it; `12-conformance-and-guards.md` section 4 records the probe that separates the two
 * cases, compiled with this repository's own `tsc`. Written as below the same third kind is
 * `TS2366`. A default arm would absorb a new member and compare it as silently equal, which is the
 * trap this is the opposite of.
 *
 * IMAGE BYTES ARE DELIBERATELY NOT COMPARED. A rasteriser is not bit-reproducible under encoder
 * timestamps and antialiasing, so byte identity would false-fail an honest paginator whose pages
 * are the same pages. The length, the media type and the position are what a second run can be
 * held to.
 *
 * What this does NOT make impossible, in the invariant's own words: a future author writing a
 * shallower comparison. No construct in the catalogue can decide "this comparison is strong
 * enough", and this rail ships no scan that pretends to. What it buys is that the predicate reads
 * the fields the contract declares.
 */
function samePages(left: readonly DocumentPage[], right: readonly DocumentPage[]): boolean {
  if (left.length !== right.length) return false
  return left.every((page, index): boolean => {
    const other = right[index]
    if (other === undefined) return false
    switch (page.kind) {
      case 'text':
        return other.kind === 'text' && other.text === page.text
      case 'image':
        return (
          other.kind === 'image' &&
          other.mediaType === page.mediaType &&
          other.bytes.length === page.bytes.length
        )
    }
  })
}

async function paginateOrExplain(
  paginator: DocumentPaginator,
  sample: DocumentPaginatorFixtures['sample'],
  maxPages: number,
  problems: string[],
  label: string
): Promise<PaginatedDocument | null> {
  try {
    const result = await paginator.paginate({
      bytes: sample.bytes,
      mediaType: sample.mediaType,
      maxPages,
      signal: new AbortController().signal,
    })
    if (typeof result !== 'object' || result === null || !Array.isArray(result.pages)) {
      problems.push(
        `the ${label} pagination resolved with something that is not a PaginatedDocument`
      )
      return null
    }
    return result
  } catch (error) {
    problems.push(
      `the ${label} pagination threw: ${error instanceof Error ? error.message : 'a non-Error value'}`
    )
    return null
  }
}

/** The images a behavioral conformance run is given to work with. */
export interface ImagePreparerFixtures {
  readonly preparer: ImagePreparer
  /**
   * Any image the preparer is expected to accept. Required, because a behavioral
   * suite with nothing to prepare would return an empty problem list having
   * verified nothing, and a green gate over an unread file is the worst result
   * available.
   */
  readonly sample: { readonly bytes: Uint8Array; readonly mediaType: string }
  /**
   * A photograph stored sideways with an EXIF orientation flag, and the size it
   * must come back as. Optional, and leaving it out leaves the rule that matters
   * most unverified: the type does not force it because not every host has a
   * rotated sample to hand, and a suite that refused to run is a suite nobody
   * runs. Supply one.
   */
  readonly rotated?: {
    readonly bytes: Uint8Array
    readonly mediaType: string
    readonly expectWidth: number
    readonly expectHeight: number
  }
}

/**
 * The behavioral half: hand the preparer a real image and check what comes back.
 *
 * Every assertion here corresponds to a way a working-looking preparer damages
 * something downstream and gives no sign of it. Dimensions that disagree with the
 * bytes mis-price the request. EXIF left in place ships the tenant's GPS
 * coordinates to a model vendor. An orientation flag not applied sends a
 * sideways document and produces a fluent, confident, wrong reading. A signal
 * ignored means a disconnected client's image keeps decoding.
 *
 * Async, unlike the two provider suites, because none of that can be established
 * by looking at the object.
 */
export async function checkImagePreparerBehavior(
  fixtures: ImagePreparerFixtures
): Promise<string[]> {
  const { preparer, sample, rotated } = fixtures
  const problems: string[] = [...checkImagePreparerConformance(preparer)]
  if (problems.length > 0) return problems

  const prepared = await prepareOrExplain(preparer, sample, problems, 'sample')
  if (prepared !== null) {
    problems.push(...checkPreparedShape(prepared, 'sample'))
    problems.push(...checkMetadataStripped(prepared))
  }

  if (rotated !== undefined) {
    const turned = await prepareOrExplain(preparer, rotated, problems, 'rotated')
    if (turned !== null) {
      problems.push(...checkPreparedShape(turned, 'rotated'))
      if (turned.width !== rotated.expectWidth || turned.height !== rotated.expectHeight) {
        problems.push(
          `the rotated sample came back ${turned.width}x${turned.height} instead of ` +
            `${rotated.expectWidth}x${rotated.expectHeight}: the EXIF orientation was not applied ` +
            `before the metadata was stripped, so the model will read a sideways document`
        )
      }
    }
  }

  problems.push(...(await checkAbortHonored(preparer, sample)))
  return problems
}

async function prepareOrExplain(
  preparer: ImagePreparer,
  image: { readonly bytes: Uint8Array; readonly mediaType: string },
  problems: string[],
  label: string
): Promise<PreparedImage | null> {
  try {
    const result = await preparer.prepare({
      bytes: image.bytes,
      mediaType: image.mediaType,
      signal: new AbortController().signal,
    })
    if (typeof result !== 'object' || result === null) {
      problems.push(`the ${label} resolved with something that is not a PreparedImage`)
      return null
    }
    return result
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    problems.push(`the ${label} was rejected by the preparer: ${message}`)
    return null
  }
}

function checkPreparedShape(prepared: PreparedImage, label: string): string[] {
  const problems: string[] = []
  const bytes = prepared.bytes
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    problems.push(`the ${label} came back with no bytes`)
    return problems
  }
  if (!isPositive(prepared.width) || !isPositive(prepared.height)) {
    problems.push(
      `the ${label} came back without positive integer width and height, which the ` +
        `contract requires because an image with no area cannot be priced`
    )
  }
  const actual = matchImageSignature(bytes, BUILTIN_AI_IMAGE_SIGNATURES)
  if (actual === null) {
    problems.push(`the bytes the ${label} came back as match no known image format`)
    return problems
  }
  if (typeof prepared.mediaType === 'string' && prepared.mediaType.toLowerCase() !== actual) {
    problems.push(`the ${label} came back as ${actual} bytes while declaring ${prepared.mediaType}`)
  }
  // M2. THE SHARED COMPARATOR, and this call is the reason it exists: this harness and
  // `admitReturnedImage` each had their own comparison, except that production's was MISSING, so
  // the complete implementation was the one no request ever ran. One exported pure function with
  // the signature table as a parameter removes more duplication than the rewrite the first design
  // proposed, which was to have this harness call `prepareImage` and which could not work:
  // `checkAbortHonored` hands an already-aborted signal and would become structurally unable to
  // fail, `checkMetadataStripped` and the EXIF check need the returned `PreparedImage` that
  // `ImagePrepareOutcome` deliberately withholds on refusal, and `prepareImage` needs
  // `VisionSettings` this harness does not have. A multi-problem report and a first-refusal gate
  // are not interchangeable.
  //
  // THE TABLE IS THE BUILT-IN ONE, which is why the second pass is a no-op here and the verdict is
  // unchanged for a conforming preparer: for the harness the host table IS the built-in table.
  if (
    compareDeclaredGeometry({
      bytes,
      declared: { width: prepared.width, height: prepared.height },
      signatures: BUILTIN_AI_IMAGE_SIGNATURES,
    }) === 'mismatch'
  ) {
    problems.push(
      `the ${label} declared ${prepared.width}x${prepared.height} but its header says ` +
        `otherwise: the declared size is what the request is priced on, so the two disagreeing ` +
        `is a billing error, not a cosmetic one`
    )
  }
  return problems
}

/**
 * EXIF left in a returned JPEG, which is decidable by looking for the marker.
 * Worth its own check because the failure is silent and the consequence is not: a
 * document scan routinely carries the coordinates it was taken at, and stripping
 * it is the difference between sending a vendor a document and sending them a
 * document plus where the tenant's customer lives.
 */
function checkMetadataStripped(prepared: PreparedImage): string[] {
  const bytes = prepared.bytes
  if (!(bytes instanceof Uint8Array)) return []
  if (matchImageSignature(bytes, BUILTIN_AI_IMAGE_SIGNATURES) !== 'image/jpeg') return []
  const marker = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00] // 'Exif\0\0'
  const limit = Math.min(bytes.length, 65_536)
  for (let i = 0; i + marker.length <= limit; i++) {
    let hit = true
    for (const [j, element] of marker.entries()) {
      if (bytes[i + j] !== element) {
        hit = false
        break
      }
    }
    if (hit) {
      return [
        'the prepared JPEG still carries an EXIF block: apply the orientation, then strip ' +
          'the metadata, or the tenant ships location and device data to the model vendor',
      ]
    }
  }
  return []
}

/**
 * A preparer handed an already-aborted signal must not come back with an image.
 * The signal is the only lever the satellite has over work it did not write, and
 * a preparer that ignores it keeps a decoder running for a request that no longer
 * exists, which is how a box runs out of memory under a retry storm.
 */
async function checkAbortHonored(
  preparer: ImagePreparer,
  sample: { readonly bytes: Uint8Array; readonly mediaType: string }
): Promise<string[]> {
  const controller = new AbortController()
  controller.abort()
  try {
    await preparer.prepare({
      bytes: sample.bytes,
      mediaType: sample.mediaType,
      signal: controller.signal,
    })
    return [
      'the preparer resolved an image for an already-aborted signal: it must stop work and ' +
        'reject instead, or a disconnected client leaves a decoder running',
    ]
  } catch {
    return []
  }
}

function isPositive(value: number): boolean {
  return Number.isInteger(value) && value > 0
}

/**
 * The shape half for a host's `parseOutput`: an object with a `parse()` method
 * and, when it declares one, a contract version this build understands.
 *
 * A version NEWER than ours is a problem rather than a courtesy warning, for the
 * same reason it is on the image seam: the parser was written against a contract
 * this build has never seen, and the one thing a satellite must not do with a
 * seam it does not understand is call it and believe the answer.
 *
 * See {@link checkOutputParserBehavior} for the half that matters more. A parser
 * can pass everything here and still accept an answer it should have refused.
 */
export function checkOutputParserConformance(parser: OutputParser): string[] {
  const problems: string[] = []
  if (typeof parser !== 'object' || parser === null) {
    return ['parseOutput must be an object with a parse() method']
  }
  if (typeof parser.parse !== 'function') {
    problems.push('parseOutput.parse must be a function ({ value, schemaName, signal }) => unknown')
  }
  const version = parser.contractVersion
  if (version !== undefined) {
    if (!Number.isInteger(version) || version < 0) {
      problems.push('parseOutput.contractVersion, when declared, must be a non-negative integer')
    } else if (version > OUTPUT_PARSER_CONTRACT_VERSION) {
      problems.push(
        `parseOutput.contractVersion ${version} is newer than this package's ` +
          `${OUTPUT_PARSER_CONTRACT_VERSION}; upgrade the satellite rather than calling a seam it cannot read`
      )
    }
  }
  return problems
}

/** The answers a behavioral conformance run is given to work with. */
export interface OutputParserFixtures {
  readonly parser: OutputParser
  /** The extraction schema these answers belong to, by name. */
  readonly schemaName: string
  /**
   * An answer the parser is expected to accept. Required, because a suite with
   * nothing to validate would return an empty problem list having verified
   * nothing, and a green gate over an unread file is the worst result available.
   */
  readonly valid: Record<string, unknown>
  /**
   * An answer the parser is expected to REFUSE. Also required, and it is the
   * check with the value in it: a validator that accepts everything passes every
   * other test in this file.
   */
  readonly invalid: Record<string, unknown>
}

/**
 * The behavioral half: hand the parser two answers and see what it does with them.
 *
 * Every case here is a parser that looks like it works. One that accepts the
 * invalid answer has turned validation into decoration, and nothing downstream
 * will ever notice. One that returns a half-built object instead of throwing
 * hands the host an answer with fields missing, which is the single failure mode
 * this whole rail exists to prevent. One that mutates the value it was given has
 * quietly rewritten what the audit trail is about to describe. And one that
 * ignores an aborted signal keeps working for a request that no longer exists.
 *
 * Async, unlike the two provider suites, because none of that can be established
 * by looking at the object.
 */
export async function checkOutputParserBehavior(fixtures: OutputParserFixtures): Promise<string[]> {
  const { parser, schemaName, valid, invalid } = fixtures
  const problems: string[] = [...checkOutputParserConformance(parser)]
  if (problems.length > 0) return problems

  const before = JSON.stringify(valid)
  try {
    const returned = await parser.parse({
      value: valid,
      schemaName,
      signal: new AbortController().signal,
    })
    if (returned !== undefined && returned !== null && typeof returned !== 'object') {
      problems.push(
        'the parser answered the valid sample with a non-object: return the validated object, ' +
          'or nothing at all to accept what it was given'
      )
    }
    if (Array.isArray(returned)) {
      problems.push('the parser answered the valid sample with an array rather than an object')
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    problems.push(`the parser refused the valid sample: ${message}`)
  }
  if (JSON.stringify(valid) !== before) {
    problems.push(
      'the parser mutated the value it was handed: that object is what the audit trail is ' +
        'about to describe, so rewriting it in place makes the record describe something else'
    )
  }

  let refused = false
  try {
    await parser.parse({ value: invalid, schemaName, signal: new AbortController().signal })
  } catch {
    refused = true
  }
  if (!refused) {
    problems.push(
      'the parser accepted the invalid sample: throwing is how a parser refuses, and one that ' +
        'never refuses turns the whole validation rail into decoration'
    )
  }

  const controller = new AbortController()
  controller.abort()
  try {
    await parser.parse({ value: valid, schemaName, signal: controller.signal })
    problems.push(
      'the parser answered on an already-aborted signal: it must stop and reject instead, or a ' +
        'disconnected client leaves it working for a request that no longer exists'
    )
  } catch {
    // Correct: an aborted signal is not a request.
  }
  return problems
}

/**
 * A pure conformance check for a host's model catalog resolver: the shape and the
 * declared contract version, without calling it.
 *
 * The version rule is repeated here rather than left to boot validation because a
 * host should be able to learn it from a unit spec, on the machine where the
 * resolver is being written, rather than from a deploy that will not start.
 *
 * See {@link checkModelCatalogBehavior} for the half that matters more. A resolver
 * can pass everything here and still hand back a catalog the router refuses.
 */
export function checkModelCatalogConformance(catalog: ModelCatalogResolver): string[] {
  const problems: string[] = []
  if (typeof catalog !== 'object' || catalog === null) {
    return ['catalog must be an object with a resolve() method']
  }
  if (typeof catalog.resolve !== 'function') {
    problems.push(
      'catalog.resolve must be a function ({ tenant, signal }) => Promise<ModelCatalog>'
    )
  }
  const version = catalog.contractVersion
  if (version !== undefined) {
    if (!Number.isInteger(version) || version < 0) {
      problems.push('catalog.contractVersion, when declared, must be a non-negative integer')
    } else if (version > MODEL_CATALOG_CONTRACT_VERSION) {
      problems.push(
        `catalog.contractVersion ${version} is newer than this package's ` +
          `${MODEL_CATALOG_CONTRACT_VERSION}; upgrade the satellite rather than calling a seam it cannot read`
      )
    }
  }
  return problems
}

/** What a behavioral catalog run is given to work with. */
export interface ModelCatalogFixtures {
  readonly catalog: ModelCatalogResolver
  /**
   * The tenant to ask about. Required, because the seam is per tenant and a suite
   * that made one up would be certifying a code path the deployment never runs: a
   * resolver keyed on a tenant's own table answers differently, or throws, for a
   * tenant that does not exist.
   */
  readonly tenant: TenantModelContract
  /**
   * A model id this deployment must declare for that tenant.
   *
   * Required, and it is the anti-inert half of this suite. Without it a resolver
   * that returns a well-formed catalog of models nobody uses would pass, and so
   * would one that ignores the tenant it was handed. Name a model you expect to
   * be able to dial.
   */
  readonly expectModel: string
}

/**
 * The behavioral half: call the resolver and check what comes back, using the
 * same admission the router uses.
 *
 * Every assertion here corresponds to a way a working-looking resolver produces a
 * failure somewhere else and gives no sign of it here. A malformed entry becomes
 * a refusal on a request path rather than at boot, because a request path is
 * where a catalog is read. A resolver whose answer changes between two calls a
 * microsecond apart makes routing unexplainable: the operator's question is
 * always "why this model and not that one", and the answer has to be the same one
 * twice. A signal ignored means a disconnected client leaves a query running.
 *
 * Async, unlike the two provider suites, because none of that can be established
 * by looking at the object.
 */
export async function checkModelCatalogBehavior(fixtures: ModelCatalogFixtures): Promise<string[]> {
  const { catalog, tenant, expectModel } = fixtures
  const problems: string[] = [...checkModelCatalogConformance(catalog)]
  if (problems.length > 0) return problems

  const first = await resolveOrExplain(catalog, tenant, problems, 'the catalog')
  if (first === null) return problems

  // The real validator, not a paraphrase of it. Whatever the router would refuse
  // at request time is refused here, on the host's own machine, before a deploy.
  const admitted = admitModelCatalog(first)
  if (!admitted.ok) {
    problems.push(`the catalog would be refused at request time: ${admitted.detail}`)
    return problems
  }

  if (!admitted.models.some((entry) => entry.id === expectModel)) {
    problems.push(
      `the catalog declares no model "${expectModel}" for this tenant, so either the resolver is ` +
        `not reading the tenant it was handed or that model cannot be dialed at all`
    )
  }

  const second = await resolveOrExplain(catalog, tenant, problems, 'the catalog, asked again')
  if (second !== null) {
    const secondAdmitted = admitModelCatalog(second)
    if (secondAdmitted.ok) {
      const before = admitted.models.map((entry) => entry.id).sort()
      const after = secondAdmitted.models.map((entry) => entry.id).sort()
      if (before.join(' ') !== after.join(' ')) {
        problems.push(
          'two consecutive calls returned different models: routing is meant to be reproducible, ' +
            'and an operator asking why a request chose one model has to get the same answer twice'
        )
      }
    }
  }

  problems.push(...(await checkCatalogAbortHonored(catalog, tenant)))
  return problems
}

async function resolveOrExplain(
  catalog: ModelCatalogResolver,
  tenant: TenantModelContract,
  problems: string[],
  label: string
): Promise<unknown> {
  try {
    return await catalog.resolve({ tenant, signal: new AbortController().signal })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    problems.push(`${label} threw instead of answering: ${message}`)
    return null
  }
}

/**
 * A resolver handed an already-aborted signal must not answer. The signal is the
 * only lever the satellite has over work it did not write, and one that ignores it
 * keeps a query open for a request that no longer exists.
 */
async function checkCatalogAbortHonored(
  catalog: ModelCatalogResolver,
  tenant: TenantModelContract
): Promise<string[]> {
  const controller = new AbortController()
  controller.abort()
  try {
    await catalog.resolve({ tenant, signal: controller.signal })
    return [
      'the catalog answered on an already-aborted signal: it must stop and reject instead, or a ' +
        'disconnected client leaves a query running for a request that no longer exists',
    ]
  } catch {
    return []
  }
}
