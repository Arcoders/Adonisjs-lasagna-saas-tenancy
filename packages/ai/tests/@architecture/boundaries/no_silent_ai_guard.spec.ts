import { test } from '@japa/runner'
import { existsSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { walkTsFiles } from '../../helpers/walk_ts_files.js'
import { AI_GUARD_REGISTRY } from '../../../src/guards/ai_guard_registry.js'
import { AI_NO_SILENT_GUARD_ALLOWLIST } from '../../../src/guards/no_silent_ai_guard_allowlist.js'

/**
 * No silent AI guard: the satellite mirror of the kernel's scan. A fail-closed
 * rejection (detected by the "Refusing …" guard idiom adjacent to a `throw`)
 * must either belong to a registered AI guard that emits, or carry a written
 * allowlist reason. Same detector shape as the kernel spec so the convention
 * cannot drift between the packages: from each `throw new` line, look FORWARD
 * up to 4 non-comment lines for the "refus…" message.
 *
 * The second group pins the registry contract itself (the kernel's
 * isthmus_contract discipline): guard files exist and emit, every emit call in
 * src references a registered id, ids and event names stay inside the
 * satellite-namespaced taxonomy, and evidence and review dates are real.
 */

const AI_ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const SRC_ROOT = join(AI_ROOT, 'src')

const THROW_LINE = /\bthrow new /
const REFUSAL = /refus/i
const WINDOW = 4

const REGISTERED_FILES = new Set<string>(AI_GUARD_REGISTRY.map((e) => e.guardFile))
const ALLOWED_FILES = new Set(AI_NO_SILENT_GUARD_ALLOWLIST.map((e) => e.path))

function isComment(line: string): boolean {
  const t = line.trim()
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')
}

/** Line numbers (1-based) of fail-closed throw sites in a source text. */
export function refusalThrowSites(src: string): number[] {
  const lines = src.split('\n')
  const sites: number[] = []
  lines.forEach((line, i) => {
    if (isComment(line) || !THROW_LINE.test(line)) return
    const window = lines.slice(i, i + WINDOW + 1).filter((l) => !isComment(l))
    if (window.some((l) => REFUSAL.test(l))) sites.push(i + 1)
  })
  return sites
}

test.group('architectural: no silent AI guard', () => {
  test('every refusal throw site is registered-and-emitting or allowlisted', ({ assert }) => {
    const violations: string[] = []
    for (const file of walkTsFiles(SRC_ROOT)) {
      const rel = relative(AI_ROOT, file).replace(/\\/g, '/')
      const src = readFileSync(file, 'utf8')
      const sites = refusalThrowSites(src)
      if (sites.length === 0) continue
      if (ALLOWED_FILES.has(rel)) continue
      if (REGISTERED_FILES.has(rel) && src.includes('emitAiGuardEvent(')) continue
      violations.push(`${rel}:${sites.join(',')}`)
    }
    assert.deepEqual(
      violations,
      [],
      [
        'Found fail-closed AI guard(s) that reject silently. Either register the guard in',
        'AI_GUARD_REGISTRY (src/guards/ai_guard_registry.ts) and emit before the throw, or',
        'add the file to AI_NO_SILENT_GUARD_ALLOWLIST with a written reason.',
        '',
        'Violations:',
        ...violations.map((v) => '  - ' + v),
      ].join('\n')
    )
  })

  test('the allowlist is not stale (paths exist and still contain a refusal site)', ({
    assert,
  }) => {
    for (const { path } of AI_NO_SILENT_GUARD_ALLOWLIST) {
      const full = join(AI_ROOT, path)
      assert.isTrue(existsSync(full), `allowlisted path no longer exists: ${path}`)
      const sites = refusalThrowSites(readFileSync(full, 'utf8'))
      assert.isAbove(sites.length, 0, `allowlisted path has no refusal site left: ${path}`)
    }
  })

  test('every allowlist entry carries a written reason', ({ assert }) => {
    for (const entry of AI_NO_SILENT_GUARD_ALLOWLIST) {
      assert.isAbove(
        entry.why.trim().length,
        20,
        `allowlist entry ${entry.path} needs a real reason, not a stub`
      )
    }
  })

  test('detector controls: flags refusal throws, ignores comments and plain errors', ({
    assert,
  }) => {
    const flagged = [
      `throw new Error('Refusing to mount AI routes without a membership gate')`,
      [
        `throw new AIException(`,
        `  'provider_not_allowed',`,
        `  'Refusing to stream: x'`,
        `)`,
      ].join('\n'),
    ]
    const clean = [
      `throw new Error('[ai] config.ai must be an object')`,
      // A comment above the throw must not flag it (forward-only window).
      [`// Refuse unless the caller explicitly overrides.`, `throw new Error('duplicate')`].join(
        '\n'
      ),
      // A refusal in a comment BELOW the throw's statement is still a comment.
      [`throw new Error('duplicate')`, `// refuses to fall through`].join('\n'),
    ]
    for (const s of flagged) {
      assert.isAbove(refusalThrowSites(s).length, 0, `should flag:\n${s}`)
    }
    for (const s of clean) {
      assert.lengthOf(refusalThrowSites(s), 0, `should NOT flag:\n${s}`)
    }
  })
})

test.group('architectural: AI guard registry contract', () => {
  test('every guardFile exists and contains an emit call', ({ assert }) => {
    // IT PINNED A SPELLING AND NOT THE RULE, and K1 (D12-I1) is what showed it. The assertion was
    // `emitAiGuardEvent('<id>'`, the id ADJACENT to the call, and `ai_provider_registry.ts` emits
    // `guard.ai_streaming_capability` through `GUARD_BY_PROVIDER_REFUSAL`, a total
    // `Record<AIProviderRefusal, AiGuardId | null>`, so that a refusal added without a decision
    // about guards does not compile. The emission still happens, in the same file, with the same
    // id, at the same point before the throw: what moved is that the id is a value in a table
    // rather than a literal in the argument. That is the class D4 measured in two guards of its
    // own, a rule about where the characters sit standing in for a rule about what the file does.
    //
    // THE TWO HALVES ARE SEPARATE NOW, and the cost of the second is stated rather than implied: a
    // file carrying the id only in prose beside an unrelated emit would pass. What carries the
    // real weight is the behavioural witness next door, `TRIP_MATRIX`'s recipe per guard id, which
    // DRIVES the refusal and asserts the dispatch: for this guard it registers a non-streaming
    // provider and watches the event. A text scan cannot do that and should not pretend to.
    for (const entry of AI_GUARD_REGISTRY) {
      const full = join(AI_ROOT, entry.guardFile)
      assert.isTrue(existsSync(full), `${entry.id}: guardFile missing (${entry.guardFile})`)
      const src = readFileSync(full, 'utf8')
      assert.include(src, 'emitAiGuardEvent(', `${entry.id}: guardFile emits no guard at all`)
      assert.include(src, `'${entry.id}'`, `${entry.id}: guardFile never names its own id`)
    }
  })

  test('every emit call in src references a registered id', ({ assert }) => {
    const ids = new Set<string>(AI_GUARD_REGISTRY.map((e) => e.id))
    const strays: string[] = []
    for (const file of walkTsFiles(SRC_ROOT)) {
      const src = readFileSync(file, 'utf8')
      for (const match of src.matchAll(/emitAiGuardEvent\(\s*'([^']+)'/g)) {
        const id = match[1]!
        if (!ids.has(id)) {
          strays.push(`${relative(AI_ROOT, file).replace(/\\/g, '/')}: ${id}`)
        }
      }
    }
    assert.deepEqual(strays, [], `emit calls with unregistered ids:\n${strays.join('\n')}`)
  })

  test('ids and event names stay inside the satellite-namespaced taxonomy', ({ assert }) => {
    const seen = new Set<string>()
    for (const entry of AI_GUARD_REGISTRY) {
      assert.match(entry.id, /^guard\.ai_[a-z_]+$/, `${entry.id}: id outside the ai_ namespace`)
      // TWO VERBS SINCE G4, by the user's decision of 2026-11-18, and the second one is
      // not a relaxation. `rejected` was the only verb while every row rejected
      // something, and `guard.ai_advisory_would_refuse` is the first that RECORDS: it
      // reports what an advisory obligation would have refused and denies nothing, so
      // naming its event `:rejected` would have put a false word in an operator's event
      // stream to satisfy a regex. The kernel already admits the shape this package's
      // narrowing did not: sol types the payload's `event` as a plain `string` and
      // defines `IsthmusFailMode`'s `'open'` as a guard that "degrades/records".
      //
      // The alternative was spelled out and declined: keep one verb and lie in it. A
      // third verb is another decision, which is why both are listed rather than the
      // position being relaxed to `[a-z]+`.
      assert.match(
        entry.event,
        /^isthmus:guard:ai_[a-z_]+:(rejected|rehearsed)$/,
        `${entry.id}: event outside the documented taxonomy`
      )
      // And the verb has to MATCH the posture, which is the half a widened pattern would
      // otherwise drop: a fail-closed guard rejects, and only a fail-open one may
      // rehearse. Without this, the widening would let any row claim either word.
      const verb = entry.event.endsWith(':rehearsed') ? 'rehearsed' : 'rejected'
      if (verb === 'rehearsed') {
        assert.equal(
          entry.failMode,
          'open',
          `${entry.id}: an event that rehearses cannot come from a fail-closed guard`
        )
      }
      assert.isFalse(seen.has(entry.id), `duplicate id: ${entry.id}`)
      seen.add(entry.id)
    }
  })

  test('every entry carries real evidence and coherent review dates', ({ assert }) => {
    for (const entry of AI_GUARD_REGISTRY) {
      assert.isAbove(
        entry.evidence.ref.trim().length,
        20,
        `${entry.id}: evidence.ref needs a real reason, not a stub`
      )
      const reviewed = Date.parse(entry.reviewed)
      const nextReview = Date.parse(entry.nextReview)
      assert.isFalse(Number.isNaN(reviewed), `${entry.id}: reviewed does not parse`)
      assert.isFalse(Number.isNaN(nextReview), `${entry.id}: nextReview does not parse`)
      assert.isAbove(nextReview, reviewed, `${entry.id}: nextReview must be after reviewed`)
    }
  })
})
