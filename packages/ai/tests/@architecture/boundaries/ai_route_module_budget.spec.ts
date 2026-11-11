import { test } from '@japa/runner'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { AI_ROUTE_OPERATIONS } from '../../../src/routes/mount_gate.js'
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
const ROUTES = `${PKG_ROOT}src/routes.ts`
const OPERATIONS_DIR = `${PKG_ROOT}src/routes/operations`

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
    path: 'src/routes/mount_gate.ts',
    question:
      'may this host mount at all, and which operations did it ask for. Fail-closed and ' +
      'synchronous: the answer decides whether router.group() is ever called',
  },
  {
    path: 'src/gateway/extract_registry.ts',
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
const NEVER_AT_MOUNT_TIME = [
  { label: 'a request controller', matches: (path: string) => path.endsWith('_controller.ts') },
  { label: 'a request-path service', matches: (path: string) => path.startsWith('src/services/') },
  {
    label: 'an operation module',
    matches: (path: string) => path.startsWith('src/routes/operations/'),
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
    const chat = staticModuleGraph(`${OPERATIONS_DIR}/chat.ts`, PKG_ROOT)
    assert.isAbove(
      chat.modules.length,
      30,
      `the chat operation walked to ${chat.modules.length} modules, which is far fewer than ` +
        'it really has. The walker is losing edges and every budget below is vacuous'
    )
    assert.include(chat.modules, 'src/gateway/ai_chat_controller.ts')
    assert.include(chat.modules, 'src/gateway/tool_loop.ts')

    // And the other direction: a type-only edge must NOT be counted, or the budget
    // fails on annotations and gets deleted within a week.
    const budgetGraph = staticModuleGraph(`${OPERATIONS_DIR}/budget.ts`, PKG_ROOT)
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
    const onDisk = readdirSync(OPERATIONS_DIR)
      .filter((entry) => entry.endsWith('.ts'))
      .map((entry) => entry.replace(/\.ts$/, ''))
      .sort()

    const imported = dynamicImportSpecifiers(ROUTES)
      .filter((specifier) => specifier.startsWith('./routes/operations/'))
      .map((specifier) => specifier.slice('./routes/operations/'.length).replace(/\.js$/, ''))
      .sort()

    assert.deepEqual(
      onDisk,
      [...AI_ROUTE_OPERATIONS].sort(),
      'the modules under routes/operations/ and the operation names a host may allow-list ' +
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
        (operation) =>
          staticModuleGraph(`${OPERATIONS_DIR}/${operation}.ts`, PKG_ROOT).modules.length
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
