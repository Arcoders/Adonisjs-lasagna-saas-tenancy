import type { DiscoveredSatellite } from '../manifest.js'

/**
 * Inter-satellite dependency resolution for `configure`. Pure (no fs, no
 * logger), so it is unit-testable and usable from a satellite's own configure
 * hook. Given the satellites the operator selected plus an index of everything
 * installed, it:
 *
 *   - pulls each `dependsOn` package into the working set (transitively),
 *   - orders dependencies BEFORE their dependents (so providers boot in order),
 *   - reports dependencies that are not installed (`missing`),
 *   - reports a dependency cycle if one exists (`cycle`),
 *   - checks each declared semver `range` best-effort against the installed
 *     version (`rangeMismatches`).
 *
 * `missing` and `cycle` are structural errors the caller should treat as a hard
 * failure. `rangeMismatches` are advisory: the range check is intentionally a
 * small, dependency-free subset of semver (see {@link satisfiesRange}), so an
 * unparseable range is treated as "satisfied" and never blocks.
 */

/** [major, minor, patch] */
type Triple = [number, number, number]

function parseVersion(v: string): Triple | null {
  if (typeof v !== 'string') return null
  // `split` always yields at least one element, which `noUncheckedIndexedAccess` cannot see. The
  // default is that unreachable element and it is also the right value for it: an empty core is
  // what the next line rejects, so the unparseable input and the impossible one take one path.
  const [core = ''] = v.trim().replace(/^v/, '').split(/[-+]/)
  const parts = core.split('.')
  if (parts.length === 0 || parts[0] === '') return null
  const nums = parts.map((p) => Number(p))
  if (nums.some((n) => !Number.isInteger(n) || n < 0)) return null
  return [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0]
}

function cmp(a: Triple, b: Triple): number {
  // A literal index on a tuple is typed `number`; `a[i]` with a loop variable is
  // `number | undefined`, which is what the frozen body asserted away twice. A triple has three
  // comparisons, so they are written out: no loop, no assertion and nothing allocated per call.
  if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1
  if (a[1] !== b[1]) return a[1] < b[1] ? -1 : 1
  if (a[2] !== b[2]) return a[2] < b[2] ? -1 : 1
  return 0
}

/** Upper bound (exclusive) of a caret range, per npm semver semantics. */
function caretUpper([maj, min, pat]: Triple): Triple {
  if (maj > 0) return [maj + 1, 0, 0]
  if (min > 0) return [0, min + 1, 0]
  // ^0.0.x pins the patch: ^0.0.3 := >=0.0.3 <0.0.4.
  return [0, 0, pat + 1]
}

/**
 * A deliberately small, dependency-free semver-range check. Supports: any
 * (`*` / `x` / `""`), exact (`1.2.3` / `=1.2.3`), comparators (`>= > <= <`),
 * caret (`^`) and tilde (`~`). Anything else (compound ranges with `||`, hyphen
 * ranges, whitespace-joined comparators) returns `null` ("cannot evaluate")
 * and the caller treats it as satisfied. Pre-release / build metadata on the
 * version is ignored.
 *
 * @returns `true` / `false` when evaluable, `null` when the range is outside the
 *          supported subset.
 */
export function satisfiesRange(version: string, range: string): boolean | null {
  const ver = parseVersion(version)
  if (!ver) return null

  const r = range.trim()
  if (r === '' || r === '*' || r === 'x' || r === 'X' || r === 'latest') return true
  // Reject compound/unsupported ranges rather than mis-evaluating them.
  if (/\s|\|\|/.test(r)) return null

  // End-anchored: a range with trailing junk (`1.2.3.4`, `1.0beta`, `1.2.x.y`)
  // falls through to `null` ("cannot evaluate") instead of silently matching its
  // leading prefix and being treated as a clean range.
  const m = r.match(/^(\^|~|>=|<=|>|<|=)?\s*v?(\d+)(?:\.(\d+|x|X|\*))?(?:\.(\d+|x|X|\*))?$/)
  if (!m) return null
  const op = m[1] ?? '='
  const maj = Number(m[2])
  const minRaw = m[3]
  const patRaw = m[4]
  const minWild = minRaw === undefined || minRaw === 'x' || minRaw === 'X' || minRaw === '*'
  const patWild = patRaw === undefined || patRaw === 'x' || patRaw === 'X' || patRaw === '*'
  const min = minWild ? 0 : Number(minRaw)
  const pat = patWild ? 0 : Number(patRaw)
  const base: Triple = [maj, min, pat]

  switch (op) {
    case '^': {
      return cmp(ver, base) >= 0 && cmp(ver, caretUpper(base)) < 0
    }
    case '~': {
      // ~1.2.3 and ~1.2 mean >=1.2.0 <1.3.0; ~1 means >=1.0.0 <2.0.0
      const upper: Triple = minWild ? [maj + 1, 0, 0] : [maj, min + 1, 0]
      return cmp(ver, base) >= 0 && cmp(ver, upper) < 0
    }
    case '>':
      return cmp(ver, base) > 0
    case '>=':
      return cmp(ver, base) >= 0
    case '<':
      return cmp(ver, base) < 0
    case '<=':
      return cmp(ver, base) <= 0
    case '=':
    default: {
      // Exact, honoring x-ranges: `1.x` means major must match; `1.2.x` means major+minor.
      if (minWild) return ver[0] === maj
      if (patWild) return ver[0] === maj && ver[1] === min
      return cmp(ver, base) === 0
    }
  }
}

export interface DependencyResolution {
  /** The closure (selected + pulled-in deps) in dependency-first order. */
  ordered: DiscoveredSatellite[]
  /** Declared dependencies that are not installed. */
  missing: Array<{ from: string; pkg: string }>
  /** A dependency cycle (package names), or null. */
  cycle: string[] | null
  /** Declared ranges not satisfied by the installed version (advisory). */
  rangeMismatches: Array<{ from: string; pkg: string; range: string; actual: string }>
}

/**
 * One node of the closure: the satellite, the package names it depends on, and how many of those
 * are still unordered.
 *
 * THE RECORD IS WHY THERE ARE NO ASSERTIONS LEFT HERE. The frozen body kept three parallel maps,
 * `nodes`, `deps` and `indegree`, keyed by the same package name and written in the same place,
 * and read them back with five non-null assertions whose whole truth was that parallelism. Nothing
 * stated it and nothing could check it, so each `!` was a claim about two other lines. A record
 * cannot be half present: the queue and the ready list hold nodes rather than names, so every read
 * below comes off something already in hand.
 */
interface SatelliteGraphNode {
  satellite: DiscoveredSatellite
  /** The package names this node depends on, resolved. */
  dependencies: Set<string>
  /** In-edges still unordered, which is what Kahn's sort consumes. */
  indegree: number
}

/** Code-unit order on the package name, which is what `Array.prototype.sort` gave the names. */
function byPackageName(a: SatelliteGraphNode, b: SatelliteGraphNode): number {
  const x = a.satellite.packageName
  const y = b.satellite.packageName
  if (x === y) return 0
  return x < y ? -1 : 1
}

/**
 * Resolve the dependency closure of `selected` against `index` (every installed
 * satellite, keyed by package name and alias, i.e. the output of
 * `indexSatellites`). See the module doc for the contract.
 */
export function resolveSatelliteDependencies(
  selected: DiscoveredSatellite[],
  index: Map<string, DiscoveredSatellite>
): DependencyResolution {
  const missing: DependencyResolution['missing'] = []
  const rangeMismatches: DependencyResolution['rangeMismatches'] = []

  // Build the working set (closure) keyed by package name. Each node carries the edges that point
  // from it to its dependencies.
  const graph = new Map<string, SatelliteGraphNode>()

  const queue: SatelliteGraphNode[] = []
  const enqueue = (sat: DiscoveredSatellite) => {
    if (graph.has(sat.packageName)) return
    const node: SatelliteGraphNode = { satellite: sat, dependencies: new Set(), indegree: 0 }
    graph.set(sat.packageName, node)
    queue.push(node)
  }
  for (const sat of selected) enqueue(sat)

  // The pull is the loop's own condition, so the empty queue ends it instead of being asserted away.
  for (let node = queue.shift(); node !== undefined; node = queue.shift()) {
    const sat = node.satellite
    for (const dep of sat.manifest.dependsOn ?? []) {
      const resolved = index.get(dep.pkg)
      if (!resolved) {
        missing.push({ from: sat.packageName, pkg: dep.pkg })
        continue
      }
      if (dep.range && resolved.version) {
        const ok = satisfiesRange(resolved.version, dep.range)
        if (ok === false) {
          rangeMismatches.push({
            from: sat.packageName,
            pkg: resolved.packageName,
            range: dep.range,
            actual: resolved.version,
          })
        }
      }
      node.dependencies.add(resolved.packageName)
      enqueue(resolved)
    }
  }

  // Kahn topological sort: dependencies before dependents. A dependent has one
  // in-edge per dependency.
  for (const node of graph.values()) node.indegree = node.dependencies.size

  const ready: SatelliteGraphNode[] = []
  for (const node of graph.values()) if (node.indegree === 0) ready.push(node)
  ready.sort(byPackageName) // deterministic order among independent satellites

  const ordered: DiscoveredSatellite[] = []
  for (let next = ready.shift(); next !== undefined; next = ready.shift()) {
    ordered.push(next.satellite)
    // Any node that depends on this one loses an in-edge.
    const name = next.satellite.packageName
    for (const other of graph.values()) {
      if (!other.dependencies.has(name)) continue
      other.indegree -= 1
      if (other.indegree === 0) {
        ready.push(other)
        ready.sort(byPackageName)
      }
    }
  }

  let cycle: string[] | null = null
  if (ordered.length !== graph.size) {
    cycle = [...graph.keys()].filter((n) => !ordered.some((s) => s.packageName === n)).sort()
  }

  return { ordered, missing, cycle, rangeMismatches }
}
