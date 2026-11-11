// The shared shape behind every "this run declared X mandatory" env gate.
//
// Three of these now exist (`REQUIRE_REAL_PG`, `REQUIRE_FAULT_INFRA`,
// `REQUIRE_EVAL_SET`) and they were on their way to being three copies of the same
// twelve lines, differing only in a noun. They guard the identical failure, and it
// is the most expensive kind there is: a tier self-skips when its dependency is
// missing, so a runner without that dependency reports the tier PASSING while
// verifying nothing. Green is not the same as verified.
//
// So the policy is built once here and each env var names an instance. The callers
// keep their own module and their own exported names, because a spec that wants to
// say WHICH dependency was missing should read as `failLoudIfRealPgRequired(...)`,
// not as a generic call with a string argument.
//
// Boot-safe by construction: this reads one env var and imports nothing. It is on
// the eager barrel's graph, and `behavior_boot_safety.spec.ts` walks that graph.
//
// A reminder that belongs next to the factory: this helper is the PER-SITE
// mechanism and only ever covers the sites that call it. The tier-wide property
// comes from `runIntegrationSuite`'s `requireNoSkips`, which fails a run if ANY
// test self-skipped for ANY reason and needs no per-spec wiring.

/** One env-gated "the run declared this mandatory" policy. */
export interface RequiredRunPolicy {
  /** True when the job set the env var to `1` or `true`. */
  required(): boolean
  /**
   * Throw the shared "refusing to pass by skipping" error when {@link required}
   * is set; a no-op otherwise, so a local run without the dependency still
   * self-skips. `detail` names the concrete reason the proof cannot run.
   */
  failLoudIfRequired(detail: string): void
}

export interface RequiredRunCopy {
  /** What cannot run, in the failure's own words ("real-Postgres proof"). */
  proof: string
  /** Why a skip is not acceptable here. A full sentence, ending in a period. */
  because: string
}

/**
 * Build the policy for one env var. `copy` is the only thing that differs between
 * instances, and it is required rather than defaulted: a generic message would let
 * a fourth gate ship without anyone deciding what its skip actually costs.
 */
export function requiredRun(envVar: string, copy: RequiredRunCopy): RequiredRunPolicy {
  function required(): boolean {
    const v = process.env[envVar]
    return v === '1' || v === 'true'
  }
  return {
    required,
    failLoudIfRequired(detail: string): void {
      if (!required()) return
      throw new Error(
        `${envVar} is set, but a ${copy.proof} cannot run: ${detail}. ` +
          `${copy.because} Refusing to pass by skipping.`
      )
    },
  }
}
