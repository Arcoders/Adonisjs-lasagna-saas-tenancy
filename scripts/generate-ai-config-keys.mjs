#!/usr/bin/env node
// generate-ai-config-keys: B3 (D10-I3)'s accepted-key lists, read off the declarations.
//
// B3: "The accepted-key list of every block is generated from the interface including what it
// inherits, and a validator over a config-typed object consults one."
//
// ## WHY A GENERATOR AND NOT A HAND LIST
//
// `validate_config.ts` carried nine hand-copied key walks against eight hand-written lists, and
// eleven further nested blocks had no walk at all, so unknown-key coverage was whatever the last
// author remembered. One list had a spec comparing it to its interface; the other seven agreed with
// themselves by construction.
//
// ## THE ONE THING THIS FILE EXISTS TO GET RIGHT, AND THE SHIPPED TECHNIQUE GOT IT WRONG
//
// `tests/@architecture/contracts/ai_config_keys_match_interface.spec.ts` reads `node.members`, and
// `AIEmbeddingConfig extends AIProviderConfig`. A list built that way omits `apiKey`, `baseUrl`,
// `defaultModel`, `allowedModels` and `apiVersion`, and `apiKey` is REQUIRED and read at
// `validate_config.ts:2389`. A walk against that list refuses EVERY VALID EMBEDDING CONFIG, while a
// guard that diffs the generated file against a fresh run of the same incomplete parse reads green
// throughout: an existence check that finds the symbol and not the form. So heritage is resolved
// here, transitively, and `AI_CONFIG_KEY_SPECS.embedding.keys` containing `apiKey` is asserted BY
// NAME in the contract spec rather than left to the diff.
//
// `AIToolHostDefinition extends AIToolDefinition` is the second instance, and its base is declared
// in a different module, which is why resolution follows imports rather than stopping at this file.
//
// ## WHAT A BLOCK IS, COMPUTED RATHER THAN LISTED
//
// A position reachable from `interface AiConfig` whose type resolves, inside this package, to a
// single interface or type literal once `undefined` and `null` are dropped from its union. One
// member left means a config object; two or more means something else, which is what drops the host
// seams: `HostSeam<A, R>` is `HostSeamFunction | HostSeamRunner`, a callable or an object with a
// `run` method, and a key walk over that would refuse the function form every host writes.
//
// An index-signature domain is emitted as `kind: 'open'` with the resolved type text as its reason,
// so an open key domain is RECORDED rather than omitted and a parse that matched nothing stays
// distinguishable from a domain that is legitimately open. `extract.schemas` and `models.tasks` are
// the two, and the value type behind each gets its own block at `<path>.*`, which is where the task
// declaration's `accepts: requires` walk lives.
//
// ## FAIL-CLOSED ON A TYPE IT CANNOT RESOLVE
//
// A reachable type reference that resolves to nothing inside this package is a REFUSAL and not a
// leaf. Folding "I could not resolve this" into "this is not a config block" is the R6 shape this
// bundle is named after, and it is exactly how an omitted block becomes invisible.
//
// Pure exported functions, so the guard diffs without spawning and the self-test plants.

import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname, resolve as resolvePath, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The declaration this walk starts from, and the file that owns it. */
export const ROOT_INTERFACE = 'AiConfig'
export const ROOT_MODULE = 'packages/ai/src/config/define_config.ts'

/** The generated file, and the hand-written module whose closed array types it. */
export const GENERATED = 'packages/ai/src/config/config_keys.generated.ts'
export const BLOCKS_MODULE = './config_blocks.js'

/** The name the top-level block answers to, `config.ai` itself having no field name. */
export const ROOT_BLOCK = 'root'

/* ------------------------------------------------------------------ parsing */

/**
 * What one module declares, imports and re-exports, by name.
 *
 * Resolution is per FILE rather than over one flat table of every name in the package, because two
 * modules may declare the same name and a flat table resolves whichever it saw last. A name is
 * looked up where it is written.
 */
export function collectModule(path, text) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)
  const interfaces = new Map()
  const aliases = new Map()
  const imports = new Map()
  const reexports = new Map()

  file.forEachChild((node) => {
    if (ts.isInterfaceDeclaration(node)) {
      interfaces.set(node.name.text, node)
      return
    }
    if (ts.isTypeAliasDeclaration(node)) {
      aliases.set(node.name.text, node)
      return
    }
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const from = node.moduleSpecifier.text
      const clause = node.importClause
      if (clause?.name) imports.set(clause.name.text, from)
      if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
        for (const element of clause.namedBindings.elements) imports.set(element.name.text, from)
      }
      return
    }
    if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const from = node.moduleSpecifier.text
      if (node.exportClause && ts.isNamedExports(node.exportClause)) {
        for (const element of node.exportClause.elements) reexports.set(element.name.text, from)
      }
    }
  })

  return { path, file, text, interfaces, aliases, imports, reexports }
}

/** Every module of a source map, parsed once. */
export function collectModules(sources) {
  const modules = new Map()
  for (const [path, text] of sources) modules.set(path, collectModule(path, text))
  return modules
}

/**
 * A relative specifier as a repo-relative `.ts` path, or `null` for a bare one.
 *
 * The package compiles to ESM, so every local import carries a `.js` extension naming a file that
 * does not exist in `src`. Rewriting it here is the whole of the mapping.
 */
export function resolveSpecifier(fromPath, specifier) {
  if (!specifier.startsWith('.')) return null
  const absolute = resolvePath(dirname(join('/', fromPath)), specifier)
  const rel = relative('/', absolute).split('\\').join('/')
  return rel.replace(/\.js$/, '.ts')
}

/* ------------------------------------------------------------------ resolution */

/**
 * The declaration a type name stands for, followed across imports and re-exports.
 *
 * Returns `{ kind: 'interface' | 'alias', module, node }`, `{ kind: 'external', from }` for a name
 * that leaves this package, or `{ kind: 'unresolved', why }`. The caller decides which of those is
 * a failure; nothing here fails quietly.
 */
export function resolveTypeName(modules, fromPath, name, seen = new Set()) {
  const key = `${fromPath}#${name}`
  if (seen.has(key))
    return { kind: 'unresolved', why: `${name} resolves in a cycle through ${fromPath}` }
  seen.add(key)

  const owner = modules.get(fromPath)
  if (owner === undefined)
    return { kind: 'unresolved', why: `${fromPath} is not in the scanned set` }

  const declared = owner.interfaces.get(name)
  if (declared !== undefined) return { kind: 'interface', module: fromPath, node: declared }
  const alias = owner.aliases.get(name)
  if (alias !== undefined) return { kind: 'alias', module: fromPath, node: alias }

  const from = owner.imports.get(name) ?? owner.reexports.get(name)
  if (from === undefined) {
    return { kind: 'unresolved', why: `${fromPath} neither declares nor imports \`${name}\`` }
  }
  const next = resolveSpecifier(fromPath, from)
  if (next === null) return { kind: 'external', from }
  return resolveTypeName(modules, next, name, seen)
}

/**
 * Every property name an interface declares, including what it inherits, transitively.
 *
 * This is the function section 4 of `13-config-boot.md` is about. A call signature, a construct
 * signature and an index signature are not property names and are reported separately, because an
 * index signature is what makes a domain open and swallowing it here would make an open block look
 * closed.
 */
export function membersOf(modules, module, node, seen = new Set()) {
  const key = `${module}#${node.name?.text ?? '<literal>'}`
  if (seen.has(key)) return { keys: [], indexSignatures: [], properties: [], problems: [] }
  seen.add(key)

  const keys = []
  const properties = []
  const indexSignatures = []
  const problems = []

  for (const clause of node.heritageClauses ?? []) {
    for (const base of clause.types) {
      if (!ts.isIdentifier(base.expression)) {
        problems.push(
          `${module}: \`${node.name?.text}\` extends an expression this reader cannot name`
        )
        continue
      }
      const resolved = resolveTypeName(modules, module, base.expression.text)
      if (resolved.kind !== 'interface') {
        problems.push(
          `${module}: \`${node.name?.text}\` extends \`${base.expression.text}\`, which resolves to ` +
            `${resolved.kind}. Heritage that cannot be resolved is what omits \`apiKey\` from the ` +
            'embedding list and refuses every valid embedding config.'
        )
        continue
      }
      const inherited = membersOf(modules, resolved.module, resolved.node, seen)
      keys.push(...inherited.keys)
      properties.push(...inherited.properties)
      indexSignatures.push(...inherited.indexSignatures)
      problems.push(...inherited.problems)
    }
  }

  for (const member of node.members) {
    if (ts.isIndexSignatureDeclaration(member)) {
      indexSignatures.push({ module, member })
      continue
    }
    if (ts.isCallSignatureDeclaration(member) || ts.isConstructSignatureDeclaration(member))
      continue
    const named = member.name
    if (named === undefined) continue
    const text =
      ts.isIdentifier(named) || ts.isStringLiteral(named)
        ? named.text
        : named.getText(modules.get(module).file)
    keys.push(text)
    if (ts.isPropertySignature(member)) properties.push({ module, name: text, type: member.type })
    else properties.push({ module, name: text, type: undefined })
  }

  return { keys, properties, indexSignatures, problems }
}

/**
 * Drop `undefined` and `null` from a union, and unwrap parentheses.
 *
 * Exported because B3's presence rule resolves a validator's PARAMETER type the same way the walk
 * resolves a member type, and two readers of "what type is this really" is how the two halves
 * disagree about which functions are in scope.
 */
export function essential(typeNode) {
  let node = typeNode
  while (node !== undefined && ts.isParenthesizedTypeNode(node)) node = node.type
  if (node === undefined || !ts.isUnionTypeNode(node)) return node === undefined ? [] : [node]
  const kept = []
  for (const member of node.types) {
    let inner = member
    while (ts.isParenthesizedTypeNode(inner)) inner = inner.type
    if (inner.kind === ts.SyntaxKind.UndefinedKeyword || inner.kind === ts.SyntaxKind.NullKeyword)
      continue
    if (ts.isLiteralTypeNode(inner) && inner.literal.kind === ts.SyntaxKind.NullKeyword) continue
    kept.push(inner)
  }
  return kept
}

/**
 * The library mapped types this config spells its blocks through, which change no key.
 *
 * `Readonly<Record<string, ExtractSchema>>` is still an open domain and `Readonly<X>` is still
 * `X`'s keys. They are named rather than resolved because they are declared in TypeScript's own
 * lib and the resolver deliberately refuses a name it cannot find in this package: without this
 * set, four reachable positions are a refusal, which is how this was found.
 */
const TRANSPARENT_WRAPPERS = new Set(['Readonly', 'Required', 'NonNullable'])

/** `Record<K, V>` and the wrapped spellings of it this config uses. */
function recordValueType(typeNode) {
  if (!ts.isTypeReferenceNode(typeNode) || !ts.isIdentifier(typeNode.typeName)) return null
  const name = typeNode.typeName.text
  if (name === 'Record' && typeNode.typeArguments?.length === 2) return typeNode.typeArguments[1]
  if (
    (name === 'Partial' || TRANSPARENT_WRAPPERS.has(name)) &&
    typeNode.typeArguments?.length === 1
  ) {
    return recordValueType(typeNode.typeArguments[0])
  }
  return null
}

/* ------------------------------------------------------------------ the walk */

/**
 * Every block reachable from `AiConfig`, keyed by its dotted config path.
 *
 * `root` is `config.ai`. An array element's path carries `[]` and an open domain's value carries
 * `.*`, so a reader can tell a block from the shape of its name without consulting the interface.
 */
export function resolveBlocks(sources) {
  const modules = collectModules(sources)
  const blocks = new Map()
  const problems = []
  const notBlocks = []
  // Which declaration each block came from, so a validator's parameter type can be resolved BACK
  // to the block it validates. The presence rule is the only reader, and it needs this rather than
  // the paths alone: `AICompanionConfig` is `companion` and `AIProviderConfig` is three paths.
  const byDeclaration = new Map()

  const root = resolveTypeName(modules, ROOT_MODULE, ROOT_INTERFACE)
  if (root.kind !== 'interface') {
    problems.push(
      `${ROOT_MODULE}: \`interface ${ROOT_INTERFACE}\` did not resolve (${root.kind}). The whole ` +
        'key corpus is derived from it, so this is a refusal rather than an empty walk.'
    )
    return { blocks, problems, notBlocks }
  }

  const printer = (module, node) =>
    node.getText(modules.get(module).file).replace(/\s+/g, ' ').trim()

  const visitObject = (path, module, node) => {
    const declaration = declarationKey(module, node, modules)
    const seenPaths = byDeclaration.get(declaration) ?? []
    if (!seenPaths.includes(path)) seenPaths.push(path)
    byDeclaration.set(declaration, seenPaths)
    if (blocks.has(path)) return
    const read = membersOf(modules, module, node)
    problems.push(...read.problems)

    if (read.indexSignatures.length > 0) {
      const [first] = read.indexSignatures
      blocks.set(path, { kind: 'open', reason: printer(first.module, first.member) })
    } else {
      blocks.set(path, { kind: 'closed', keys: [...new Set(read.keys)].sort() })
    }

    // The root's children are named by their own field, so the top-level block is `root` and the
    // embedding block is `embedding` rather than `root.embedding`: a block name is the dotted path
    // a host writes under `config.ai`, which is what every refusal message interpolates.
    const prefix = path === ROOT_BLOCK ? '' : `${path}.`
    for (const property of read.properties) {
      visitProperty(`${prefix}${property.name}`, property.module, property.type)
    }
  }

  const visitProperty = (path, module, typeNode) => {
    if (typeNode === undefined) return
    const kept = essential(typeNode)
    if (kept.length !== 1) {
      // Two or more members left is a host seam or a value union, not a config block. Recorded so
      // the census is a census and not a filter nobody can audit.
      notBlocks.push({
        path,
        why: kept.length === 0 ? 'no type after dropping undefined' : `union of ${kept.length}`,
      })
      return
    }
    let [only] = kept

    if (ts.isArrayTypeNode(only)) return visitProperty(`${path}[]`, module, only.elementType)
    if (ts.isTypeOperatorNode(only) && only.operator === ts.SyntaxKind.ReadonlyKeyword) {
      return visitProperty(path, module, only.type)
    }
    if (ts.isTypeLiteralNode(only)) return visitObject(path, module, only)

    if (ts.isTypeReferenceNode(only) && ts.isIdentifier(only.typeName)) {
      const name = only.typeName.text
      if (name === 'Array' || name === 'ReadonlyArray') {
        const [element] = only.typeArguments ?? []
        return element === undefined ? undefined : visitProperty(`${path}[]`, module, element)
      }
      const value = recordValueType(only)
      if (value !== null) {
        blocks.set(path, { kind: 'open', reason: printer(module, only) })
        return visitProperty(`${path}.*`, module, value)
      }
      if (TRANSPARENT_WRAPPERS.has(name) && only.typeArguments?.length === 1) {
        return visitProperty(path, module, only.typeArguments[0])
      }
      if (name === 'Partial' && only.typeArguments?.length === 1) {
        return visitProperty(path, module, only.typeArguments[0])
      }
      const resolved = resolveTypeName(modules, module, name)
      if (resolved.kind === 'interface') return visitObject(path, resolved.module, resolved.node)
      if (resolved.kind === 'alias') return visitProperty(path, resolved.module, resolved.node.type)
      if (resolved.kind === 'external') {
        notBlocks.push({ path, why: `declared in ${resolved.from}, outside this package` })
        return
      }
      problems.push(
        `${path}: \`${name}\` resolved to nothing inside this package (${resolved.why}). A type ` +
          'this walk cannot resolve is refused rather than read as a leaf: folding "I could not ' +
          'resolve it" into "it is not a config block" is how a block goes missing in silence.'
      )
      return
    }

    if (ts.isIndexedAccessTypeNode(only)) {
      // `AiConfig['rateLimit']` and friends: resolve the object, then the one member.
      const object = only.objectType
      const index = only.indexType
      if (
        ts.isTypeReferenceNode(object) &&
        ts.isIdentifier(object.typeName) &&
        ts.isLiteralTypeNode(index) &&
        ts.isStringLiteral(index.literal)
      ) {
        const resolved = resolveTypeName(modules, module, object.typeName.text)
        if (resolved.kind === 'interface') {
          const read = membersOf(modules, resolved.module, resolved.node)
          const property = read.properties.find(
            (candidate) => candidate.name === index.literal.text
          )
          if (property !== undefined) return visitProperty(path, property.module, property.type)
        }
      }
      notBlocks.push({ path, why: 'indexed access this reader cannot follow' })
      return
    }

    notBlocks.push({ path, why: ts.SyntaxKind[only.kind] })
  }

  visitObject(ROOT_BLOCK, root.module, root.node)
  return { blocks, problems, notBlocks, byDeclaration, modules }
}

/**
 * The address of an object type's declaration: its module plus its interface name, or its text
 * when it is an anonymous type literal.
 *
 * `rateLimit` is the literal case, `{ limit: number; windowSeconds: number }` written inline in
 * `AiConfig`, and `assertRateLimit`'s parameter reaches it through `AiConfig['rateLimit']`. Keying
 * a literal by its text is the only handle there is on something with no name.
 */
export function declarationKey(module, node, modules) {
  const named = node.name?.text
  if (named !== undefined) return `${module}#${named}`
  const file = modules.get(module)?.file
  const text = file === undefined ? '<literal>' : node.getText(file).replace(/\s+/g, ' ').trim()
  return `${module}#${text}`
}

/**
 * The blocks a type node denotes, or `null` when it denotes no block at all.
 *
 * This is the presence rule's half of the walk, and it resolves a type the same way the walk
 * resolves a member: unwrap the union, follow aliases and indexed accesses, and land on a
 * declaration the walk already keyed. A type that is a host seam, a primitive, an array or a union
 * of two object forms lands nowhere, which is the correct answer rather than an omission.
 */
export function blocksOfTypeNode(result, module, typeNode) {
  const { modules, byDeclaration } = result
  const kept = essential(typeNode)
  if (kept.length !== 1) return null
  let [only] = kept
  while (ts.isTypeOperatorNode(only) && only.operator === ts.SyntaxKind.ReadonlyKeyword) {
    only = only.type
  }
  if (ts.isTypeLiteralNode(only)) {
    return byDeclaration.get(declarationKey(module, only, modules)) ?? null
  }
  if (ts.isTypeReferenceNode(only) && ts.isIdentifier(only.typeName)) {
    const resolved = resolveTypeName(modules, module, only.typeName.text)
    if (resolved.kind === 'interface') {
      return byDeclaration.get(declarationKey(resolved.module, resolved.node, modules)) ?? null
    }
    if (resolved.kind === 'alias')
      return blocksOfTypeNode(result, resolved.module, resolved.node.type)
    return null
  }
  if (ts.isIndexedAccessTypeNode(only)) {
    const object = only.objectType
    const index = only.indexType
    if (
      ts.isTypeReferenceNode(object) &&
      ts.isIdentifier(object.typeName) &&
      ts.isLiteralTypeNode(index) &&
      ts.isStringLiteral(index.literal)
    ) {
      const resolved = resolveTypeName(modules, module, object.typeName.text)
      if (resolved.kind !== 'interface') return null
      const read = membersOf(modules, resolved.module, resolved.node)
      const property = read.properties.find((candidate) => candidate.name === index.literal.text)
      if (property?.type === undefined) return null
      return blocksOfTypeNode(result, property.module, property.type)
    }
  }
  return null
}

/* ------------------------------------------------------------------ rendering */

const HEADER = `/**
 * GENERATED by \`scripts/generate-ai-config-keys.mjs\`. Never edited by hand.
 *
 * B3 (D10-I3): the accepted-key list of every config block, read off the declarations in
 * \`define_config.ts\` with heritage resolved transitively. \`assertKnownKeys\` in
 * \`validate_config.ts\` is the one walk that consults these, and \`AI_CONFIG_BLOCKS\` in
 * \`config_blocks.js\` is the closed array that makes a new nested block with no entry here a
 * compile error in both directions.
 *
 * The one thing to know before trusting a list: heritage is resolved, so \`embedding\` carries
 * \`apiKey\` from \`AIProviderConfig\` and not only the five fields \`AIEmbeddingConfig\` writes
 * itself. A reader that stops at \`node.members\` omits a REQUIRED key and the walk then refuses
 * every valid embedding config, which is the failure this generator exists to have made
 * impossible. \`ai_config_keys_match_interface.spec.ts\` asserts that by name.
 *
 * \`kind: 'open'\` is a domain whose keys are the host's to choose, computed from an index
 * signature rather than granted by anybody, with the declaration that made it open as its reason.
 */
import type { AiConfigBlock, KeySpec } from './config_blocks.js'

export const AI_CONFIG_KEY_SPECS: Record<AiConfigBlock, KeySpec> = {
`

/** The generated module's exact text, for the writer and for the guard that diffs it. */
export function renderConfigKeys(sources) {
  const { blocks, problems, notBlocks } = resolveBlocks(sources)
  if (problems.length > 0) {
    throw new Error(
      `generate-ai-config-keys: ${problems.length} problem(s) resolving the config tree:\n  ` +
        problems.join('\n  ')
    )
  }

  const quote = (value) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
  const lines = []
  for (const path of [...blocks.keys()].sort()) {
    const spec = blocks.get(path)
    const key = /^[A-Za-z_][A-Za-z0-9_]*$/.test(path) ? path : quote(path)
    if (spec.kind === 'open') {
      lines.push(`  ${key}: { kind: 'open', reason: ${quote(spec.reason)} },`)
      continue
    }
    if (spec.keys.length === 0) {
      lines.push(`  ${key}: { kind: 'closed', keys: [] },`)
      continue
    }
    lines.push(`  ${key}: {`)
    lines.push(`    kind: 'closed',`)
    lines.push(`    keys: [`)
    for (const name of spec.keys) lines.push(`      ${quote(name)},`)
    lines.push(`    ],`)
    lines.push(`  },`)
  }

  return `${HEADER}${lines.join('\n')}\n}\n${renderConfigFields(blocks)}`
}

/**
 * B7 (D10-I7)'s second emission from the SAME walk: every LEAF field reachable from `AiConfig`.
 *
 * Not a second generator, which is the point. The tree is already resolved with heritage, so this
 * is the blocks' own key lists read a second way, and the one thing it decides is which keys are
 * leaves.
 *
 * ## LEAVES AND NOT EVERY FIELD, AND THE DIVISION IS WITH B3
 *
 * A key whose own value is a block is B3's subject: `AI_CONFIG_BLOCKS` already refuses a nested
 * block with no entry, in both directions, so classifying "who reads the `companion` block" would
 * be a second table over the same names. It would also be a question every validator answers by
 * destructuring it, which is a row that cannot be false and therefore cannot catch anything. The
 * R4 instances this invariant was filed for, `handoffPerMinute`, `maxDistance` and
 * `volumeThreshold`, are all leaves. 250 declared fields, 51 of them block-valued, 199 leaves.
 *
 * An `open` block contributes nothing: its keys are the host's to choose, so there is no field
 * name here for anybody to classify.
 */
function renderConfigFields(blocks) {
  const blockPaths = new Set(blocks.keys())
  const fields = []
  for (const [path, spec] of blocks) {
    if (spec.kind === 'open') continue
    const prefix = path === ROOT_BLOCK ? '' : `${path}.`
    for (const key of spec.keys) {
      const full = `${prefix}${key}`
      const valueIsBlock =
        blockPaths.has(full) || blockPaths.has(`${full}[]`) || blockPaths.has(`${full}.*`)
      if (!valueIsBlock) fields.push(full)
    }
  }
  fields.sort()

  const quote = (value) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
  return `
/**
 * B7 (D10-I7): every LEAF config field reachable from \`AiConfig\`, with heritage resolved, as the
 * dotted path a host writes under \`config.ai\`.
 *
 * \`config_consumers.ts\` declares a \`Record\` over this, so a field added to any config interface
 * does not compile until somebody says who reads it. A field whose own value is a BLOCK is not
 * here: those are \`AI_CONFIG_BLOCKS\`'s subject and B3 already holds them in both directions.
 */
export const AI_CONFIG_FIELDS = [
${fields.map((name) => `  ${quote(name)},`).join('\n')}
] as const
`
}

/** The source map every run reads: every tracked `.ts` of the package's own source. */
export function packageSources(root) {
  const sources = new Map()
  for (const rel of trackedFiles(root, {
    subject: 'ai src (B3 config keys)',
    dirs: ['packages/ai/src'],
  })) {
    sources.set(rel, readFileSync(join(root, rel), 'utf8'))
  }
  return sources
}

function run() {
  const sources = packageSources(repoRoot)
  const rendered = renderConfigKeys(sources)
  const target = join(repoRoot, GENERATED)

  if (process.argv.includes('--check')) {
    const committed = readFileSync(target, 'utf8')
    if (committed !== rendered) {
      console.error(
        `generate-ai-config-keys --check: ${GENERATED} is not what the declarations say. Run ` +
          '`node scripts/generate-ai-config-keys.mjs` and read the diff: a key list that drifted ' +
          'from its interface either refuses a config that has always worked or admits an option ' +
          'nothing reads.'
      )
      process.exit(1)
    }
    console.log(
      `generate-ai-config-keys --check: OK, ${GENERATED} reproduces from the declarations.`
    )
    return
  }

  if (process.argv.includes('--print')) {
    const { blocks, notBlocks } = resolveBlocks(sources)
    console.log(`${blocks.size} block(s):`)
    for (const path of [...blocks.keys()].sort()) {
      const spec = blocks.get(path)
      console.log(
        `  ${path}: ${spec.kind === 'open' ? `OPEN (${spec.reason})` : `${spec.keys.length} key(s)`}`
      )
    }
    console.log(`${notBlocks.length} position(s) that are not blocks:`)
    for (const row of notBlocks) console.log(`  ${row.path}: ${row.why}`)
    return
  }

  writeFileSync(target, rendered)
  console.log(`generate-ai-config-keys: wrote ${GENERATED}.`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run()
