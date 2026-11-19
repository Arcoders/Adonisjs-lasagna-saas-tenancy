import { installAiPrincipalMacKeyring } from '../../src/audit/audit_seam.js'
import {
  AI_PRINCIPAL_HASH_VERSION,
  AI_PRINCIPAL_HASH_VERSIONS,
} from '../../src/audit/audit_seam.js'

/**
 * The key material the unit suite derives principal MACs under.
 *
 * ## Why the suite has to install one at all
 *
 * A7's version 2 is an HMAC under material a deployment stores, and the derivation THROWS rather
 * than falling back to an unkeyed digest when none is installed. That is the invariant and it is
 * not relaxed for tests: 200 specs went red on the commit that introduced it, every one of them
 * because it derived a digest in a process where no provider had booted, which is exactly what a
 * misconfigured deployment looks like. So the runner installs material the way `boot` does, and a
 * spec that wants the REFUSAL clears the keyring itself.
 *
 * ## Why it is not a random value
 *
 * A fixed string, so a digest a spec computes twice in one run is the same digest, and so a
 * failure is reproducible across runs. It is not a secret: it protects nothing in a test process,
 * and it names itself so a grep for it in a deployment finds the mistake.
 */
export const TEST_PRINCIPAL_MAC_MATERIAL = 'test-only-principal-mac-material-not-a-secret'

/**
 * Install material for every keyed version, as a booted provider would.
 *
 * EVERY version rather than just the current one, because `principalMacSelectors` derives one
 * selector per live derivation: a keyring holding only the current version would make every
 * erasure spec pass for the wrong reason, deriving a short list it never noticed was short.
 */
export function installTestPrincipalMacKey(): void {
  const keyring: Record<number, string> = {}
  for (const version of AI_PRINCIPAL_HASH_VERSIONS) {
    keyring[version] = `${TEST_PRINCIPAL_MAC_MATERIAL}:v${version}`
  }
  installAiPrincipalMacKeyring(keyring)
}

/** The current version, re-exported so a spec names one import rather than two. */
export const TEST_PRINCIPAL_HASH_VERSION = AI_PRINCIPAL_HASH_VERSION
