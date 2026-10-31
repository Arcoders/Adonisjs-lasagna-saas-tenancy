#!/usr/bin/env node
/**
 * The readers that decide what a consumer demands of the frozen kernel, as a module a test can import
 * and a mutant can break.
 *
 * WHY THEY ARE NOT IN THE SCANNER. `_evidence/abi-demand.mjs` cannot be imported at all: its body calls
 * `declareCorpus` at the top, which chdirs or exits. So a matcher living inside it is a matcher no test
 * can reach, which is the position `carry-surface.mjs`'s three readers were in until 2026-09-24, and the
 * census they produced was wrong about thirteen files. The precedent and the shape are theirs:
 * `carry-readers.mjs`, plus rule 11 of `check-evidence-corpus.mjs`, which runs the `--self-test` of any
 * module a scanner imports from outside `_evidence/`.
 *
 * WHAT WAS WRONG WITH THE MATCHER THAT LIVED THERE, MEASURED ON 2026-09-25 BY A PANEL AND RE-MEASURED
 * HERE. It matched one shape, `import ... from '@adonisjs-lasagna/saas-tenancy...'`, at statement
 * position. Five classes of real production consumer were invisible to it, and the census it produced is
 * what `CROSSWALK.md` is built from, which decides rule 4 of the carry manifest, which decides 87
 * destinations. Over the frozen tree the repaired readers find 21 symbols the committed census cannot
 * see and lose none:
 *
 *   1. A DYNAMIC import of a subpath. Forty-six sites. The one that decides a row is
 *      `packages/reporting/providers/reporting_provider.ts:59`, which subscribes to `MetricsFlushed`
 *      through `await import('@adonisjs-lasagna/saas-tenancy/events')` inside `ready()`, while
 *      `22-manifest.md`'s rule 5 excludes `/events` from its blind class on the ground that a
 *      subscription is a static import.
 *   2. A DEEP RELATIVE import into the BUILT package. `benchmarks/src/micro/internal.ts` is a whole
 *      module of them and its docblock says why: the exports map blocks the subpath, so it goes at the
 *      emitted files by path. Thirteen sites, and most of them re-export a DEFAULT binding, which is
 *      MFT-07's subject exactly.
 *   3. A RE-EXPORT. `packages/admin/src/controllers/helpers.ts:11` re-exports `validateExternalHttpsUrl`
 *      from `/internal`, and its docblock says the symbol is shared between admin and `SsoService`. The
 *      panel did not name this class; it was found by measuring.
 *   4. A NAMESPACE import, `import * as X from`. The old clause parser returned no symbol for it and the
 *      row was dropped entirely rather than recorded as demand on the whole module. Zero occurrences in
 *      the frozen tree, which is said here because a reader repaired for a shape nobody writes is worth
 *      knowing about: this one changes no number today and stops a row being silently lost tomorrow.
 *   5. A SIDE-EFFECT import. Also zero occurrences, same argument.
 *
 * WHAT A ROW IS, AND WHY THERE ARE TWO KINDS. A consumer can demand a NAME, and that is what the
 * crosswalk places. It can also demand a MODULE with no name to place: three hosts' `adonisrc.ts` carry
 * `() => import('@adonisjs-lasagna/saas-tenancy/commands')` and the same for
 * `/providers/multitenancy_provider`, which is AdonisJS's own registration array. That is real,
 * load-bearing demand on an ENTRY POINT, and `DECISION-2026-09-19-greenfield-execution.md` found that sol
 * publishes no provider subpath at all, so it is exactly the measurement that was missing. A module row
 * therefore carries no `symbol` key AT ALL rather than a null or a marker: an absence folded into the
 * same representation as a real answer is R6, which is one of the two shapes this whole design exists to
 * keep out, and a pseudo-symbol like `module:/commands` would have appeared in `CROSSWALK.md` as if it
 * were a symbol, which it is not.
 *
 * WHAT THESE CANNOT TELL. Whether a specifier resolves, which needs the tree and is the scanner's job. A
 * name assembled from parts, `await import(`./${kind}.js`)`, which no scan of text reaches. Demand
 * expressed as a bare string rather than an import: `packages/ai/src/gateway/stream_extension.ts:970`
 * compares `code === 'E_DEPENDENCY_UNAVAILABLE'`, and withdrawing that exception does not break the
 * comparison, it converts a versioned failure into an unversioned string no golden covers. That is a real
 * consumer and it is NOT a census row, because this census measures imports; it is named here so the
 * absence is a decision rather than an oversight.
 *
 * Run:  node design/sol-build/demand-readers.mjs --self-test
 */
import { stripComments } from './carry-readers.mjs'

/** The package every row here is about. */
export const CORE = '@adonisjs-lasagna/saas-tenancy'

/**
 * The names an import or export clause binds, with `default:` for a default binding.
 *
 * The `default:` prefix is the convention the committed scanner already carried, and it had never fired:
 * zero rows in the census of 2026-09-08 use it. It fires now, because the deep re-exports in
 * `benchmarks/` are mostly `export { default as TenantResolverRegistry } from '...'`, which demands the
 * module's default export under a name.
 */
export function clauseNames(clause, typeOnly = false) {
  const out = []
  const braced = clause.match(/\{([\s\S]*)\}/)
  if (braced) {
    for (let part of braced[1].split(',')) {
      part = part.trim()
      if (!part) continue
      const isType = /^type\s+/.test(part)
      part = part.replace(/^type\s+/, '')
      const [local, alias] = part.split(/\s+as\s+/).map((s) => (s ?? '').trim())
      if (!local) continue
      // `{ default as Foo }` demands the module's DEFAULT export, whatever it is renamed to here.
      if (local === 'default') out.push({ name: `default:${alias || 'default'}`, type: typeOnly || isType })
      else out.push({ name: local, type: typeOnly || isType })
    }
  }
  const def = clause.match(/^([A-Za-z_$][\w$]*)\s*(,|$)/)
  if (def && !clause.startsWith('{') && !clause.startsWith('*')) {
    out.push({ name: `default:${def[1]}`, type: typeOnly })
  }
  return out
}

/**
 * The names a DYNAMIC import binds, read from what surrounds the call.
 *
 * THREE SHAPES, EACH MEASURED IN THE FROZEN TREE, and a fourth outcome that is not a shape: no name at
 * all, which is demand on the module. The windows are BOUNDED on purpose. Unbounded, the namespace reader
 * collected `app` out of `packages/sso`, which is AdonisJS's container and not a symbol this package
 * publishes, so the repair for under-collecting began by over-collecting. A reader that invents demand is
 * as wrong as one that misses it, and this census is being replaced because of the second kind.
 */
export function dynamicNames(before, after) {
  const names = new Set()

  // `const { A, B } = await import(...)`, which is 27 of the 46 sites.
  const destructured = before.match(/(?:const|let|var)\s*\{([^}]*)\}\s*=\s*(?:await\s+)?$/)
  if (destructured) for (const s of clauseNames(`{${destructured[1]}}`)) names.add(s.name)

  // `.then((m) => ({ default: m.TenantGuardMiddleware }))`, which is how three hosts' `start/kernel.ts`
  // load all five middleware classes. Twelve sites.
  const thenArrow = after.match(/^\s*\)?\s*\.then\s*\(\s*\(?\s*([A-Za-z_$][\w$]*)\s*\)?\s*=>([\s\S]{0,200})/)
  if (thenArrow) {
    for (const a of thenArrow[2].matchAll(new RegExp(`\\b${thenArrow[1]}\\.([A-Za-z_$][\\w$]*)`, 'g'))) {
      names.add(a[1])
    }
  }

  // `(await import(...)) as { createResolverStateBaseline?: (app: unknown) => ... }`. PARENTHESISED
  // GROUPS ARE STRIPPED FIRST, because a property whose type is a function carries its own parameter
  // names and `name:` matches those too. That is where `app` came from.
  const cast = after.match(/^\s*\)?\s*as\s*\{([\s\S]*?)\}\s*(?:;|\n)/)
  if (cast) {
    for (const a of cast[1].replace(/\([^()]*\)/g, '').matchAll(/([A-Za-z_$][\w$]*)\s*\??\s*:/g)) {
      names.add(a[1])
    }
  }

  // `const ns = await import(...)` and then `ns.X`, bounded to the same window as the others.
  const nsBind = before.match(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*\(?\s*(?:await\s+)?$/)
  if (nsBind) {
    for (const a of after.matchAll(new RegExp(`\\b${nsBind[1]}\\.([A-Za-z_$][\\w$]*)`, 'g'))) names.add(a[1])
  }

  return [...names]
}

/**
 * Every demand one source file makes on the kernel.
 *
 * Rows carry `demand: 'symbol'` with a `symbol`, or `demand: 'module'` with NO `symbol` key. `subpath` is
 * present when the demand is addressed through the package's exports map, and `path` instead when it
 * reaches an emitted file directly, because those are two different questions and calling both `subpath`
 * would report an exports-map entry that does not exist.
 */
export function demandIn(source) {
  const rows = []
  const code = stripComments(source)
  const add = (o) => rows.push(o)

  // 1. Static import. A namespace binding is demand on the whole module rather than a dropped row.
  for (const m of code.matchAll(/(?:^|\n)[ \t]*import\s+(type\s+)?([^'"`;]*?)\s*from\s*['"](@adonisjs-lasagna\/saas-tenancy[^'"]*)['"]/g)) {
    const clause = m[2].trim()
    const typeOnly = Boolean(m[1])
    const subpath = m[3].slice(CORE.length) || '.'
    if (/^\*\s+as\s+/.test(clause)) {
      add({ demand: 'module', subpath, via: 'namespace', typeOnly })
      continue
    }
    for (const s of clauseNames(clause, typeOnly)) {
      add({ demand: 'symbol', symbol: s.name, subpath, via: 'static', typeOnly: s.type })
    }
  }

  // 2. Side-effect import: the module itself is what is demanded.
  for (const m of code.matchAll(/(?:^|\n)[ \t]*import\s*['"](@adonisjs-lasagna\/saas-tenancy[^'"]*)['"]/g)) {
    add({ demand: 'module', subpath: m[1].slice(CORE.length) || '.', via: 'sideEffect', typeOnly: false })
  }

  // 3. Re-export. A consumer that re-exports a symbol demands it as surely as one that calls it.
  for (const m of code.matchAll(/(?:^|\n)[ \t]*export\s+(type\s+)?(\*|\{[\s\S]*?\})\s*(?:as\s+[A-Za-z_$][\w$]*\s*)?from\s*['"](@adonisjs-lasagna\/saas-tenancy[^'"]*)['"]/g)) {
    const typeOnly = Boolean(m[1])
    const subpath = m[3].slice(CORE.length) || '.'
    if (m[2] === '*') {
      add({ demand: 'module', subpath, via: 'reexport', typeOnly })
      continue
    }
    for (const s of clauseNames(m[2], typeOnly)) {
      add({ demand: 'symbol', symbol: s.name, subpath, via: 'reexport', typeOnly: s.type })
    }
  }

  // 4. Dynamic import of a subpath.
  for (const m of code.matchAll(/import\s*\(\s*['"](@adonisjs-lasagna\/saas-tenancy[^'"]*)['"]\s*\)/g)) {
    const subpath = m[1].slice(CORE.length) || '.'
    const names = dynamicNames(code.slice(Math.max(0, m.index - 200), m.index), code.slice(m.index + m[0].length, m.index + m[0].length + 400))
    if (names.length === 0) add({ demand: 'module', subpath, via: 'dynamic', typeOnly: false })
    else for (const n of names) add({ demand: 'symbol', symbol: n, subpath, via: 'dynamic', typeOnly: false })
  }

  // 5. A deep relative import or re-export into the BUILT package, which the exports map blocks.
  for (const m of code.matchAll(/(?:^|\n)[ \t]*(import|export)\s+(type\s+)?([^'"`;]*?)\s*from\s*['"]((?:\.\.\/)+packages\/core\/build\/([^'"]+))['"]/g)) {
    const path = m[5].replace(/\.js$/, '.ts')
    const clause = m[3].trim()
    const typeOnly = Boolean(m[2])
    const via = m[1] === 'export' ? 'deepReexport' : 'deep'
    if (clause === '*') {
      add({ demand: 'module', path, via, typeOnly })
      continue
    }
    const names = clauseNames(clause, typeOnly)
    if (names.length === 0) add({ demand: 'module', path, via, typeOnly })
    else for (const s of names) add({ demand: 'symbol', symbol: s.name, path, via, typeOnly: s.type })
  }

  return rows
}

function selfTest() {
  const failures = []
  let cases = 0
  const say = (label, ok, detail = '') => {
    cases++
    if (!ok) failures.push(label)
    console.log(`${ok ? 'ok  ' : 'FALLA'}  ${label}${ok || !detail ? '' : `  (${detail})`}`)
  }
  const syms = (src) => demandIn(src).filter((r) => r.demand === 'symbol').map((r) => r.symbol)
  const mods = (src) => demandIn(src).filter((r) => r.demand === 'module')
  const has = (src, name) => syms(src).includes(name)

  // --- the shape the committed matcher already read, which must not regress
  say('un import estatico con llaves da sus nombres', has(`import { tenancy } from '${CORE}'`, 'tenancy'))
  say('un import de tipo marca typeOnly', demandIn(`import type { X } from '${CORE}/types'`)[0].typeOnly === true)
  say('un type dentro de las llaves marca solo ese', demandIn(`import { a, type B } from '${CORE}'`).find((r) => r.symbol === 'B').typeOnly === true)
  say('un renombrado registra el nombre de ORIGEN', has(`import { a as b } from '${CORE}'`, 'a') && !has(`import { a as b } from '${CORE}'`, 'b'))
  say('un bloque multilinea se lee entero', has(`import {\n  a,\n  b,\n} from '${CORE}'`, 'b'))
  say('el subpath se recorta del especificador', demandIn(`import { a } from '${CORE}/services'`)[0].subpath === '/services')
  say('la raiz da un subpath de punto', demandIn(`import { a } from '${CORE}'`)[0].subpath === '.')
  say('un import por defecto se registra como default:', has(`import Foo from '${CORE}'`, 'default:Foo'))
  say('por defecto mas nombrados da ambos', has(`import Foo, { a } from '${CORE}'`, 'default:Foo') && has(`import Foo, { a } from '${CORE}'`, 'a'))
  say('un import de otro paquete no es demanda', demandIn(`import { a } from '@adonisjs/core'`).length === 0)

  // --- THE FIVE BLINDNESSES. Each of these returned nothing from the committed matcher.
  say('1 un import dinamico destructurado da sus nombres', has(`const { getConfig } = await import('${CORE}/config')`, 'getConfig'))
  say('1b un import dinamico por .then((m) => m.X) da X',
    has(`() => import('${CORE}/middleware').then((m) => ({ default: m.TenantGuardMiddleware }))`, 'TenantGuardMiddleware'))
  say('1c un import dinamico casteado da las propiedades del cast',
    has(`const internal = (await import('${CORE}/internal')) as {\n  createResolverStateBaseline?: (app: unknown) => Promise<void>\n}\n`, 'createResolverStateBaseline'))
  // THE FALSE POSITIVE THAT THE CAST PRODUCED, and it is a case rather than a note because the repair for
  // under-collecting began by over-collecting.
  say('1d y NO da los parametros de una propiedad que es funcion',
    !has(`const internal = (await import('${CORE}/internal')) as {\n  createResolverStateBaseline?: (app: unknown) => Promise<void>\n}\n`, 'app'))
  say('1e un import dinamico con binding de namespace da los accesos a miembro',
    has(`const ns = await import('${CORE}')\nns.tenancy()\n`, 'tenancy'))
  say('2 un import relativo profundo al paquete compilado da su fichero',
    demandIn(`import Reg from '../../../packages/core/build/src/services/isolation/registry.js'`)[0].path === 'src/services/isolation/registry.ts')
  say('2b y un default re-exportado desde ahi demanda el DEFAULT',
    has(`export { default as Reg } from '../../../packages/core/build/src/services/isolation/registry.js'`, 'default:Reg'))
  say('2c un deep con nombres da los nombres', has(`export { HeaderResolver } from '../../../packages/core/build/src/services/resolvers/builtins.js'`, 'HeaderResolver'))
  say('2d un deep no lleva subpath, porque el exports map no lo publica', demandIn(`import R from '../../../packages/core/build/src/tenancy.js'`)[0].subpath === undefined)
  say('3 un re-export del kernel es demanda', has(`export { validateExternalHttpsUrl } from '${CORE}/internal'`, 'validateExternalHttpsUrl'))
  say('4 un import de namespace es demanda del MODULO, no una fila perdida',
    mods(`import * as core from '${CORE}'`).length === 1 && syms(`import * as core from '${CORE}'`).length === 0)
  say('5 un import por efecto secundario es demanda del modulo', mods(`import '${CORE}/services'`).length === 1)

  // --- THE TWO KINDS OF ROW, which is the shape the user chose on 2026-09-26
  const adonisrc = `providers: [\n  () => import('${CORE}/providers/multitenancy_provider'),\n],`
  say('un import dinamico sin nombre que ligar es demanda del MODULO', mods(adonisrc).length === 1)
  say('y esa fila NO lleva clave symbol, porque una ausencia con valor es R6', !Object.hasOwn(mods(adonisrc)[0], 'symbol'))
  say('una fila de simbolo SI lleva symbol', Object.hasOwn(demandIn(`import { a } from '${CORE}'`)[0], 'symbol'))
  say('la via se registra en cada fila', demandIn(`import { a } from '${CORE}'`)[0].via === 'static')

  // --- WHAT A DOCBLOCK AND A FIXTURE MUST NOT DO. The committed matcher excluded backticked fixtures by
  // forbidding a quote inside the clause; this one strips comments and anchors at statement position, and
  // both halves need a case or the next reader loses one of them.
  say('un import dentro de un comentario de bloque no es demanda',
    demandIn(`/*\nimport { ghost } from '${CORE}'\n*/\nexport const x = 1\n`).length === 0)
  say('un import dentro de un comentario de linea no es demanda', demandIn(`// import { ghost } from '${CORE}'\n`).length === 0)
  say('un import dentro de un literal de cadena no esta en posicion de sentencia',
    !has(`const fixture = "import { ghost } from '${CORE}'"\n`, 'ghost'))
  say('un import de verdad despues de un comentario si se ve',
    has(`// nada\nimport { real } from '${CORE}'\n`, 'real'))

  // --- MUTANTS. Each is a reader defect that would produce a wrong census, planted against these inputs.
  const mutants = [
    {
      label: 'un lector que no cruza el salto de linea',
      run: () => !/(?:^|\n)[ \t]*import\s+(type\s+)?([^'"`;\n]*?)\s*from/.test(`import {\n  a,\n} from '${CORE}'`),
    },
    {
      label: 'un lector que ignora los imports dinamicos',
      run: () => syms(`const { a } = await import('${CORE}')`).length > 0,
    },
    {
      label: 'un lector que descarta el binding de namespace en vez de contarlo como modulo',
      run: () => mods(`import * as c from '${CORE}'`).length === 1,
    },
    {
      label: 'un lector que trata default como un nombre corriente',
      run: () => has(`export { default as R } from '../../../packages/core/build/src/a.js'`, 'default:R'),
    },
  ]
  for (const m of mutants) say(`mutante visible: ${m.label}`, m.run() === true)

  const FLOOR = 32
  if (cases < FLOOR) {
    console.error(`\ndemand-readers --self-test: ${cases} casos, por debajo del suelo declarado de ${FLOOR}`)
    process.exit(1)
  }
  console.log(`\n${failures.length === 0 ? `demand-readers: OK (${cases} casos)` : `demand-readers: ${failures.length} FALLO(S) de ${cases}`}`)
  for (const f of failures) console.log(`  - ${f}`)
  return failures.length
}

// Guarded by `import.meta.main`, for the reason `carry-readers.mjs` carries at length since 2026-09-27:
// without it, this suite runs and exits inside ANY process that imports this module while `--self-test`
// sits in argv, and a gate that imports it then reports success over cases it never ran.
// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`,
// every guard below reads false and this script exits 0 having examined nothing, which is how
// all 33 of them were silent no-ops while `engines.node` still said `>=24.0.0`. Measured with a
// 24.1.0 binary on 2026-10-31. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main && process.argv.includes('--self-test')) {
  process.exit(selfTest() === 0 ? 0 : 1)
}
