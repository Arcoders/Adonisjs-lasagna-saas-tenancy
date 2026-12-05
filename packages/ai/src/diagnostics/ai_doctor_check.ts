import type { DoctorCheck, DoctorContext, DiagnosisIssue } from '@adonisjs-lasagna/sol/health'

/**
 * A doctor check in this package: one that always reports issues and never abstains.
 *
 * ## WHY THIS TYPE EXISTS, WHICH IS A STATEMENT AND NOT A CONVENIENCE
 *
 * The kernel's HLT-02 widened `DoctorCheck.run` to
 * `DiagnosisIssue[] | DoctorInconclusive`, so a check can now say that its subject is ABSENT on
 * this host or that it COULD NOT BE READ, rather than returning the empty issue list that also
 * means "I looked and everything is fine". That widening is additive, so none of the nineteen
 * checks in this package had to change, and the kernel's own `replica_lag_check` is the first
 * consumer of the new arm.
 *
 * What the widening does change is what a CALLER sees. Each factory below is annotated
 * `): DoctorCheck`, so the declared return type is what a spec reads, and a spec reading `.map(...)`
 * off `await check.run(ctx)` stops compiling against a union. Fourteen spec files in this package
 * were in that position.
 *
 * The cheap answer was a cast at every call site, and it is the wrong one twice over: it would make
 * "read an abstention as an empty list" the default in every assertion here, which is precisely the
 * fold HLT-02 removes, and it would spread a kernel change across fourteen test files that have no
 * opinion about it.
 *
 * **So the narrowing is declared ONCE, as a fact about this package: no check here abstains yet.**
 * It is still a `DoctorCheck`, so the kernel holds every one of them against its contract, and the
 * day a check here does need to abstain, its own factory returns `DoctorCheck` instead and only its
 * specs have to decide what they do with the other arm. That is the ordering this design asks for:
 * the narrow claim is the one written down, and widening it is a visible edit.
 */
export interface AiDoctorCheck extends Omit<DoctorCheck, 'run'> {
  run(ctx: DoctorContext): Promise<DiagnosisIssue[]> | DiagnosisIssue[]
}

/**
 * A compile-time statement that the narrowing IS a narrowing.
 *
 * `Omit` is what makes `run` unambiguous, and it has to be: the obvious spelling,
 * `DoctorCheck & { run(...) }`, makes `run` an OVERLOADED method rather than a narrower one, and
 * TypeScript resolves an intersection's overloads in declaration order, so the kernel's wide
 * signature won and every one of the fourteen specs stayed red. It typechecked and did nothing,
 * which is the shape this repository is named after.
 *
 * The cost of `Omit` is that this type no longer structurally carries the kernel's `run`, so a
 * change to the kernel's contract would be caught at `register()` and nowhere else. This line is
 * the cheaper witness: if `AiDoctorCheck` ever stops being a `DoctorCheck`, THIS fails, with a name
 * that says why, rather than nineteen call sites failing with an assignability error each.
 */
type AiDoctorCheckConformsToKernel = AiDoctorCheck extends DoctorCheck ? true : never
const _conforms: AiDoctorCheckConformsToKernel = true
void _conforms
