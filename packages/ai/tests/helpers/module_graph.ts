import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import ts from 'typescript'

/**
 * The STATIC module graph of a TypeScript entry point: everything Node would have
 * to parse and evaluate before that module's first line runs.
 *
 * Built from the AST rather than from a regex because the distinction the module
 * budget rests on is one a regex cannot make. `import type { X } from './y.js'` and
 * `import { type X } from './y.js'` are erased at compile time and cost nothing at
 * runtime; `import X from './y.js'` costs the whole subgraph under `y`. A scan that
 * confuses them either passes over a real regression or fails on a type annotation,
 * and both outcomes end with the guard being deleted.
 *
 * Dynamic `import()` is likewise NOT an edge here, on purpose: it is the mechanism
 * the budget exists to protect, so counting it would make the budget measure
 * nothing.
 */

/** One walked graph, relative to the package root, sorted. */
export interface ModuleGraph {
  /** Package-relative paths of every module reachable statically, excluding the entry. */
  readonly modules: readonly string[]
  /** Bare specifiers (other packages, node: builtins) the graph pulls in. */
  readonly external: readonly string[]
}

/**
 * Whether an import/export declaration is erased at compile time.
 *
 * Three shapes count: `import type ...`, `export type ...`, and a named clause whose
 * every element is individually `type`-marked with no default binding beside it. The
 * last one is the shape that would otherwise read as a runtime edge, and it is common
 * in this package (`import { type CompiledExtractSchema, compileExtractSchema }` is
 * NOT erased, which is exactly why the check is per-element rather than per-line).
 */
function isTypeOnly(node: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause
    // A bare `import './x.js'` has no clause at all: pure side-effect import, a
    // runtime edge by definition.
    if (!clause) return false
    if (clause.isTypeOnly) return true
    const bindings = clause.namedBindings
    if (clause.name || !bindings || !ts.isNamedImports(bindings)) return false
    return bindings.elements.length > 0 && bindings.elements.every((element) => element.isTypeOnly)
  }
  if (node.isTypeOnly) return true
  const clause = node.exportClause
  if (!clause || !ts.isNamedExports(clause)) return false
  return clause.elements.length > 0 && clause.elements.every((element) => element.isTypeOnly)
}

/** The `.ts` file a relative specifier resolves to, or null when it leaves the package. */
function resolveRelative(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null
  const base = resolve(dirname(fromFile), specifier)
  // NodeNext writes `.js` in the source and means the `.ts` beside it. The bare and
  // directory-index forms are here so a future file that uses them is followed
  // rather than silently dropped from the budget.
  for (const candidate of [base.replace(/\.js$/, '.ts'), `${base}.ts`, join(base, 'index.ts')]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
  }
  return null
}

/**
 * Walk the static graph of `entry`, reporting paths relative to `packageRoot`.
 *
 * Throws when a relative specifier resolves to nothing: that means the walker lost
 * the trail, and a walker that quietly returns a short list is a budget that quietly
 * passes.
 */
export function staticModuleGraph(entry: string, packageRoot: string): ModuleGraph {
  const start = resolve(entry)
  const seen = new Set<string>()
  const external = new Set<string>()
  const pending = [start]

  while (pending.length > 0) {
    const file = pending.pop()!
    if (seen.has(file)) continue
    seen.add(file)

    const source = ts.createSourceFile(
      file,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.ESNext,
      true
    )
    for (const statement of source.statements) {
      const isImport = ts.isImportDeclaration(statement)
      const isExportFrom = ts.isExportDeclaration(statement) && statement.moduleSpecifier
      if (!isImport && !isExportFrom) continue

      const node = statement as ts.ImportDeclaration | ts.ExportDeclaration
      const specifierNode = node.moduleSpecifier
      if (!specifierNode || !ts.isStringLiteral(specifierNode)) continue
      if (isTypeOnly(node)) continue

      const specifier = specifierNode.text
      if (!specifier.startsWith('.')) {
        external.add(specifier)
        continue
      }
      const resolved = resolveRelative(file, specifier)
      if (!resolved) {
        throw new Error(
          `module_graph: "${specifier}" in ${relative(packageRoot, file)} resolves to no file. ` +
            'The walk cannot be trusted while it is losing edges.'
        )
      }
      pending.push(resolved)
    }
  }

  seen.delete(start)
  return {
    modules: [...seen].map((file) => relative(packageRoot, file).replace(/\\/g, '/')).sort(),
    external: [...external].sort(),
  }
}
