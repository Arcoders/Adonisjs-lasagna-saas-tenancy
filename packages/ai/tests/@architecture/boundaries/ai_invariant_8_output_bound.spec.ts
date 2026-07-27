import { test } from '@japa/runner'
// The I8 guard is a repo-root script (it runs in `npm run check`); import its
// pure auditor to exercise the rule that every streaming-spine invocation wires a
// validateFragment output bound (the bytes of a leaking / over-cap fragment never
// reach the socket).
import {
  auditGateComposition,
  auditOutputBounds,
} from '../../../../../scripts/check-ai-invariant-8.mjs'

const GATE = 'packages/ai/src/gateway/output_gate.ts'

/** A composer body with the three stages in the order the rule requires. */
const wellFormed = `
export function composeOutputGate(options) {
  const { bound } = options
  const window = createOutputWindow(inspect, opts, stats)
  return (fragment) => {
    const bounded = bound(fragment)
    if (bounded === null) return null
    const inspected = window(bounded.data)
    if (inspected === null) return null
    return bound({ ...bounded, data: inspected })
  }
}
`

test.group('architectural: I8 output-bound guard', () => {
  test('a spine call that wires validateFragment passes', ({ assert }) => {
    const problems = auditOutputBounds([
      {
        path: 'src/gateway/ai_chat_controller.ts',
        source:
          'await this.deps.stream.stream(\n  target,\n  producer,\n  { label: "ai:chat", validateFragment: boundedFragmentGate }\n)',
      },
    ])
    assert.deepEqual(problems, [])
  })

  test('a spine call with NO validateFragment is an I8 violation', ({ assert }) => {
    const problems = auditOutputBounds([
      {
        path: 'src/x.ts',
        source: 'await this.deps.stream.stream(\n  target,\n  producer,\n  { label: "ai:chat" }\n)',
      },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0], /no validateFragment output bound/)
  })

  test('the raw provider.stream producer is not the spine (not flagged)', ({ assert }) => {
    const problems = auditOutputBounds([
      { path: 'src/x.ts', source: '(signal) => provider.stream(request, signal)' },
    ])
    assert.deepEqual(problems, [])
  })

  test('a comment naming .stream.stream is not flagged', ({ assert }) => {
    const problems = auditOutputBounds([
      { path: 'src/x.ts', source: '// the spine is invoked as x.stream.stream(target, ...)' },
    ])
    assert.deepEqual(problems, [])
  })
})

test.group('architectural: I8 bound-first-and-last over the three-stage gate', () => {
  test('the shipped composition passes', ({ assert }) => {
    assert.deepEqual(auditGateComposition([{ path: GATE, source: wellFormed }]), [])
  })

  test('a missing gate file is a violation, never a silent pass', ({ assert }) => {
    const problems = auditGateComposition([{ path: 'src/other.ts', source: wellFormed }])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /missing/)
  })

  test('inspection with no re-bound after it is a violation', ({ assert }) => {
    const problems = auditGateComposition([
      {
        path: GATE,
        source: `
export function composeOutputGate(options) {
  const { bound } = options
  return (fragment) => {
    const bounded = bound(fragment)
    const inspected = window(bounded.data)
    return { ...bounded, data: inspected }
  }
}
`,
      },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /does not RETURN the output bound/)
  })

  test('a gate that degenerated into bound-then-bound is a violation', ({ assert }) => {
    const problems = auditGateComposition([
      {
        path: GATE,
        source: `
export function composeOutputGate(options) {
  const { bound } = options
  return (fragment) => {
    const bounded = bound(fragment)
    if (bounded === null) return null
    return bound(bounded)
  }
}
`,
      },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /runs no inspection window/)
  })

  test('inspecting BEFORE the bound is a violation', ({ assert }) => {
    const problems = auditGateComposition([
      {
        path: GATE,
        source: `
export function composeOutputGate(options) {
  const { bound } = options
  return (fragment) => {
    const inspected = window(fragment.data)
    if (inspected === null) return null
    const bounded = bound({ ...fragment, data: inspected })
    return bound(bounded)
  }
}
`,
      },
    ])
    assert.isTrue(problems.some((problem) => /runs BEFORE the output bound/.test(problem)))
  })

  test('a renamed composer is a violation rather than an unread file', ({ assert }) => {
    const problems = auditGateComposition([
      { path: GATE, source: 'export function composeRedactionGate(options) { return options }' },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /no composeOutputGate declaration/)
  })
})
