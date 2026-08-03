import type { AIProviderContract } from '../types/ai_provider_contract.js'
import type { AIEmbeddingProviderContract } from '../types/ai_embedding_contract.js'
import type { ImagePreparer, PreparedImage } from '../types/image_preparer.js'
import { IMAGE_PREPARER_CONTRACT_VERSION } from '../types/image_preparer.js'
import type { OutputParser } from '../types/output_parser.js'
import { OUTPUT_PARSER_CONTRACT_VERSION } from '../types/output_parser.js'
import {
  BUILTIN_AI_IMAGE_SIGNATURES,
  matchImageSignature,
  readImageDimensions,
} from '../gateway/image_gate.js'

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
  const measured = readImageDimensions(bytes, actual)
  if (
    measured !== null &&
    (measured.width !== prepared.width || measured.height !== prepared.height)
  ) {
    problems.push(
      `the ${label} declared ${prepared.width}x${prepared.height} but its header says ` +
        `${measured.width}x${measured.height}: the declared size is what the request is priced ` +
        `on, so the two disagreeing is a billing error, not a cosmetic one`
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
