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
import { DECIDED_CAPABILITIES } from '../../../src/compliance/evaluate.js'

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
 */

const MANIFEST_PATH = 'packages/ai/src/compliance/capabilities.ts'
const EVALUATOR_PATH = 'packages/ai/src/compliance/evaluate.ts'
const GATE_PATH = 'packages/ai/src/services/residency_gate.ts'

/** A minimal manifest source the parser accepts, so a rule can be exercised in isolation. */
function manifestSource(entries: { id: string; kind: string; boundAt: string }[]): string {
  const ids = entries.map((e) => `  '${e.id}',`).join('\n')
  const descriptors = entries
    .map(
      (e) =>
        `  {\n    id: '${e.id}',\n    kind: '${e.kind}',\n    boundAt: '${e.boundAt}',\n    params: {},\n    describe: 'x',\n    since: 1,\n  },`
    )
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

function evaluatorSource(decided: string[]): string {
  const arms = decided.map((id) => `  '${id}': () => null,`).join('\n')
  return ['const DECIDERS: Record<EnforceCapabilityId, Decider> = {', arms, '}', ''].join('\n')
}

const GATE_SOURCE = "import { deployPosture } from '../compliance/posture.js'\n"

test.group('architectural: I12, an advertised capability is an enforced one', () => {
  test('the shipped manifest and the shipped evaluator agree', ({ assert }) => {
    const advertised = AI_CAPABILITY_MANIFEST.filter(
      (d: CapabilityDescriptor) => d.kind === 'enforce'
    ).map((d) => d.id)
    assert.deepEqual([...DECIDED_CAPABILITIES].sort(), [...advertised].sort())
    assert.isNotEmpty(advertised, 'a manifest that enforces nothing would pass vacuously')
  })

  test('an advertised capability with no decider is a violation', ({ assert }) => {
    const problems = auditCapabilityBinding({
      [MANIFEST_PATH]: manifestSource([
        { id: 'egress.provider.allowlist', kind: 'enforce', boundAt: 'src/compliance/evaluate.ts' },
      ]),
      [EVALUATOR_PATH]: evaluatorSource([]),
      [GATE_PATH]: GATE_SOURCE,
    })
    assert.isAtLeast(problems.length, 1)
    assert.match(problems.join(' '), /no decider for "egress.provider.allowlist"/)
  })

  test('a decider for an unadvertised id is a violation too', ({ assert }) => {
    // The other direction: enforcement an operator cannot discover is enforcement they
    // cannot write a profile against, and cannot see in the matrix that refused them.
    const problems = auditCapabilityBinding({
      [MANIFEST_PATH]: manifestSource([
        { id: 'egress.provider.allowlist', kind: 'attest', boundAt: 'src/compliance/attest.ts' },
      ]),
      [EVALUATOR_PATH]: evaluatorSource(['egress.provider.allowlist']),
      [GATE_PATH]: GATE_SOURCE,
    })
    assert.match(problems.join(' '), /does not advertise as enforce/)
  })

  test('a boundAt pointing nowhere is a violation', ({ assert }) => {
    const problems = auditCapabilityBinding({
      [MANIFEST_PATH]: manifestSource([
        { id: 'audit.chain', kind: 'enforce', boundAt: 'src/compliance/moved_away.ts' },
      ]),
      [EVALUATOR_PATH]: evaluatorSource(['audit.chain']),
      [GATE_PATH]: GATE_SOURCE,
    })
    assert.match(
      problems.join(' '),
      /names boundAt "src\/compliance\/moved_away.ts", which does not exist/
    )
  })

  test('a boundAt file that never mentions the id is a violation', ({ assert }) => {
    const problems = auditCapabilityBinding({
      [MANIFEST_PATH]: manifestSource([
        { id: 'audit.chain', kind: 'enforce', boundAt: 'src/compliance/evaluate.ts' },
      ]),
      [EVALUATOR_PATH]:
        "const DECIDERS: Record<EnforceCapabilityId, Decider> = {\n  'other.id': () => null,\n}\n",
      [GATE_PATH]: GATE_SOURCE,
    })
    assert.match(problems.join(' '), /does not mention "audit.chain"/)
  })

  test('a decision the gate never reaches is an opinion, not enforcement', ({ assert }) => {
    const problems = auditCapabilityBinding({
      [MANIFEST_PATH]: manifestSource([
        { id: 'audit.chain', kind: 'enforce', boundAt: 'src/compliance/evaluate.ts' },
      ]),
      [EVALUATOR_PATH]: evaluatorSource(['audit.chain']),
      [GATE_PATH]: "import AIException from '../exceptions/ai_exception.js'\n",
    })
    assert.match(problems.join(' '), /never emits guard.ai_residency_denied/)
  })

  test('a moved pinned file fails loudly rather than disabling the guard', ({ assert }) => {
    const problems = auditCapabilityBinding({
      [EVALUATOR_PATH]: evaluatorSource([]),
      [GATE_PATH]: GATE_SOURCE,
    })
    assert.match(problems.join(' '), /I12 pins this path/)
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
    assert.match(problems.join(' '), /missing a parseable kind or boundAt/)
  })

  test('a published id with no descriptor is a violation', ({ assert }) => {
    const source = manifestSource([
      { id: 'audit.chain', kind: 'enforce', boundAt: 'src/compliance/evaluate.ts' },
    ]).replace("  'audit.chain',", "  'audit.chain',\n  'ghost.id',")
    const problems = auditCapabilityBinding({
      [MANIFEST_PATH]: source,
      [EVALUATOR_PATH]: evaluatorSource(['audit.chain']),
      [GATE_PATH]: GATE_SOURCE,
    })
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
    const evaluator = readFileSync(join(repoRoot, EVALUATOR_PATH), 'utf8')

    const { descriptors, publishedIds, problems } = parseManifest(manifest)
    assert.isEmpty(problems)
    assert.lengthOf(descriptors, AI_CAPABILITY_MANIFEST.length)
    assert.lengthOf(publishedIds, AI_CAPABILITY_MANIFEST.length)
    assert.deepEqual(
      descriptors.map((d: { id: string }) => d.id).sort(),
      AI_CAPABILITY_MANIFEST.map((d) => d.id).sort()
    )
    assert.deepEqual([...parseDeciders(evaluator)!].sort(), [...DECIDED_CAPABILITIES].sort())
  })

  test('the real tree satisfies I12', async ({ assert }) => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const repoRoot = join(process.cwd(), '..', '..')
    const files: Record<string, string> = {}
    for (const rel of [
      MANIFEST_PATH,
      EVALUATOR_PATH,
      GATE_PATH,
      'packages/ai/src/compliance/attest.ts',
    ]) {
      files[rel] = readFileSync(join(repoRoot, rel), 'utf8')
    }
    assert.deepEqual(auditCapabilityBinding(files), [])
  })
})
