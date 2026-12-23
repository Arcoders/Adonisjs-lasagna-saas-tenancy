import { Database } from '@adonisjs/lucid/database'

/**
 * The `@adonisjs/lucid/services/db` stand-in for the six commands that import that service
 * STATICALLY, and the one-instance arrangement is forced rather than chosen.
 *
 * WHY THESE SIX ARE DIFFERENT FROM EVERY OTHER COMMAND HERE. Measured over the thirty command
 * modules: twenty-four reach Lucid lazily or not at all, and `audit_harden`, `platform_designate`,
 * `platform_revoke`, `platform_roster_add`, `setup_backoffice` and `tenant_secrets_reencrypt`
 * value-import `@adonisjs/lucid/services/db` at module scope. That service module runs
 * `await app.booted(() => { db = await app.container.make(Database) })` as it loads, so a spec that
 * imports one of those commands at its own top level loads the service before any application
 * exists. The recipe is therefore an `await import()` INSIDE the case, after the kernel is built, and
 * the binding below has to be in place by then.
 *
 * THE DOUBLE IS A MODULE-LEVEL FACADE AND THAT IS THE WHOLE POINT. The service caches its resolved
 * `db` in a module variable on first load, so the FIRST case in the process that imports it fixes the
 * object every later case will see, in this file and in any sibling spec. A per-case double bound
 * into a per-case kernel would therefore serve only the first case and silently serve a stale one to
 * the rest, which is a green suite asserting over somebody else's double. So {@link dbFacade} is a
 * single object, bound in every kernel, and the per-case behaviour lives in the mutable state
 * {@link resetDbDouble} rewrites. A case that forgets to reset reads the previous case's answers,
 * which is why the reset belongs in `group.each.setup`.
 */

/** One statement the double was asked to run, with what a case actually reads off it. */
export interface RawQueryCall {
  /** The connection name, or undefined when the statement went through `db.rawQuery` directly. */
  readonly connection?: string
  readonly sql: string
  readonly bindings?: readonly unknown[]
  /** Whether it ran inside a `transaction(...)` callback. */
  readonly inTransaction: boolean
}

type Answer = (call: RawQueryCall) => unknown

// `raises` DECLARES `undefined` rather than being optional, which is the compiler keeping "no error
// configured" apart from "a property that may be absent": under `exactOptionalPropertyTypes` an
// `Error | undefined` cannot be assigned to a `raises?: Error`, and a reset that clears it has to
// assign undefined.
const state: {
  calls: RawQueryCall[]
  answer: Answer
  raises: Error | undefined
  refuses: Error | undefined
} = {
  calls: [],
  answer: () => [],
  raises: undefined,
  refuses: undefined,
}

/**
 * Point the double at a new answer and forget the previous case's calls.
 *
 * `answer` is consulted per statement and receives the call, so a case can answer differently for
 * the second query of a command that runs several. Returning an array is the shape Lucid's
 * `rawQuery` gives for a `RETURNING` clause on most drivers, and the commands here normalise both
 * that and a `{ rows }` object, which is why some cases answer each way on purpose.
 *
 * `raises` is a statement the server refused. `refuses` is `connection(name)` itself throwing, which
 * is what Lucid does for a name nobody registered, before any statement exists to fail.
 */
export function resetDbDouble(
  options: { answer?: Answer; raises?: Error; refuses?: Error } = {}
): RawQueryCall[] {
  state.calls = []
  state.answer = options.answer ?? (() => [])
  state.raises = options.raises
  state.refuses = options.refuses
  return state.calls
}

/** Every statement the double has been asked to run since the last reset, in order. */
export const dbCalls = (): readonly RawQueryCall[] => state.calls

/** The statements that went to one connection, which is how a case reads a command's routing. */
export const callsOn = (connection: string): readonly RawQueryCall[] =>
  state.calls.filter((call) => call.connection === connection)

function record(call: RawQueryCall): unknown {
  state.calls.push(call)
  if (state.raises !== undefined) throw state.raises
  return state.answer(call)
}

const queryable = (connection: string | undefined, inTransaction: boolean) => ({
  rawQuery: async (sql: string, bindings?: readonly unknown[]) =>
    record({
      ...(connection === undefined ? {} : { connection }),
      sql,
      ...(bindings === undefined ? {} : { bindings }),
      inTransaction,
    }),
})

/**
 * The object every kernel binds as `Database`, and therefore the object the cached service hands to
 * all six commands for the life of the process.
 *
 * `transaction` runs its callback immediately and marks every statement inside it, so a case can
 * assert that a command's writes were grouped rather than merely issued. It does NOT simulate a
 * rollback: a callback that throws propagates, which is what the commands' own `try` blocks read,
 * and claiming a rollback happened would be a double agreeing with itself about the one thing only a
 * database can confirm.
 */
export const dbFacade = {
  rawQuery: async (sql: string, bindings?: readonly unknown[]) =>
    queryable(undefined, false).rawQuery(sql, bindings),
  connection: (name: string) => {
    if (state.refuses !== undefined) throw state.refuses
    return {
      ...queryable(name, false),
      transaction: async (fn: (trx: { rawQuery: unknown }) => Promise<unknown>) =>
        fn(queryable(name, true)),
    }
  },
  // `withProvisionConnection` and the migration runner read the manager; answering `undefined` for
  // every lookup is what makes those paths refuse rather than half-run against a fake.
  manager: { get: () => undefined, add: () => {}, close: async () => {} },
}

/** Bind the facade into a kernel, which every one of the six needs before its module is imported. */
export function bindDb(kernel: {
  app: { container: { bindValue(key: never, value: unknown): void } }
}): void {
  kernel.app.container.bindValue(Database as never, dbFacade)
}
