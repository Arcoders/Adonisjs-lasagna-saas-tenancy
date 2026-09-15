/**
 * CTR-05's third residue, expected to compile GREEN: a body that receives its run,
 * ignores it, and completes with a run captured from an enclosing invocation. Under the
 * "one object" decision this also carries another invocation's CAPABILITY, so the
 * residue the block already names for the signal now leaks trust as well.
 */
import type { PluginName } from '@old-core/sdk/brands.js'
import type { WriteHandle } from '../shared/services_internal.js'
import { runExtension, type ExtensionRun } from '../variant_b/run_extension.js'

declare const owner: PluginName
declare const handle: WriteHandle

let captured: ExtensionRun | undefined

export async function outer(): Promise<number> {
  return runExtension(
    async (run) => {
      captured = run
      return run.complete(1)
    },
    { label: 'outer', timeoutMs: 10, plugin: owner, trust: 'trusted', handle }
  )
}

export async function inner(): Promise<number> {
  return runExtension(
    async (_run) => {
      if (!captured) throw new Error('no captured run')
      // Compiles: `complete` is called on a run this body did not receive, and `captured.caps`
      // is a trusted plugin's capability now held inside an untrusted invocation.
      void captured.caps
      return captured.complete(2)
    },
    { label: 'inner', timeoutMs: 10, plugin: owner, trust: 'untrusted', handle }
  )
}
