import { test } from '@japa/runner'
import { existsSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { walkTsFiles } from '../../helpers/walk_ts_files.js'
import { CRYPTO_GUARD_REGISTRY } from '../../../src/isthmus/crypto_guard_registry.js'
import { CRYPTO_NO_SILENT_GUARD_ALLOWLIST } from '../../../src/isthmus/no_silent_crypto_guard_allowlist.js'

/**
 * No silent crypto guard: the satellite mirror of the kernel's / AI's scan. A
 * fail-closed rejection (detected by the "Refusing …" guard idiom adjacent to a
 * `throw`) must either belong to a registered crypto guard that emits, or carry a
 * written allowlist reason. Same detector shape as the kernel and AI specs so the
 * convention cannot drift: from each `throw new` line, look FORWARD up to 4 non-comment
 * lines for the "refus…" message.
 *
 * A refusal clears the bar three ways: its file is the registry's `guardFile` and
 * emits, the THROW ITSELF is preceded by an emit of some other registered guard id
 * (see `refusalHasAdjacentEmit` — one id legitimately has several emit sites), or
 * the file is allowlisted with a written reason. Note which of those is per-file
 * and which is per-site: the middle one is per-SITE on purpose, because a file that
 * emits somewhere is not licensed to refuse silently everywhere else.
 *
 * The second group pins the registry contract itself: guard files exist and emit,
 * every emit call in src references a registered id, ids and event names stay inside
 * the satellite-namespaced taxonomy, and evidence and review dates are real.
 */

const CRYPTO_ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const SRC_ROOT = join(CRYPTO_ROOT, 'src')

const THROW_LINE = /\bthrow new /
const REFUSAL = /refus/i
const WINDOW = 4

const REGISTERED_FILES = new Set<string>(CRYPTO_GUARD_REGISTRY.map((e) => e.guardFile))
const REGISTERED_IDS = new Set<string>(CRYPTO_GUARD_REGISTRY.map((e) => e.id))
const ALLOWED_FILES = new Set(CRYPTO_NO_SILENT_GUARD_ALLOWLIST.map((e) => e.path))
const EMIT_CALL = /emitCryptoGuardEvent\(\s*'([^']+)'/g

/** How far ABOVE a refusal throw its accompanying emit may sit. */
const EMIT_WINDOW = 8

/**
 * Whether THIS refusal throw is accompanied by an emitted, registered guard.
 *
 * `guardFile` is single-valued, but one guard id legitimately has several emit
 * sites: `guard.crypto_keyprovider_unavailable` is registered against the env
 * provider and emitted three times from the HTTP one as well. Judging by file
 * identity alone called the second site a silent rejection, which it is not — it
 * emits the same registered guard immediately before it throws.
 *
 * The first version of this exemption asked a FILE-level question, and that was a
 * hole rather than a fix: one emit anywhere excused EVERY refusal in the file, so a
 * new silent refusal added to the crypto satellite's only HTTP egress base class
 * would have shipped green with no Isthmus event and no audit row. The association
 * between a throw and its emit was never checked, while the docblock claimed it
 * was. It is checked now: the emit must sit within {@link EMIT_WINDOW} lines ABOVE
 * this throw, mirroring the forward window that finds the site. An unregistered id
 * still exempts nothing.
 */
function refusalHasAdjacentEmit(src: string, throwLine: number): boolean {
  const lines = src.split('\n')
  const from = Math.max(0, throwLine - 1 - EMIT_WINDOW)
  const above = lines.slice(from, throwLine).join('\n')
  const ids = [...above.matchAll(new RegExp(EMIT_CALL.source, 'g'))].map((m) => m[1]!)
  return ids.length > 0 && ids.every((id) => REGISTERED_IDS.has(id))
}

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

test.group('architectural: no silent crypto guard', () => {
  test('every refusal throw site is registered-and-emitting or allowlisted', ({ assert }) => {
    const violations: string[] = []
    for (const file of walkTsFiles(SRC_ROOT)) {
      const rel = relative(CRYPTO_ROOT, file).replace(/\\/g, '/')
      const src = readFileSync(file, 'utf8')
      const sites = refusalThrowSites(src)
      if (sites.length === 0) continue
      if (ALLOWED_FILES.has(rel)) continue
      if (REGISTERED_FILES.has(rel) && src.includes('emitCryptoGuardEvent(')) continue
      // Per SITE, not per file: a file that emits somewhere is not thereby licensed
      // to refuse silently everywhere else.
      const unguarded = sites.filter((line) => !refusalHasAdjacentEmit(src, line))
      if (unguarded.length === 0) continue
      violations.push(`${rel}:${unguarded.join(',')}`)
    }
    assert.deepEqual(
      violations,
      [],
      [
        'Found fail-closed crypto guard(s) that reject silently. Either register the guard in',
        'CRYPTO_GUARD_REGISTRY (src/isthmus/crypto_guard_registry.ts) and emit before the throw,',
        'or add the file to CRYPTO_NO_SILENT_GUARD_ALLOWLIST with a written reason.',
        '',
        'Violations:',
        ...violations.map((v) => '  - ' + v),
      ].join('\n')
    )
  })

  test('the allowlist is not stale (paths exist and still contain a refusal site)', ({
    assert,
  }) => {
    for (const { path } of CRYPTO_NO_SILENT_GUARD_ALLOWLIST) {
      const full = join(CRYPTO_ROOT, path)
      assert.isTrue(existsSync(full), `allowlisted path no longer exists: ${path}`)
      const sites = refusalThrowSites(readFileSync(full, 'utf8'))
      assert.isAbove(sites.length, 0, `allowlisted path has no refusal site left: ${path}`)
    }
  })

  test('every allowlist entry carries a written reason', ({ assert }) => {
    for (const entry of CRYPTO_NO_SILENT_GUARD_ALLOWLIST) {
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
      `throw new CryptoException('shred_refused', 'refusing to shred: legal hold')`,
      [
        `throw new CryptoException(`,
        `  'tenant_scope_mismatch',`,
        `  'refusing a wrapped-DEK query'`,
        `)`,
      ].join('\n'),
    ]
    const clean = [
      `throw new CryptoException('dek_missing', '[crypto] no live DEK for this subject')`,
      [`// Refuse unless the caller explicitly overrides.`, `throw new Error('duplicate')`].join(
        '\n'
      ),
      [`throw new Error('duplicate')`, `// refuses to fall through`].join('\n'),
    ]
    for (const s of flagged) assert.isAbove(refusalThrowSites(s).length, 0, `should flag:\n${s}`)
    for (const s of clean) assert.lengthOf(refusalThrowSites(s), 0, `should NOT flag:\n${s}`)
  })

  test('the exemption is per-site: an emit elsewhere in the file excuses nothing', ({ assert }) => {
    // THE anti-inert test the first version of this exemption was missing. It only
    // proved an invented id could not exempt, and said nothing about scope — so a
    // file-wide check passed it while excusing every refusal in the file.
    const realId = CRYPTO_GUARD_REGISTRY[0]!.id
    const emitAtTop = [
      `function a() {`,
      `  emitCryptoGuardEvent('${realId}')`,
      `}`,
      ...Array.from({ length: EMIT_WINDOW + 4 }, () => `// padding`),
      `function b() {`,
      `  throw new CryptoException('x', 'refusing to do the thing')`,
      `}`,
    ].join('\n')

    const sites = refusalThrowSites(emitAtTop)
    assert.lengthOf(sites, 1, 'the refusal must still be detected')
    assert.isFalse(
      refusalHasAdjacentEmit(emitAtTop, sites[0]!),
      'an emit in another function must not excuse a silent refusal in this one'
    )

    const emitAdjacent = [
      `function b() {`,
      `  emitCryptoGuardEvent('${realId}')`,
      `  throw new CryptoException('x', 'refusing to do the thing')`,
      `}`,
    ].join('\n')
    assert.isTrue(
      refusalHasAdjacentEmit(emitAdjacent, refusalThrowSites(emitAdjacent)[0]!),
      'ANTI-INERT: the adjacent case must still be excused, or the rule is unusable'
    )
  })

  test('the second-emit-site exemption cannot be satisfied by inventing a guard id', ({
    assert,
  }) => {
    // ANTI-INERT for `emitsRegisteredGuard`. The exemption exists so one registered
    // guard may be emitted from more than one file; it must not become a way to
    // silence the scan by emitting something that is not a guard at all.
    const realId = CRYPTO_GUARD_REGISTRY[0]!.id
    assert.isTrue(
      refusalHasAdjacentEmit(
        `emitCryptoGuardEvent('${realId}')
throw new CryptoException('x','refusing')`,
        2
      ),
      'a registered id is what the exemption is for'
    )
    assert.isFalse(
      refusalHasAdjacentEmit(
        `emitCryptoGuardEvent('guard.not_a_real_guard')
throw new CryptoException('x','refusing')`,
        2
      ),
      'an unregistered id must not exempt anything'
    )
    assert.isFalse(
      refusalHasAdjacentEmit(
        `emitCryptoGuardEvent('${realId}')\nemitCryptoGuardEvent('guard.made_up')\nthrow new CryptoException('x','refusing')`,
        3
      ),
      'every emitted id has to be registered, not merely one of them'
    )
    assert.isFalse(refusalHasAdjacentEmit('no emit at all here', 1), 'silence exempts nothing')
  })
})

test.group('architectural: crypto guard registry contract', () => {
  test('every guardFile exists and contains an emit call for its id', ({ assert }) => {
    for (const entry of CRYPTO_GUARD_REGISTRY) {
      const full = join(CRYPTO_ROOT, entry.guardFile)
      assert.isTrue(existsSync(full), `${entry.id}: guardFile missing (${entry.guardFile})`)
      const src = readFileSync(full, 'utf8')
      assert.include(
        src,
        `emitCryptoGuardEvent('${entry.id}'`,
        `${entry.id}: guardFile never emits its own id`
      )
    }
  })

  test('every emit call in src references a registered id', ({ assert }) => {
    const ids = new Set<string>(CRYPTO_GUARD_REGISTRY.map((e) => e.id))
    const strays: string[] = []
    for (const file of walkTsFiles(SRC_ROOT)) {
      const src = readFileSync(file, 'utf8')
      for (const match of src.matchAll(/emitCryptoGuardEvent\(\s*'([^']+)'/g)) {
        if (!ids.has(match[1]!)) {
          strays.push(`${relative(CRYPTO_ROOT, file).replace(/\\/g, '/')}: ${match[1]}`)
        }
      }
    }
    assert.deepEqual(strays, [], `emit calls with unregistered ids:\n${strays.join('\n')}`)
  })

  test('ids and event names stay inside the satellite-namespaced taxonomy', ({ assert }) => {
    const seen = new Set<string>()
    for (const entry of CRYPTO_GUARD_REGISTRY) {
      assert.match(
        entry.id,
        /^guard\.crypto_[a-z_]+$/,
        `${entry.id}: id outside the crypto_ namespace`
      )
      assert.match(
        entry.event,
        /^isthmus:guard:crypto_[a-z_]+:rejected$/,
        `${entry.id}: event outside the documented taxonomy`
      )
      assert.isFalse(seen.has(entry.id), `duplicate id: ${entry.id}`)
      seen.add(entry.id)
    }
  })

  test('every entry carries real evidence and coherent review dates', ({ assert }) => {
    for (const entry of CRYPTO_GUARD_REGISTRY) {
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
