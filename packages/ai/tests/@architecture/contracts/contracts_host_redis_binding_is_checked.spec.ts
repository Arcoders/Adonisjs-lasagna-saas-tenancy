import { test } from '@japa/runner'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { ApplicationService } from '@adonisjs/core/types'
import type {
  AiRedisCompanion,
  AiRedisLock,
  AiRedisMemory,
  AiRedisProbe,
} from '../../../src/runtime/redis_seam.js'

/**
 * `redis_seam.ts` claims the real client "satisfies every slice structurally". Nothing
 * checked that, and the claim was FALSE: `AiRedisCompanion.set` was declared with a
 * variadic `...args: Array<string | number>` tail, and ioredis declares `set` with a
 * trailing optional `callback`, so no ioredis overload is assignable to it. The same was
 * true of the memory and lock slices.
 *
 * The reason nobody noticed is the thing this spec exists to keep fixed, and it is worse
 * than the mismatch. `@adonisjs/redis` declares its `ContainerBindings` augmentation in
 * `redis_provider`, which this package deliberately never imports, because the seam's
 * whole purpose is that no AI module value-imports ioredis or the eager core barrel. With
 * that augmentation out of the program, `app.container.make('redis')` resolves to `never`.
 * `never` is assignable to every type, so all thirteen binding sites, six in
 * `ai_provider.ts` and seven in the integration specs, were typechecked against NOTHING.
 * The seam compiled, the goldens were clean, and the declarations above the bindings were
 * decoration.
 *
 * That is also why `14-companion.md`'s P6 needed this first. Its mechanism is a brand on
 * the bus's carrier whose mutant (b) is "restore `redis: () => app.container.make('redis')`
 * and the gate must fail on the missing brand". Against a `never` it does not fail, because
 * `never` carries every brand. The brand is only a mechanism once the binding has a type.
 *
 * So the prevention is a compile-time assertion rather than a test body: the two type
 * aliases below fail `npm run typecheck` if the binding ever resolves to `never` again, or
 * if the real client stops satisfying a slice. The test body carries the half a type cannot
 * see, which is that the import buying this is still type-only and therefore still free.
 */

const PKG_ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const SRC = PKG_ROOT + 'src'

declare const app: ApplicationService

/**
 * The provider's own expression at `src/boot/ai_provider.ts:385`, with its type INFERRED
 * from the call rather than written down. Writing it down is what makes this inert: a
 * `typeof app.container.make<'redis'>` instantiation expression resolves to `any`, every
 * conditional over it widens to `boolean`, and both assertions below pass whatever the
 * truth is. Measured, twice, while this was being written.
 */
async function resolveLikeTheProvider() {
  return app.container.make('redis')
}

type HostRedis = Awaited<ReturnType<typeof resolveLikeTheProvider>>

type IsNever<T> = [T] extends [never] ? true : false
type AssertFalse<T extends false> = T
type AssertTrue<T extends true> = T

/** Fails the typecheck if the `redis` binding goes back to resolving as `never`. */
export type HostRedisIsNotNever = AssertFalse<IsNever<HostRedis>>

/** Fails the typecheck if the real client stops satisfying one of the four slices. */
export type HostRedisSatisfiesEverySlice = AssertTrue<
  HostRedis extends AiRedisCompanion & AiRedisMemory & AiRedisLock & AiRedisProbe ? true : false
>

/** Every `.ts` file under `src/`, so a new importer cannot arrive unread. */
function sourceFiles(): string[] {
  return readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .filter((rel) => rel.endsWith('.ts'))
    .map((rel) => SRC + '/' + rel.split('\\').join('/'))
}

/**
 * Lines naming `@adonisjs/redis` in an import or export position. A mention inside a
 * comment is not an edge, and six files here discuss the eager barrel in prose, so a
 * match on the specifier alone would report them as importers.
 */
function redisImportLines(source: string): string[] {
  const lines: string[] = []
  for (const raw of source.split('\n')) {
    const line = raw.trim()
    if (line.startsWith('*') || line.startsWith('//')) continue
    if (!line.includes('@adonisjs/redis')) continue
    if (!/^(?:import|export)\b/.test(line)) continue
    lines.push(line)
  }
  return lines
}

test.group('the host redis binding is typechecked', () => {
  test('every @adonisjs/redis import under src/ is type-only', ({ assert }) => {
    const files = sourceFiles()
    // Count before believing the green. A directory rename or a readdir that stopped
    // recursing would leave this rule passing over nothing while reading as though it
    // held the whole tree.
    assert.isAbove(
      files.length,
      150,
      'the src/ walk should reach the whole package; a short list means this rule is ' +
        'passing over a tree it never read'
    )

    const importers = files
      .map((file) => ({ file: file.slice(PKG_ROOT.length), lines: redisImportLines(read(file)) }))
      .filter((entry) => entry.lines.length > 0)

    // The seam's augmentation import is the control positive: if this is empty, the
    // scan is broken rather than the package clean, because the assertions above this
    // group cannot pass without that import existing.
    assert.isAbove(
      importers.length,
      0,
      'no file under src/ imports @adonisjs/redis, which cannot be true while the ' +
        'binding resolves to a real type; the scan is broken'
    )

    const valueImports = importers.flatMap((entry) =>
      entry.lines
        .filter((line) => !/^(?:import|export)\s+type\b/.test(line))
        .map((line) => entry.file + ': ' + line)
    )
    assert.deepEqual(
      valueImports,
      [],
      'A VALUE import of @adonisjs/redis from src/ loads ioredis in every process that ' +
        'touches this package, which is what the whole seam exists to avoid and what ' +
        'breaks the bare unit runner. Make it `import type`: ' +
        valueImports.join(', ')
    )
  })

  test('the seam declares no variadic set, which is what the real client cannot satisfy', ({
    assert,
  }) => {
    const seam = read(PKG_ROOT + 'src/runtime/redis_seam.ts')
    const setDeclarations = seam
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('set('))

    // Three slices declare `set`, and the companion declares three overloads of it.
    assert.isAbove(
      setDeclarations.length,
      2,
      'the seam should declare `set` on the memory, companion and lock slices; a shorter ' +
        'list means this parse missed them and the rule below holds nothing'
    )

    const variadic = setDeclarations.filter((line) => line.includes('...'))
    assert.deepEqual(
      variadic,
      [],
      'A variadic `set` admits a `string` in the position ioredis types as an optional ' +
        'Callback, so no overload of the real client is assignable to it and the slice ' +
        'becomes unsatisfiable. Declare the forms this package issues: ' +
        variadic.join(', ')
    )
  })
})

function read(path: string): string {
  return readFileSync(path, 'utf8')
}
