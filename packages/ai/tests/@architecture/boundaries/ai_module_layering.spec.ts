import { test } from '@japa/runner'
import { readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, relative } from 'node:path'

import { directImports } from '../../helpers/module_graph.js'
import {
  AI_MODULES,
  AI_MODULE_GRAPH,
  HELD_RULES,
  MODULE_CYCLES,
  PLATFORM_MODULES,
  RAIL_MODULES,
  TARGET_RULES,
  type AiModule,
} from '../../../src/module_graph.js'

/**
 * The module manifest, held against the tree.
 *
 * `02-module-map.md` section 4 asks for one spec over one table rather than a spec per module, and
 * for an anti-inert counter, "assert the walker sees a known-large graph, and feed it a synthetic
 * violating file to prove a forbidden edge is actually caught", on the grounds that "a layering spec
 * whose walker lost its edges is green and vacuous, which is the absence-outranking-data failure
 * this whole bundle is about". Both are below and both are the reason to trust the rest.
 *
 * WHAT THIS SPEC ASSERTS, in one sentence: every runtime import of every source file lands in its
 * own module or in that module's declared set, the declared set contains no pair the tree does not
 * have, the module cycles are the two that are declared, and the rules recorded as held are still
 * held. The fourth is what makes `TARGET_RULES` a ratchet rather than a wish list.
 */

const PKG_ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const SRC = join(PKG_ROOT, 'src')

/** Every `.ts` file under `src/`, package-relative with forward slashes. */
function sourceFiles(dir: string = SRC): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const at = join(dir, name)
    if (statSync(at).isDirectory()) {
      out.push(...sourceFiles(at))
      continue
    }
    if (name.endsWith('.ts')) out.push(relative(PKG_ROOT, at).replace(/\\/g, '/'))
  }
  return out
}

/** The module a package-relative source path belongs to, or `undefined` for a file directly in `src/`. */
function moduleOf(path: string): AiModule | undefined {
  const matched = path.match(/^src\/([^/]+)\//)
  if (matched === null) return undefined
  const name = matched[1] as AiModule
  return (AI_MODULES as readonly string[]).includes(name) ? name : undefined
}

/** Every runtime module-to-module edge in the package, as `{from, to, site}`. */
function moduleEdges(): { from: AiModule; to: AiModule; site: string }[] {
  const edges: { from: AiModule; to: AiModule; site: string }[] = []
  for (const file of sourceFiles()) {
    const from = moduleOf(file)
    if (from === undefined) continue
    for (const target of directImports(join(PKG_ROOT, file), PKG_ROOT).files) {
      const targetRel = relative(PKG_ROOT, target).replace(/\\/g, '/')
      const to = moduleOf(targetRel)
      if (to === undefined || to === from) continue
      edges.push({ from, to, site: `${file} -> ${targetRel}` })
    }
  }
  return edges
}

test.group('boundaries: the module manifest is the layering', () => {
  test('the walker actually walks, so a green here means something', ({ assert }) => {
    // THE ANTI-INERT COUNTER. A walker that lost its edges returns nothing and satisfies every
    // assertion below. The numbers are named rather than merely non-zero: this package has 167
    // source files and over five hundred runtime edges, and a reading that comes back with a tenth
    // of that is a reading to distrust.
    const files = sourceFiles()
    assert.isAbove(
      files.length,
      150,
      `the walk found ${files.length} source files and this package has 167. The reader is losing files`
    )

    const edges = moduleEdges()
    assert.isAbove(
      edges.length,
      400,
      `the walk found ${edges.length} module-to-module edges and this package has over five hundred. ` +
        'The reader is losing edges and every assertion below is vacuous'
    )

    // And one edge by name, so a reader that returns plausible noise is caught too.
    assert.isTrue(
      edges.some(
        (edge) => edge.site === 'src/guards/ai_metric_counters.ts -> src/config/constants.ts'
      ),
      'the metric counters module imports the constants module, and the walk did not see it'
    )

    // The other direction: a type-only edge must NOT be counted, or the manifest would have to
    // declare every annotation and the spec gets deleted within a week.
    assert.isFalse(
      edges.some(
        (edge) =>
          edge.site === 'src/config/ai_provider_contract.ts -> src/egress/wire/stop_reason.ts'
      ),
      'that edge is `import type` and erased at runtime; counting it would make this guard fail on a ' +
        'type annotation, and it is half of the type-only cycle the manifest explains'
    )
  })

  test('a synthetic forbidden edge is actually caught', ({ assert }) => {
    // The second half of section 4's counter. The judgement is a pure function of an edge list, so
    // it is driven here with a planted edge rather than a planted file: `images/` declares
    // `config/` and `runtime/` and nothing else, so an edge from it to `chat/` must be refused.
    const planted = {
      from: 'images' as AiModule,
      to: 'chat' as AiModule,
      site: 'src/images/image_gate.ts -> src/chat/ai_chat_controller.ts',
    }
    const allowed = AI_MODULE_GRAPH[planted.from]
    assert.notInclude(
      allowed as readonly string[],
      planted.to,
      'the fixture is wrong: `images/` must not already declare `chat/`, or this case proves nothing'
    )

    const offenders = [planted].filter((edge) => !AI_MODULE_GRAPH[edge.from].includes(edge.to))
    assert.lengthOf(
      offenders,
      1,
      'a forbidden edge was not refused, so the rule below is decoration'
    )
  })

  test('every runtime import lands in its own module or its declared set', ({ assert }) => {
    const offenders = moduleEdges()
      .filter((edge) => !AI_MODULE_GRAPH[edge.from].includes(edge.to))
      .map((edge) => edge.site)

    assert.deepEqual(
      offenders,
      [],
      `${offenders.length} runtime import(s) cross a module boundary the manifest does not declare: ` +
        `${offenders.join(', ')}. Either the edge is wrong, in which case move the code, or the ` +
        'manifest is wrong, in which case say so in `AI_MODULE_GRAPH` and explain it'
    )
  })

  test('the manifest declares no pair the tree does not have', ({ assert }) => {
    // The direction that keeps the table from drifting into permission nobody uses. A declared pair
    // with no edge behind it is where the next real edge hides, and it is the same ratchet the
    // allowlists in this package's guards are held by.
    const present = new Set(moduleEdges().map((edge) => `${edge.from} -> ${edge.to}`))
    const dead: string[] = []
    for (const from of AI_MODULES) {
      for (const to of AI_MODULE_GRAPH[from]) {
        if (!present.has(`${from} -> ${to}`)) dead.push(`${from} -> ${to}`)
      }
    }
    assert.deepEqual(
      dead,
      [],
      `the manifest declares ${dead.length} dependency(ies) nothing uses: ${dead.join(', ')}. ` +
        'Delete them: a declared edge with no code behind it is permission for the next one'
    )
  })

  test('the module graph has exactly the declared cycles', ({ assert }) => {
    const edges = moduleEdges()
    const out = new Map<AiModule, Set<AiModule>>()
    for (const module of AI_MODULES) out.set(module, new Set())
    for (const edge of edges) out.get(edge.from)!.add(edge.to)

    // Tarjan, so the report is the components rather than one example path.
    const index = new Map<AiModule, number>()
    const low = new Map<AiModule, number>()
    const onStack = new Set<AiModule>()
    const stack: AiModule[] = []
    const found: AiModule[][] = []
    let counter = 0

    const walk = (v: AiModule): void => {
      index.set(v, counter)
      low.set(v, counter)
      counter += 1
      stack.push(v)
      onStack.add(v)
      for (const w of [...out.get(v)!].sort()) {
        if (!index.has(w)) {
          walk(w)
          low.set(v, Math.min(low.get(v)!, low.get(w)!))
        } else if (onStack.has(w)) {
          low.set(v, Math.min(low.get(v)!, index.get(w)!))
        }
      }
      if (low.get(v) === index.get(v)) {
        const component: AiModule[] = []
        for (;;) {
          const w = stack.pop()!
          onStack.delete(w)
          component.push(w)
          if (w === v) break
        }
        if (component.length > 1) found.push(component.sort())
      }
    }
    for (const module of AI_MODULES) if (!index.has(module)) walk(module)

    const asText = (components: readonly (readonly AiModule[])[]) =>
      components.map((c) => [...c].sort().join(',')).sort()

    assert.deepEqual(
      asText(found),
      asText(MODULE_CYCLES),
      'the module cycles are not the two the manifest declares. A THIRD cycle is new coupling and a ' +
        'MISSING one is a repair whose row should be deleted from `MODULE_CYCLES`'
    )
  })

  test('every target rule still describes a real edge, so the list only shrinks', ({ assert }) => {
    const present = new Set(moduleEdges().map((edge) => `${edge.from} -> ${edge.to}`))
    const closed = TARGET_RULES.filter((row) => !present.has(`${row.from} -> ${row.to}`)).map(
      (row) => `${row.from} -> ${row.to} (${row.rule})`
    )
    assert.deepEqual(
      closed,
      [],
      `${closed.length} target rule row(s) describe an edge the tree no longer has: ${closed.join(', ')}. ` +
        'The rail that closed it deletes the row in the commit that did it'
    )
  })

  test('every target rule names a rail and a reason somebody can read', ({ assert }) => {
    for (const row of TARGET_RULES) {
      assert.isAbove(
        row.why.length,
        80,
        `the row ${row.from} -> ${row.to} needs a written reason, not a placeholder`
      )
      assert.match(
        row.owner,
        /^[DK]\d+$/,
        `the row ${row.from} -> ${row.to} must name the rail that closes it, as COVERAGE.md spells it`
      )
      assert.isNotEmpty(
        row.sites,
        `the row ${row.from} -> ${row.to} must name the file edges it is about`
      )
    }
  })

  test('the rules recorded as held are still held', ({ assert }) => {
    const edges = moduleEdges()

    // Each of these is a free guard: a property that holds today and that nothing pinned before.
    const intoChat = edges.filter((edge) => edge.to === 'chat' && edge.from !== 'boot')
    assert.deepEqual(
      intoChat.map((e) => e.site),
      [],
      'nothing but `boot/` may import `chat/`'
    )

    const intoDiagnostics = edges.filter(
      (edge) => edge.to === 'diagnostics' && edge.from !== 'boot'
    )
    assert.deepEqual(
      intoDiagnostics.map((e) => e.site),
      [],
      'nothing outside `boot/` may import `diagnostics/`'
    )

    for (const leaf of ['runtime', 'guards'] as const) {
      assert.deepEqual(
        [...new Set(edges.filter((e) => e.from === leaf).map((e) => e.to))].sort(),
        ['config'],
        `${leaf}/ imports config/ and nothing else`
      )
    }

    for (const inward of ['images', 'access'] as const) {
      const rails = edges.filter(
        (edge) => edge.from === inward && (RAIL_MODULES as readonly string[]).includes(edge.to)
      )
      assert.deepEqual(
        rails.map((e) => e.site),
        [],
        `${inward}/ imports no rail`
      )
    }

    assert.isAbove(
      HELD_RULES.length,
      0,
      'the held list is empty, so this case is measuring nothing'
    )
  })

  test('every module in the manifest exists on disk, and every directory is in the manifest', ({
    assert,
  }) => {
    const onDisk = readdirSync(SRC, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
    assert.deepEqual(
      onDisk,
      [...AI_MODULES].sort(),
      'the manifest and `src/` disagree about which modules exist, in one direction or the other'
    )

    // And no file sits directly in `src/` other than the manifest itself, because a file with no
    // module has no rule.
    const loose = readdirSync(SRC, { withFileTypes: true })
      .filter(
        (entry) => entry.isFile() && entry.name.endsWith('.ts') && entry.name !== 'module_graph.ts'
      )
      .map((entry) => entry.name)
    assert.deepEqual(
      loose,
      [],
      'a source file directly under `src/` belongs to no module and no rule'
    )
  })

  test('the platform and the rails partition the modules', ({ assert }) => {
    const all = [...PLATFORM_MODULES, ...RAIL_MODULES]
    assert.lengthOf(
      new Set(all),
      all.length,
      'a module is in both the platform set and the rail set, so every rule keyed on either is ambiguous'
    )
    assert.equal(PLATFORM_MODULES.length, 5, 'section 3 names five platform modules')
    assert.equal(RAIL_MODULES.length, 13, 'section 3 names thirteen rails')
  })
})
