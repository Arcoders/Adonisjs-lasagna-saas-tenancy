import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
// The definition of "the code this package ships" lives with the I9 guard. Reused
// rather than re-derived: two answers to that question is how one of them ends up
// scanning half the package, which is the bug this very import exists downstream of.
import { auditedCorpus } from '../../../../../scripts/check-ai-invariant-9.mjs'

/**
 * `safeFetch` throws `SafeFetchError` for two different events, and the class alone
 * cannot tell them apart.
 *
 * `url_blocks_private` is the guard REFUSING to dial an address: a config fault,
 * permanently true, fatal. `network_error` and `url_dns_failure` are the guard
 * having dialed and found nothing there: an outage, transient, retryable. The
 * kernel sets `retryable` for exactly this purpose and says so in its docblock.
 *
 * Four call sites in this package read `instanceof SafeFetchError` and treated
 * both as the first one. The consequences were not cosmetic. A vendor's DNS blip
 * came back as `byok_endpoint_blocked`, a fatal 400 naming the operator's own
 * configuration for something that would have cleared on retry. A self-hosted box
 * that was simply down, which is the single case the reachability probe exists
 * for, was reported to the operator as an SSRF refusal and sent them to audit
 * their origin list instead of starting the model server.
 *
 * The fix is one shared predicate. This spec is what stops the fifth call site
 * from reaching for `instanceof` again, because that is the shape that reads
 * correct and is not.
 */

const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))
const CLASS_CHECK = /instanceof\s+SafeFetchError/g
// A CALL, with its parenthesis. The first version of this rule asked only whether the
// name appeared in the file, and the mutant that proved it useless was the obvious one:
// delete the decision and leave the import. The name was still there and the guard was
// still green. Counting calls is what makes the assertion about what the file DOES.
const PREDICATE_CALL = /\bisPinRefusal\s*\(/g

function count(source: string, re: RegExp): number {
  return [...source.matchAll(re)].length
}

/** Comment lines are blanked, so prose about the rule never counts as a violation. */
function stripComments(source: string): string {
  return source
    .split('\n')
    .map((line) => {
      const t = line.trim()
      return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') ? '' : line
    })
    .join('\n')
}

function shippedSources(): Array<{ path: string; code: string }> {
  const paths: string[] = auditedCorpus()
  return paths.map((path) => ({
    path,
    code: stripComments(readFileSync(join(REPO_ROOT, path), 'utf8')),
  }))
}

test.group('Architectural: a pin refusal is decided by retryable, never by the class', () => {
  test('every class check is matched by a call to isPinRefusal in the same module', ({
    assert,
  }) => {
    // Matched one for one. The class check is allowed as a NARROWING (is this even a
    // safeFetch error), which is how the ingestion path uses it, but it may never be
    // the whole decision: somewhere in that module the refusal has to be told from
    // the failed connection, and there is exactly one way to ask.
    const offenders = shippedSources()
      .map((file) => ({
        path: file.path,
        checks: count(file.code, CLASS_CHECK),
        decisions: count(file.code, PREDICATE_CALL),
      }))
      .filter((file) => file.checks > 0 && file.decisions < file.checks)
      .map((file) => `${file.path} (${file.checks} class check(s), ${file.decisions} decision(s))`)

    assert.deepEqual(
      offenders,
      [],
      [
        'These modules decide what a SafeFetchError MEANS from its class alone:',
        ...offenders.map((p) => `  - ${p}`),
        '',
        'safeFetch throws that class both for a request it refused to make and for',
        'one it made and could not complete. Import isPinRefusal from',
        "'@adonisjs-lasagna/saas-tenancy/safe-fetch' and decide on that, or a box",
        'that is merely down gets reported as a security refusal.',
      ].join('\n')
    )
  })

  test('the rule is not inert: the call sites it governs still exist', ({ assert }) => {
    // If this drops to zero the rule above passes vacuously forever, which is how a
    // guard outlives the thing it guards without anybody noticing.
    const classifiers = shippedSources().filter((file) => count(file.code, CLASS_CHECK) > 0)

    assert.isAtLeast(
      classifiers.length,
      3,
      'no module classifies a SafeFetchError any more; either this rule is obsolete ' +
        'or the corpus stopped reaching the providers'
    )
  })

  test('and the corpus reaches the files the rule is about', ({ assert }) => {
    const scanned = new Set(shippedSources().map((file) => file.path))

    for (const expected of [
      'packages/ai/src/providers/base_provider.ts',
      'packages/ai/src/providers/openai_compatible_embedding_provider.ts',
      'packages/ai/src/services/embedding_ingestion_service.ts',
    ]) {
      assert.isTrue(scanned.has(expected), `${expected} must be inside the scanned corpus`)
    }
  })
})
