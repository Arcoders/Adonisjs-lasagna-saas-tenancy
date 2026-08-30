import { test } from '@japa/runner'
import { fileURLToPath } from 'node:url'

/**
 * The corpus a source scan reads is itself a thing that can be wrong, and wrong in
 * the one direction nothing notices: too small.
 *
 * Git's `**` is only magic as a whole path component, so the pathspec
 * `packages/ai/src/[**]/*.ts` needs a literal `/` after `src` and matches at depth
 * two or more ONLY. Every file directly under the directory is dropped and the scan
 * says OK, because "found no violations" and "read no files" print the same line.
 * Fifteen scanners were written that way. Eleven AI guards never saw `constants.ts`,
 * `define_config.ts`, `index.ts`, `routes.ts`, `tools.ts` or `validate_config.ts`;
 * four repo-wide guards and the shared backoffice-model discovery missed 110
 * `packages/<pkg>/src/*.ts` files; and two pathspecs matched nothing whatsoever.
 *
 * Two halves, because the CI gate `scripts/check-corpus-pathspecs.mjs` can only see
 * the textual half. This spec pins the BEHAVIOUR of the shared helper the gate points
 * everyone at: that it really does return the depth-1 files the old form dropped, and
 * that it refuses an empty corpus rather than handing back a silent zero.
 */

const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))

const { trackedFiles } = (await import(
  new URL('../../../../../scripts/lib/tracked-files.mjs', import.meta.url).href
)) as {
  trackedFiles: (
    root: string,
    options: {
      subject: string
      dirs?: string[]
      extensions?: string[]
      match?: (path: string) => boolean
      exclude?: (path: string) => boolean
    }
  ) => string[]
}

/** The six modules that sit directly under `packages/ai/src` and were invisible for months. */
const DEPTH_ONE = [
  'packages/ai/src/constants.ts',
  'packages/ai/src/define_config.ts',
  'packages/ai/src/index.ts',
  'packages/ai/src/routes.ts',
  'packages/ai/src/tools.ts',
  'packages/ai/src/validate_config.ts',
]

test.group('corpus pathspecs', () => {
  test('the shared helper returns the depth-1 files a ** pathspec drops', ({ assert }) => {
    const files = trackedFiles(REPO_ROOT, { subject: 'spec', dirs: ['packages/ai/src'] })
    for (const path of DEPTH_ONE) {
      assert.include(
        files,
        path,
        `${path} sits directly under packages/ai/src and is exactly what the old ` +
          '`packages/ai/src/**/*.ts` pathspec silently dropped'
      )
    }
  })

  test('a directory with only depth-1 files is not empty', ({ assert }) => {
    // `packages/ai/tenant_migrations/**/*.ts` matched ZERO files: both embeddings
    // migrations live at depth 1. This is the case that proves the difference,
    // because the broken form did not merely narrow the corpus, it emptied it.
    const files = trackedFiles(REPO_ROOT, {
      subject: 'spec',
      dirs: ['packages/ai/tenant_migrations'],
    })
    assert.isAbove(files.length, 0)
    assert.isTrue(
      files.every((path) => path.split('/').length === 4),
      'every AI tenant migration is a depth-1 file, which is why the ** form saw none of them'
    )
  })

  test('an empty corpus is refused, never returned', ({ assert }) => {
    // The root fix. A scan whose corpus came back empty reports success having read
    // nothing, so the helper refuses one file lower down and no individual scanner
    // has to remember the rule.
    assert.throws(
      () =>
        trackedFiles(REPO_ROOT, { subject: 'a directory nobody has', dirs: ['packages/ai/nope'] }),
      /matched no tracked files/
    )
  })

  test('a glob in `dirs` is refused rather than quietly under-matching', ({ assert }) => {
    assert.throws(
      () => trackedFiles(REPO_ROOT, { subject: 'spec', dirs: ['packages/ai/src/**'] }),
      /looks like a glob/
    )
  })

  test('extensions filter without narrowing the directory walk', ({ assert }) => {
    const stubs = trackedFiles(REPO_ROOT, {
      subject: 'spec',
      dirs: ['packages/ai/stubs'],
      extensions: ['.stub'],
    })
    assert.isAbove(stubs.length, 0)
    assert.isTrue(stubs.every((path) => path.endsWith('.stub')))
  })
})
