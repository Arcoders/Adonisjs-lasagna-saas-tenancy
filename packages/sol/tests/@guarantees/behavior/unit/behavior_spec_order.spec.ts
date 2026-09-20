import { test } from '@japa/runner'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveOrderedSpecFiles } from '../../../helpers/spec_order.js'

/**
 * The deterministic-order helper underpins reproducible runs: japa's fast-glob
 * discovery is unordered, so without this the run order depends on the directory
 * tree shape. These build a temp tree whose readdir order is not alphabetical and
 * assert the helper returns a stable, sorted set of file URLs.
 */
test.group('resolveOrderedSpecFiles', () => {
  test('returns matched specs sorted by path, as file URLs', async ({ assert }) => {
    const root = mkdtempSync(join(tmpdir(), 'lasagna-order-'))
    try {
      // Create in a deliberately non-alphabetical creation order.
      mkdirSync(join(root, 'tests/zeta'), { recursive: true })
      mkdirSync(join(root, 'tests/alpha'), { recursive: true })
      writeFileSync(join(root, 'tests/zeta/z_two.spec.ts'), '')
      writeFileSync(join(root, 'tests/alpha/a_one.spec.ts'), '')
      writeFileSync(join(root, 'tests/alpha/a_two.spec.ts'), '')
      writeFileSync(join(root, 'tests/alpha/not_a_spec.ts'), '') // must be ignored

      const urls = await resolveOrderedSpecFiles(['tests/**/*.spec.ts'], root)
      const rel = urls.map((u) => fileURLToPath(u).replace(root, '').replace(/\\/g, '/'))

      assert.deepEqual(rel, [
        '/tests/alpha/a_one.spec.ts',
        '/tests/alpha/a_two.spec.ts',
        '/tests/zeta/z_two.spec.ts',
      ])
      assert.isTrue(urls.every((u) => u instanceof URL && u.protocol === 'file:'))
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test('sorts ACROSS globs, which is the only place the sort is observable', async ({ assert }) => {
    // The case the closing round of 2026-09-20 found missing, and the finding was sharp: deleting
    // `files.sort()` left this whole group green. fast-glob already returns ONE glob's matches in
    // path order, so a spec that passes one glob cannot see the sort at all, and the module's
    // reason for existing was dead in its own spec while live in production. The runner passes two
    // globs, `tests/@guarantees/**/unit/**` and `tests/@architecture/**`, and fast-glob returns
    // them glob by glob: without the sort every architecture spec lands after every guarantee spec
    // whatever their paths say.
    const root = mkdtempSync(join(tmpdir(), 'lasagna-order-'))
    try {
      mkdirSync(join(root, 'tests/@guarantees/behavior/unit'), { recursive: true })
      mkdirSync(join(root, 'tests/@architecture/boundaries'), { recursive: true })
      writeFileSync(join(root, 'tests/@guarantees/behavior/unit/b.spec.ts'), '')
      writeFileSync(join(root, 'tests/@architecture/boundaries/a.spec.ts'), '')

      const urls = await resolveOrderedSpecFiles(
        ['tests/@guarantees/**/unit/**/*.spec.ts', 'tests/@architecture/**/*.spec.ts'],
        root
      )
      const rel = urls.map((u) => fileURLToPath(u).replace(root, '').replace(/\\/g, '/'))

      // `@architecture` sorts before `@guarantees`, so a sorted result puts it FIRST even though
      // its glob is second. That inversion is the whole observation.
      assert.deepEqual(rel, [
        '/tests/@architecture/boundaries/a.spec.ts',
        '/tests/@guarantees/behavior/unit/b.spec.ts',
      ])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test('honours the ignore patterns', async ({ assert }) => {
    const root = mkdtempSync(join(tmpdir(), 'lasagna-order-'))
    try {
      mkdirSync(join(root, 'tests/keep'), { recursive: true })
      mkdirSync(join(root, 'tests/skip'), { recursive: true })
      writeFileSync(join(root, 'tests/keep/k.spec.ts'), '')
      writeFileSync(join(root, 'tests/skip/s.spec.ts'), '')

      const urls = await resolveOrderedSpecFiles(['tests/**/*.spec.ts'], root, ['**/skip/**'])
      const rel = urls.map((u) => fileURLToPath(u).replace(root, '').replace(/\\/g, '/'))
      assert.deepEqual(rel, ['/tests/keep/k.spec.ts'])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
