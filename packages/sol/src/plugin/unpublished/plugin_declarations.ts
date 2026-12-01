import type { PluginName } from '../../sdk/brands.js'
import type { PluginPermission } from '../plugin_permissions.js'

/**
 * What each plugin declared, so the mint can derive a posture from it.
 *
 * WHY THIS REGISTRY HAS TO EXIST, which is a constraint and not a preference. PLT-02 says the minting
 * function "reads the plugin's declared permission set", and the mint is reached through
 * `executeExtension`, whose options carry a {@link PluginName} and nothing else. The seams that call
 * the invoker, the authorizer registry, the hook registry and the macro installer, hold the name
 * because `define_plugin.ts` threads it; none of them holds the spec. So the declared set has to be
 * reachable from the name alone, and that is this map. Threading the permissions through every seam
 * instead was the alternative, and it puts the declaration on four signatures where one of them
 * forgetting it is a silent escalation.
 *
 * IT IS WRITTEN AT `definePlugin()` CALL TIME, WHICH IS MODULE LOAD, and that is earlier than boot on
 * purpose. `definePlugin` already mints the name there so a bad slug fails at import rather than at
 * boot, and the permissions are on the same spec object, so recording them in the same statement
 * means there is no window in which a plugin exists with a name and no declaration. A plugin that
 * never went through `definePlugin`, a hand-written provider, declares nothing and gets nothing: the
 * read below returns the empty set, which is the contained posture, so an unregistered name fails
 * closed rather than reading as fully granted.
 *
 * A SECOND DECLARATION UNDER ONE NAME IS REFUSED, and the reason is that the name is what the mint
 * keys on. Two plugins sharing a slug is already a collision the capability registry refuses for its
 * own keys; here it would mean the second declaration silently deciding the first plugin's
 * `tenantPlane`, in whichever module order the host happened to import them. An identical
 * re-declaration is a no-op, because a module evaluated twice under two specifiers is a thing the
 * loader does and not a conflict anybody wrote.
 */
const declarations = new Map<string, readonly PluginPermission[]>()

/** The canonical wire-ish form of a declared set, for the identical-re-declaration comparison. */
function fingerprint(permissions: readonly PluginPermission[]): string {
  return JSON.stringify(
    permissions
      .map((permission) =>
        permission.kind === 'data_change'
          ? [permission.kind, [...permission.models].sort()]
          : [permission.kind]
      )
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
  )
}

/**
 * Record what `plugin` declared. Called by `definePlugin` and by nothing else.
 *
 * Throws on a conflicting re-declaration, which is a module-load throw and therefore an import that
 * fails rather than a boot that half succeeds. It carries no `PluginBootException`, because at module
 * load there is no phase to attribute it to and `definePlugin`'s own name minting throws bare there
 * too.
 */
export function declarePluginPermissions(
  plugin: PluginName,
  permissions: readonly PluginPermission[]
): void {
  const existing = declarations.get(plugin)
  if (existing !== undefined && fingerprint(existing) !== fingerprint(permissions)) {
    throw new Error(
      `two plugins are registered as "${plugin}" with different \`permissions\` sections. The name ` +
        'is what the capability mint keys on, so the second declaration would decide the first ' +
        "plugin's database posture. Give them distinct `definePlugin({ name })` slugs."
    )
  }
  declarations.set(plugin, permissions)
}

/**
 * What `plugin` declared, or the empty set when nothing declared for that name.
 *
 * The empty set is the contained posture under {@link grantOf}, so this read is total and fail-closed
 * and has no absent case for a caller to interpret. That is the half `10-platform.md` section 2's
 * second defect got wrong: `untrustedActive()` folded "I have no record" into "trusted".
 */
export function declaredPluginPermissions(plugin: PluginName): readonly PluginPermission[] {
  return declarations.get(plugin) ?? []
}

/**
 * Every name that declared something, for the doctor and for the specs.
 *
 * Exposed so PLT-03 can report the deployed declaration set from the code side rather than from the
 * manifests the command already reads, which are two different places and the reason
 * `check-plugin-permissions.mjs` holds them against each other.
 */
export function declaredPlugins(): readonly string[] {
  return [...declarations.keys()]
}

/**
 * Forget every declaration. For specs only, and named so that is unmistakable.
 *
 * A module-level map outlives a test, and two specs declaring the same slug with different sets would
 * otherwise hit the refusal above and fail for a reason that has nothing to do with either of them.
 */
export function resetPluginDeclarationsForTest(): void {
  declarations.clear()
}
