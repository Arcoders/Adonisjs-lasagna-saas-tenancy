import { assertNever } from '../../sdk/assert_never.js'
import { PLUGIN_PERMISSION_KINDS, type PluginPermission } from '../plugin_permissions.js'
import type { PluginGrants } from '../../types/plugin_capabilities.js'

/**
 * PLT-02's mechanism: the one table that says, for every permission a plugin can declare, what
 * declaring it does.
 *
 * WHAT THIS REPLACES IS A SENTENCE AND NOT A BRANCH. `plugin_permissions.ts` opened with
 * "Declaration is DISCLOSURE, not enforcement" and then named, as the containment that made the
 * disclosure safe, "an untrusted plugin is routed to a read-only DB connection whether or not it
 * declared `db:write`". That was the inertest of the four links `10-platform.md` section 2 measures:
 * the routing it pointed at read a predicate whose scope had zero call sites in any `src/`, so the
 * file offered as its reason for not enforcing a permission a control that never fired. PLT-01 made
 * that routing real, and PLT-02 is what makes the declaration decide it. Per discipline rule 10 the
 * sentence is deleted rather than corrected.
 *
 * THE FOUR MEMBERS ENFORCE IN THREE DIFFERENT PLACES, which is the measurement that gives this table
 * its shape. PLT-02 reads as though a permission were one kind of thing, a grant the mint folds in,
 * and three of the four are not.
 *
 * `db_write` is the only INVOCATION permission. It is the `tenantPlane` of the capability PLT-01
 * mints, so declaring it is what lets a trusted plugin's queries reach the writable connection, and
 * withholding it routes them to the SELECT-only clone whatever the allowlist says.
 *
 * `scheduler` and `data_change` are REGISTRATION permissions. Their seams are not invoked inside a
 * capability at all: a tick runs with no request and a subscriber runs after a commit, so there is no
 * invocation whose posture could carry them. What a declaration buys there is the right to register
 * the seam, and {@link assertSeamPermitted} is the choke, so a plugin that registers a schedule or a
 * subscription it never disclosed fails the boot.
 *
 * `network_external` is UNMEDIATED and that is the arm that decides whether this construct is honest.
 * Sol mediates a plugin's egress by no mechanism in this package: a plugin runs in this process and
 * holds its sockets, and what contains it is the worker's network policy, a deployment artefact
 * nothing here reads. An arm that silently granted nothing would be the R4 shape this bundle is named
 * after arriving inside the invariant written to remove it, so the row carries `at: 'unmediated'` with
 * its reason and {@link unmediatedPermissions} is what makes the count a ratchet that only shrinks.
 *
 * AND THE RESIDUE RUNS THE OTHER WAY TOO, which PLT-02's own "nothing can be granted that was not
 * declared" does not admit. The capability carries three grants and the vocabulary has four
 * permissions, and they meet in exactly one place: no permission names `hostSingletons` or
 * `sensitiveCapabilities`, so for those two the allowlist alone opens the gate, exactly as it did
 * before this invariant. That is declared rather than hidden. {@link undeclaredGrants} derives the
 * set from this table and its count is the second ratchet. Closing it means a wider permission
 * vocabulary, which breaks every satellite manifest, and that is a decision this wave does not own.
 *
 * WHY THE TABLE IS KEYED ON THE ARRAY AND NOT ON THE UNION. Discipline rule 12 keeps a total map on
 * the closed `as const` array because that is where the vocabulary lives, and the `satisfies` below is
 * what makes a kind added to {@link PLUGIN_PERMISSION_KINDS} with no row a compile error here, which
 * is PLT-02's stated mutant. The other direction, a member added to the `PluginPermission` union and
 * not to the array, is held by the completeness assertion in `plugin_permissions.ts`, because
 * `satisfies ReadonlyArray<PluginPermission['kind']>` is a SUBSET check and proved nothing about it.
 */
export type PluginPermissionKind = (typeof PLUGIN_PERMISSION_KINDS)[number]

/** A grant the capability PLT-01 mints carries, which is every member of it but the identity. */
export type PluginGrantMember = keyof Omit<PluginGrants, 'plugin'>

/**
 * Where one permission is enforced, as a closed three-member vocabulary.
 *
 * The three arms are three different acts at three different times, and collapsing them is what the
 * frozen file did when it called all four of them disclosure.
 */
export type PermissionEnforcement =
  /** Declaring it opens a grant on the capability every invocation of this plugin holds. */
  | { readonly at: 'invocation'; readonly grant: PluginGrantMember }
  /** Declaring it is what admits a registration at this seam, held at boot. */
  | { readonly at: 'registration'; readonly seam: string }
  /** Sol does not mediate it. The row says what does, and the count is a ratchet. */
  | { readonly at: 'unmediated'; readonly why: string }

/**
 * The table. One row per permission kind, held total by the compiler.
 *
 * `satisfies` rather than an annotation, because the literals are what the two derived types below
 * read: {@link PermissionGatedSeam} is the set of seams this table gates and nothing else, so a
 * caller of {@link assertSeamPermitted} cannot name a seam no permission covers, and a seam that
 * needs a gate gets its name by acquiring a row here.
 */
// @sol-invariant PLT-02 record
export const PLUGIN_PERMISSION_ENFORCEMENT = {
  scheduler: { at: 'registration', seam: 'schedule' },
  data_change: { at: 'registration', seam: 'dataChange' },
  network_external: {
    at: 'unmediated',
    why:
      'sol mediates no egress for plugin code. A plugin runs in this process and holds its sockets, ' +
      'so nothing in this package stands between it and a host outside the cluster. The container ' +
      'network policy is the containment, it is a deployment artefact sol cannot read, and that is ' +
      'why the doctor reports the declaration and claims nothing about it.',
  },
  db_write: { at: 'invocation', grant: 'tenantPlane' },
} as const satisfies Record<PluginPermissionKind, PermissionEnforcement>
// @sol-invariant-end PLT-02

type EnforcementRow = (typeof PLUGIN_PERMISSION_ENFORCEMENT)[PluginPermissionKind]

/**
 * The seams a permission gates, derived from the table rather than listed beside it.
 *
 * This is the forcing half of the registration arm. A second list would be a second declaration of
 * the same relation, and the day the two disagreed the choke would be gating a seam nothing declared.
 * Here the type IS the table's registration rows, so there is nothing to disagree with, and a new
 * gated seam cannot be passed to the choke until it has a row.
 */
export type PermissionGatedSeam = Extract<EnforcementRow, { at: 'registration' }>['seam']

/** The grants a permission declares, derived the same way. Read by {@link undeclaredGrants}. */
export type DeclaredGrantMember = Extract<EnforcementRow, { at: 'invocation' }>['grant']

/**
 * The scope a declared permission carries, or `null` when it carries none.
 *
 * `data_change` is the one kind whose payload is part of what it discloses: `permission.dataChange`
 * names models, and a subscription reaching a model the declaration does not name observes writes
 * nobody consented to. So the payload is enforced as well as the kind, and this function is where a
 * new permission has to decide whether it has one. The `switch` is closed over the union with
 * `assertNever` in the default, which is the exhaustiveness the serializer next door already proves
 * works on this type.
 */
export function declaredScope(permission: PluginPermission): readonly string[] | null {
  switch (permission.kind) {
    case 'data_change':
      return permission.models
    case 'scheduler':
    case 'network_external':
    case 'db_write':
      return null
    default:
      return assertNever(permission, 'plugin permission scope')
  }
}

/** The kinds whose row gates `seam`. Derived, so it is never a list that can go stale. */
export function permissionsGatingSeam(seam: PermissionGatedSeam): readonly PluginPermissionKind[] {
  return PLUGIN_PERMISSION_KINDS.filter((kind) => {
    const row = PLUGIN_PERMISSION_ENFORCEMENT[kind]
    return row.at === 'registration' && row.seam === seam
  })
}

/** The kinds whose row opens `member`. Empty means no permission declares that grant. */
export function permissionsDeclaringGrant(
  member: PluginGrantMember
): readonly PluginPermissionKind[] {
  return PLUGIN_PERMISSION_KINDS.filter((kind) => {
    const row = PLUGIN_PERMISSION_ENFORCEMENT[kind]
    return row.at === 'invocation' && row.grant === member
  })
}

/**
 * The permissions sol does not mediate at all, each with the reason its row carries.
 *
 * The count is a ratchet held by `scripts/check-plugin-permissions.mjs` in BOTH directions: a fifth
 * unmediated permission is red, and mediating one of these without lowering the ceiling is red too. A
 * declaration that grants nothing is not a defect by itself; a declaration that grants nothing and
 * says so nowhere is the defect, and this is where it is said.
 */
export function unmediatedPermissions(): readonly { kind: PluginPermissionKind; why: string }[] {
  const out: { kind: PluginPermissionKind; why: string }[] = []
  for (const kind of PLUGIN_PERMISSION_KINDS) {
    const row = PLUGIN_PERMISSION_ENFORCEMENT[kind]
    if (row.at === 'unmediated') out.push({ kind, why: row.why })
  }
  return out
}

/**
 * The grants no permission declares, so the allowlist alone opens them.
 *
 * The other half of the honesty bound, and the direction PLT-02's statement does not cover. Its count
 * is the second ratchet, for the same reason as the first: two of the three things a capability grants
 * are opened by trust with nothing disclosed about them, which was true before this invariant and is
 * still true after it, and the only thing that changed is that it is now counted.
 */
export function undeclaredGrants(): readonly PluginGrantMember[] {
  return PLUGIN_GRANT_MEMBERS.filter((member) => permissionsDeclaringGrant(member).length === 0)
}

/**
 * Every grant the capability carries, as the closed array the two ratchets iterate.
 *
 * Keyed as a map rather than written as a list, so the compiler holds it against
 * {@link PluginGrantMember}: a fourth grant added to `PluginGrants` is a missing-property error here
 * as well as at the mint, which is the second site PLT-01's own annotation rule asks for.
 */
const GRANT_MEMBER_SET: Record<PluginGrantMember, true> = {
  tenantPlane: true,
  hostSingletons: true,
  sensitiveCapabilities: true,
}

export const PLUGIN_GRANT_MEMBERS = Object.keys(GRANT_MEMBER_SET) as readonly PluginGrantMember[]

/**
 * The value each grant takes when it is open and when it is contained, typed per member.
 *
 * ANNOTATED rather than `satisfies`, which is the opposite choice from the table above and is made
 * for the opposite reason: {@link grantOf} indexes this with a generic `K`, so what it needs out of a
 * row is `PluginGrants[K]` and not the literal. The annotation is also what makes a fourth grant a
 * compile error here, and what makes a row that names a value outside its member's own vocabulary one
 * too.
 */
const PLUGIN_GRANT_POSTURE: {
  readonly [K in PluginGrantMember]: {
    readonly contained: PluginGrants[K]
    readonly open: PluginGrants[K]
  }
} = {
  tenantPlane: { contained: 'read-only', open: 'read-write' },
  hostSingletons: { contained: 'denied', open: 'granted' },
  sensitiveCapabilities: { contained: 'denied', open: 'granted' },
}

/**
 * PLT-02's derivation for one grant: what this invocation gets, from the allowlist and the
 * declaration together.
 *
 * TRUST OPENS THE GATE AND THE DECLARATION DECIDES WHAT COMES THROUGH, which is the shape the two
 * invariants have together and is worth stating as one sentence because neither block says it. An
 * untrusted plugin is contained whatever it declared, which is PLT-01 and is why a declaration can
 * never be an escalation. A trusted plugin gets a grant only if a permission that opens it is in its
 * declared set, which is PLT-02.
 *
 * THE THIRD BRANCH IS THE UNDECLARED GRANT AND IT RETURNS `open`. For `hostSingletons` and
 * `sensitiveCapabilities` no permission exists to declare, so requiring one would deny them to every
 * trusted plugin: the core-access funnel would refuse first-party satellites and the trust list would
 * grant nothing. That is why the branch opens rather than contains, and why the count is a ratchet
 * instead of a debt row with a date: what closes it is a wider vocabulary and not a repair.
 */
export function grantOf<K extends PluginGrantMember>(
  member: K,
  trusted: boolean,
  declared: readonly PluginPermission[]
): PluginGrants[K] {
  const posture = PLUGIN_GRANT_POSTURE[member]
  if (!trusted) return posture.contained
  const declaring = permissionsDeclaringGrant(member)
  if (declaring.length === 0) return posture.open
  const held = declaring.some((kind) => declared.some((permission) => permission.kind === kind))
  return held ? posture.open : posture.contained
}

/**
 * The boot-time choke for a REGISTRATION permission: a seam a plugin never disclosed is refused.
 *
 * Throws rather than warning, which is `define_plugin.ts`'s own posture for every section failure and
 * the reason a half-loaded plugin cannot exist here: the caller wraps this in `PluginBootException`
 * with the phase, so the deploy aborts naming the plugin, the seam and the permission it owes.
 *
 * THE PAYLOAD IS CHECKED AND NOT ONLY THE KIND. `permission.dataChange('users')` discloses writes to
 * one model, and a subscription with `models` omitted observes every model's writes, which is the
 * disclosure gap PLT-02 exists to close reappearing inside the declaration itself. So a registration
 * whose permission carries a scope must carry one too, and it must be a subset. An absent scope is
 * refused rather than widened, because "all models" is not a thing this vocabulary can disclose:
 * `parsePluginPermission` rejects `data_change` with no models in those words.
 */
export function assertSeamPermitted(
  seam: PermissionGatedSeam,
  plugin: string,
  declared: readonly PluginPermission[],
  scope?: readonly string[] | undefined
): void {
  const gating = permissionsGatingSeam(seam)
  if (gating.length === 0) {
    // Unreachable under `PermissionGatedSeam`, which is derived from the table's own registration
    // rows, and a throw rather than a return because the alternative is admitting a registration no
    // permission covers. A refusal that cannot fire costs nothing; the inverse costs the invariant.
    throw new Error(
      `plugin "${plugin}": no declared permission gates the "${seam}" seam, so sol cannot tell ` +
        'whether this registration was disclosed. Refusing it (fail-closed).'
    )
  }
  const held = declared.filter((permission) => gating.includes(permission.kind))
  if (held.length === 0) {
    throw new Error(
      `plugin "${plugin}" registers a "${seam}" seam without declaring ${gating
        .map((kind) => `\`permission.${kind}\``)
        .join(' or ')}. Declare it in the plugin's \`permissions\` section and in ` +
        'package.json#lasagnaSatellite.permissions, so the operator consents to it at install.'
    )
  }
  for (const permission of held) {
    const allowed = declaredScope(permission)
    if (allowed === null) continue
    if (scope === undefined) {
      throw new Error(
        `plugin "${plugin}" registers a "${seam}" seam with no scope while its ` +
          `\`${permission.kind}\` permission declares ${allowed.join(', ')}. An unscoped ` +
          'registration reaches everything, which is wider than what the operator consented to.'
      )
    }
    const undisclosed = scope.filter((entry) => !allowed.includes(entry))
    if (undisclosed.length > 0) {
      throw new Error(
        `plugin "${plugin}" registers a "${seam}" seam reaching ${undisclosed.join(', ')}, which ` +
          `its \`${permission.kind}\` permission does not declare. It declares ` +
          `${allowed.join(', ')}.`
      )
    }
  }
}
