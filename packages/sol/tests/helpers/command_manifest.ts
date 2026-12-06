import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The readers a package's command-manifest spec needs, in the home `runner_entries.ts` already
 * argues for.
 *
 * WHY THEY LEFT THE SPEC THAT WROTE THEM. `commands.json` is hand-maintained data no engine in
 * this repository opens, and the measurement behind that sentence is one package over: every ace
 * command the AI satellite published failed to load, because `filePath` resolves against the
 * manifest's own directory and all six rows carried a bare filename while the modules lived two
 * directories away. Wave 10 gives a second package a manifest of its own, and a parser copied into
 * it would be the second weaker reader beside a tested one that this bundle has paid for twice,
 * most expensively when a census stopped reproducing with every gate green. These two have been
 * corrected once already, which is the argument for one copy rather than two: the description
 * reader matched single-quoted parts only and reported three commands as drifting against a
 * manifest that agreed with them perfectly.
 *
 * WHAT STAYS IN THE SPECS IS THE CONVENTION, because the packages do not share one. sol and the
 * compliance satellite keep `commands.json` BESIDE the modules it names, where a bare filename is
 * the correct spelling, and the AI package keeps its in `src/boot/` two directories above them,
 * where a bare filename is the defect. A helper that took the convention as a parameter would make
 * both readings expressible and neither forced.
 */
export interface ManifestRow {
  readonly commandName: string
  readonly filePath: string
  readonly description: string
}

/**
 * The rows of a `commands.json` sitting in `dir`.
 *
 * IT PARSES AND DOES NOT VALIDATE, which is declared because a plant found the edge: a row missing
 * `filePath` crashes the caller's loop rather than being reported, so it reddens every per-row case
 * at once and names none of them. That is loud and it is not the shape that shipped broken, which
 * was a `filePath` present and wrong, and ace reads the same data so a row missing a field is a
 * `node ace list` away from being obvious.
 */
export function readManifest(dir: string): readonly ManifestRow[] {
  const raw = readFileSync(join(dir, 'commands.json'), 'utf-8')
  return JSON.parse(raw).commands as readonly ManifestRow[]
}

/** The `static readonly commandName = '...'` a command class declares, or `undefined`. */
export function declaredCommandName(source: string): string | undefined {
  return /static\s+readonly\s+commandName\s*=\s*'([^']+)'/.exec(source)?.[1]
}

/**
 * The `static readonly description` a command class declares, as one string.
 *
 * "I COULD NOT PARSE IT" IS ITS OWN ANSWER AND NOT A DISAGREEMENT, which the first cut of this
 * function got wrong in the direction that reads as a finding. It matched single-quoted parts only,
 * so three commands whose description is written in DOUBLE quotes came back `undefined` and were
 * reported as drift against a manifest that agreed with them perfectly. Folding "no description
 * found" into "the descriptions differ" is the R6 shape this repository counts instances of, one
 * instrument deep, so the two are separate members here and the caller says which it got.
 *
 * It reads the declaration's TEXT because no spec in this tree can import a command module at all:
 * every one value-imports `@adonisjs/lucid/services/db`, which runs `await app.booted(...)` at
 * module scope and throws in a bare process.
 */
export type DescriptionParse =
  | { readonly kind: 'found'; readonly value: string }
  | { readonly kind: 'unparsed' }

export function declaredDescription(source: string): DescriptionParse {
  const match =
    /static\s+readonly\s+description\s*=\s*([\s\S]*?)\n\s*(?:static|@|declare|async|\})/.exec(
      source
    )
  if (match === null || match[1] === undefined) return { kind: 'unparsed' }
  // A description is one literal or several joined with `+` across lines, in either quote style, so
  // it reduces to the concatenation of its quoted parts.
  const parts = [...match[1].matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)].map((m) =>
    (m[1] ?? m[2] ?? '').replace(/\\(['"])/g, '$1')
  )
  return parts.length === 0 ? { kind: 'unparsed' } : { kind: 'found', value: parts.join('') }
}
