/**
 * ABI-08 and ABI-09, the judgement `check-api-report.mjs` runs over a package that commits an owner map.
 *
 * WHAT ABI-08 REPLACES. api-extractor analyses one entry at a time, so its `ae-forgotten-export` answers
 * "does THIS entry export the type", and it is wrong in one direction: it reports a type another entry
 * of the same package publishes. `03-abi.md`'s ABI-08 takes that one id out of the report, in memory and
 * inside the gate, and puts the property it approximated in its place: every package declaration a
 * published signature reaches is exported by an entry that owns the directory declaring it.
 *
 * BY DECLARATION, NEVER BY NAME. The round-3 prototype this was built from compared names, and the
 * closing round of 2026-10-01 broke it twice that way. An unexported enum named only in a const
 * initializer, beside a namesake another entry publishes, matched the namesake's item and shipped green,
 * because the doc model's reference token carries no file. So every reference of the first layer is
 * resolved here with the TypeScript checker, over the very declaration files api-extractor read, to a
 * declaration identified by its module and its declared name, and the doc model and api-extractor's own
 * message stream are held to that resolution rather than to each other. The TypeScript is the one the
 * installed api-extractor analyses with, loaded from beside it, so the program and the checker are one
 * instance and a syntax kind cannot mean two things.
 *
 * WHAT IS READ FROM WHERE.
 *   - The checker: what each entry exports and under which names, which directory declares it, every
 *     reference a published declaration makes and whether it sits inside an initializer, and the
 *     release tag in force at the reference.
 *   - The doc model: the closure at every depth, from `docModel.includeForgottenExports`, the name the
 *     golden prints for a forgotten declaration, which carries api-extractor's `_2` rename, and the
 *     release tag api-extractor computed for the declaration referred to.
 *   - The `ae-forgotten-export` stream of the report run: the first layer api-extractor itself saw.
 *
 * WHAT IT CANNOT TELL. Whether a cross-entry reference SHOULD exist: it says a type can be named, never
 * that the direction between two entries is right. Whether a doc model's closure below the first layer
 * is complete: the canary `check-api-report.mjs` runs before any package is what catches a tool that
 * drops items, and it catches the kinds of drop its four fixtures plant and no other.
 *
 * Tool, not a guard; `check-api-report.mjs` is the guard and its stamp digests this file.
 */
import { readFileSync, existsSync, readdirSync, statSync, realpathSync } from 'node:fs'
import { join, resolve, relative, posix, sep, dirname } from 'node:path'
import { createRequire, builtinModules } from 'node:module'
import { parseJsonc } from './check-api-entry-coverage.mjs'

/** The owner map's file name, beside a package's `package.json`. */
export const OWNER_MAP = 'entry-directories.json'

/** The one id ABI-08 takes out of a report, and never a second. */
export const RECLASSIFIED = 'ae-forgotten-export'

/** The one link message ABI-08 may admit, and only when a declaration another entry exports answers it. */
export const LINK_ID = 'ae-unresolved-link'

/** api-extractor's release-tag order. An untagged declaration is public, as api-extractor prints it. */
export const RELEASE_RANK = { Internal: 1, Alpha: 2, Beta: 3, Public: 4, None: 4 }
const TAG_OF_JSDOC = { internal: 'Internal', alpha: 'Alpha', beta: 'Beta', public: 'Public' }

const cleanDir = (d) => posix.normalize(String(d).replace(/\\/g, '/')).replace(/^\.\//, '').replace(/\/$/, '')

// Paths compare as written, and that was measured rather than assumed on 2026-10-06: the program
// api-extractor builds keeps the case of the path it is handed, for the package's own files and for
// `node_modules` alike, and every path compared here derives from the one package directory, so a
// lower-case drive letter reaches both sides of every comparison. A case-folding key written against the
// opposite assumption changed no outcome of any case, and was removed rather than kept as an ornament;
// `null-augmentations-moved-lower-case-drive` holds the property it was written for.

// ---------------------------------------------------------------------------------------------
// Paths. A declaration's identity lives in SOURCE space, `src/types/contracts`, so the model's
// `fileUrlPath`, which api-extractor maps through declaration maps to `src/types/contracts.ts` when
// they exist and leaves as `build/src/types/contracts.d.ts` when they do not, and the checker's file
// name meet in one space.
// ---------------------------------------------------------------------------------------------

/** The build prefix to strip from an emitted path, from tsconfig.build.json's outDir and rootDir. */
export function outPrefixOf(dir) {
  const p = join(dir, 'tsconfig.build.json')
  if (!existsSync(p)) return ''
  const parsed = parseJsonc(readFileSync(p, 'utf8'), p)
  if (parsed.error) return ''
  const o = parsed.value.compilerOptions || {}
  if (!o.outDir) return ''
  const out = cleanDir(o.outDir)
  const root = cleanDir(o.rootDir || '.')
  if (root !== '.' && root !== '') return ''
  return out && out !== '.' ? out + '/' : ''
}

/** A module path in source space: `build/src/x/y.d.ts`, `src/x/y.ts` and `./build/src/x/y.js` all give `src/x/y`. */
export function modulePathOf(file, outPrefix) {
  let f = String(file).replace(/\\/g, '/').replace(/^\.\//, '')
  if (outPrefix && f.startsWith(outPrefix)) f = f.slice(outPrefix.length)
  return f.replace(/\.d\.(ts|mts|cts)$/, '').replace(/\.(ts|mts|cts|js|mjs|cjs)$/, '')
}

// ---------------------------------------------------------------------------------------------
// The owner map, and the layout table it is held against.
// ---------------------------------------------------------------------------------------------

/**
 * A package's owner map. ABSENT means the package is not judged here, and ABI-02 reads its
 * `ae-forgotten-export` exactly as before, so no package loses the alarm by lacking a map. PRESENT and
 * unreadable is an error and never "not judged", or deleting one field would turn the judgement off.
 *
 * Shape, every field read:
 *   { "layout": { "document": <path from the package>, "heading": <the section heading> },
 *     "entries": { <exports key>: [<directory>, ...] },
 *     "augmentations": { <module in source space>: [<exports key>, ...] },
 *     "optionalPeers": { <exports key>: [<peer the package marks optional>, ...] } }
 * `layout` names the table the map is held against, which is what scopes ABI-08 to the package that
 * wrote it: the closing round of 2026-10-01 found the first version held every package against sol's.
 */
export function readOwnerMap(dir) {
  const at = join(dir, OWNER_MAP)
  if (!existsSync(at)) return { present: false }
  const parsed = parseJsonc(readFileSync(at, 'utf8'), at)
  if (parsed.error) return { present: true, error: parsed.error }
  const v = parsed.value
  const bad = (why) => ({ present: true, error: `${at}: ${why}` })
  if (!v || typeof v !== 'object' || Array.isArray(v)) return bad('is not an object')
  for (const k of Object.keys(v)) {
    if (!['layout', 'entries', 'augmentations', 'optionalPeers'].includes(k)) return bad(`carries ${k}, which this gate does not read; a field nothing reads is a control nobody runs`)
  }
  if (!v.layout || typeof v.layout !== 'object' || typeof v.layout.document !== 'string' || typeof v.layout.heading !== 'string') {
    return bad('names no layout table, { "layout": { "document": <path from the package>, "heading": <section heading> } }, so it cannot be held against anything')
  }
  if (!v.entries || typeof v.entries !== 'object' || Array.isArray(v.entries)) return bad('carries no entries object of exports key to directories')
  const entries = new Map()
  for (const [key, dirs] of Object.entries(v.entries)) {
    if (!Array.isArray(dirs) || dirs.length === 0 || dirs.some((d) => typeof d !== 'string' || !d.trim())) return bad(`gives ${key} no directory list`)
    entries.set(key, dirs.map(cleanDir))
  }
  if (!('augmentations' in v)) return bad('carries no augmentations object; write {} when the package ships no module augmentation, so the absence is a statement')
  if (!v.augmentations || typeof v.augmentations !== 'object' || Array.isArray(v.augmentations)) return bad('augmentations is not an object of module to exports keys')
  const augmentations = new Map()
  for (const [file, keys] of Object.entries(v.augmentations)) {
    if (!Array.isArray(keys) || keys.length === 0 || keys.some((k) => typeof k !== 'string')) return bad(`gives the augmentation ${file} no list of exports keys that must reach it`)
    augmentations.set(modulePathOf(file, ''), new Set(keys))
  }
  // The entries a peer the package marks optional may be imported by. An entry that exists to integrate
  // with an optional peer, `/jobs` with the queue, has hosts that opted into the peer by importing it;
  // `.` has every host. The second round of 2026-10-06 found the rule that refused every optional peer
  // refusing the design's own `/jobs`, in the shape AdonisJS's own packages ship.
  if (!('optionalPeers' in v)) return bad('carries no optionalPeers object; write {} when no entry imports a peer the package marks optional, so the absence is a statement')
  if (!v.optionalPeers || typeof v.optionalPeers !== 'object' || Array.isArray(v.optionalPeers)) return bad('optionalPeers is not an object of exports key to optional peers')
  const optionalPeers = new Map()
  for (const [key, names] of Object.entries(v.optionalPeers)) {
    if (!Array.isArray(names) || names.length === 0 || names.some((n) => typeof n !== 'string' || !n.trim())) return bad(`gives ${key} no list of optional peers`)
    optionalPeers.set(key, new Set(names))
  }
  return { present: true, path: at, map: { layout: v.layout, entries, augmentations, optionalPeers } }
}

/**
 * The layout table an owner map names: the first table under the heading whose header row begins
 * `| Directory | Entry |`. Every row must parse, because a table this reader half-understood would
 * hold the owner map against fewer rows than the document carries and pass.
 */
export function readLayoutTable(docPath, heading) {
  if (!existsSync(docPath)) return { error: `the layout document ${docPath} does not exist` }
  const lines = readFileSync(docPath, 'utf8').split(/\r?\n/)
  const at = lines.findIndex((l) => l.trim() === heading.trim())
  if (at < 0) return { error: `${docPath} has no heading "${heading}"` }
  const level = (/^#+/.exec(heading.trim()) || ['##'])[0].length
  let end = lines.length
  for (let i = at + 1; i < lines.length; i++) {
    const m = /^(#+)\s/.exec(lines[i])
    if (m && m[1].length <= level) {
      end = i
      break
    }
  }
  const section = lines.slice(at + 1, end)
  const hi = section.findIndex((l) => /^\|\s*Directory\s*\|\s*Entry\s*\|/.test(l))
  if (hi < 0) return { error: `${docPath} section "${heading}" has no table headed | Directory | Entry |` }
  if (!/^\|\s*:?-/.test(section[hi + 1] || '')) return { error: `${docPath} section "${heading}": the table's second line is not its separator` }
  const owners = new Map()
  let rows = 0
  for (let i = hi + 2; i < section.length && section[i].trim().startsWith('|'); i++) {
    const cells = section[i].trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
    rows++
    const d = /^`([^`]+)`$/.exec(cells[0] || '')
    if (!d) return { error: `${docPath} section "${heading}": a row's Directory cell is not one backticked path: ${cells[0]}` }
    const directory = cleanDir(d[1])
    const entryCell = cells[1] || ''
    if (/^none\b/.test(entryCell)) continue
    const e = /^`(\.|\/[^`]+)`/.exec(entryCell)
    if (!e) return { error: `${docPath} section "${heading}": the row for ${directory} names neither none nor a backticked entry: ${entryCell}` }
    if (directory.includes('<')) return { error: `${docPath} section "${heading}": the placeholder ${directory} is given to an entry` }
    const key = e[1] === '.' ? '.' : '.' + e[1]
    if (!owners.has(key)) owners.set(key, new Set())
    owners.get(key).add(directory)
  }
  if (!rows) return { error: `${docPath} section "${heading}" has a header and no rows` }
  return { owners }
}

/**
 * The owner map against the exports map and against its layout table, in both directions per entry.
 * The map's keys are exactly the exports keys that have a runtime target, because an entry the map
 * leaves out owns nothing and every type it publishes would be refused, and an entry the map names that
 * the exports map does not is a directory claim nobody can exercise.
 */
export function ownershipViolations(label, tied, ownerMap, layout, outPrefix) {
  const v = []
  const keys = new Map([...tied.values()].map((t) => [t.key, t.target]))
  for (const key of keys.keys()) if (!ownerMap.entries.has(key)) v.push(`${label}: ${OWNER_MAP} names no directory for ${key}, which the exports map publishes`)
  const claimed = new Map()
  for (const [key, dirs] of ownerMap.entries) {
    if (!keys.has(key)) {
      v.push(`${label}: ${OWNER_MAP} gives directories to ${key}, which is not an exports key with a runtime target`)
      continue
    }
    for (const d of dirs) {
      if (claimed.has(d)) v.push(`${label}: ${OWNER_MAP} gives ${d} to both ${claimed.get(d)} and ${key}; a directory is owned by at most one entry`)
      else claimed.set(d, key)
    }
    const own = posix.dirname(modulePathOf(keys.get(key), outPrefix))
    if (!dirs.includes(own)) v.push(`${label}: ${OWNER_MAP} does not give ${key} the directory its own target lies in (${own})`)
    const want = layout.owners.get(key)
    if (!want) {
      v.push(`${label}: ${OWNER_MAP} gives directories to ${key}, and the layout table it names gives that entry none`)
      continue
    }
    const have = new Set(dirs)
    const missing = [...want].filter((d) => !have.has(d))
    const extra = [...have].filter((d) => !want.has(d))
    if (missing.length || extra.length) {
      v.push(`${label}: ${OWNER_MAP} gives ${key} ${[...have].sort().join(', ')}, and the layout table it names gives it ${[...want].sort().join(', ')}`)
    }
  }
  return v
}

// ---------------------------------------------------------------------------------------------
// The doc model, read only in the shape this judgement reads it.
// ---------------------------------------------------------------------------------------------

/**
 * Every field the judgement reads, checked before a single item is judged, and the tool version against
 * the root's exact pin. A format change reaches this file as a refusal and never as a quiet pass.
 */
export function modelShape(model, pkgName, label, pinned) {
  const v = []
  const md = model?.metadata
  if (!md || md.toolPackage !== '@microsoft/api-extractor') v.push(`${label}: the doc model names no api-extractor tool in its metadata`)
  else if (md.toolVersion !== pinned) v.push(`${label}: the doc model was written by api-extractor ${md.toolVersion}, and the root package.json pins ${pinned}`)
  if (model?.kind !== 'Package' || !Array.isArray(model.members) || model.members[0]?.kind !== 'EntryPoint' || !Array.isArray(model.members[0].members)) {
    v.push(`${label}: the doc model is not a Package with one EntryPoint whose members are an array`)
    return v
  }
  // A member of a DECLARED namespace carries no fileUrlPath, since it lives in the namespace's file;
  // a member of a namespace IMPORT carries its own.
  const check = (it, where, member = false) => {
    if (typeof it.name !== 'string' || !it.name) v.push(`${label}: ${where} has no name`)
    if (typeof it.canonicalReference !== 'string' || !it.canonicalReference.startsWith(`${pkgName}!`)) v.push(`${label}: ${where} has no canonicalReference of this package`)
    const missingFile = member ? it.fileUrlPath !== undefined && (typeof it.fileUrlPath !== 'string' || !it.fileUrlPath) : typeof it.fileUrlPath !== 'string' || !it.fileUrlPath
    if (missingFile) v.push(`${label}: ${where} has no fileUrlPath, so its declaring file is unknown`)
    if (!Array.isArray(it.excerptTokens)) v.push(`${label}: ${where} has no excerptTokens`)
    if (!(it.releaseTag in RELEASE_RANK)) v.push(`${label}: ${where} has an unknown releaseTag ${JSON.stringify(it.releaseTag)}`)
  }
  for (const it of model.members[0].members) {
    const where = `item ${it?.name} (${it?.kind})`
    check(it, where)
    if (it.kind === 'Namespace') for (const m of it.members || []) check(m, `${where} member ${m?.name}`, true)
  }
  return v
}

// The name is read after the FULL keyword sequence, anchored at the head, so `export declare const enum
// Foo` gives Foo and not `enum`.
const DECLARED = /^\s*(?:(?:export|declare|default|abstract|async)\s+)*(?:const\s+enum|class|interface|type|function|enum|namespace|module|const|let|var)\s+([A-Za-z_$][\w$]*)/

// A variable's excerpt starts at its declarator, `NAME: type` or `NAME = literal`.
const DECLARED_VARIABLE = /^\s*([A-Za-z_$][\w$]*)\s*[:=]/

/** A model item's DECLARED name, from its own excerpt. The model's `name` carries the `_2` rename. */
export function declaredNameOf(item) {
  if (item.kind === 'Namespace' && (item.excerptTokens || []).every((t) => !String(t.text).trim())) return item.name
  const head = (item.excerptTokens || []).slice(0, 2).map((t) => t.text).join('')
  // A nameless `export default class` or `function` is named `default`, as the checker names it: the
  // round of 2026-10-06 compiled both forms in a host while the first reader refused them unnamed, and
  // its second round found `export default class extends X` read as a class named `extends`. So the
  // nameless forms are read first, by what follows the keyword: a parenthesis, a brace, a type
  // parameter list or a heritage clause.
  // A class's excerpt is its header alone and can end at the keyword, so the end of the excerpt is a
  // nameless form too; the whole excerpt is read, since a heritage clause lies past the first two tokens.
  const whole = (item.excerptTokens || []).map((t) => t.text).join('')
  if (/^\s*export\s+default\s+(?:abstract\s+)?(?:class|function)(?=\s*(?:[({<]|$)|\s+(?:extends|implements)\b)/.test(whole)) return 'default'
  const m = DECLARED_VARIABLE.exec(head) || DECLARED.exec(head)
  if (m) return m[1]
  return null
}

/** An item the entry does not export. `!~` is the doc model's mark for a non-exported local. */
export const isForgotten = (item, pkgName) => String(item.canonicalReference || '').startsWith(`${pkgName}!~`)

/** api-extractor's one deliberate exemption, mirrored: an unexported `unique symbol` constant. */
export function isEcmaScriptSymbolItem(item) {
  if (item.kind !== 'Variable') return false
  const text = (item.excerptTokens || []).map((t) => t.text).join('')
  return /:\s*unique\s+symbol\s*$/.test(text.replace(/;\s*$/, '').trim())
}

/** A model item's identity: its module in source space and its declared name. */
export function itemIdentity(item, outPrefix) {
  const declared = declaredNameOf(item)
  return declared ? `${modulePathOf(item.fileUrlPath, outPrefix)}#${declared}` : null
}

export const topItems = (model) => model?.members?.[0]?.members || []

// ---------------------------------------------------------------------------------------------
// The checker. Loaded from beside the api-extractor that built the program.
// ---------------------------------------------------------------------------------------------

/** The TypeScript the installed api-extractor analyses with, the same module instance its program uses. */
export function loadTypescript(extractorPath) {
  let d = dirname(extractorPath)
  for (let i = 0; i < 5; i++) {
    const p = join(d, 'package.json')
    if (existsSync(p)) {
      let name = null
      try {
        name = JSON.parse(readFileSync(p, 'utf8')).name
      } catch {}
      if (name === '@microsoft/api-extractor') return createRequire(p)('typescript')
    }
    d = dirname(d)
  }
  throw new Error(`cannot find the package directory of the api-extractor at ${extractorPath}, so cannot load the TypeScript it analyses with`)
}

/**
 * Everything the judgement needs from the program, computed once per package.
 *
 * `entries` is `[{ key, file }]`, every entry the exports map publishes with its declaration file.
 */
export function analyse(ts, program, dir, outPrefix, entries) {
  const checker = program.getTypeChecker()
  const pkgRoot = resolve(dir)
  const norm = (f) => resolve(f)
  const isLocal = (sf) => {
    const f = norm(sf.fileName)
    return f.startsWith(pkgRoot + sep) && !f.slice(pkgRoot.length).split(sep).includes('node_modules')
  }
  const relOf = (sf) => relative(pkgRoot, norm(sf.fileName)).split(sep).join('/')
  const modOf = (sf) => modulePathOf(relOf(sf), outPrefix)

  /** The statement-level declaration a node belongs to; a variable is its own declarator. */
  const rootOf = (node) => {
    let n = node
    for (;;) {
      const p = n.parent
      if (!p || ts.isSourceFile(p)) return n
      if (ts.isVariableDeclaration(n) && ts.isVariableDeclarationList(p) && p.parent && ts.isVariableStatement(p.parent) && p.parent.parent && ts.isSourceFile(p.parent.parent)) return n
      n = p
    }
  }
  const nameOf = (root) => {
    if (ts.isSourceFile(root)) return '*'
    if (ts.isModuleDeclaration(root)) return ts.isStringLiteral(root.name) ? `module:${root.name.text}` : root.name.text
    if (root.name && (ts.isIdentifier(root.name) || ts.isStringLiteral(root.name))) return root.name.text
    if (root.name) return root.name.getText()
    if (ts.isExportAssignment(root)) return 'default'
    const mods = ts.canHaveModifiers(root) ? ts.getModifiers(root) || [] : []
    if (mods.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) return 'default'
    return `<${ts.SyntaxKind[root.kind]}>`
  }
  const idOf = (root) => `${modOf(root.getSourceFile())}#${nameOf(root)}`

  /**
   * The package an external declaration is a GLOBAL of, when it is one a host does not have by default:
   * declared at the top of a script or inside `declare global`, in a file that is neither TypeScript's
   * own lib nor `@types/node`. null for a module's export, a lib global and a Node global. A host reads
   * such a global only when its own configuration loads the package that declares it, which is not a
   * route any gate here reads by declaration, and tsc names it bare in a declaration with no import and
   * no directive. The closing round of 2026-10-06 found the gate's program carrying globals from the
   * working directory; pinning the program to the package's `types` made the verdict one verdict, and
   * this is the rest of it, a global the package's own `types` lists, which a host without that list
   * reads as `any` behind a green run. `@types/node` is admitted on the footing a Node builtin is.
   */
  const globalFrom = (d) => {
    const sf = d.getSourceFile()
    // TypeScript's lib is the package's lib and not a host's: an AdonisJS app compiles with `lib` set to
    // an ECMAScript year, so a global only the DOM or WebWorker library declares reads as `any` there,
    // which the second round of 2026-10-06 compiled. The rest of the lib every host has.
    if (program.isSourceFileDefaultLibrary(sf)) return /(^|[\\/])lib\.(dom|webworker)[.\w]*\.d\.ts$/i.test(sf.fileName) ? DOM_LIB : null
    let inGlobalBlock = false
    let inAmbientModule = false
    for (let p = d.parent; p; p = p.parent) {
      if (!ts.isModuleDeclaration(p)) continue
      if (p.flags & ts.NodeFlags.GlobalAugmentation) inGlobalBlock = true
      else if (ts.isStringLiteral(p.name)) inAmbientModule = true
    }
    if (!inGlobalBlock && (ts.isExternalModule(sf) || inAmbientModule)) return null
    const owner = packageOfFile(sf)
    return owner === '@types/node' ? null : owner
  }
  /** The owner a DOM-only global is reported under. */
  const DOM_LIB = "TypeScript's DOM library"
  /** The package a file outside this one belongs to, read from its path under `node_modules`. */
  const packageOfFile = (sf) => {
    const parts = norm(sf.fileName).split(sep)
    const at = parts.lastIndexOf('node_modules')
    return at < 0 ? relOf(sf) : parts[at + 1]?.startsWith('@') ? `${parts[at + 1]}/${parts[at + 2]}` : parts[at + 1]
  }

  /**
   * What a symbol finally names. External when ANY declaration lives outside the package, which is a
   * merged third-party interface or a global; null when the checker resolves it to nothing. `global`
   * names the package of a global a host does not have by default; see `globalFrom`.
   */
  const targetsOf = (sym) => {
    if (!sym) return null
    let s = sym
    const wasAlias = !!(s.flags & ts.SymbolFlags.Alias)
    if (wasAlias) s = checker.getAliasedSymbol(s)
    const decls = s?.declarations || []
    // A symbol with no declaration is a name nothing answers, with three exceptions the checker makes
    // itself and every host has: `globalThis`, `undefined` and `arguments`. The closing round of
    // 2026-10-06 compiled `typeof globalThis` in a host, typed exactly, which the first version refused;
    // the repair that admitted every declaration-less symbol then passed `http.Missing`, because the
    // checker answers an unresolved type name with a transient symbol of its own and no declaration. So
    // the exceptions are named, and everything else without a declaration is unresolved.
    if (!decls.length) {
      const intrinsic = !wasAlias && (checker.isUndefinedSymbol(s) || checker.isArgumentsSymbol(s) || (s.escapedName === 'globalThis' && !!(s.flags & ts.SymbolFlags.ValueModule)))
      // A property the checker synthesises, a class's `prototype`, a mapped type's member over a literal
      // key, a tuple's `length`, has no declaration and a type a host reads exactly, which the second round
      // of 2026-10-06 compiled; the symbol of a name nothing answers types as the error type.
      const ty = !wasAlias && !intrinsic && !checker.isUnknownSymbol(s) && s.flags & ts.SymbolFlags.Property ? checker.getTypeOfSymbol(s) : null
      const synthesised = !!ty && !(ty.flags & ts.TypeFlags.Any && ty.intrinsicName === 'error')
      return intrinsic || synthesised ? { external: true, roots: [], symbol: s, global: null } : null
    }
    const roots = []
    for (const d of decls) {
      if (!isLocal(d.getSourceFile())) {
        // Foreign only when EVERY declaration is: `Array` merged by some package's script is still the
        // lib's `Array` in a host without that package.
        const owners = decls.map(globalFrom)
        return { external: true, roots: [], symbol: s, global: owners.every(Boolean) ? owners[0] : null, globalFiles: decls.map((d) => d.getSourceFile()) }
      }
      roots.push(ts.isSourceFile(d) ? d : rootOf(d))
    }
    return { external: false, roots: [...new Set(roots)], symbol: s, global: null }
  }

  const isEcmaScriptSymbol = (root, symbol) =>
    ts.isVariableDeclaration(root) && !!root.type && ts.isTypeOperatorNode(root.type) && root.type.operator === ts.SyntaxKind.UniqueKeyword && (symbol?.declarations || []).length === 1

  const releaseTagAt = (node, stop) => {
    for (let n = node; n; n = n.parent) {
      for (const tag of ts.getJSDocTags(n)) {
        const t = TAG_OF_JSDOC[tag.tagName.text]
        if (t) return t
      }
      if (n === stop) break
    }
    return 'Public'
  }
  const inInitializer = (id, stop) => {
    for (let n = id; n && n !== stop; n = n.parent) if (n.parent && n.parent.initializer === n) return true
    return false
  }
  const walkIdentifiers = (node, fn) => {
    const visit = (n) => {
      if (ts.isIdentifier(n)) fn(n)
      ts.forEachChild(n, visit)
    }
    visit(node)
  }
  /**
   * For a name that reaches a module through `export * as X` or `import * as X`, the declaration that
   * makes the namespace, which is the identity api-extractor gives it: its own file and its own name.
   * The checker alone would answer with the module the namespace wraps, and the round of 2026-10-06 found
   * that refusing a correct `Limits.Window` across entries in every spelling.
   */
  const namespaceDeclarationOf = (sym) => {
    let s = sym
    let found = null
    const seen = new Set()
    while (s && s.flags & ts.SymbolFlags.Alias && !seen.has(s)) {
      seen.add(s)
      for (const d of s.declarations || []) if (ts.isNamespaceExport(d) || ts.isNamespaceImport(d)) found = d
      const next = checker.getImmediateAliasedSymbol(s)
      if (!next || next === s) break
      s = next
    }
    return found
  }
  const namespaceIdentityOf = (decl) => `${modOf(decl.getSourceFile())}#${decl.name.text}`
  /** The right-hand name of `Ns.Member` where `Ns` is a namespace import or export: api-extractor names the root. */
  const throughNamespace = (id) => {
    const p = id.parent
    let left = null
    if (p && ts.isQualifiedName(p) && p.right === id) left = p.left
    else if (p && ts.isPropertyAccessExpression(p) && p.name === id) left = p.expression
    if (!left) return false
    while (ts.isQualifiedName(left)) left = left.left
    while (ts.isPropertyAccessExpression(left)) left = left.expression
    const t = targetsOf(checker.getSymbolAtLocation(left))
    return !!t && !t.external && t.roots.some((r) => ts.isSourceFile(r))
  }
  /**
   * An identifier the checker must resolve for a host to read the type at all: any part of the name a
   * type reference, a heritage expression, a `typeof` query or an import type's qualifier is spelt with.
   * The first version read only the leftmost part, so `http.Missing` and `import('x').Missing` passed
   * with a host reading `any`, which the closing round of 2026-10-06 compiled.
   */
  const inReferencePosition = (id) => {
    let n = id
    while (n.parent && (ts.isQualifiedName(n.parent) || ts.isPropertyAccessExpression(n.parent))) n = n.parent
    const p = n.parent
    if (!p) return false
    if (ts.isTypeReferenceNode(p) && p.typeName === n) return true
    if (ts.isExpressionWithTypeArguments(p) && p.expression === n) return true
    if (ts.isTypeQueryNode(p) && p.exprName === n) return true
    if (ts.isImportTypeNode(p) && p.qualifier === n) return true
    return false
  }
  const inComputedKey = (id, stop) => {
    for (let n = id; n && n !== stop; n = n.parent) if (ts.isComputedPropertyName(n)) return true
    return false
  }

  // ---- what each entry exports, by declaration
  const sourceOf = (file) => program.getSourceFile(file) || program.getSourceFile(file.split(sep).join('/')) || program.getSourceFile(norm(file).split(sep).join('/'))
  const exportsOf = new Map()
  const membersOfModule = (sf) => {
    const sym = checker.getSymbolAtLocation(sf)
    const out = []
    for (const e of sym ? checker.getExportsOfModule(sym) : []) {
      const t = targetsOf(e)
      const name = ts.unescapeLeadingUnderscores(e.escapedName)
      // A member that resolves to nothing is reported, not skipped: through `Ns.Member` a host reads it
      // as `any`, which the closing round of 2026-10-06 shipped green behind a namespace export.
      if (!t) {
        out.push({ name, unresolved: true })
        continue
      }
      if (t.external) continue
      for (const root of t.roots) out.push({ name, root, identity: idOf(root), file: relOf(root.getSourceFile()), dir: posix.dirname(modOf(root.getSourceFile())) })
    }
    return out
  }
  for (const { key, file } of entries) {
    const sf = sourceOf(file)
    if (!sf) {
      exportsOf.set(key, { error: `the program api-extractor built holds no source file ${file}` })
      continue
    }
    const list = []
    const modSym = checker.getSymbolAtLocation(sf)
    for (const e of modSym ? checker.getExportsOfModule(modSym) : []) {
      const name = ts.unescapeLeadingUnderscores(e.escapedName)
      const t = targetsOf(e)
      if (!t) {
        list.push({ name, unresolved: true })
        continue
      }
      if (t.external) {
        list.push({ name, external: true })
        continue
      }
      // A type-only export of a declaration that has a value: a host can name it and cannot construct
      // it, extend it or test it with `instanceof`, while the home's golden prints it as a class.
      const typeOnly = checker.getTypeOnlyAliasDeclaration?.(e)
      const typeOnlyValue = !!typeOnly && !!(t.symbol.flags & ts.SymbolFlags.Value)
      for (const root of t.roots) {
        const isModule = ts.isSourceFile(root)
        const nsDecl = isModule ? namespaceDeclarationOf(e) : null
        list.push({
          name,
          root,
          isModule,
          identity: idOf(root),
          nsIdentity: nsDecl ? namespaceIdentityOf(nsDecl) : null,
          file: relOf(root.getSourceFile()),
          dir: posix.dirname(modOf(root.getSourceFile())),
          members: isModule ? membersOfModule(root) : [],
          ecmaSymbol: isEcmaScriptSymbol(root, t.symbol),
          typeOnlyValue,
        })
      }
    }
    exportsOf.set(key, { list, sourceFile: sf })
  }

  // ---- the first layer of each entry: every reference a published declaration makes, by declaration
  const firstLayer = new Map()
  const unresolvedRefs = new Map()
  const foreignGlobals = new Map()
  const augmentedReads = []
  /** The module augmentation of this package a declaration sits in, or null. */
  const augmentationBlockOf = (d) => {
    for (let p = d.parent; p; p = p.parent) if (ts.isModuleDeclaration(p) && ts.isStringLiteral(p.name) && isLocal(p.getSourceFile())) return p
    return null
  }
  for (const { key } of entries) {
    const ex = exportsOf.get(key)
    const layer = new Map()
    const unresolved = []
    const foreign = []
    firstLayer.set(key, layer)
    unresolvedRefs.set(key, unresolved)
    foreignGlobals.set(key, foreign)
    if (!ex.list) continue
    // What this entry names itself: its exports, the namespaces it exports, and their members.
    const own = new Set()
    for (const x of ex.list) {
      if (x.identity) own.add(x.identity)
      if (x.nsIdentity) own.add(x.nsIdentity)
      for (const m of x.members || []) if (m.identity) own.add(m.identity)
    }
    const walked = new Set()
    const roots = ex.list.flatMap((x) =>
      x.root && !x.isModule ? [{ root: x.root, from: x.name }] : (x.members || []).filter((m) => m.root).map((m) => ({ root: m.root, from: `${x.name}.${m.name}` }))
    )
    for (const { root, from } of roots) {
      if (walked.has(root)) continue
      walked.add(root)
      // `Request['tenant']` reads a member by a string literal, which the identifier walk never sees; one
      // an augmentation of this package adds reaches a host only where that augmentation's file does,
      // and the second round of 2026-10-06 published one from an entry that never loads it.
      const visitIndexed = (n) => {
        if (ts.isIndexedAccessTypeNode(n) && ts.isLiteralTypeNode(n.indexType) && ts.isStringLiteral(n.indexType.literal)) {
          const property = checker.getPropertyOfType(checker.getTypeFromTypeNode(n.objectType), n.indexType.literal.text)
          for (const d of property?.declarations || []) {
            const block = augmentationBlockOf(d)
            if (block) augmentedReads.push({ from, file: relOf(root.getSourceFile()), sf: root.getSourceFile(), member: `${n.objectType.getText()}['${n.indexType.literal.text}']`, augFile: block.getSourceFile() })
          }
        }
        ts.forEachChild(n, visitIndexed)
      }
      visitIndexed(root)
      walkIdentifiers(root, (id) => {
        const sym = checker.getSymbolAtLocation(id)
        const t = targetsOf(sym)
        // Resolution first, then the namespace skip: `Limits.Missing` is a name nothing answers even
        // though api-extractor names only `Limits`.
        // An initializer is a position too: api-extractor analyses none, so `Mode.C` over an enum with no
        // such member passed with nothing left to see it, in the second round of 2026-10-06.
        if (!t) {
          if (inReferencePosition(id) || inInitializer(id, root)) unresolved.push({ name: id.text, from, file: relOf(root.getSourceFile()) })
          return
        }
        if (throughNamespace(id)) return
        // A computed key names its symbol in no reference position, and a key a foreign global declares
        // drops out of every host without the global's package.
        if (t.external) {
          if (t.global && (inReferencePosition(id) || inComputedKey(id, root))) foreign.push({ name: id.text, from, file: relOf(root.getSourceFile()), sf: root.getSourceFile(), owner: t.global, files: t.globalFiles })
          return
        }
        for (const target of t.roots) {
          if (target === root) continue
          // A member a module augmentation of this package adds is read through the type it augments, and
          // reaches a host only where the augmentation's file does; it is no declaration to publish.
          if (ts.isModuleDeclaration(target) && ts.isStringLiteral(target.name)) {
            augmentedReads.push({ from, file: relOf(root.getSourceFile()), sf: root.getSourceFile(), member: id.text, augFile: target.getSourceFile() })
            continue
          }
          // A namespace is judged by the declaration that makes it, as api-extractor reports it.
          const ns = ts.isSourceFile(target) ? namespaceDeclarationOf(sym) : null
          const identity = ns ? namespaceIdentityOf(ns) : idOf(target)
          if (own.has(identity)) continue
          if (!layer.has(identity)) {
            const home = ns || target
            layer.set(identity, {
              identity,
              root: target,
              declared: ns ? ns.name.text : nameOf(target),
              file: relOf(home.getSourceFile()),
              dir: posix.dirname(modOf(home.getSourceFile())),
              isModule: ts.isSourceFile(target) && !ns,
              ecmaSymbol: isEcmaScriptSymbol(target, t.symbol),
              names: new Set(),
              occurrences: [],
            })
          }
          const rec = layer.get(identity)
          // Only the identifier that names the declaration itself is a name a golden prints for it:
          // in `Mode.A` the `A` resolves into the same declaration and is a member, not its name.
          if (ns || (t.symbol.declarations || []).includes(target)) rec.names.add(id.text)
          rec.occurrences.push({ inInitializer: inInitializer(id, root), inComputedKey: inComputedKey(id, root), tag: releaseTagAt(id, root), from })
        }
      })
    }
  }

  // ---- each entry's declaration closure, by every module edge a shipped declaration carries, and
  // every edge held to what a HOST resolves. The program api-extractor builds resolves with the
  // package's own tsconfig, so a `paths` alias, a module suffix or a bundler's extensionless specifier
  // resolves for the gate and for no host, which reads the type behind it as `any`; the closing round of
  // 2026-10-06 shipped all three green. A host resolves as Node does, from the shipped file, and on a
  // filesystem that may compare case.
  const HOST = { module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext }
  let pkgType
  let pkgName = ''
  try {
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    pkgType = manifest.type
    pkgName = manifest.name || ''
  } catch {}
  // Every bare specifier and types directive a shipped declaration carries, whatever position it sits
  // in. The golden's import lines are not enough: an initializer's enum is printed with no import line,
  // and a `/// <reference types>` directive is no import at all, and the closing round of 2026-10-06
  // shipped both from undeclared packages with a host reading `any`.
  const bareImports = new Map()
  const typeDirectives = new Map()
  const bareByFile = new Map()
  const directivesByFile = new Map()
  const noteIn = (map, sf, value) => {
    if (!map.has(sf)) map.set(sf, new Set())
    map.get(sf).add(value)
  }
  const isOwnName = (spec) => !!pkgName && (spec === pkgName || spec.startsWith(pkgName + '/'))
  const modeOf = (sf) => (/\.d\.mts$/.test(sf.fileName) ? ts.ModuleKind.ESNext : /\.d\.cts$/.test(sf.fileName) ? ts.ModuleKind.CommonJS : pkgType === 'module' ? ts.ModuleKind.ESNext : ts.ModuleKind.CommonJS)
  let diskRoot = null
  try {
    diskRoot = realpathSync.native(pkgRoot)
  } catch {}
  const relPath = (f) => relative(pkgRoot, resolve(f)).split(sep).join('/')
  const edgeIssues = []
  const edgeSeen = new Set()
  const miscased = (where, spec, onDisk) =>
    `${where} imports ${spec.text}, whose case differs from the file on disk, ${onDisk}, so a host on a case-sensitive filesystem cannot resolve it`
  /**
   * The file a relative specifier would reach if case did not count, or null when there is none.
   *
   * A case-insensitive filesystem resolves such a specifier and the comparison with the disk below
   * names it. A case-sensitive one resolves nothing, so the same defect used to arrive as a specifier
   * that reaches no file, which is true and sends a reader looking for a file that is there. The first
   * CI run found it: this gate had never been run on such a filesystem.
   */
  const caseTwinOf = (spec, sf) => {
    if (!/^\.{1,2}\//.test(spec.text)) return null
    const wanted = relPath(resolve(dirname(sf.fileName), spec.text)).replace(/\.([mc]?)js$/, '.d.$1ts')
    const found = []
    for (const segment of wanted.split('/')) {
      let names
      try {
        names = readdirSync(join(pkgRoot, ...found))
      } catch {
        return null
      }
      const hit = names.includes(segment) ? segment : names.find((name) => name.toLowerCase() === segment.toLowerCase())
      if (!hit) return null
      found.push(hit)
    }
    const onDisk = found.join('/')
    return onDisk === wanted ? null : onDisk
  }
  const holdToHost = (spec, sf, programFile) => {
    const seenKey = `${sf.fileName}\u0000${spec.text}`
    if (edgeSeen.has(seenKey)) return
    edgeSeen.add(seenKey)
    const where = relOf(sf)
    const host = ts.resolveModuleName(spec.text, sf.fileName, HOST, ts.sys, undefined, undefined, modeOf(sf)).resolvedModule?.resolvedFileName
    if (!host || !/\.d\.[mc]?ts$/.test(host)) {
      const twin = caseTwinOf(spec, sf)
      if (twin) {
        edgeIssues.push(miscased(where, spec, twin))
        return
      }
      edgeIssues.push(`${where} imports ${spec.text}, which a host resolving it from the shipped declaration does not resolve, so it reads every type behind it as any`)
      return
    }
    if (!programFile) {
      edgeIssues.push(`${where} imports ${spec.text}, which a host resolving it from the shipped declaration reaches as ${relPath(host)}, and the program the gate judged holds no file for it`)
      return
    }
    if (resolve(host) !== resolve(programFile)) {
      edgeIssues.push(`${where} imports ${spec.text}, which a host resolving it from the shipped declaration reaches as ${relPath(host)}, and the gate judged ${relPath(programFile)}`)
      return
    }
    // The case a specifier is written in reaches every path the program then holds, so it is compared
    // with the disk itself, which is the only party that answers on a case-sensitive filesystem.
    // Below `node_modules` as well: a dependency's subpath in another case resolved on this machine and
    // nowhere case-sensitive, in the second round of 2026-10-06. Only a difference of case alone counts,
    // since a link in the path is a difference of another kind.
    if (diskRoot) {
      let onDisk = null
      try {
        onDisk = relative(diskRoot, realpathSync.native(programFile)).split(sep).join('/')
      } catch {}
      if (onDisk && onDisk !== relPath(programFile) && onDisk.toLowerCase() === relPath(programFile).toLowerCase()) {
        edgeIssues.push(miscased(where, spec, onDisk))
      }
    }
  }
  const resolveSpecifier = (spec, sf) => {
    const r = program.getResolvedModuleFromModuleSpecifier?.(spec, sf)
    const f = r?.resolvedModule?.resolvedFileName
    if (f) {
      holdToHost(spec, sf, f)
      return program.getSourceFile(f) || null
    }
    // A relative specifier the program cannot resolve is held to a host's resolution too, which finds
    // nothing either: a side-effect import of a declaration file tsc never copied into the build passed
    // every clause in the second round of 2026-10-06, since nothing names a binding from it, and it is
    // exactly how an augmentation would fail to reach a host. A bare one is the bare-specifier clause's.
    if (spec.text.startsWith('.') || spec.text.startsWith('/')) holdToHost(spec, sf, null)
    const sym = checker.getSymbolAtLocation(spec)
    return (sym?.declarations || []).find((d) => ts.isSourceFile(d)) || null
  }
  const edgesOf = (sf) => {
    const out = []
    const visit = (n) => {
      let spec = null
      if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) spec = n.moduleSpecifier
      else if (ts.isImportTypeNode(n) && ts.isLiteralTypeNode(n.argument) && ts.isStringLiteral(n.argument.literal)) spec = n.argument.literal
      else if (ts.isImportEqualsDeclaration(n) && ts.isExternalModuleReference(n.moduleReference) && ts.isStringLiteral(n.moduleReference.expression)) spec = n.moduleReference.expression
      if (spec) {
        const target = resolveSpecifier(spec, sf)
        if (target && isLocal(target)) out.push(target)
        if (!spec.text.startsWith('.') && !spec.text.startsWith('/') && !isOwnName(spec.text)) {
          if (!bareImports.has(spec.text)) bareImports.set(spec.text, relOf(sf))
          noteIn(bareByFile, sf, spec.text)
        }
      }
      ts.forEachChild(n, visit)
    }
    visit(sf)
    // The package's own name is not a package a host installs beside it.
    for (const ref of sf.typeReferenceDirectives || []) {
      if (isOwnName(ref.fileName)) continue
      if (!typeDirectives.has(ref.fileName)) typeDirectives.set(ref.fileName, relOf(sf))
      noteIn(directivesByFile, sf, ref.fileName)
    }
    for (const ref of sf.referencedFiles) {
      const target = program.getSourceFile(resolve(dirname(norm(sf.fileName)), ref.fileName).split(sep).join('/')) || program.getSourceFile(resolve(dirname(norm(sf.fileName)), ref.fileName))
      if (target && isLocal(target)) out.push(target)
    }
    // A `/// <reference types>` directive that resolves inside the package is an edge a host follows. A
    // directive naming the package itself resolves in a host through the exports map, from inside
    // node_modules, and in the package's own program not at all, so it is resolved here as the host
    // resolves it; the closing round of 2026-10-06 refused such a reach with a sentence its host refuted.
    for (const ref of sf.typeReferenceDirectives || []) {
      let target = null
      if (isOwnName(ref.fileName)) {
        const key = ref.fileName === pkgName ? '.' : `./${ref.fileName.slice(pkgName.length + 1)}`
        const entry = entries.find((e) => e.key === key)
        if (entry) target = sourceOf(entry.file)
        else edgeIssues.push(`${relOf(sf)} carries a types directive for ${ref.fileName}, a subpath of this package its exports map does not publish, so no host resolves it`)
      } else {
        const f = program.getResolvedTypeReferenceDirectiveFromTypeReferenceDirective?.(ref, sf)?.resolvedTypeReferenceDirective?.resolvedFileName
        target = f ? program.getSourceFile(f) : null
      }
      if (target && isLocal(target)) out.push(target)
    }
    return out
  }
  const closures = new Map()
  for (const { key } of entries) {
    const ex = exportsOf.get(key)
    const seen = new Set()
    if (ex.sourceFile) {
      const queue = [ex.sourceFile]
      while (queue.length) {
        const sf = queue.shift()
        if (seen.has(sf)) continue
        seen.add(sf)
        queue.push(...edgesOf(sf))
      }
    }
    closures.set(key, seen)
  }

  /**
   * Every file a host loads with entry `key`: the entry's own closure, and every module, types package and
   * file its declarations reach, through any import, export, import type, import-equals, types directive or
   * path reference, inside `node_modules` as well, as the program resolved each. A global declared in one of
   * these files reaches every host of the entry, whichever route brought the file, which is the one way a
   * foreign global is admitted; whether its package is declared is the bare-specifier and types-directive
   * clauses' question. Computed only when a foreign global is met, since it walks into third-party trees.
   */
  const loadCache = new Map()
  const hostLoads = (key) => {
    if (loadCache.has(key)) return loadCache.get(key)
    const seen = new Set()
    const queue = [...(closures.get(key) || [])]
    const reach = (file) => {
      const t = file ? program.getSourceFile(file) : null
      if (t && !seen.has(t)) queue.push(t)
    }
    while (queue.length) {
      const sf = queue.shift()
      if (seen.has(sf)) continue
      seen.add(sf)
      const visit = (n) => {
        let spec = null
        if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) spec = n.moduleSpecifier
        else if (ts.isImportTypeNode(n) && ts.isLiteralTypeNode(n.argument) && ts.isStringLiteral(n.argument.literal)) spec = n.argument.literal
        else if (ts.isImportEqualsDeclaration(n) && ts.isExternalModuleReference(n.moduleReference) && ts.isStringLiteral(n.moduleReference.expression)) spec = n.moduleReference.expression
        if (spec) reach(program.getResolvedModuleFromModuleSpecifier?.(spec, sf)?.resolvedModule?.resolvedFileName)
        ts.forEachChild(n, visit)
      }
      visit(sf)
      for (const ref of sf.typeReferenceDirectives || []) reach(program.getResolvedTypeReferenceDirectiveFromTypeReferenceDirective?.(ref, sf)?.resolvedTypeReferenceDirective?.resolvedFileName)
      for (const ref of sf.referencedFiles) reach(resolve(dirname(norm(sf.fileName)), ref.fileName).split(sep).join('/'))
    }
    loadCache.set(key, seen)
    return seen
  }

  return {
    ts,
    program,
    checker,
    exportsOf,
    firstLayer,
    unresolvedRefs,
    foreignGlobals,
    augmentedReads,
    closures,
    hostLoads,
    packageOfFile,
    throughNamespace,
    edgeIssues,
    bareImports,
    typeDirectives,
    bareByFile,
    directivesByFile,
    isLocal,
    relOf,
    modOf,
    idOf,
    nameOf,
    targetsOf,
    rootOf,
    walkIdentifiers,
    releaseTagAt,
    inReferencePosition,
    pkgRoot,
    outPrefix,
  }
}

// ---------------------------------------------------------------------------------------------
// The judgement.
// ---------------------------------------------------------------------------------------------

/**
 * ABI-08's first half: what is nameable, from the checker's export tables, after the ownership
 * refusal. An item an entry exports from a directory it does not own is refused and is not nameable
 * through it. It runs before the report run, because admitting a link reads the same map.
 *
 *   owned     Map<key, string[]>  from the owner map
 */
export function exportJudgement({ entries, analysis, owned }) {
  const v = []
  const nameable = new Map()
  for (const { key, label } of entries) {
    const ex = analysis.exportsOf.get(key)
    if (ex.error) {
      v.push(`${label}: ${ex.error}`)
      continue
    }
    const dirs = new Set(owned.get(key) || [])
    for (const x of ex.list) {
      if (x.unresolved) {
        v.push(`${label}: ${key} exports ${x.name}, which the checker resolves to no declaration, so a host reads it as any`)
        continue
      }
      if (x.external) continue
      for (const m of x.isModule ? x.members.filter((m) => m.unresolved) : []) {
        v.push(`${label}: ${key} exports ${x.name}.${m.name}, which the checker resolves to no declaration, so a host reads it as any`)
      }
      const carried = x.isModule
        ? [{ ...x, shown: x.name }, ...x.members.filter((m) => !m.unresolved).map((m) => ({ ...m, shown: `${x.name}.${m.name}` }))]
        : [{ ...x, shown: x.name }]
      let refused = false
      for (const c of carried) {
        if (!dirs.has(c.dir)) {
          refused = true
          v.push(
            `${label}: ${key} exports ${c.shown} (declared at ${c.file}) from ${c.dir}, which it does not own (it owns ${[...dirs].sort().join(', ') || 'nothing'}). ` +
              `An entry publishes only what its own directories declare; a module that re-exports another directory's declaration is a side door past MFT-07`
          )
        }
      }
      if (refused) continue
      if (x.typeOnlyValue) {
        v.push(
          `${label}: ${key} exports ${x.name} as a type only, and it declares a value, so a host can name it and cannot construct it, ` +
            `extend it or test it with instanceof, while its golden prints it whole. Export it as a value`
        )
        continue
      }
      // A namespace export makes the namespace nameable under its own name, by the declaration that
      // makes it, and each member of its module nameable under the QUALIFIED name: a host writes
      // `Limits.Window`, so a golden that prints `Window` bare is still a name it cannot import.
      const named = x.isModule
        ? [...(x.nsIdentity ? [[x.nsIdentity, x.name]] : []), ...x.members.filter((m) => !m.unresolved).map((m) => [m.identity, `${x.name}.${m.name}`])]
        : [[x.identity, x.name]]
      for (const [identity, name] of named) {
        if (!nameable.has(identity)) nameable.set(identity, new Map())
        const byKey = nameable.get(identity)
        if (!byKey.has(key)) byKey.set(key, new Set())
        byKey.get(key).add(name)
      }
    }
  }
  return { violations: v, nameable }
}

/**
 * ABI-08's second half, over one package.
 *
 *   models    Map<key, docModel> from the run with `includeForgottenExports` and nothing trimmed
 *   heard     Map<key, Set<name>> from the report run's `ae-forgotten-export` stream
 *   nameable  the first half's map
 *
 * Returns the violations and the ledger rows.
 */
export function judge({ pkgName, entries, models, heard, analysis, nameable, outPrefix, bareVerdict = null, typesVerdict = null, optional = null }) {
  const v = []
  const ledger = []

  // 2. The doc model against the checker: what each entry exports, by declaration. A model that
  //    attaches a name to the wrong file disagrees here rather than passing.
  const homeItem = new Map()
  for (const { key, label } of entries) {
    const ex = analysis.exportsOf.get(key)
    const model = models.get(key)
    if (!ex.list || !model) continue
    // A namespace export is compared by the declaration that makes it, which is the identity the model
    // gives its namespace item; one the checker cannot attach to such a declaration is left to the side
    // door rule, which refuses it whatever it is.
    const fromChecker = new Set(ex.list.filter((x) => x.identity && (!x.isModule || x.nsIdentity)).map((x) => (x.isModule ? x.nsIdentity : x.identity)))
    const fromModel = new Set()
    // A re-export of a third-party symbol has no item here: api-extractor 7.59.1's model generator does
    // not represent a re-exported import (its own TODO in `ApiModelGenerator.js`), and the checker side
    // drops it as external, so the two agree by both leaving it out. A skip written for such an item was
    // reached by no case, the one built for it included, and was removed as an ornament; if a later
    // version starts modelling the form, `null-entry-re-exports-a-third-party-type` goes red under it.
    for (const item of topItems(model)) {
      if (isForgotten(item, pkgName)) continue
      const id = itemIdentity(item, outPrefix)
      if (!id) {
        v.push(`${label}: cannot read the declared name of exported item ${item.name} (${item.kind}), so its identity is unknown`)
        continue
      }
      fromModel.add(id)
      if (!homeItem.has(id)) homeItem.set(id, item)
    }
    const onlyModel = [...fromModel].filter((x) => !fromChecker.has(x))
    const onlyChecker = [...fromChecker].filter((x) => !fromModel.has(x))
    if (onlyModel.length || onlyChecker.length) {
      v.push(
        `${label}: the doc model and the checker disagree about what ${key} exports` +
          `${onlyModel.length ? `; the model alone: ${onlyModel.sort().join(', ')}` : ''}` +
          `${onlyChecker.length ? `; the checker alone: ${onlyChecker.sort().join(', ')}` : ''}`
      )
    }
  }

  // 3. Each entry's first layer, held to the stream and judged by declaration; then the closure.
  const unexported = new Map()
  const noteUnexported = (identity, declared, file, from) => {
    if (!unexported.has(identity)) unexported.set(identity, { declared, file, from: new Set() })
    unexported.get(identity).from.add(from)
  }
  for (const { key, label } of entries) {
    const model = models.get(key)
    const layer = analysis.firstLayer.get(key)
    if (!model || !layer) continue
    const forgottenByName = new Map(topItems(model).filter((i) => isForgotten(i, pkgName)).map((i) => [i.name, i]))

    for (const u of analysis.unresolvedRefs.get(key) || []) {
      v.push(`${label}: ${u.from} (in ${u.file}) names ${u.name}, which the checker resolves to no declaration, so a host reads it as any`)
    }
    for (const u of analysis.foreignGlobals.get(key) || []) {
      // Every entry whose closure holds the referring file publishes what names the global, through the
      // ledger if not itself, so every one of them must load it: the second round of 2026-10-06 admitted a
      // global `/types` loaded for an interface `/isolation` published, whose hosts read it as `any`.
      const reachers = [...analysis.closures].filter(([, c]) => c.has(u.sf)).map(([k]) => k)
      if (reachers.length && reachers.every((k) => u.files.some((file) => analysis.hostLoads(k).has(file)))) continue
      v.push(
        `${label}: ${u.from} (in ${u.file}) names ${u.name}, a global ${u.owner} declares, which a host has only when its own configuration loads ${u.owner}, ` +
          'so a host without it reads it as any; publish a type an entry or a declared module exports'
      )
    }

    // The stream, mapped to declarations through the model's own names for them.
    const stream = new Map()
    for (const name of heard.get(key) || []) {
      const item = forgottenByName.get(name)
      if (!item) {
        v.push(`${label}: api-extractor reports ${name} as a forgotten export, and the doc model carries no declaration of that name, so it can be judged neither nameable nor unexported`)
        continue
      }
      const id = itemIdentity(item, outPrefix)
      if (!id) {
        v.push(`${label}: cannot read the declared name of reachable item ${item.name} (${item.kind}), so it cannot be judged`)
        continue
      }
      stream.set(id, { name, item })
    }

    for (const [id, s] of stream) {
      if (!layer.has(id)) {
        v.push(`${label}: api-extractor reports ${s.name} (declared at ${s.item.fileUrlPath}) as a forgotten export, and the checker finds no published declaration of ${key} naming that declaration; the two disagree about this entry`)
      }
    }

    for (const [id, rec] of layer) {
      if (rec.isModule) continue
      // api-extractor never reports an unexported `unique symbol`, and the one shape that justifies it
      // is a brand used as a computed key, which a host reads without naming. Anywhere else, `typeof
      // kBrand` among them, a host receives a value of a type it cannot name.
      if (rec.ecmaSymbol) {
        if (rec.occurrences.every((o) => o.inComputedKey)) continue
        if (!nameable.has(id)) {
          v.push(`${label}: a published declaration of ${key} names the unique symbol ${rec.declared} (declared at ${rec.file}) outside a computed key, and no entry exports it, so a host cannot name what it receives`)
        }
        continue
      }
      const reported = stream.get(id)
      const initializerOnly = rec.occurrences.every((o) => o.inInitializer)
      // A member of a `declare global` block or of a namespace is reached through no identifier that
      // names its root, so the root's own declared name stands in for it.
      const names = rec.names.size ? [...rec.names].sort().join(', ') : rec.declared
      if (!reported && !initializerOnly) {
        v.push(
          `${label}: the checker finds ${key} naming ${names} (declared at ${rec.file}) outside an initializer, and api-extractor's ${RECLASSIFIED} stream does not report it; the two disagree about this entry`
        )
        continue
      }
      const homes = nameable.get(id)
      if (!homes || homes.size === 0) {
        if (reported) noteUnexported(id, rec.declared, reported.item.fileUrlPath, key)
        else {
          v.push(
            `${label}: a published declaration of ${key} names ${names} (declared at ${rec.file}) only inside an initializer, which api-extractor does not analyse, and no entry exports it, ` +
              `so a host reads a value of a type it cannot name. Give the declaration an explicit type annotation that names a published type, or publish ${rec.declared} from the entry that owns ${rec.dir}`
          )
        }
        continue
      }
      const homeKeys = [...homes.keys()].sort()
      const published = new Set([...homes.values()].flatMap((s) => [...s]))
      let printed
      let refTag
      if (reported) {
        printed = reported.item.name
        const declared = declaredNameOf(reported.item)
        if (printed !== declared) {
          v.push(`${label}: names ${declared} (declared at ${reported.item.fileUrlPath}, published by ${homeKeys.join(', ')}) while publishing a different ${declared} itself, so its golden prints ${printed}, a name no consumer can write`)
          continue
        }
        if (!published.has(printed)) {
          v.push(`${label}: its golden prints ${printed} (declared at ${reported.item.fileUrlPath}), which ${homeKeys.join(', ')} publishes only as ${[...published].sort().join(', ')}, so the printed name is one no consumer can import`)
          continue
        }
        refTag = reported.item.releaseTag
      } else {
        const strangers = [...rec.names].filter((n) => !published.has(n))
        if (strangers.length) {
          v.push(`${label}: an initializer in ${key} names ${strangers.join(', ')} (declared at ${rec.file}), which ${homeKeys.join(', ')} publishes only as ${[...published].sort().join(', ')}, so the printed name is one no consumer can import`)
          continue
        }
        printed = [...rec.names].sort()[0] ?? rec.declared
        refTag = homeItem.get(id)?.releaseTag ?? 'Public'
      }
      for (const o of rec.occurrences) {
        if ((RELEASE_RANK[o.tag] ?? 4) > (RELEASE_RANK[refTag] ?? 4)) {
          v.push(
            `${label}: ${o.from} is marked @${String(o.tag).toLowerCase()} but names ${rec.declared} (published by ${homeKeys.join(', ')}), which is marked @${String(refTag).toLowerCase()}; api-extractor checks this inside one entry and never across two`
          )
        }
      }
      ledger.push({ entry: key, name: printed, file: homeItem.get(id)?.fileUrlPath ?? rec.file, homes: homeKeys, where: reported ? 'signature' : 'initializer only' })
    }

    // Every depth: a reachable declaration no entry exports, from the model's closure.
    for (const item of topItems(model)) {
      if (!isForgotten(item, pkgName) || isEcmaScriptSymbolItem(item)) continue
      const id = itemIdentity(item, outPrefix)
      if (!id) {
        v.push(`${label}: cannot read the declared name of reachable item ${item.name} (${item.kind}), so it cannot be judged`)
        continue
      }
      if (nameable.has(id)) continue
      noteUnexported(id, declaredNameOf(item), item.fileUrlPath, key)
    }
  }
  for (const u of unexported.values()) {
    v.push(`${pkgName}: ${u.declared} (declared at ${u.file}) is reachable from the published signatures of ${[...u.from].sort().join(', ')} and nameable from no entry of the exports map`)
  }
  // A member an augmentation of this package adds, read by a published declaration: every entry whose
  // closure holds the reading file holds the augmentation's file too, or its hosts read the member as `any`.
  const augmentedSeen = new Set()
  for (const r of analysis.augmentedReads) {
    for (const [k, c] of analysis.closures) {
      if (!c.has(r.sf) || c.has(r.augFile)) continue
      const said = `${pkgName}: ${r.from} (in ${r.file}) reads ${r.member}, a member ${analysis.relOf(r.augFile)} adds, and nothing in ${k}'s declarations imports that file, so a host importing only ${k} reads it as any`
      if (augmentedSeen.has(said)) continue
      augmentedSeen.add(said)
      v.push(said)
    }
  }
  // What a host resolves, edge by edge, and what it must have installed to read any of it.
  for (const issue of analysis.edgeIssues) v.push(`${pkgName}: ${issue}`)
  if (bareVerdict) {
    for (const [spec, file] of analysis.bareImports) {
      const why = bareVerdict(spec)
      if (why) v.push(`${pkgName}: ${file} imports ${spec}, ${why}`)
    }
  }
  if (typesVerdict) {
    for (const [name, file] of analysis.typeDirectives) {
      const why = typesVerdict(name)
      if (why) v.push(`${pkgName}: ${file} carries a types directive for ${name}, ${why}`)
    }
  }
  // A peer the package marks optional, entry by entry: imported by an entry's declarations only where
  // the owner map admits it for that entry, never for `.`, and every admission used.
  if (optional) {
    const optionalOf = (spec) => {
      const n = packageNameOf(spec)
      const twin = n.startsWith('@types/') ? n : typesTwinOf(n)
      return optional.declared.has(n) ? n : optional.declared.has(twin) ? twin : null
    }
    for (const [key, names] of optional.admitted) {
      if (key === '.') v.push(`${pkgName}: ${OWNER_MAP} admits optional peers for ., which every host loads, so a host without them would read every type behind them as any`)
      else if (!analysis.closures.has(key)) v.push(`${pkgName}: ${OWNER_MAP} admits optional peers for ${key}, which is not an entry the exports map publishes`)
      for (const n of names) if (!optional.declared.has(n)) v.push(`${pkgName}: ${OWNER_MAP} admits ${n} for ${key} as an optional peer, and package.json does not mark it an optional peer`)
    }
    for (const [key, closure] of analysis.closures) {
      const used = new Map()
      for (const sf of closure) {
        for (const spec of [...(analysis.bareByFile.get(sf) || []), ...(analysis.directivesByFile.get(sf) || [])]) {
          const o = optionalOf(spec)
          if (o && !used.has(o)) used.set(o, sf)
        }
      }
      const admitted = optional.admitted.get(key) || new Set()
      for (const [o, sf] of used) {
        if (!admitted.has(o)) v.push(`${pkgName}: ${key} reaches ${analysis.relOf(sf)}, which imports ${o}, a peer ${pkgName} marks optional, and ${OWNER_MAP} does not admit it for ${key}, so a host that loads ${key} without it reads every type behind it as any`)
      }
      for (const o of admitted) if (!used.has(o) && key !== '.' && analysis.closures.has(key)) v.push(`${pkgName}: ${OWNER_MAP} admits ${o} for ${key}, and nothing in ${key}'s declarations imports it`)
    }
  }
  const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0)
  ledger.sort((a, b) => cmp(a.entry, b.entry) || cmp(a.file, b.file) || cmp(a.name, b.name))
  return { violations: v, ledger }
}

/** The ledger as committed text. Generated, never edited by hand. */
export function renderLedger(pkgName, rows) {
  return [
    `## Cross-entry references of "${pkgName}"`,
    '',
    '> Generated by `node scripts/check-api-report.mjs --update`, and recomputed and diffed by every run',
    '> of it. Do not edit by hand. Each row is a declaration that a published declaration of the referring',
    "> entry names, that the entry's golden therefore prints bare, and that another entry of this package",
    '> publishes from a directory it owns, under the name in the second column. `03-abi.md`\'s ABI-08 admits',
    '> exactly these and refuses a reachable declaration no entry publishes. This file is not shipped.',
    '',
    '| Referring entry | Name | Declared at | Published by | Named in |',
    '|---|---|---|---|---|',
    ...rows.map((r) => `| \`${r.entry}\` | \`${r.name}\` | \`${r.file}\` | ${r.homes.map((h) => `\`${h}\``).join(', ')} | ${r.where} |`),
    '',
  ].join('\n')
}

// ---------------------------------------------------------------------------------------------
// Links: one message at a time, admitted only when another entry's declaration answers it.
// ---------------------------------------------------------------------------------------------

/**
 * Whether an `ae-unresolved-link` message is a link a host's editor follows: its root name resolves,
 * from the comment's own declaration file, to a declaration another entry of this package exports.
 * api-extractor resolves a link against one entry, so a link to another entry's type is reported for
 * the same reason a cross-entry reference is. Every other unresolved link stays a failure.
 */
export function linkAnswer(analysis, nameable, entryKey, message) {
  const m = /does not have an export "([^"]+)"/.exec(message.text || '')
  if (!m) return null
  const { ts, program, checker } = analysis
  const path = String(message.sourceFilePath || '')
  if (!path) return null
  // The location is mapped through declaration maps when they exist; the program holds declarations.
  let rel = relative(analysis.pkgRoot, resolve(analysis.pkgRoot, path)).split(sep).join('/')
  if (!/\.d\.[mc]?ts$/.test(rel)) rel = `${analysis.outPrefix}${rel.replace(/\.([mc]?)ts$/, '.d.$1ts')}`
  const sf = program.getSourceFile(resolve(analysis.pkgRoot, rel).split(sep).join('/')) || program.getSourceFile(resolve(analysis.pkgRoot, rel))
  if (!sf) return null
  const flags = ts.SymbolFlags.Type | ts.SymbolFlags.Value | ts.SymbolFlags.Namespace | ts.SymbolFlags.Alias
  const sym = checker.getSymbolsInScope(sf, flags).find((s) => s.name === m[1])
  const t = analysis.targetsOf(sym)
  if (!t || t.external) return null
  // Every link in the file whose root is this name must resolve whole, member by member. api-extractor
  // reports only the root it could not find in this entry, so `{@link Foo.noSuchField}` to another
  // entry's `Foo` was admitted whole by the first version, and a host's editor follows only the root.
  const links = []
  const visitDoc = (n) => {
    if ((ts.isJSDocLink(n) || ts.isJSDocLinkCode(n) || ts.isJSDocLinkPlain(n)) && n.name) links.push(n.name)
    ts.forEachChild(n, visitDoc)
  }
  const visitNode = (n) => {
    for (const d of n.jsDoc || []) visitDoc(d)
    ts.forEachChild(n, visitNode)
  }
  visitNode(sf)
  for (const name of links) {
    let leftmost = name
    while (ts.isQualifiedName(leftmost) || ts.isJSDocMemberName(leftmost)) leftmost = leftmost.left
    if (!ts.isIdentifier(leftmost) || leftmost.text !== m[1]) continue
    const tip = ts.isQualifiedName(name) || ts.isJSDocMemberName(name) ? name.right : name
    if (!checker.getSymbolAtLocation(tip)) return null
  }
  for (const root of t.roots) {
    const homes = nameable.get(analysis.idOf(root))
    if (homes && [...homes.keys()].some((k) => k !== entryKey)) return { name: m[1], homes: [...homes.keys()].sort() }
  }
  return null
}

// ---------------------------------------------------------------------------------------------
// What a host resolves: a bare specifier, from the package's own directory.
// ---------------------------------------------------------------------------------------------

const packageNameOf = (spec) => (spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0])
const typesTwinOf = (name) => (name.startsWith('@') ? `@types/${name.slice(1).replace('/', '__')}` : `@types/${name}`)

/**
 * What a package declares, split the way a host's install sees it. A peer the package marks optional is
 * one npm leaves out, so it is not declared for the purpose of anything a host must read: the closing
 * round of 2026-10-06 built a host without one and read `any` with every gate green, and the frozen
 * `/jobs` golden imports `@adonisjs/queue`, an optional peer of the frozen package.
 */
export function dependencySets(pkg) {
  const dependencies = new Set(Object.keys(pkg.dependencies || {}))
  const optionalPeers = new Set(Object.entries(pkg.peerDependenciesMeta || {}).filter(([, m]) => m && m.optional === true).map(([k]) => k))
  const requiredPeers = new Set(Object.keys(pkg.peerDependencies || {}).filter((k) => !optionalPeers.has(k)))
  return { dependencies, optionalPeers, requiredPeers, declared: new Set([...dependencies, ...requiredPeers]) }
}

/**
 * A function that answers, for a bare specifier, why a host could not read the types behind it, or
 * null. A Node builtin is accepted: the package declares an engines range, and its declarations are
 * ambient in `@types/node`, which a host compiling for Node already carries; this is the weak point of
 * the clause and it is said here rather than hidden.
 */
export function bareVerdictFor(ts, dir, pkg, { admitOptional = false } = {}) {
  const deps = dependencySets(pkg)
  const declared = admitOptional ? new Set([...deps.declared, ...deps.optionalPeers]) : deps.declared
  const cache = new Map()
  return (spec) => {
    if (cache.has(spec)) return cache.get(spec)
    let why = null
    if (spec.startsWith('node:') || builtinModules.includes(spec)) {
      why = null
    } else {
      const name = packageNameOf(spec)
      const twin = typesTwinOf(name)
      if (!declared.has(name) && !declared.has(twin)) {
        why =
          deps.optionalPeers.has(name) || deps.optionalPeers.has(twin)
            ? `a peer ${pkg.name} marks optional, so a host may not have it at all`
            : `a package ${pkg.name} declares neither as a dependency nor as a peer, so a host may not have it at all`
      } else {
        const r = ts.resolveModuleName(spec, join(resolve(dir), '__host__.d.ts'), { module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext }, ts.sys, undefined, undefined, ts.ModuleKind.ESNext)
        const m = r.resolvedModule
        if (!m || !/\.d\.[mc]?ts$/.test(m.resolvedFileName)) {
          why = `whose declarations do not resolve from ${dir} as a host resolves them, so a host reads every type behind it as any`
        } else {
          const from = m.packageId?.name
          if (from && !declared.has(from)) why = `whose declarations come from ${from}, which ${pkg.name} does not declare, so a host without it reads every type behind it as any`
        }
      }
    }
    cache.set(spec, why)
    return why
  }
}

/**
 * The same question for a `/// <reference types="x" />` directive, which names a types package rather
 * than a module. `node` is accepted on the footing a Node builtin is.
 */
export function typesVerdictFor(ts, dir, pkg, { admitOptional = false } = {}) {
  const deps = dependencySets(pkg)
  const declared = admitOptional ? new Set([...deps.declared, ...deps.optionalPeers]) : deps.declared
  return (directive) => {
    // A directive may name a path inside a package, `x/y`, which the package `x` answers.
    const name = packageNameOf(directive)
    if (name === 'node' || name === '@types/node') return null
    const own = name.startsWith('@types/') ? name : typesTwinOf(name)
    if (declared.has(own) || declared.has(name)) {
      // Declared by name is not enough: a directive is resolved as a host resolves it, from the package's
      // directory, and the package its declarations come from must be the one declared. The second round
      // of 2026-10-06 passed a directive the program answered from a types package hoisted at a monorepo's
      // root while the package declared only the runtime one, and a host read every type as `any`.
      const r = ts.resolveTypeReferenceDirective(directive, join(resolve(dir), '__host__.d.ts'), { module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext, types: [] }, ts.sys)
      const m = r.resolvedTypeReferenceDirective
      if (!m || !m.resolvedFileName) return `which does not resolve from ${dir} as a host resolves it, so a host reads every type behind it as any`
      const from = m.packageId?.name
      if (from && !declared.has(from)) return `whose declarations come from ${from}, which ${pkg.name} does not declare, so a host without it reads every type behind it as any`
      return null
    }
    return deps.optionalPeers.has(own) || deps.optionalPeers.has(name)
      ? `a types package ${pkg.name} marks optional, so a host may not have it at all`
      : `a types package ${pkg.name} declares neither as a dependency nor as a peer, so a host may not have it at all`
  }
}

/**
 * A golden's import lines. Refused: a relative specifier, `import ... = require(`, the package's own
 * name at a subpath that is not an exports key or is the golden's own entry, and a bare specifier whose
 * declarations do not resolve to something the package declares. api-extractor prints every one of
 * those with no diagnostic, and a host reads the type behind it as `any` or cannot resolve it.
 *
 * Two halves, because one needs nothing installed and the other needs the TypeScript a host resolves
 * with: `structural` is every shape but the bare specifier, and `bareVerdict` is the function
 * `bareVerdictFor` returns, or null to skip that half.
 */
export function importLineViolations(text, label, pkg, ownKey, { structural = true, bareVerdict = null } = {}) {
  const v = []
  const keys = new Set(Object.keys(pkg.exports || {}))
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (!/^\s*import\b/.test(l)) continue
    if (/=\s*require\s*\(/.test(l)) {
      if (structural) v.push(`${label}: golden line ${i + 1} is an import-equals require, which names a module by a path a consumer cannot follow: ${l.trim().slice(0, 120)}`)
      continue
    }
    const m = /\bfrom\s+['"]([^'"]+)['"]/.exec(l) || /^\s*import\s+['"]([^'"]+)['"]/.exec(l)
    if (!m) continue
    const spec = m[1]
    if (spec.startsWith('.') || spec.startsWith('/')) {
      if (structural) v.push(`${label}: golden line ${i + 1} imports by the relative specifier ${spec}, which is the package's own file and not a surface: ${l.trim().slice(0, 120)}`)
      continue
    }
    if (spec === pkg.name || spec.startsWith(pkg.name + '/')) {
      if (!structural) continue
      const sub = spec === pkg.name ? '.' : '.' + spec.slice(pkg.name.length)
      if (!keys.has(sub)) v.push(`${label}: golden line ${i + 1} imports ${spec}, a subpath that is not an exports key`)
      else if (sub === ownKey) v.push(`${label}: golden line ${i + 1} imports its own entry ${spec}`)
      continue
    }
    const why = bareVerdict ? bareVerdict(spec) : null
    if (why) v.push(`${label}: golden line ${i + 1} imports ${spec}, ${why}`)
  }
  return v
}

// ---------------------------------------------------------------------------------------------
// ABI-09: module augmentations, which no golden prints.
// ---------------------------------------------------------------------------------------------

/** Every declaration file under the package's build directory, read from disk rather than the program. */
function buildDeclarations(dir, outPrefix) {
  const root = join(dir, outPrefix || '.')
  const out = []
  const walk = (d) => {
    if (!existsSync(d)) return
    for (const e of readdirSync(d)) {
      if (e === 'node_modules') continue
      const f = join(d, e)
      if (statSync(f).isDirectory()) walk(f)
      else if (/\.d\.[mc]?ts$/.test(e)) out.push(f)
    }
  }
  walk(root)
  return out.sort()
}

/**
 * ABI-09 over one judged package. `nameable` is the judgement's map, so "a type some entry publishes"
 * means the same thing here as in ABI-08.
 *
 * Returns the violations and one row per member every shipped augmentation declares. The rows are what
 * `check-api-report.mjs` renders into `etc/<package>.augmentations.md` and diffs like a golden, because
 * no golden prints a member: not its name, not its optionality, not its presence. Without that file the
 * closing round of 2026-10-06 renamed a member, made one optional and deleted a whole interface's
 * members with every golden byte-identical, two lenses finding it on their own, and the invariant's own
 * sentence, that a golden prints the member's signature, was false.
 */
export function augmentationViolations({ analysis, nameable, ownerMap, pkg, dir, label }) {
  const { ts, program, checker } = analysis
  const v = []
  const rows = []
  const deps = dependencySets(pkg)
  const isBuiltin = (spec) => spec.startsWith('node:') || builtinModules.includes(spec)

  if (pkg.imports !== undefined) {
    v.push(`${label}: package.json carries an imports field, and a # specifier reaches a declaration by a route neither ABI-08 nor this scan reads by declaration`)
  }

  const union = new Set()
  for (const c of analysis.closures.values()) for (const sf of c) union.add(sf)

  // Augmentation-carrying files the program never reached: shipped, and loaded by no host.
  const reachedPaths = new Set([...union].map((sf) => resolve(sf.fileName)))
  for (const f of buildDeclarations(dir, analysis.outPrefix)) {
    if (reachedPaths.has(resolve(f))) continue
    const sf = ts.createSourceFile(f, readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true)
    if (sf.statements.some((s) => ts.isModuleDeclaration(s) && ts.isStringLiteral(s.name))) {
      v.push(`${label}: ${relative(resolve(dir), f).split(sep).join('/')} carries a module augmentation that no published entry's declarations reach, so no host ever loads its members`)
    }
  }

  /** Whether a declaration is one some entry publishes, by any of its roots. */
  const published = (t) => !!t && !t.external && t.roots.length > 0 && t.roots.every((r) => nameable.has(analysis.idOf(r)))
  const reachersOf = (sf) => [...analysis.closures].filter(([, c]) => c.has(sf)).map(([k]) => k)
  /** Whether every host that loads `sf` also loads a file declaring the global `t` names, whatever the route. */
  const loadedWith = (t, sf) => {
    const r = reachersOf(sf)
    return r.length > 0 && r.every((k) => t.globalFiles.some((file) => analysis.hostLoads(k).has(file)))
  }
  /**
   * What a type reference names, by its LAST segment: `http.Missing` resolves its left side to a module
   * that exists while naming nothing in it, so reading the left side would pass what a host reads as any.
   */
  const referenced = (node) => analysis.targetsOf(checker.getSymbolAtLocation(ts.isQualifiedName(node.typeName) ? node.typeName.right : node.typeName))
  /**
   * How a row of the augmentations file names what a written name resolves to, so the row moves whenever
   * what a host receives does. A declaration of this package is named by a name an entry publishes it
   * under and that entry, `RouteScopeMacro@.`; a third-party one by its package and declared name; a lib
   * global and a module namespace's left side as written. The second round of 2026-10-06 changed only an
   * import, `RouteScopeMacro as RequestTenantMacro`, and turned a host's `request.tenant()` from `string`
   * into `void` with every golden and the file byte-identical, because the rows were the spelling.
   */
  const labelOf = (tip, written) => {
    const t = analysis.targetsOf(checker.getSymbolAtLocation(tip))
    if (!t) return `${written}@unresolved`
    if (t.external) {
      const d = (t.symbol.declarations || [])[0]
      if (!d || program.isSourceFileDefaultLibrary(d.getSourceFile())) return written
      return `${analysis.packageOfFile(d.getSourceFile())}:${ts.symbolName(t.symbol)}`
    }
    if (t.roots.some((r) => ts.isSourceFile(r))) return written
    const homes = nameable.get(analysis.idOf(t.roots[0]))
    if (!homes) return `${written}@unpublished`
    const key = [...homes.keys()].sort()[0]
    return `${[...homes.get(key)].sort()[0]}@${key}`
  }
  /** A type or a computed key as a row prints it: every name in it replaced by its label. */
  const canonical = (node) => {
    const base = node.getStart()
    const edits = []
    const visit = (n) => {
      let name = null
      if (ts.isTypeReferenceNode(n)) name = n.typeName
      else if (ts.isExpressionWithTypeArguments(n)) name = n.expression
      else if (ts.isTypeQueryNode(n)) name = n.exprName
      else if (ts.isComputedPropertyName(n)) name = n.expression
      if (name) {
        const tip = ts.isQualifiedName(name) ? name.right : ts.isPropertyAccessExpression(name) ? name.name : name
        if (ts.isIdentifier(tip)) edits.push({ from: name.getStart() - base, to: name.getEnd() - base, text: labelOf(tip, name.getText()) })
      }
      ts.forEachChild(n, visit)
    }
    visit(node)
    let text = node.getText()
    for (const e of edits.sort((x, y) => y.from - x.from)) text = text.slice(0, e.from) + e.text + text.slice(e.to)
    return text.replace(/\s+/g, ' ')
  }
  /** Where a declaration of this package is, as the sentences below print it. */
  const at = (t) => ` (declared at ${analysis.relOf(t.roots[0].getSourceFile())})`
  /**
   * A declaration's own release tag. A `const` carries its doc comment on the statement around the
   * declarator the judgement holds as its root, so the statement is read for it: a `@beta` key read as
   * public until the second round of 2026-10-06's repairs were probed.
   */
  const tagOf = (root) => {
    const holder = ts.isVariableDeclaration(root) && root.parent && root.parent.parent && ts.isVariableStatement(root.parent.parent) ? root.parent.parent : root
    return analysis.releaseTagAt(holder, holder)
  }
  /** What is wrong with a declaration of this package a member's type names, after "which", or null. */
  const ownIssue = (t) => {
    if (!published(t)) return 'no entry exports'
    const tag = t.roots.map((r) => tagOf(r)).find((x) => x !== 'Public')
    return tag ? `is marked @${tag.toLowerCase()}, while an augmentation reaches every host that loads it` : null
  }
  /**
   * What is wrong with a type a member is typed by, or null, as a clause completing "with <member>". The
   * member's own type is a reference to a declaration of this package an entry publishes at `@public`,
   * and every type argument it carries is again a keyword, a third-party type or such a declaration,
   * recursively, so a function type, an object type or a literal cannot ride inside a published generic
   * and change with every golden byte-identical, which the closing round of 2026-10-06 did.
   */
  const typeIssue = (node, sf) => {
    if (!ts.isTypeReferenceNode(node)) return 'typed inline'
    const name = node.typeName.getText()
    const t = referenced(node)
    if (!t) return `typed by ${name}, which resolves to no declaration, so a host reads it as any`
    if (t.external) return `typed by ${name}, which is not a declaration of this package that an entry publishes, so no golden prints it`
    const own = ownIssue(t)
    if (own) return `typed by ${name}${at(t)}, which ${own}`
    const arg = argumentIssue(node, sf)
    return arg ? `typed by ${name}, whose type argument ${arg}` : null
  }
  /** The same question for a reference's type arguments, as a clause completing "whose type argument". */
  const argumentIssue = (node, sf) => {
    for (const a of node.typeArguments || []) {
      if (a.kind >= ts.SyntaxKind.FirstKeyword && a.kind <= ts.SyntaxKind.LastKeyword) continue
      if (!ts.isTypeReferenceNode(a)) return `is ${a.getText().replace(/\s+/g, ' ').slice(0, 80)}, written inline`
      const name = a.typeName.getText()
      const t = referenced(a)
      if (!t) return `is ${name}, which resolves to no declaration, so a host reads it as any`
      if (t.global && !loadedWith(t, sf)) return `is ${name}, a global ${t.global} declares, which a host has only when its own configuration loads ${t.global}`
      const own = t.external ? null : ownIssue(t)
      if (own) return `is ${name}${at(t)}, which ${own}`
      const deeper = argumentIssue(a, sf)
      if (deeper) return `is ${name}, whose type argument ${deeper}`
    }
    return null
  }

  const found = new Map()
  for (const sf of union) {
    const where = analysis.relOf(sf)
    // Every top-level declaration of a script is global, so a script needs no `declare global` to put
    // a type into every host: the closing round of 2026-10-06 deleted one `export {}` and turned a
    // refused file into an accepted one with the same effect.
    if (!ts.isExternalModule(sf)) {
      v.push(`${label}: ${where} is a script, so every declaration in it is global in every host that loads it, where no entry exports it`)
    }
    for (const ref of sf.referencedFiles) {
      v.push(`${label}: ${where} carries a triple-slash path reference to ${ref.fileName}, a route by which a type reaches a host that no gate reads by declaration`)
    }
    const visit = (n) => {
      if (ts.isImportEqualsDeclaration(n)) {
        v.push(`${label}: ${where} carries an import-equals declaration of ${n.name.text}, which api-extractor models nowhere and which can alias an unowned type into an owned entry`)
      }
      if (ts.isModuleDeclaration(n) && n.flags & ts.NodeFlags.GlobalAugmentation) {
        v.push(`${label}: ${where} carries declare global, which puts a type into every host's global scope where no entry exports it`)
      }
      // A star re-export marked type-only publishes every value of its module as a type a host cannot
      // construct, extend or test with `instanceof`, while the golden prints the class whole: the export
      // table holds the class itself and no alias, so the type-only check on aliases never sees it, which
      // the second round of 2026-10-06 found. A barrel is `export *`, by MFT-07, so nothing is lost.
      if (ts.isExportDeclaration(n) && n.isTypeOnly && n.moduleSpecifier && (!n.exportClause || ts.isNamespaceExport(n.exportClause))) {
        v.push(`${label}: ${where} carries ${n.getText().replace(/\s+/g, ' ').slice(0, 80)}, which publishes every value of that module as a type a host cannot construct, extend or test, while a golden prints it whole`)
      }
      ts.forEachChild(n, visit)
    }
    visit(sf)

    for (const st of sf.statements) {
      if (!ts.isModuleDeclaration(st) || !ts.isStringLiteral(st.name)) continue
      const target = st.name.text
      found.set(analysis.modOf(sf), sf)
      const pkgName = packageNameOf(target)
      if (target.startsWith('.') || target.startsWith('/')) {
        v.push(`${label}: ${where} augments ${target}, a module of the package's own by a relative name; an augmentation sol ships targets a peer or a Node builtin it declares`)
      } else if (!isBuiltin(target) && !deps.requiredPeers.has(pkgName)) {
        const why = deps.optionalPeers.has(pkgName)
          ? `a peer ${pkg.name} marks optional, so a host may not have it at all`
          : deps.dependencies.has(pkgName)
            ? `a dependency of ${pkg.name} and not a peer, so the augmentation lands on the package's private copy and never on the host's`
            : `which ${pkg.name} declares neither as a dependency nor as a peer, so an isolated install cannot resolve the module it merges into`
        v.push(`${label}: ${where} augments ${target}, ${why}`)
      }
      const resolved = program.getResolvedModuleFromModuleSpecifier?.(st.name, sf)?.resolvedModule
      // An ambient module, which is how `@types/node` declares a builtin, merges with the augmentation and
      // resolves from no specifier, so the target is read by the checker's module symbol as well: the
      // second round of 2026-10-06 found every builtin target refused with a sentence its host refuted.
      const ambient = (checker.getSymbolAtLocation(st.name)?.declarations || []).some((d) => ts.isModuleDeclaration(d) && !analysis.isLocal(d.getSourceFile()))
      if (!resolved && !ambient) v.push(`${label}: ${where} augments ${target}, which does not resolve from it, so its members merge into nothing`)
      // TypeScript puts a module into a program by an import of it and never by an augmentation of it,
      // so a file that augments a module it does not import merges into nothing in a host that has not
      // imported the module some other way, and the check below could not even ask the program. The
      // file imports its target, which is the shape wave 2 item 7 prescribes.
      const importsTarget = sf.statements.some(
        (x) => (ts.isImportDeclaration(x) || ts.isExportDeclaration(x)) && x.moduleSpecifier && ts.isStringLiteral(x.moduleSpecifier) && x.moduleSpecifier.text === target
      )
      if ((resolved || ambient) && !importsTarget) {
        v.push(`${label}: ${where} augments ${target} without importing it, so a host that loads it without importing ${target} itself merges its members into nothing; begin the file with import '${target}'`)
      }
      const targetInProgram = ambient || (!!resolved && !!program.getSourceFile(resolved.resolvedFileName))

      // No import type inside the block, bare or relative: the walk below reads identifiers, and an
      // import type names a module and a declaration with none.
      const visitTypes = (n) => {
        if (ts.isImportTypeNode(n)) v.push(`${label}: ${where}'s augmentation of ${target} names ${n.getText().slice(0, 80)} through an import type, a route by which an unexported declaration reaches every host`)
        ts.forEachChild(n, visitTypes)
      }
      visitTypes(st)

      const body = st.body && ts.isModuleBlock(st.body) ? st.body.statements : []
      for (const s of body) {
        if (!ts.isInterfaceDeclaration(s)) {
          v.push(`${label}: ${where} declares a ${ts.SyntaxKind[s.kind]} inside its augmentation of ${target}; an augmentation here declares interfaces whose members a golden can print`)
          continue
        }
        // It merges into a declaration the target has, or it is a new type shipped into somebody else's
        // module, which no entry publishes and no golden prints, and a misspelt name merges into nothing.
        const merged = (checker.getSymbolAtLocation(s.name)?.declarations || []).some((d) => !analysis.isLocal(d.getSourceFile()))
        if (targetInProgram && !merged) v.push(`${label}: ${where} augments ${target} with an interface ${s.name.text} that ${target} does not declare, so its members merge into nothing a host uses`)
        if (s.heritageClauses && s.heritageClauses.length) {
          v.push(`${label}: ${where} augments ${target}'s ${s.name.text} with a heritage clause naming ${s.heritageClauses.map((h) => h.types.map((t) => t.expression.getText()).join(', ')).join(', ')}, which adds members no row of the augmentations file lists`)
        }
        for (const member of s.members) {
          const mname = member.name ? member.name.getText() : '<unnamed>'
          const rowName = member.name && ts.isComputedPropertyName(member.name) ? canonical(member.name) : mname
          const optional = !!member.questionToken
          const readonly = (ts.canHaveModifiers(member) ? ts.getModifiers(member) || [] : []).some((m) => m.kind === ts.SyntaxKind.ReadonlyKeyword)
          const deprecated = ts.getJSDocTags(member).find((t) => t.tagName.text === 'deprecated')
          rows.push({
            file: `${analysis.modOf(sf)}.ts`,
            target,
            iface: s.name.text,
            member: `${readonly ? 'readonly ' : ''}${rowName}${optional ? '?' : ''}`,
            type: member.type ? canonical(member.type) : ts.SyntaxKind[member.kind],
            note: deprecated ? `deprecated: ${ts.getTextOfJSDocComment(deprecated.comment) || ''}`.trim() : '',
          })
          // A member the target, or another augmentation of the package, already declares is one a host
          // reads from whichever declaration TypeScript met first, and `skipLibCheck` hides the TS2717 that
          // says so: the second round of 2026-10-06 committed a row for a member a peer then declared too,
          // and one for `host` on AdonisJS's own `HttpRequest`, whose hosts read `host(): string | null`.
          const ifaceSymbol = checker.getSymbolAtLocation(s.name)
          const property = ifaceSymbol ? checker.getPropertiesOfType(checker.getDeclaredTypeOfSymbol(ifaceSymbol)).find((p) => (p.declarations || []).includes(member)) : null
          const others = (property?.declarations || []).filter((d) => d !== member)
          if (others.length) {
            const by = [...new Set(others.map((d) => (analysis.isLocal(d.getSourceFile()) ? analysis.relOf(d.getSourceFile()) : target)))].sort().join(', ')
            v.push(`${label}: ${where} augments ${target}'s ${s.name.text} with ${mname}, which ${by} declares as well, so a host reads whichever declaration TypeScript meets first and the row describes nothing it can rely on`)
          }
          if (!ts.isPropertySignature(member) || !member.type) {
            v.push(`${label}: ${where} augments ${target}'s ${s.name.text} with ${mname} typed inline, so no golden prints its signature and a change to it moves nothing ABI-05 reads. Type it by a name an entry publishes`)
            continue
          }
          const issue = typeIssue(member.type, sf)
          if (issue) v.push(`${label}: ${where} augments ${target}'s ${s.name.text} with ${mname} ${issue}`)
        }
      }
      // What a member's type says was judged above, member by member, so the walk reads the rest and each
      // sentence is said once: a computed key, which is how a binding is keyed by a `unique symbol`, a
      // heritage clause's type arguments and a type parameter. A computed key names its symbol in no
      // position `inReferencePosition` knows, so the walk counts it as one.
      const members = new Set(body.filter((s) => ts.isInterfaceDeclaration(s)).flatMap((s) => [...s.members]))
      const inKey = (id) => {
        for (let n = id; n && n !== st; n = n.parent) if (ts.isComputedPropertyName(n)) return true
        return false
      }
      const judgedAbove = (id) => {
        for (let n = id; n && n !== st; n = n.parent) {
          if (ts.isComputedPropertyName(n)) return false
          if (members.has(n)) return true
        }
        return false
      }
      const reported = new Set()
      analysis.walkIdentifiers(st, (id) => {
        if (judgedAbove(id)) return
        const t = analysis.targetsOf(checker.getSymbolAtLocation(id))
        const named = analysis.inReferencePosition(id) || inKey(id)
        if (!t) {
          if (named && !reported.has(`?${id.text}`)) {
            reported.add(`?${id.text}`)
            v.push(`${label}: ${where}'s augmentation of ${target} names ${id.text}, which resolves to no declaration, so a host reads it as any`)
          }
          return
        }
        if (t.external) {
          if (t.global && !loadedWith(t, sf) && named && !reported.has(`!${id.text}`)) {
            reported.add(`!${id.text}`)
            v.push(`${label}: ${where}'s augmentation of ${target} names ${id.text}, a global ${t.global} declares, which a host has only when its own configuration loads ${t.global}`)
          }
          return
        }
        for (const root of t.roots) {
          // The left side of `keys.TENANT_KEY` is the module a namespace import names, which no entry need
          // publish; the member on its right is what is judged, as ABI-08 judges it.
          if (ts.isSourceFile(root)) continue
          const identity = analysis.idOf(root)
          if (reported.has(identity)) continue
          // Declared inside this very block: positions mean something only within one file, and a
          // declaration of another file whose offsets fell inside the block's passed unjudged until the
          // second round of 2026-10-06 probed a `@beta` key appended to a long module.
          if (st === root || (root.getSourceFile() === st.getSourceFile() && root.pos >= st.pos && root.end <= st.end)) continue
          if (!nameable.has(identity)) {
            reported.add(identity)
            v.push(`${label}: ${where}'s augmentation of ${target} names ${id.text} (declared at ${analysis.relOf(root.getSourceFile())}), which no entry exports, so it ships a type no golden reviews`)
            continue
          }
          // A key, a constraint or a default reaches every host that loads the augmentation as a member's
          // type does, so it is held to `@public` as a member's type is.
          const tag = tagOf(root)
          if (tag !== 'Public') {
            reported.add(identity)
            v.push(`${label}: ${where}'s augmentation of ${target} names ${id.text} (declared at ${analysis.relOf(root.getSourceFile())}), which is marked @${tag.toLowerCase()}, while an augmentation reaches every host that loads it`)
          }
        }
      })
    }
  }

  // The reach table, held to the reach in both directions: a row may not name an entry that does not
  // reach the file, and an entry that reaches it must be named, so withdrawing an augmentation from an
  // entry's hosts is an edit of the row in the same diff and never a silent loss.
  for (const [mod, sf] of found) {
    const row = ownerMap.augmentations.get(mod)
    const reachers = [...analysis.closures].filter(([, c]) => c.has(sf)).map(([k]) => k).sort()
    if (!row) {
      v.push(`${label}: ${analysis.relOf(sf)} carries a module augmentation, and ${OWNER_MAP} names no entry that must reach it, so a move could take its members from a host with nothing going red`)
      continue
    }
    for (const key of row) {
      const closure = analysis.closures.get(key)
      if (!closure) v.push(`${label}: ${OWNER_MAP} says ${key} must reach ${mod}, and ${key} is not an entry the exports map publishes`)
      else if (!closure.has(sf)) {
        v.push(`${label}: ${analysis.relOf(sf)} carries a module augmentation ${key} must reach, and nothing in ${key}'s declarations imports it, so a host importing only ${key} loses its members`)
      }
    }
    for (const key of reachers) {
      if (!row.has(key)) {
        v.push(`${label}: ${key} reaches ${analysis.relOf(sf)}'s module augmentation and ${OWNER_MAP}'s row for ${mod} does not name it, so ${key} could stop reaching it with nothing going red`)
      }
    }
  }
  for (const mod of ownerMap.augmentations.keys()) {
    if (!found.has(mod)) v.push(`${label}: ${OWNER_MAP} names ${mod} as a module augmentation, and no declaration a published entry reaches there carries one`)
  }
  const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0)
  rows.sort((a, b) => cmp(a.file, b.file) || cmp(a.target, b.target) || cmp(a.iface, b.iface) || cmp(a.member, b.member))
  return { violations: v, rows }
}

/** The augmentations file as committed text. Generated, never edited by hand. */
export function renderAugmentations(pkgName, rows) {
  const cell = (s) => String(s).replace(/\|/g, '\\|')
  return [
    `## Module augmentations of "${pkgName}"`,
    '',
    '> Generated by `node scripts/check-api-report.mjs --update`, and recomputed and diffed by every run',
    '> of it. Do not edit by hand. Each row is a member a shipped module augmentation adds to an interface',
    '> of another package. No golden prints these members, so this file is where adding, renaming,',
    "> narrowing or removing one is a reviewed diff, which `03-abi.md`'s ABI-09 requires and ABI-05 dates.",
    '> This file is not shipped.',
    '',
    '| Declared in | Augments | Interface | Member | Type | Note |',
    '|---|---|---|---|---|---|',
    ...rows.map((r) => `| \`${cell(r.file)}\` | \`${cell(r.target)}\` | \`${cell(r.iface)}\` | \`${cell(r.member)}\` | \`${cell(r.type)}\` | ${cell(r.note)} |`),
    '',
  ].join('\n')
}
