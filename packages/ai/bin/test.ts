import { runUnitSuite } from '../../sol/tests/helpers/runner_entries.js'
import { installTestPrincipalMacKey } from '../tests/helpers/principal_mac_key.js'

// Unit specs (no-DB, source harness). The globs and the Japa config come from sol's carried harness
// so every satellite's unit runner is one line; see runUnitSuite.
//
// THE `docs` TIER IS NAMED OUT AND THE REASON IS NOT THIS PACKAGE'S. Its twelve specs read
// `docs/guides/satellites/ai*.md` and `docs/reference/exceptions.md` at the repository root, and that
// documentation tree is wave 2's work for sol as much as for this satellite: there is one page under
// `docs/reference/` here and nothing under `docs/guides/`, which is why `check-docs-code.mjs` sits in
// the guard register as red by design. The seven AI pages are 316 KB of the frozen monorepo's
// `docs/`, and the kernel's exceptions reference that `ai_error_codes_documented.spec.ts` reads is
// sol's page rather than this package's, so carrying them is a documentation-tree wave and not a
// line in a test runner.
//
// It is named rather than deleted on purpose. A glob that quietly matches nothing is the failure this
// harness already refuses elsewhere, and the twelve specs are carried, typecheck and come back the
// day the tree does: delete this one option and they run.
// A7. The principal MAC derives under material a deployment stores, and the derivation throws
// rather than falling back to an unkeyed digest, so the runner installs material the way `boot`
// does. A spec that wants the refusal clears the keyring itself.
installTestPrincipalMacKey()

runUnitSuite({ withArchitecture: true, architectureTiers: ['boundaries', 'contracts'] })
