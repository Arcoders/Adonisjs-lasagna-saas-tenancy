/**
 * The one place that knows how to ask git for a corpus of tracked files.
 *
 * It exists because of a single property of git pathspecs that reads as a typo and
 * behaves as a silent hole: `**` is only magic when it stands as a whole path
 * component, so `packages/ai/src/**\/*.ts` requires a literal `/` after `src` and
 * therefore matches at depth >= 2 ONLY. Every file sitting directly under the
 * directory is dropped, and the scan reports a cheerful OK over a corpus it never
 * read. In this repo that silently excluded `constants.ts`, `define_config.ts`,
 * `index.ts`, `routes.ts`, `tools.ts` and `validate_config.ts` from ten AI guards,
 * and `packages/<pkg>/src/*.ts` from every guard using `packages/**\/src/**\/*.ts`
 * — 110 files across the workspace. Two pathspecs were not merely narrow but
 * COMPLETELY inert, matching zero files: `packages/ai/tenant_migrations/**\/*.ts`
 * (both embeddings migrations live at depth 1) and `packages/ai/providers/**\/*.ts`.
 *
 * The lesson had already been learned once and written down, in a comment in
 * `check-safe-fetch-classification.mjs`, and then not carried anywhere else. That
 * is the actual defect this module closes: not the wrong value in eleven scripts,
 * but the absence of a door. Ask for a DIRECTORY, filter extensions here.
 *
 * Two properties every caller inherits:
 *
 *  - No pathspec globbing, ever. Callers name directories and extensions; the
 *    matching is ordinary JavaScript, where `startsWith` means what it says.
 *  - An EMPTY corpus throws. A scan with nothing to scan is indistinguishable from
 *    a scan that found nothing wrong, and the second is what it reports. Both inert
 *    pathspecs above would have failed loudly on the day they were written instead
 *    of passing for months. This mirrors the rule `check-ai-invariant-5` was
 *    rewritten for, applied one level down so no individual guard has to remember it.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Repo-relative paths of tracked files, filtered in JavaScript rather than by git.
 *
 * `dirs` are directory prefixes (`packages/ai/src`), never globs; a path qualifies
 * when it sits anywhere beneath one of them. `match` is the escape hatch for a shape
 * a prefix cannot express, such as "any package's `src`", and it is applied on top of
 * `dirs` rather than instead of it. `exclude` removes; it can never widen.
 *
 * `subject` names the corpus in the empty-corpus failure, so an operator reads which
 * scan had nothing to look at instead of a generic complaint.
 */
export function trackedFiles(root, { subject, dirs = [], extensions = ['.ts'], match, exclude }) {
  if (typeof subject !== 'string' || subject.length === 0) {
    throw new Error('trackedFiles: `subject` is required; it names the corpus in the empty-corpus failure')
  }
  if (dirs.length === 0 && typeof match !== 'function') {
    throw new Error(`trackedFiles(${subject}): give at least one of \`dirs\` or \`match\`, or this scans the whole repo`)
  }
  for (const dir of dirs) {
    if (dir.includes('*')) {
      throw new Error(
        `trackedFiles(${subject}): "${dir}" looks like a glob. Directories only. A \`**\` pathspec ` +
          'silently drops every file at depth 1, which is the hole this module exists to close; ' +
          'use `match` for a shape a directory prefix cannot express.'
      )
    }
  }

  const paths = execFileSync('git', ['ls-files', '-z', '--', ...(dirs.length > 0 ? dirs : [])], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\0')
    .filter(Boolean)
    .filter((path) => extensions.some((ext) => path.endsWith(ext)))
    .filter((path) => (match ? match(path) : true))
    .filter((path) => (exclude ? !exclude(path) : true))
    .sort()

  if (paths.length === 0) {
    throw new Error(
      `trackedFiles(${subject}): matched no tracked files. A scan with an empty corpus reports ` +
        'success having read nothing, so it is refused here rather than passed on. Check the ' +
        `directories (${dirs.join(', ') || 'none'}) and extensions (${extensions.join(', ')}).`
    )
  }
  return paths
}

/** {@link trackedFiles}, with each file read as `{ path, source }` — the shape every scan wants. */
export function readTrackedFiles(root, options) {
  return trackedFiles(root, options).map((path) => ({
    path,
    source: readFileSync(join(root, path), 'utf8'),
  }))
}
