import { test } from '@japa/runner'
// The I12 guard is a repo-root script (it runs in `npm run check`); import its pure
// auditor so the "advertised means enforced" rule is exercised on synthetic sources too.
import {
  auditCapabilityBinding,
  parseDeciders,
  parseManifest,
} from '../../../../../scripts/check-ai-invariant-12.mjs'
import {
  AI_CAPABILITY_MANIFEST,
  type CapabilityDescriptor,
} from '../../../src/compliance/capabilities.js'
import { DECIDED_CAPABILITIES } from '../../../src/compliance/deciders.js'

/**
 * I12: a capability the manifest advertises as `enforce` is decided by the module its
 * descriptor names, and that module is reached from the single guard emission site.
 *
 * The failure this exists to prevent is not a crash and not a leak. It is an operator
 * reading a generated compliance matrix, seeing a control listed against a citation,
 * and believing traffic is being refused when nothing is checking. That belief is worse
 * than having configured nothing, because nothing is visibly nothing.
 *
 * It is also the failure a future edit produces by accident: publishing an id is one
 * line in a data table, deciding it is a function somewhere else, and adding the first
 * without the second reads as progress in a diff.
 *
 * The subject widened with G3. The guard used to compare the seven `enforce` ids against
 * the evaluator's own table, which is close to a tautology, while sixteen `attest`
 * descriptors named `attest.ts` and ten of them were decided by a switch inside it that
 * no rule read. It now compares every descriptor filed `decidedBy: 'library'`, all
 * fourteen, against the one shared table in `deciders.ts`.
 */

const MANIFEST_PATH = 'packages/ai/src/compliance/capabilities.ts'
const DECIDERS_PATH = 'packages/ai/src/compliance/deciders.ts'
const ATTESTER_PATH = 'packages/ai/src/compliance/attest.ts'
const GATE_PATH = 'packages/ai/src/egress/residency_gate.ts'

type Entry = {
  id: string
  kind: string
  decidedBy: string
  boundAt: string
  hostResponsibility?: string
}

/** A minimal manifest source the parser accepts, so a rule can be exercised in isolation. */
function manifestSource(entries: Entry[]): string {
  const ids = entries.map((e) => `  '${e.id}',`).join('\n')
  const descriptors = entries
    .map((e) => {
      const responsibility =
        e.hostResponsibility === undefined
          ? ''
          : `    hostResponsibility: '${e.hostResponsibility}',\n`
      return (
        `  {\n    id: '${e.id}',\n    kind: '${e.kind}',\n    decidedBy: '${e.decidedBy}',\n` +
        `    boundAt: '${e.boundAt}',\n${responsibility}    params: {},\n    describe: 'x',\n    since: 1,\n  },`
      )
    })
    .join('\n')
  return [
    `export const AI_CAPABILITY_IDS = [`,
    ids,
    `] as const`,
    ``,
    `export const AI_CAPABILITY_MANIFEST: readonly CapabilityDescriptor[] = [`,
    descriptors,
    `]`,
    ``,
  ].join('\n')
}

function decidersSource(decided: string[]): string {
  const arms = decided
    .map((id) => `  '${id}': () => ({ kind: 'holds', evidence: 'x' }),`)
    .join('\n')
  return [
    'export const CAPABILITY_DECIDERS: Record<DecidedCapabilityId, Decider> = {',
    arms,
    '}',
    '',
  ].join('\n')
}

const GATE_SOURCE = "import { deployPosture } from '../compliance/posture.js'\n"
const ATTESTER_SOURCE = "import { CAPABILITY_DECIDERS } from './deciders.js'\n"

/** The three files every rule needs present, so a case only varies what it is about. */
function filesFor(entries: Entry[], decided: string[]): Record<string, string> {
  return {
    [MANIFEST_PATH]: manifestSource(entries),
    [DECIDERS_PATH]: decidersSource(decided),
    [ATTESTER_PATH]: ATTESTER_SOURCE,
    [GATE_PATH]: GATE_SOURCE,
  }
}

test.group('architectural: I12, an advertised capability is an enforced one', () => {
  test('the shipped manifest and the shipped decider table agree', ({ assert }) => {
    const library = AI_CAPABILITY_MANIFEST.filter(
      (d: CapabilityDescriptor) => d.decidedBy === 'library'
    ).map((d) => d.id)
    assert.deepEqual([...DECIDED_CAPABILITIES].sort(), [...library].sort())
    assert.isNotEmpty(library, 'a manifest that decides nothing would pass vacuously')
    // The enforce half specifically, since that is the half that refuses traffic. Every
    // one of them is library-decided by the type, and this is the same claim over data.
    const enforce = AI_CAPABILITY_MANIFEST.filter((d) => d.kind === 'enforce')
    assert.isNotEmpty(enforce)
    for (const descriptor of enforce) {
      assert.equal(descriptor.decidedBy, 'library', `${descriptor.id} gates traffic`)
      assert.include([...DECIDED_CAPABILITIES], descriptor.id)
    }
  })

  test('a library-decided capability with no decider is a violation', ({ assert }) => {
    const problems = auditCapabilityBinding(
      filesFor(
        [
          {
            id: 'egress.provider.allowlist',
            kind: 'enforce',
            decidedBy: 'library',
            boundAt: 'src/compliance/deciders.ts',
          },
        ],
        []
      )
    )
    assert.isAtLeast(problems.length, 1)
    assert.match(problems.join(' '), /no decider for "egress.provider.allowlist"/)
  })

  test('a decider for an id the manifest does not file as library-decided is a violation', ({
    assert,
  }) => {
    // The other direction: a verdict an operator cannot discover is one they cannot
    // write a profile against, and cannot see in the matrix that refused them.
    const problems = auditCapabilityBinding(
      filesFor(
        [
          {
            id: 'egress.classification.max',
            kind: 'attest',
            decidedBy: 'host',
            boundAt: 'src/compliance/attest.ts',
            hostResponsibility: 'yours',
          },
        ],
        ['egress.classification.max']
      )
    )
    assert.match(problems.join(' '), /does not file as decidedBy: 'library'/)
  })

  test('an enforce capability filed to the host is a violation the type has no spelling for', ({
    assert,
  }) => {
    // This is the reviewer's one-line bypass. The descriptor union cannot express it, so
    // reaching it in shipped text means a cast or a suppression comment, and the guard
    // reads the text precisely so that route is not free.
    const problems = auditCapabilityBinding(
      filesFor(
        [
          {
            id: 'extraction.body.dlp',
            kind: 'enforce',
            decidedBy: 'host',
            boundAt: 'src/compliance/attest.ts',
            hostResponsibility: 'yours',
          },
        ],
        []
      )
    )
    assert.match(problems.join(' '), /advertised as enforce and filed decidedBy "host"/)
    assert.match(problems.join(' '), /means a cast or a suppression/)
  })

  test('a host-evidenced capability naming no owner is a violation', ({ assert }) => {
    // Rule 5. The type requires the field on that arm; what no type can require is that
    // the sentence says anything.
    const problems = auditCapabilityBinding(
      filesFor(
        [
          {
            id: 'egress.model.tier',
            kind: 'attest',
            decidedBy: 'host',
            boundAt: 'src/compliance/attest.ts',
            hostResponsibility: '   ',
          },
        ],
        []
      )
    )
    assert.match(problems.join(' '), /with no hostResponsibility/)
  })

  test('a boundAt pointing nowhere is a violation', ({ assert }) => {
    const problems = auditCapabilityBinding(
      filesFor(
        [
          {
            id: 'audit.chain',
            kind: 'enforce',
            decidedBy: 'library',
            boundAt: 'src/compliance/moved_away.ts',
          },
        ],
        ['audit.chain']
      )
    )
    assert.match(
      problems.join(' '),
      /names boundAt "src\/compliance\/moved_away.ts", which does not exist/
    )
  })

  test('a boundAt file that never mentions the id is a violation', ({ assert }) => {
    const files = filesFor(
      [
        {
          id: 'audit.chain',
          kind: 'enforce',
          decidedBy: 'library',
          boundAt: 'src/compliance/deciders.ts',
        },
      ],
      ['audit.chain']
    )
    // The table decides the id, so rule 3 is satisfied, but the FILE no longer carries
    // the literal. Only rule 2 can see this, which is why both exist.
    files[DECIDERS_PATH] = decidersSource(['audit.chain']).replace(/audit\.chain/g, 'other.id')
    const problems = auditCapabilityBinding(files)
    assert.match(problems.join(' '), /does not mention "audit.chain"/)
  })

  test('a decision the gate never reaches is an opinion, not enforcement', ({ assert }) => {
    const files = filesFor(
      [
        {
          id: 'audit.chain',
          kind: 'enforce',
          decidedBy: 'library',
          boundAt: 'src/compliance/deciders.ts',
        },
      ],
      ['audit.chain']
    )
    files[GATE_PATH] = "import AIException from '../exceptions/ai_exception.js'\n"
    const problems = auditCapabilityBinding(files)
    assert.match(problems.join(' '), /never emits guard.ai_residency_denied/)
  })

  test('a moved pinned file fails loudly rather than disabling the guard', ({ assert }) => {
    const problems = auditCapabilityBinding({
      [DECIDERS_PATH]: decidersSource([]),
      [ATTESTER_PATH]: ATTESTER_SOURCE,
      [GATE_PATH]: GATE_SOURCE,
    })
    assert.match(problems.join(' '), /I12 pins this path/)
  })

  test('a reshaped decider table is a failure, never an empty read', ({ assert }) => {
    // `parseDeciders` returns null rather than [] when it cannot find the table, because
    // "I could not find it" and "it is empty" are different facts. Collapsing them would
    // let a rename of the table silently satisfy every rule that reads its keys.
    assert.isNull(parseDeciders('const SOMETHING_ELSE = {}\n'))
    const files = filesFor(
      [
        {
          id: 'audit.chain',
          kind: 'enforce',
          decidedBy: 'library',
          boundAt: 'src/compliance/deciders.ts',
        },
      ],
      ['audit.chain']
    )
    files[DECIDERS_PATH] =
      "const RENAMED: Record<DecidedCapabilityId, Decider> = {\n  'audit.chain': () => null,\n}\n"
    const problems = auditCapabilityBinding(files)
    assert.match(problems.join(' '), /not in the expected shape/)
  })

  test('an unparseable descriptor is a failure, never a silent skip', ({ assert }) => {
    const source = [
      `export const AI_CAPABILITY_IDS = [`,
      `  'audit.chain',`,
      `] as const`,
      ``,
      `export const AI_CAPABILITY_MANIFEST: readonly CapabilityDescriptor[] = [`,
      `  {`,
      `    id: 'audit.chain',`,
      `    params: {},`,
      `  },`,
      `]`,
      ``,
    ].join('\n')
    const { problems } = parseManifest(source)
    assert.match(problems.join(' '), /missing a parseable kind, decidedBy or boundAt/)
  })

  test('a descriptor with no decidedBy at all is unparseable rather than assumed', ({ assert }) => {
    // The field is required by the type, so this is the shape a cast or a stale edit
    // leaves behind. Defaulting it either way would have the guard invent the answer it
    // exists to check.
    const source = [
      `export const AI_CAPABILITY_IDS = [`,
      `  'audit.chain',`,
      `] as const`,
      ``,
      `export const AI_CAPABILITY_MANIFEST: readonly CapabilityDescriptor[] = [`,
      `  {`,
      `    id: 'audit.chain',`,
      `    kind: 'enforce',`,
      `    boundAt: 'src/compliance/deciders.ts',`,
      `    params: {},`,
      `  },`,
      `]`,
      ``,
    ].join('\n')
    const { problems } = parseManifest(source)
    assert.match(problems.join(' '), /missing a parseable kind, decidedBy or boundAt/)
  })

  test('a published id with no descriptor is a violation', ({ assert }) => {
    const files = filesFor(
      [
        {
          id: 'audit.chain',
          kind: 'enforce',
          decidedBy: 'library',
          boundAt: 'src/compliance/deciders.ts',
        },
      ],
      ['audit.chain']
    )
    files[MANIFEST_PATH] = manifestSource([
      {
        id: 'audit.chain',
        kind: 'enforce',
        decidedBy: 'library',
        boundAt: 'src/compliance/deciders.ts',
      },
    ]).replace("  'audit.chain',", "  'audit.chain',\n  'ghost.id',")
    const problems = auditCapabilityBinding(files)
    assert.match(
      problems.join(' '),
      /"ghost.id" is in AI_CAPABILITY_IDS with no manifest descriptor/
    )
  })

  test('the parsers read the real shipped files', async ({ assert }) => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const repoRoot = join(process.cwd(), '..', '..')
    const manifest = readFileSync(join(repoRoot, MANIFEST_PATH), 'utf8')
    const deciders = readFileSync(join(repoRoot, DECIDERS_PATH), 'utf8')

    const { descriptors, publishedIds, problems } = parseManifest(manifest)
    assert.isEmpty(problems)
    assert.lengthOf(descriptors, AI_CAPABILITY_MANIFEST.length)
    assert.lengthOf(publishedIds, AI_CAPABILITY_MANIFEST.length)
    assert.deepEqual(
      descriptors.map((d: { id: string }) => d.id).sort(),
      AI_CAPABILITY_MANIFEST.map((d) => d.id).sort()
    )
    // The parser reads `decidedBy` off the real data, not just off a fixture, and agrees
    // with what the module exports.
    assert.deepEqual(
      descriptors
        .filter((d: { decidedBy: string }) => d.decidedBy === 'library')
        .map((d: { id: string }) => d.id)
        .sort(),
      [...DECIDED_CAPABILITIES].sort()
    )
    assert.deepEqual([...parseDeciders(deciders)!].sort(), [...DECIDED_CAPABILITIES].sort())
  })

  test('the real tree satisfies I12', async ({ assert }) => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const repoRoot = join(process.cwd(), '..', '..')
    const files: Record<string, string> = {}
    for (const rel of [MANIFEST_PATH, DECIDERS_PATH, ATTESTER_PATH, GATE_PATH]) {
      files[rel] = readFileSync(join(repoRoot, rel), 'utf8')
    }
    assert.deepEqual(auditCapabilityBinding(files), [])
  })
})
