/**
 * What a request is FOR, and what that means a model has to be able to do.
 *
 * The third input this bundle came from proposed deciding this by inspection: a
 * wall of regular expressions over the message (`/calculate|solve|equation/i`),
 * and, when those were unsure, a call to a small model to decide which model to
 * call. Both halves are refused here, and the reasons are worth writing down
 * because the idea sounds reasonable.
 *
 * The expressions are the same wall this package already refused for prompt
 * injection, wearing a different hat. They speak one language, they are wrong on
 * a single word, and being wrong here is not a missed classification: it changes
 * which vendor gets the tenant's document and what the call costs.
 *
 * Classifying with a model doubles the latency and the spend before the first
 * byte, puts a second failure mode in front of the first, and produces a decision
 * no operator can reproduce. "Why did this request cost fifteen micros and not
 * two" has to have an answer, and "a small model thought it looked like
 * reasoning" is not one.
 *
 * So the task is DECLARED. A request says what it is for, in a vocabulary the
 * host wrote, and a name nobody declared is a refusal rather than a guess.
 *
 * ## Why the vocabulary is the host's
 *
 * An accounting product's tasks and a legal product's tasks have nothing in
 * common, and a closed enumeration in a library would be a list every deployment
 * has to work around. `config.ai.models.tasks` is where a host says
 * `invoice_extraction` needs `vision`, or that `contract_review` needs
 * `reasoning` and `longContext`. The library never interprets those names: it
 * matches them against what the catalog claims, by string equality, so the two
 * halves of a host's own configuration have to agree with each other rather than
 * with us.
 *
 * ## Why an undeclared task refuses
 *
 * Falling back to the general default would route a request that asked for
 * something specific to whatever ranked first, at whatever that costs, and the
 * caller would get a confident answer from a model chosen for a different job.
 * A typo in a client's task name is the most likely way this happens, and a typo
 * that silently widens what a request may run on is exactly the class of failure
 * this package refuses everywhere else.
 */
import type { AIModelsConfig, AITaskDeclaration } from '../config/define_config.js'
import type { AiModelCapability } from '../config/model_catalog.js'
import type { AiOperationName } from './idempotency.js'
import { MAX_AI_TASK_NAME_CHARS } from '../config/constants.js'
import { clipName } from '../egress/model_text.js'

/**
 * The task a request declares.
 *
 * Published OPEN (§5D): the four below are the operation names this package
 * derives on its own, and everything else is a name the host invented. A host
 * switching on this reaches its own default branch for a task it does not know,
 * rather than a compile error, which is what lets a deployment add a task
 * without waiting for a release.
 */
export type AiTaskName = AiOperationName | (string & {})

/** The task a request resolved to, and what it demands of a model. */
export interface TaskRequirements {
  /** The task name, either the one the request declared or the operation's own. */
  readonly task: AiTaskName
  /** Capabilities a candidate model must declare. Empty is a real answer. */
  readonly requires: readonly AiModelCapability[]
  /**
   * Whether a host declaration produced this, or it is the operation's default.
   *
   * It rides along because the two are different things to see in an audit row:
   * a request that ran under a declared task ran under rules somebody wrote, and
   * one that ran under the default ran under none.
   */
  readonly declared: boolean
}

/** Why a task could not be resolved. Open, like every refusal vocabulary here. */
export type TaskRejectReason = 'malformed_task' | 'unknown_task' | (string & {})

/**
 * The brand. Not exported, so no module but this one can name the key.
 *
 * X7(c). `#route` used to take an early return when the deployment declares no catalog: it asked
 * the registry for a provider, took `body.model ?? provider.defaultModel ?? ''`, and NEVER CALLED
 * this function. So a request that declared `task: "invoice_extraction"` on a no-catalog
 * deployment was answered by whatever the registry handed back, and the client got a confident
 * answer from a model chosen for nothing in particular. Every argument in this module's own
 * docblock about why an undeclared task refuses applied to that path and none of it ran there.
 *
 * A type cannot make the registry grow a catalog. What it can do is make the early return
 * UNWRITABLE: `#route` promises an `AdmittedTask`, this is the only function that produces one,
 * and a branch that skips it has nothing to return. The branch now calls this with
 * `models: undefined`, which refuses a declared task by this module's own rules and admits the
 * operation default for a request that declared none, so the 400 replaces the substitution and the
 * ordinary no-catalog request is untouched.
 */
declare const ADMITTED_TASK: unique symbol

/**
 * {@link TaskRequirements} that came out of {@link resolveTaskRequirements}, rather than an object
 * of the same shape somebody assembled. See {@link ADMITTED_TASK} for what that buys.
 *
 * An INTERSECTION and not an interface extending the shape, which is the spelling the rest of this
 * package uses for the same reason: a cast from the bare shape to an extending interface is
 * `TS2352`, "neither type sufficiently overlaps", and the only way past it is `as unknown as`,
 * which is the laundered form every brand scan here forbids. The mint has to be a cast at all
 * because the brand is a type-only declaration, so writing the key as a property is a
 * `ReferenceError` at runtime; `audit_anchor.ts` records learning that by doing it.
 */
export type AdmittedTask = { readonly [ADMITTED_TASK]: true } & TaskRequirements

/** What came of resolving the task. A union, so a caller cannot read requirements off a refusal. */
export type TaskResolution =
  | { readonly ok: true; readonly requirements: AdmittedTask }
  | { readonly ok: false; readonly reason: TaskRejectReason; readonly detail: string }

/**
 * Resolve what this request is for.
 *
 * A request that says nothing gets the operation's own name as its task, which
 * is the behaviour every deployment had before tasks existed: no extra
 * requirement, and every model that could serve the operation still can. A host
 * that declares a task under that same name is opting the whole operation into a
 * requirement, which is the honest way to say "every chat here needs tools".
 */
export function resolveTaskRequirements(options: {
  /** What the request said, straight off the wire and not yet believed. */
  readonly declared: unknown
  /** The operation, which names the default task. */
  readonly op: AiOperationName
  readonly models: AIModelsConfig | undefined
}): TaskResolution {
  const { declared, op, models } = options
  const tasks = models?.tasks

  if (declared === undefined || declared === null) {
    // The operation's own name. A host that declared a task called `chat` is
    // stating what every chat request needs; one that declared none is stating
    // nothing, and nothing is what gets required.
    const fromHost = declaredTask(tasks, op)
    return admit(op, fromHost, fromHost !== undefined)
  }

  if (typeof declared !== 'string' || declared.length === 0) {
    return refuse('malformed_task', 'task, when present, must be a non-empty string')
  }
  if (declared.length > MAX_AI_TASK_NAME_CHARS) {
    return refuse(
      'malformed_task',
      `task must be at most ${MAX_AI_TASK_NAME_CHARS} characters; a name longer than that is not ` +
        `a task, and matching it against a declaration would be work done on a caller's behalf`
    )
  }

  const fromHost = declaredTask(tasks, declared)
  if (fromHost === undefined) {
    // Named but undeclared. Not the default, deliberately: a request that asked
    // for something specific and quietly got the general answer is worse than a
    // refusal, because it comes back looking like an answer.
    return refuse(
      'unknown_task',
      `this deployment declares no task "${clip(declared)}"; declare it in ` +
        `config.ai.models.tasks or leave the field out to run the ${op} default`
    )
  }
  return admit(declared, fromHost, true)
}

/**
 * What the host declared under this name, and nothing it merely inherited.
 *
 * The name is a caller's string and the vocabulary is a plain object, so a plain
 * index lookup answers for the whole prototype chain: `task: "constructor"` comes
 * back as a function and `task: "toString"` as one too, both of them `!==
 * undefined`, and either would be admitted as a declared task that no host ever
 * wrote. `__proto__` is worse, since it answers with an object whose `requires`
 * reads `undefined` and therefore lands as a clean empty requirement.
 *
 * The bug is not that those route anywhere interesting. It is that the one
 * promise this module makes, that an undeclared name refuses, would have had a
 * handful of exceptions nobody declared. Same reason the stop-reason tables are
 * `Map`s rather than object literals.
 */
function declaredTask(
  tasks: Readonly<Record<string, AITaskDeclaration>> | undefined,
  name: string
): AITaskDeclaration | undefined {
  if (tasks === undefined || !Object.hasOwn(tasks, name)) return undefined
  return tasks[name]
}

function admit(
  task: string,
  declaration: AITaskDeclaration | undefined,
  declared: boolean
): TaskResolution {
  return {
    ok: true,
    // Copied rather than referenced: what the router filters on must be what was
    // read here, not an array a host's config object can still be holding.
    //
    requirements: mintAdmittedTask({
      task,
      requires: [...(declaration?.requires ?? [])],
      declared,
    }),
  }
}

/**
 * The one mint of {@link AdmittedTask}, and the brand's whole mechanism is that this assertion has
 * no second site: the key is a module-private `unique symbol`, so outside this file the type is not
 * constructible at all, and inside it this is the only place that claims it.
 * `check-ai-admitted-task.mjs` holds both halves, since an assertion is exactly what a brand
 * cannot refuse.
 *
 * It is a FUNCTION taking the bare shape rather than a cast written at the call, which is the same
 * arrangement `audit_anchor.ts` uses and for a reason the compiler insists on: casting a fresh
 * object literal straight to the intersection is `TS2352`, because the literal's inferred type has
 * no overlap with the branded half, while a parameter already typed `TaskRequirements` does. The
 * alternative is `as unknown as`, which is the laundered form every brand scan here forbids.
 */
function mintAdmittedTask(shape: TaskRequirements): AdmittedTask {
  return shape as AdmittedTask
}

/** A caller-supplied name, bounded before it reaches a message an operator reads. */
function clip(value: string): string {
  return clipName(value, MAX_AI_TASK_NAME_CHARS)
}

function refuse(reason: TaskRejectReason, detail: string): TaskResolution {
  return { ok: false, reason, detail }
}
