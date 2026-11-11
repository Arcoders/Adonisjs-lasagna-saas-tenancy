import { test } from '@japa/runner'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { AI_ROUTE_OPERATIONS } from '../../../src/boot/mount_gate.js'
import { staticModuleGraph } from '../../helpers/module_graph.js'

/**
 * Mounting the AI routes must not mean loading the AI satellite.
 *
 * It used to. `routes.ts` statically imported the six controllers and a dozen-odd
 * services, so a host that mounted `/ai` to expose one budget endpoint paid, at boot,
 * for the streaming spine, the tool loop, the gate chain, the vector store and the
 * compliance engine. Seventy-one modules, on the critical path, before the process
 * could serve its first request.
 *
 * The fix is small and the regression is smaller: the route closures were already
 * `async`, so each operation's wiring moved into its own module and is reached
 * through a dynamic `import()` fired at mount and awaited in the closure. What makes
 * that hold is this spec. One static import, added by someone wiring a seventh
 * operation the obvious way, silently puts the whole graph back, and every other gate
 * in this repo stays green while it happens. That is precisely how it came to be this
 * way the first time.
 *
 * So the budget is asserted, and it is DERIVED rather than listed. `routes.ts` may
 * statically import only what it needs to answer a mount-time question, and there are
 * exactly two such questions. A third static import cannot be admitted by widening an
 * array; someone has to add a root here and write down why it is a mount-time
 * question, which is the same shape as the threat-matrix guard: opting out is always
 * possible, doing it by accident is not.
 *
 * Files only (no Ignitor, no DB), so it belongs in the architectural tier.
 */

const PKG_ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const ROUTES = `${PKG_ROOT}src/boot/routes.ts`
/**
 * Which rail owns each operation module, now that every rail carries its own `routes/`.
 *
 * Declared here and not derived from `routes.ts`, because `routes.ts` is this spec's SUBJECT and a
 * budget that read its answer out of the thing it is auditing would agree with it by construction.
 * The manifest takes this over in the commit that lands `src/module_graph.ts`.
 */
const OPERATION_MODULE: Record<string, string> = {
  audit: 'audit',
  budget: 'cost',
  chat: 'chat',
  companion: 'companion',
  embed: 'retrieval',
  extract: 'extraction',
  retrieve: 'retrieval',
}

const operationFile = (name: string) => `${PKG_ROOT}src/${OPERATION_MODULE[name]}/routes/${name}.ts`

/** Every operation module on disk, read from the rails rather than from one directory. */
function operationModulesOnDisk(): string[] {
  return readdirSync(`${PKG_ROOT}src`, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => {
      const at = `${PKG_ROOT}src/${entry.name}/routes`
      return existsSync(at) ? readdirSync(at) : []
    })
}

/**
 * The only questions `routes.ts` may answer before a request exists, and therefore
 * the only modules it may reach statically (together with whatever they reach).
 *
 * Both are decisions the router needs synchronously, so neither can move behind a
 * dynamic import. Nothing else about an operation is decided at mount time: which
 * provider, which sink, which limiter, all of that is per-request work that belongs
 * in the operation's own module.
 */
const MOUNT_TIME_ROOTS: readonly { readonly path: string; readonly question: string }[] = [
  {
    path: 'src/boot/mount_gate.ts',
    question:
      'may this host mount at all, and which operations did it ask for. Fail-closed and ' +
      'synchronous: the answer decides whether router.group() is ever called',
  },
  {
    path: 'src/extraction/extract_registry.ts',
    question:
      'did the host declare any extraction schema. Decides whether POST /extract exists, ' +
      'and a route cannot be registered from inside a promise',
  },
]

/**
 * Modules no mount-time root may drag in, however innocent the root looks.
 *
 * The derived budget has one hole: make `extract_registry.ts` import a controller and
 * the whole graph comes back through a root this spec already blesses. Naming the two
 * shapes that carry the weight (request handlers, and the container-resolved services
 * behind them) closes it without turning the budget back into a snapshot.
 */
/*
 * RE-KEYED BY WAVE 1, FROM A DIRECTORY PREFIX TO MODULE MEMBERSHIP, which is what
 * `02-module-map.md` section 4 asks for in those words. The two prefixes below used to be
 * `src/services/` and `src/boot/operations/`, and the move empties both: their files scatter
 * across eleven rails, so there is no new prefix to write.
 *
 * The platform set is named instead of the rails, so a rail somebody adds is covered on the day it
 * exists rather than when someone remembers this list. An operation module keeps a shape rule of
 * its own because each rail now owns its own `routes/` directory.
 */
const PLATFORM_MODULES = ['config', 'runtime', 'guards', 'diagnostics', 'boot', 'testing']

const railOf = (path: string): string | undefined => {
  const matched = path.match(/^src\/([^/]+)\//)
  return matched !== null && !PLATFORM_MODULES.includes(matched[1]!) ? matched[1] : undefined
}

/**
 * The rails a declared mount-time root lives in, which its own declaration blesses.
 *
 * MEASURED, AND THE FIRST RE-KEY WAS WRONG. Replacing `src/services/` with "any rail" flagged three
 * of the four modules in the budget, including `extract_registry.ts`, which IS a declared root: the
 * rule was reporting the root it exists to bless. The derived budget is `mount_gate.ts` plus the
 * schema registry, and the two roots live in `routes/` and `extraction/`.
 *
 * So the shape becomes "a rail OTHER than a root's own", which keeps the force the directory
 * heuristic had and is structural rather than a snapshot: the hole the docblock above names, a root
 * that starts dragging request-path code in, is still closed, because a controller is caught by its
 * own shape in any rail and a module from any unblessed rail is caught by this one.
 */
const ROOT_RAILS = new Set(
  MOUNT_TIME_ROOTS.map((root) => railOf(root.path)).filter((rail) => rail !== undefined)
)

const NEVER_AT_MOUNT_TIME = [
  { label: 'a request controller', matches: (path: string) => path.endsWith('_controller.ts') },
  {
    label: 'a rail module no mount-time root lives in',
    matches: (path: string) => {
      const rail = railOf(path)
      return rail !== undefined && !ROOT_RAILS.has(rail)
    },
  },
  {
    label: 'an operation module',
    matches: (path: string) => /^src\/[^/]+\/routes\/[^/]+\.ts$/.test(path),
  },
]

const read = (path: string) => readFileSync(path, 'utf8')

/** Every `import('...')` specifier in a source file, in source order. */
function dynamicImportSpecifiers(file: string): string[] {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.ESNext, true)
  const found: string[] = []
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0 &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      found.push((node.arguments[0] as ts.StringLiteral).text)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

/** The modules a mount-time root is allowed to bring with it, including itself. */
function budget(): Set<string> {
  const allowed = new Set<string>()
  for (const root of MOUNT_TIME_ROOTS) {
    allowed.add(root.path)
    for (const module of staticModuleGraph(PKG_ROOT + root.path, PKG_ROOT).modules) {
      allowed.add(module)
    }
  }
  return allowed
}

test.group('boundaries: mounting the AI routes does not load them', () => {
  test('the walker actually walks, so a green here means something', ({ assert }) => {
    // The anti-inerte counter. A walker that lost its edges and returned an empty set
    // would satisfy every budget assertion below while measuring nothing at all, and
    // the numbers are the whole point of this spec: chat is the heaviest operation in
    // the package and its graph is not small.
    const chat = staticModuleGraph(operationFile('chat'), PKG_ROOT)
    assert.isAbove(
      chat.modules.length,
      30,
      `the chat operation walked to ${chat.modules.length} modules, which is far fewer than ` +
        'it really has. The walker is losing edges and every budget below is vacuous'
    )
    assert.include(chat.modules, 'src/chat/ai_chat_controller.ts')
    assert.include(chat.modules, 'src/tools/tool_loop.ts')

    // And the other direction: a type-only edge must NOT be counted, or the budget
    // fails on annotations and gets deleted within a week.
    const budgetGraph = staticModuleGraph(operationFile('budget'), PKG_ROOT)
    assert.notInclude(
      budgetGraph.modules,
      'src/config/define_config.ts',
      'define_config is imported `import type` and is erased at runtime; counting it would ' +
        'make this guard fail on a type annotation'
    )
  })

  test('routes.ts statically imports only what a mount-time question needs', ({ assert }) => {
    const reached = staticModuleGraph(ROUTES, PKG_ROOT).modules
    assert.isAbove(reached.length, 0, 'routes.ts walked to nothing, so this guard is vacuous')

    const allowed = budget()
    const overBudget = reached.filter((module) => !allowed.has(module))
    assert.deepEqual(
      overBudget,
      [],
      'routes.ts now statically reaches modules that answer no mount-time question: ' +
        `${overBudget.join(', ')}. Every one of them is parsed at boot by every host that ` +
        'mounts the routes, whether or not any request ever touches it. Move the wiring into ' +
        'the operation module and reach it with `import()` inside the route closure, or add a ' +
        'root to MOUNT_TIME_ROOTS and say which synchronous question it answers'
    )
  })

  test('and no mount-time root smuggles the request path back in', ({ assert }) => {
    // Without this, the derived budget has an obvious hole: import a controller from
    // `extract_registry.ts` and the entire graph returns through a root already blessed.
    const allowed = [...budget()]
    for (const shape of NEVER_AT_MOUNT_TIME) {
      const smuggled = allowed.filter(shape.matches)
      assert.deepEqual(
        smuggled,
        [],
        `${shape.label} is reachable at mount time through a mount-time root: ` +
          `${smuggled.join(', ')}. The root is answering more than its question`
      )
    }
  })

  test('every mount-time root names the synchronous question it answers', ({ assert }) => {
    // What keeps MOUNT_TIME_ROOTS from becoming the snapshot it was written to avoid.
    // A root admitted with a placeholder is a root admitted for no reason, and the
    // next one after it goes in the same way.
    for (const root of MOUNT_TIME_ROOTS) {
      assert.isAbove(
        root.question.length,
        40,
        `the root "${root.path}" needs a written reason it must be answered before the ` +
          'router is called, not a placeholder'
      )
    }
  })

  test('every operation is reached by a dynamic import, one per name', ({ assert }) => {
    // Three independent statements of the same fact: the names a host may allow-list,
    // the modules on disk, and the imports `routes.ts` actually writes. Drift in any
    // one of them is an operation nobody can turn off, a module nothing mounts, or a
    // route wired the static way.
    const onDisk = operationModulesOnDisk()
      .filter((entry) => entry.endsWith('.ts'))
      .map((entry) => entry.replace(/\.ts$/, ''))
      .sort()

    const imported = dynamicImportSpecifiers(ROUTES)
      // Relative and ending in a rail's `routes/`, at whatever depth: `routes.ts` itself moved
      // into `src/boot/` in the same wave, so its specifiers went from `./x/routes/y.js` to
      // `../x/routes/y.js` and a leading `./` test came back with nothing at all.
      .filter((specifier) => specifier.startsWith('.') && /\/routes\/[^/]+\.js$/.test(specifier))
      .map((specifier) => specifier.slice(specifier.lastIndexOf('/') + 1).replace(/\.js$/, ''))
      .sort()

    assert.deepEqual(
      onDisk,
      [...AI_ROUTE_OPERATIONS].sort(),
      'the operation modules under each rail’s routes/ and the names a host may allow-list ' +
        'must be the same set'
    )
    assert.deepEqual(
      imported,
      onDisk,
      'routes.ts must reach each operation module through exactly one `import()`. A name ' +
        'listed twice loads the module from two mount sites; a name missing is either an ' +
        'operation mounted statically or one that is not mounted at all'
    )
  })

  test('the split is worth having: the request path dwarfs the mount path', ({ assert }) => {
    // Not decoration. This is the assertion that fails the day someone "simplifies" the
    // operation modules back into routes.ts one at a time: the budget above would still
    // pass while each operation's graph collapses to nothing.
    const mountPath = staticModuleGraph(ROUTES, PKG_ROOT).modules.length
    const heaviest = Math.max(
      ...AI_ROUTE_OPERATIONS.map(
        (operation) => staticModuleGraph(operationFile(operation), PKG_ROOT).modules.length
      )
    )
    assert.isAbove(
      heaviest,
      mountPath * 3,
      `the heaviest operation reaches ${heaviest} modules and mounting reaches ${mountPath}. ` +
        'If those numbers ever converge, either the operations emptied out or the mount path ' +
        'grew back'
    )
  })
})
