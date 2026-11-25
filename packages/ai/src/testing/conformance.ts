import type { AIProviderContract } from '../config/ai_provider_contract.js'
import type { AIEmbeddingProviderContract } from '../config/ai_embedding_contract.js'
import type { ImagePreparer } from '../config/image_preparer.js'
import {
  DOCUMENT_PAGINATOR_CONTRACT_VERSION,
  type DocumentPage,
  type DocumentPaginator,
} from '../config/document_paginator.js'
import { IMAGE_PREPARER_CONTRACT_VERSION } from '../config/image_preparer.js'
import type { OutputParser } from '../config/output_parser.js'
import { OUTPUT_PARSER_CONTRACT_VERSION } from '../config/output_parser.js'
import type { ModelCatalogResolver } from '../config/model_catalog.js'
import { MODEL_CATALOG_CONTRACT_VERSION } from '../config/model_catalog.js'
import type { AIVisionConfig } from '../config/define_config.js'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'

// K1 (D12-I1). THE PRODUCTION ADMISSIONS, and the import list IS half the mechanism: the derived
// rule of `scripts/check-ai-conformance-mints-problems.mjs` requires one of these per seam, so
// deleting a line here is a red check rather than a harness that has quietly gone back to judging
// by a paraphrase of its own. Every one of them is the function a request path or a boot calls.
import { admitAIProvider } from '../egress/ai_provider_registry.js'
import { admitSeamContract } from '../config/seam_contract.js'
import { prepareImage } from '../images/image_prepare.js'
import {
  admitPreparedPart,
  resolveVisionSettings,
  type AdmittedImagePart,
} from '../images/image_gate.js'
import { paginateDocument, resolveDocumentSettings } from '../extraction/document_paginate.js'
import { resolveModelCatalog, resolveModelCatalogSettings } from '../egress/model_catalog.js'
import { admitParserReturn } from '../extraction/structured_output.js'
import {
  BUILTIN_AI_IMAGE_SIGNATURES,
  imageDigest,
  matchImageSignature,
} from '../images/image_gate.js'
import {
  foldOutcome,
  harnessProblem,
  problemOf,
  renderProblems,
  type SeamProblem,
} from './seam_problem.js'

/**
 * The conformance harness: the executable definition of five host seams.
 *
 * ## K1's GOVERNING SENTENCE, which is the only thing to read first
 *
 * **Every behavioural checker imports the production admission gate.** A conformance checker that
 * does not call the production rule is not a contract, it is a second opinion, and before this rail
 * only the model-catalog checker did it right. Under the eleven filed locations was one habit: the
 * package wrote each admission rule twice and this file held the weaker copy. The contract-version
 * rule alone had ten implementations, four of them here.
 *
 * ## WHAT THAT COST A HOST, and it is three populations rather than a principle
 *
 * A paginator whose pages sit inside the default bounds and outside the deployment's configured
 * ones. A preparer that downsamples below `minImageLongEdgePx`, which nothing here ran at all. And
 * a preparer that keeps metadata on an image it claims to have prepared, which K3 closes one
 * module over. `03-public-surface.md` files the change as CONFORMANCE STRICTNESS, its own kind of
 * breaking change with its own announcement, because a host seam that passes today can start
 * failing tomorrow with no code change on the host's side, no type change on ours, and no diff in
 * `etc/ai.testing.api.md`.
 *
 * ## THE BREAK, and the break is the point
 *
 * Every `*Fixtures` interface that admits against deployment configuration gains a required
 * `config` field, so every such host spec needs one line added. There is no version of "anything
 * it accepts here is accepted there" that a fixture without the deployment's bounds can make true.
 * `ImagePreparerFixtures` is that interface. `DocumentPaginatorFixtures` is NOT, and that is a
 * measured narrowing rather than an omission: `06-extraction.md`'s X7 refuses `config.ai.documents`
 * at boot BY NAME, so the only document bounds any deployment can present are
 * `resolveDocumentSettings(undefined)`, and a required field whose one legal value is the default
 * would be a place for a host to write bounds their boot refuses. Section 2a's divergence is real
 * for vision and empty for documents.
 *
 * ## ONE BEHAVIOUR CHANGE INHERITED RATHER THAN CHOSEN
 *
 * The checkers inherit production's DEADLINE along with production's rules, so a slow fixture
 * becomes a timeout problem instead of a hang. That is disclosed rather than absorbed.
 *
 * ## WHAT A PROBLEM IS NOW
 *
 * Every accumulator here is `SeamProblem[]`, which `./seam_problem.ts` makes unforgeable, and each
 * exported checker maps to `string[]` at its return so the published element type does not move.
 * A second copy of an admission rule cannot reach the output whatever its function is called, which
 * is what replaced the name regex the review defeated three ways in one line each.
 */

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
  const problems: SeamProblem[] = []
  // THE THREE SHAPE CHECKS WITH NO PRODUCTION COUNTERPART, which is why they are harness problems
  // and not a paraphrase: `register()` never asks whether the name is non-empty or whether the two
  // methods are functions, because a provider that reaches it was constructed by a host in
  // TypeScript. They are worth keeping for the host writing one in JavaScript, and the pinned list
  // in `check-ai-conformance-mints-problems.mjs` is what stops a fourth appearing beside a
  // production rule it is restating.
  if (typeof provider.name !== 'string' || provider.name.length === 0) {
    problems.push(harnessProblem('provider', 'provider.name must be a non-empty string'))
  }
  if (typeof provider.verifyConfig !== 'function') {
    problems.push(harnessProblem('provider', 'provider.verifyConfig must be a function'))
  }
  if (typeof provider.stream !== 'function') {
    problems.push(harnessProblem('provider', 'provider.stream must be a function'))
  }

  // AND THE ADMISSION, which is the whole of K1 at this seam. It decides the streaming gate, the
  // contract-version comparison and the tools-before-v2 shape, and the harness used to paraphrase
  // the first, hand-roll the second nowhere at all for a provider, and MISS the third: an
  // unversioned tool-carrying provider passed conformance and failed the deploy, which is the
  // sentence `03-public-surface.md` says a conformance checker exists to prevent.
  //
  // IT IS A FIRST-REFUSAL GATE AND THE OLD CHECKER WAS A MULTI-PROBLEM REPORT, disclosed rather
  // than absorbed: a provider that is both non-streaming and tools-before-v2 reports one problem
  // where it used to report two, and the sentence it reports is production's own.
  const admission = admitAIProvider(provider)
  if (admission.level === 'fail') {
    problems.push(harnessProblem('provider', admission.message))
  }
  return renderProblems(problems)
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
  // NO PRODUCTION ADMISSION TO CALL, and saying so is better than inventing one. There is no
  // `*_CONTRACT_VERSION` for this seam and no registry gate over it, so the derived rule of
  // `check-ai-conformance-mints-problems.mjs` does not reach this checker: all four of these are
  // shape questions a host writing a provider in JavaScript can get wrong, and none of them is a
  // rule production holds a second copy of.
  const problems: SeamProblem[] = []
  if (typeof provider.name !== 'string' || provider.name.length === 0) {
    problems.push(harnessProblem('embedding provider', 'provider.name must be a non-empty string'))
  }
  if (provider.capabilities?.embedding !== true) {
    problems.push(
      harnessProblem('embedding provider', 'provider.capabilities.embedding must be true')
    )
  }
  if (typeof provider.verifyConfig !== 'function') {
    problems.push(harnessProblem('embedding provider', 'provider.verifyConfig must be a function'))
  }
  if (typeof provider.embed !== 'function') {
    problems.push(harnessProblem('embedding provider', 'provider.embed must be a function'))
  }
  return renderProblems(problems)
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
  const problems: SeamProblem[] = []
  if (typeof preparer !== 'object' || preparer === null) {
    return ['preparer must be an object with a prepare() method']
  }
  if (typeof preparer.prepare !== 'function') {
    problems.push(
      harnessProblem(
        '',
        'preparer.prepare must be a function ({ bytes, mediaType, signal }) => Promise<PreparedImage>'
      )
    )
  }
  // K1. ONE OF THE FOUR HAND-ROLLS, GONE. `admitSeamContract` is what a boot calls, and the
  // two rules did not agree: this one refused a version that is not NON-NEGATIVE and the
  // validator refused one that is not POSITIVE, so `contractVersion: 0` passed here and
  // failed the deploy, which is the divergence this rail is named for.
  const compat = admitSeamContract({
    seam: 'preparer',
    declared: preparer.contractVersion,
    implemented: IMAGE_PREPARER_CONTRACT_VERSION,
  })
  if (!compat.ok) problems.push(problemOf('', compat))
  return renderProblems(problems)
}

/**
 * The shape half for a document paginator: is this object the seam it claims to
 * be, and is its declared version one this satellite can read.
 *
 * Synchronous and cheap, so a host can call it at boot beside the config it just
 * wrote, before any document exists to try it on.
 */
export function checkDocumentPaginatorConformance(paginator: DocumentPaginator): string[] {
  const problems: SeamProblem[] = []
  if (typeof paginator !== 'object' || paginator === null) {
    return ['paginator must be an object with a paginate() method']
  }
  if (typeof paginator.paginate !== 'function') {
    problems.push(
      harnessProblem(
        '',
        'paginator.paginate must be a function ' +
          '({ bytes, mediaType, maxPages, signal }) => Promise<PaginatedDocument>'
      )
    )
  }
  // K1. The same one admission a boot calls. See `checkImagePreparerConformance`.
  const compat = admitSeamContract({
    seam: 'paginator',
    declared: paginator.contractVersion,
    implemented: DOCUMENT_PAGINATOR_CONTRACT_VERSION,
  })
  if (!compat.ok) problems.push(problemOf('', compat))
  return renderProblems(problems)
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
 * The behavioral half: hand the paginator a real document and check what comes back.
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
 * ## K1: IT CALLS `paginateDocument`, AND THIS INTERFACE CARRIES NO `config`
 *
 * Every page shape, the page count against the bound, the per-page character bound and the
 * running document total are `admitReturnedPages`'s rules now, inside `paginateDocument`, and the
 * harness's own `checkPageShape` is deleted. That function reproduced four of production's checks
 * and had no opinion at all about characters, so a paginator returning one page of four megabytes
 * of extracted text passed conformance and was refused at request time.
 *
 * **The `config` field K1(b) requires is NOT here, and that is measured rather than forgotten.**
 * `06-extraction.md`'s X7 refuses `config.ai.documents` AT BOOT BY NAME, because the rail it
 * configures is imported by nothing on a request path, so the only document bounds any deployment
 * can present are `resolveDocumentSettings(undefined)`. A required field whose single legal value
 * is the default would be a place for a host to write bounds their own boot refuses, which is the
 * advertisement X7 deleted, arriving back through a fixture. Section 2a's divergence between the
 * harness's numbers and production's is real for vision and EMPTY for documents.
 *
 * `maxPages` is the one bound this harness chooses, and it chooses it because `maxPages` is the
 * CALLER's ask rather than the deployment's: `DocumentPaginateRequest.maxPages` is documented as
 * "the most pages the caller will look at", and the suite is a caller asking twice, once for the
 * whole document and once for one page.
 *
 * Async, because none of that can be established by looking at the object.
 */
export async function checkDocumentPaginatorBehavior(
  fixtures: DocumentPaginatorFixtures
): Promise<string[]> {
  const { paginator, sample } = fixtures
  const shape = checkDocumentPaginatorConformance(paginator)
  if (shape.length > 0) return shape

  if (!Number.isInteger(sample.expectPages) || sample.expectPages < 2) {
    return [
      'fixtures.sample.expectPages must be at least 2: a one-page document cannot demonstrate ' +
        'that maxPages is honoured, and a suite that cannot fail is not a suite',
    ]
  }

  const problems: SeamProblem[] = []
  const full = await paginate(
    paginator,
    sample,
    sample.expectPages,
    problems,
    'the full pagination'
  )
  if (full !== null) {
    if (full.pages.length !== sample.expectPages) {
      problems.push(
        harnessProblem(
          'the full pagination',
          `paginating with maxPages=${sample.expectPages} returned ${full.pages.length} pages; ` +
            `the fixture says the document has ${sample.expectPages}`
        )
      )
    }

    // Determinism. Two runs of the same bytes must agree, or nothing downstream
    // can rely on "page 3" meaning the same thing twice.
    const again = await paginate(
      paginator,
      sample,
      sample.expectPages,
      problems,
      'the repeat pagination'
    )
    if (again !== null && !samePages(full.pages, again.pages)) {
      problems.push(
        harnessProblem(
          'the repeat pagination',
          'paginating the same document twice produced different pages; order and count must be ' +
            'deterministic or "page 3" means nothing'
        )
      )
    }
  }

  // The bound, asked for in the one way that can fail. Production refuses it now, so what this
  // reports is `paginator_exceeded_bound` and its sentence rather than a paraphrase.
  await paginate(paginator, sample, 1, problems, 'the bounded pagination')

  // THE SIGNAL, AND IT CANNOT GO THROUGH PRODUCTION, measured rather than assumed.
  // `runHostCallback` composes the deadline from the caller's signal, and `raceDeadline` REJECTS
  // IMMEDIATELY when that composed signal is already aborted, without calling the seam at all. So
  // `paginateDocument` handed an already-aborted signal answers `request_aborted` whether or not
  // the paginator honours anything, and routing this check through it would make it structurally
  // unable to fail: the shape `conformance.ts:196-201` already names, a green gate over an unread
  // file. It stays a direct seam call and a harness problem, which is what K1(c)'s entry-point
  // list cannot cover.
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
        harnessProblem(
          'the aborted pagination',
          'paginate() resolved with pages for an already-aborted signal; a disconnected client ' +
            'must stop the work, not merely be ignored by it'
        )
      )
    }
  } catch {
    // Throwing on an aborted signal is the correct behaviour.
  }

  return renderProblems(problems)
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
 * cases, and this rail ran it in this tree: with the annotation a third kind is `TS2366` naming
 * this file, and without it `tsc --noEmit` over the package is clean. A default arm would absorb a
 * new member and compare it as silently equal, which is the trap this is the opposite of.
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

/**
 * One pagination, through production, folded.
 *
 * K2 (D12-I2). `paginateOrExplain` was one of three copies of this helper and the one that was
 * written correctly; what replaces it is the fold, so there is no `T | null` convention left for a
 * fourth copy to get wrong, and the refusal arm cannot be dropped because `onRefused` is a
 * required property of the handler object. The `null` it still returns is this function's own
 * signal to its caller that there is nothing to compare, which is a different thing from an
 * outcome: the problem has already been recorded by the time it is read.
 */
async function paginate(
  paginator: DocumentPaginator,
  sample: DocumentPaginatorFixtures['sample'],
  maxPages: number,
  problems: SeamProblem[],
  label: string
): Promise<{ readonly pages: readonly DocumentPage[] } | null> {
  const outcome = await paginateDocument({
    bytes: sample.bytes,
    mediaType: sample.mediaType,
    // The three deployment bounds as every deployment has them, since the block that would move
    // them is refused at boot. `maxPages` is the caller's ask.
    settings: { ...resolveDocumentSettings(undefined), maxPages },
    paginator,
    signal: new AbortController().signal,
  })
  return foldOutcome(label, outcome, {
    onOk: (ok) => ({ pages: ok.pages }),
    onRefused: (problem) => {
      problems.push(problem)
      return null
    },
  })
}

/** The images a behavioral conformance run is given to work with. */
export interface ImagePreparerFixtures {
  readonly preparer: ImagePreparer
  /**
   * The deployment's own `config.ai.vision` block, REQUIRED.
   *
   * K1(b), and it is the break. The three production entry points this suite now calls admit
   * against resolved `VisionSettings`, so a harness that synthesised the defaults would judge a
   * preparer by numbers the deployment does not use: a host running
   * `config.ai.vision.minImageLongEdgePx: 1024` got a green suite and a request-path refusal, and
   * the published sentence "anything it accepts here is accepted there" was false for exactly the
   * deployments that tuned anything. Collapsing the rules while leaving the bounds divergent
   * converts a divergence in rules into a divergence in NUMBERS, which is harder to see and reads
   * identically to a host.
   *
   * There is no version of that sentence a fixture without the deployment's bounds can make true,
   * so the field is required rather than defaulted, and `{}` is the honest spelling for a host
   * that configures nothing: `resolveVisionSettings` reads an absent block as the whole rail being
   * OFF, which is not the same deployment as one running the defaults.
   *
   * WHAT THIS DOES NOT CLOSE, and K1 lists it as a residue: nothing relates this block to the one
   * the app boots with, because a unit spec has no app. The integration-tier helper that would
   * read `config.ai` out of the container is a known-uncaught row and a ticket, by the user's
   * decision, rather than a field that reads as a complete answer.
   */
  readonly config: AIVisionConfig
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
 * ## K1: IT CALLS `prepareImage` AND THEN `admitPreparedPart`, which is what production does
 *
 * `checkPreparedShape` is deleted. It reproduced bytes-present, signature, declared-media-type and
 * the geometry comparison, and had no opinion about the per-image byte bound, the pixel ceilings,
 * the long-edge FLOOR or the per-request totals, so the gap table's third row read "Nothing at
 * all" against `admitPreparedPart`: a preparer downsampling below `minImageLongEdgePx` passed
 * conformance and was refused at request time.
 *
 * `sofar` IS THE ACCUMULATOR AND NOT A LITERAL, mirroring `#prepareImages`'s loop one for one.
 * That is not deference to `check-ai-image-single-admission.mjs`'s rule 3, which forbids
 * `sofar: []` in `packages/ai/src`: it is what makes the running totals real here too, so a
 * fixture whose sample and rotated image together cross `maxImageBytesPerRequest` is reported by
 * the same arithmetic a request would use.
 *
 * Async, unlike the two provider suites, because none of that can be established
 * by looking at the object.
 */
export async function checkImagePreparerBehavior(
  fixtures: ImagePreparerFixtures
): Promise<string[]> {
  const { preparer, config, sample, rotated } = fixtures
  const shape = checkImagePreparerConformance(preparer)
  if (shape.length > 0) return shape

  const settings = resolveVisionSettings(config)
  const problems: SeamProblem[] = []
  const admitted: AdmittedImagePart[] = []

  const prepared = await prepare(preparer, sample, settings, admitted, problems, 'the sample')
  if (prepared !== null) problems.push(...checkMetadataStripped(prepared.bytes))

  if (rotated !== undefined) {
    const turned = await prepare(preparer, rotated, settings, admitted, problems, 'the rotated')
    if (turned !== null) {
      if (turned.width !== rotated.expectWidth || turned.height !== rotated.expectHeight) {
        problems.push(
          harnessProblem(
            'the rotated',
            `the rotated sample came back ${turned.width}x${turned.height} instead of ` +
              `${rotated.expectWidth}x${rotated.expectHeight}: the EXIF orientation was not ` +
              `applied before the metadata was stripped, so the model will read a sideways document`
          )
        )
      }
    }
  }

  problems.push(...(await checkAbortHonored(preparer, sample)))
  return renderProblems(problems)
}

/**
 * Prepare one image through production and admit it as a message part, folded.
 *
 * TWO ENTRY POINTS AND NOT ONE, because production crosses both and the second is where the
 * bounds this harness never had live: `prepareImage` runs the seam on a leash and re-identifies
 * what came back, and `admitPreparedPart` holds the per-image bytes, the pixel ceiling, the
 * long-edge floor and the two running per-request totals. A harness that stopped at the first
 * would have closed the gap table's second row and left its third open.
 */
async function prepare(
  preparer: ImagePreparer,
  image: { readonly bytes: Uint8Array; readonly mediaType: string },
  settings: ReturnType<typeof resolveVisionSettings>,
  admitted: AdmittedImagePart[],
  problems: SeamProblem[],
  label: string
): Promise<{ readonly bytes: Uint8Array; readonly width: number; readonly height: number } | null> {
  const outcome = await prepareImage({
    bytes: image.bytes,
    mediaType: image.mediaType,
    settings,
    preparer,
    signal: new AbortController().signal,
  })
  return foldOutcome(label, outcome, {
    onOk: (ok) => {
      const part = admitPreparedPart({
        image: {
          kind: 'image',
          mediaType: ok.image.mediaType,
          bytes: ok.image.bytes,
          width: ok.image.width,
          height: ok.image.height,
          digest: imageDigest(ok.image.bytes),
        },
        settings,
        sofar: admitted,
      })
      return foldOutcome(label, part, {
        onOk: (good) => {
          admitted.push(good.part)
          return {
            bytes: ok.image.bytes,
            width: ok.image.width,
            height: ok.image.height,
          }
        },
        onRefused: (problem) => {
          problems.push(problem)
          return null
        },
      })
    },
    onRefused: (problem) => {
      problems.push(problem)
      return null
    },
  })
}

/**
 * EXIF left in a returned JPEG, which is decidable by looking for the marker.
 *
 * Worth its own check because the failure is silent and the consequence is not: a
 * document scan routinely carries the coordinates it was taken at, and stripping
 * it is the difference between sending a vendor a document and sending them a
 * document plus where the tenant's customer lives.
 *
 * ## IT IS STILL HERE AND K1 SAYS IT IS DELETED, which is a fix-order fact and not a divergence
 *
 * This is the ONLY EXIF-detecting code in the satellite: `Exif` or `EXIF` across
 * `packages/ai/src` returns eight hits of which one line here is the only executable one, so a
 * host that never calls this helper ships GPS coordinates to a vendor and nothing notices. K3
 * (D12-I3) is what gives production the verdict, and the fix order puts K1 FIRST so the
 * three-state verdict is not written twice. Deleting the check in this commit would leave the
 * package with no metadata detection at all for the length of one commit, so K3 deletes it in the
 * commit that replaces it.
 */
function checkMetadataStripped(bytes: Uint8Array): SeamProblem[] {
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
        harnessProblem(
          '',
          'the prepared JPEG still carries an EXIF block: apply the orientation, then strip ' +
            'the metadata, or the tenant ships location and device data to the model vendor'
        ),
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
 *
 * A DIRECT SEAM CALL, for the reason the paginator's twin records: `raceDeadline` rejects
 * immediately when the composed signal is already aborted and never calls the seam, so
 * `prepareImage` refuses whether or not the preparer honours anything and this check routed
 * through it could not fail.
 */
async function checkAbortHonored(
  preparer: ImagePreparer,
  sample: { readonly bytes: Uint8Array; readonly mediaType: string }
): Promise<SeamProblem[]> {
  const controller = new AbortController()
  controller.abort()
  try {
    await preparer.prepare({
      bytes: sample.bytes,
      mediaType: sample.mediaType,
      signal: controller.signal,
    })
    return [
      harnessProblem(
        '',
        'the preparer resolved an image for an already-aborted signal: it must stop work and ' +
          'reject instead, or a disconnected client leaves a decoder running'
      ),
    ]
  } catch {
    return []
  }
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
  const problems: SeamProblem[] = []
  if (typeof parser !== 'object' || parser === null) {
    return ['parseOutput must be an object with a parse() method']
  }
  if (typeof parser.parse !== 'function') {
    problems.push(
      harnessProblem(
        '',
        'parseOutput.parse must be a function ({ value, schemaName, signal }) => unknown'
      )
    )
  }
  // K1. The same one admission a boot calls. See `checkImagePreparerConformance`.
  const compat = admitSeamContract({
    seam: 'parseOutput',
    declared: parser.contractVersion,
    implemented: OUTPUT_PARSER_CONTRACT_VERSION,
  })
  if (!compat.ok) problems.push(problemOf('', compat))
  return renderProblems(problems)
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
  const shape = checkOutputParserConformance(parser)
  if (shape.length > 0) return shape

  const problems: SeamProblem[] = []
  const before = JSON.stringify(valid)
  try {
    const returned = await parser.parse({
      value: valid,
      schemaName,
      signal: new AbortController().signal,
    })
    // K1. `admitParserReturn` IS THE RULE, and this is the gap-table row whose production side did
    // not exist: the table reads "`conformance.ts:582` | `admitParserReturn`, which does not
    // exist", and the consequence it names is that a parser erasing the answer was caught by
    // NEITHER side. This checker asked whether the return was an object and stopped there, and
    // `runHostParser` already held the input as `safe` and never compared the two, so a parser
    // handing back `{}` replaced an extraction with nothing and the only signal was an empty audit
    // row. The rule is deliberately the weak one: not deep equality, which
    // `config/output_parser.ts` explicitly permits a parser to break by coercing, restructuring
    // and adding derived fields.
    const admission = admitParserReturn({ input: valid, returned })
    if (!admission.ok) problems.push(problemOf('the valid sample', admission))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    problems.push(
      harnessProblem('the valid sample', `the parser refused the valid sample: ${message}`)
    )
  }
  if (JSON.stringify(valid) !== before) {
    problems.push(
      harnessProblem(
        '',
        'the parser mutated the value it was handed: that object is what the audit trail is ' +
          'about to describe, so rewriting it in place makes the record describe something else'
      )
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
      harnessProblem(
        '',
        'the parser accepted the invalid sample: throwing is how a parser refuses, and one that ' +
          'never refuses turns the whole validation rail into decoration'
      )
    )
  }

  // A direct seam call, for the reason the other two abort checks record: production's deadline
  // wrapper rejects before the seam is reached when the signal is already aborted.
  const controller = new AbortController()
  controller.abort()
  try {
    await parser.parse({ value: valid, schemaName, signal: controller.signal })
    problems.push(
      harnessProblem(
        '',
        'the parser answered on an already-aborted signal: it must stop and reject instead, or a ' +
          'disconnected client leaves it working for a request that no longer exists'
      )
    )
  } catch {
    // Correct: an aborted signal is not a request.
  }
  return renderProblems(problems)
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
  const problems: SeamProblem[] = []
  if (typeof catalog !== 'object' || catalog === null) {
    return ['catalog must be an object with a resolve() method']
  }
  if (typeof catalog.resolve !== 'function') {
    problems.push(
      harnessProblem(
        '',
        'catalog.resolve must be a function ({ tenant, signal }) => Promise<ModelCatalog>'
      )
    )
  }
  // K1. The same one admission a boot calls. See `checkImagePreparerConformance`.
  const compat = admitSeamContract({
    seam: 'catalog',
    declared: catalog.contractVersion,
    implemented: MODEL_CATALOG_CONTRACT_VERSION,
  })
  if (!compat.ok) problems.push(problemOf('', compat))
  return renderProblems(problems)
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
  const shape = checkModelCatalogConformance(catalog)
  if (shape.length > 0) return shape

  const problems: SeamProblem[] = []
  const first = await resolve(catalog, tenant, problems, 'the catalog')
  if (first === null) return renderProblems(problems)

  if (!first.models.some((entry) => entry.id === expectModel)) {
    problems.push(
      harnessProblem(
        'the catalog',
        `the catalog declares no model "${expectModel}" for this tenant, so either the resolver ` +
          `is not reading the tenant it was handed or that model cannot be dialed at all`
      )
    )
  }

  const second = await resolve(catalog, tenant, problems, 'the catalog, asked again')
  if (second !== null) {
    const before = first.models.map((entry) => entry.id).sort()
    const after = second.models.map((entry) => entry.id).sort()
    if (before.join(' ') !== after.join(' ')) {
      problems.push(
        harnessProblem(
          '',
          'two consecutive calls returned different models: routing is meant to be reproducible, ' +
            'and an operator asking why a request chose one model has to get the same answer twice'
        )
      )
    }
  }

  problems.push(...(await checkCatalogAbortHonored(catalog, tenant)))
  return renderProblems(problems)
}

/**
 * One catalog read, through production, folded.
 *
 * K2 (D12-I2), and this is the copy that was wrong. `resolveOrExplain` returned `Promise<unknown>`
 * and a bare `null` from its catch, so `if (first === null)` could not tell a refusal from a
 * resolver that ANSWERED `null`, and the two correct siblings pushed their problem before
 * returning while this one was written from memory. The sentinel is genuinely gone: there is no
 * `T | null` left for a resolved `null` to collide with, because `resolveModelCatalog` returns a
 * `ModelCatalogOutcome` and a resolver answering `null` reaches `admitModelCatalog` and is refused
 * there by the rule the router uses. The panel's mitigation that the seam is TYPED
 * `Promise<ModelCatalog>` is irrelevant in both directions: this repository's own spec bypasses it
 * with `as never`, and `row?.catalog ?? null` typechecks whenever a Lucid column is `any`.
 *
 * TWO CALLS AND ONE ADMISSION EACH, where the old code called `admitModelCatalog` twice over here:
 * `resolveModelCatalog` admits what it read, so the harness no longer holds a second copy of the
 * decision about whether a catalog is usable.
 */
async function resolve(
  catalog: ModelCatalogResolver,
  tenant: TenantModelContract,
  problems: SeamProblem[],
  label: string
): Promise<{ readonly models: readonly { readonly id: string }[] } | null> {
  const outcome = await resolveModelCatalog({
    tenant,
    models: { catalog },
    settings: resolveModelCatalogSettings(undefined),
    signal: new AbortController().signal,
  })
  return foldOutcome(label, outcome, {
    onOk: (ok) => ({ models: ok.models }),
    onRefused: (problem) => {
      problems.push(problem)
      return null
    },
  })
}

/**
 * A resolver handed an already-aborted signal must not answer. The signal is the
 * only lever the satellite has over work it did not write, and one that ignores it
 * keeps a query open for a request that no longer exists.
 *
 * A direct seam call, for the reason its two twins record: `raceDeadline` rejects before the seam
 * is reached when the composed signal is already aborted, so this check routed through
 * `resolveModelCatalog` could not fail.
 */
async function checkCatalogAbortHonored(
  catalog: ModelCatalogResolver,
  tenant: TenantModelContract
): Promise<SeamProblem[]> {
  const controller = new AbortController()
  controller.abort()
  try {
    await catalog.resolve({ tenant, signal: controller.signal })
    return [
      harnessProblem(
        '',
        'the catalog answered on an already-aborted signal: it must stop and reject instead, or ' +
          'a disconnected client leaves a query running for a request that no longer exists'
      ),
    ]
  } catch {
    return []
  }
}
