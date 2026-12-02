import { isImmutableTable } from '../audit/immutable_tables.js'
import { getConfig } from '../config.js'
import type { TenantNullMeaning } from '../types/tenant_null.js'
import { PLANE_ROW_SCOPE } from './plane_row_scope.js'
import { PLATFORM_DESIGNATED_ROLES, PLATFORM_SESSION_RELATIONS } from './platform_read_functions.js'
import type { SharedPlaneRelation } from './shared_plane_relation.js'
import {
  deriveSharedPlaneRelations,
  sharedPlaneRelations,
} from './unpublished/shared_plane_relations.js'

/**
 * ISO-13's renderer: the one place a shared-plane relation's row policies and the plane's own check
 * functions are written as SQL.
 *
 * `06-isolation.md`'s ISO-13 is an engine invariant, and this module is what puts it in a host's
 * database. Two things come out of here. The central-plane objects, which are the six functions every
 * platform policy calls and the designated-role set the third of them reads, created once per
 * PostgreSQL host by sol's own migration. And a relation's policies, rendered from its model's own
 * declarations, which every satellite emits in the migration that creates the relation.
 *
 * WHY A RENDERER AND NOT A STUB THE HOST EDITS. The frozen monorepo's backoffice stub looped over a
 * hand-written `TABLES` array and told the host to edit it, which ISO-09 calls the axis declared
 * twice that ISO-05 exists to prevent: the model already says which relations are per-tenant and
 * which column says whose row it is, so a second list is a second answer that can only ever be
 * shorter. Rendering from the declaration means a relation gets its policy from the same fact the
 * probe checks it against, and ISO-09's boot guard compares the catalog against THIS output rather
 * than against a reviewer's memory of it.
 *
 * WHAT A READER SHOULD NOT EXPECT TO FIND HERE. The tenant setting is still named in each tenant
 * policy's qualifier rather than hidden behind a function of its own. Section 7's decision 7 was
 * answered in its platform half only, on 2026-09-16: the platform claim's name lives in one database
 * body, which is `sol_platform_claim`, and the tenant half stays open as written. So this renderer
 * spells `current_setting('app.backoffice_tenant_id', true)` into every tenant policy, which is the
 * repetition that decision acknowledges and which `guard.rls_guc_name` reads back out of the catalog
 * field by field.
 *
 * EVERY NAME IN EVERY FUNCTION BODY IS QUALIFIED AND EVERY PATH IS PINNED, which is not a style rule
 * but the difference between two mutants the review ran. With the path pinned to `pg_catalog,
 * pg_temp` and every name qualified, a temporary table shadowing the ledger forges nothing [N19] and
 * an operator the runtime role defines in a schema it owns cannot answer the grant check [N19b].
 * Written unqualified under a path that places the temporary schema after `pg_catalog`, the same
 * table forges a session and the fleet is read while the real ledger holds no row for it [M7a]; with
 * no `SET` clause at all, a planted operator answers the grant check and a session without the
 * relation's grant reads the fleet [M7b]. The scan `check-rls-scope-choke.mjs` reads this module's
 * output for exactly those two properties.
 *
 * THE CHECK IS WRAPPED IN A SCALAR SUBQUERY WITH LITERAL ARGUMENTS, and that is measured rather than
 * stylistic. PostgreSQL plans `(SELECT f('a', 'b'))` as an `InitPlan` evaluated once per statement:
 * over 20,003 rows the wrapped form called the function twice, once for the mint's assert and once
 * for the statement, while the same policy written as a bare call, or wrapped around an argument that
 * reads the row, called it 20,004 times [P1]. So the wrapping and the literal arguments are part of
 * the mechanism, and the scan holds both.
 */

// @sol-invariant ISO-14 record
// ISO-14's record on the engine side: the meanings are a closed array and this object is total over
// it, so a declaration the vocabulary does not carry has no policy to render and does not compile.
// The anchor was declared debt until `036983a` because this file did not exist; it does now.
/**
 * The tenant policy's predicate, one arm per ISO-14 meaning, total and with no default.
 *
 * THIS RECORD IS WHY ISO-14 LANDS BEFORE THIS RENDERER, in `06-isolation.md` section 4's own words:
 * "the renderer is a `Record` over its meanings". A fourth meaning added to `TENANT_NULL_MEANINGS`
 * fails this object in the same build, so there is no spelling in which a relation's declaration has
 * no policy to go with it.
 *
 * TWO OF THE THREE ARMS PRODUCE THE SAME SQL AND THAT IS A FACT RATHER THAN A DUPLICATION. Under
 * `not-null` the column cannot be null, so an equality against the setting is the whole predicate.
 * Under `unattributed` the column CAN be null and a null row belongs to no tenant, so the same
 * equality is still right for the tenant: `NULL = 'x'` is NULL, which selects no row, and that is
 * precisely the intent. Where the two part company is the platform WRITE policies, which only
 * `unattributed` gets, so collapsing the two arms into one would lose the distinction this renderer
 * reads three lines further down. Under `shared-default` a null row is a default every tenant reads,
 * so the predicate admits it explicitly.
 */
const TENANT_POLICY_PREDICATE: Record<TenantNullMeaning, (column: string, guc: string) => string> =
  {
    'not-null': (column, guc) => `(${quoteIdent(column)})::text = ${settingClaim(guc)}`,
    'unattributed': (column, guc) => `(${quoteIdent(column)})::text = ${settingClaim(guc)}`,
    'shared-default': (column, guc) =>
      `((${quoteIdent(column)})::text = ${settingClaim(guc)} OR ${quoteIdent(column)} IS NULL)`,
  }
// @sol-invariant-end ISO-14

/** The policy names this renderer creates, so the drop path and the boot guard name the same six. */
export const PLANE_POLICY_NAMES = {
  tenant: 'sol_tenant_isolation',
  platformRead: 'sol_platform_read',
  platformInsert: 'sol_platform_unattributed_insert',
  platformDelete: 'sol_platform_unattributed_delete',
  ownerRead: 'sol_owner_read',
  ownerAppend: 'sol_owner_append',
} as const

/**
 * Every statement ISO-13's central-plane migration issues, in order.
 *
 * It takes the central schema rather than reading the configuration, so a spec can render for a
 * schema no host has and so the one configuration read stays at the migration's own call site, which
 * is ISO-10's rule: a template reads the name when it RUNS and never when `configure` wrote it.
 *
 * THESE OBJECTS LAND ON EVERY POSTGRESQL HOST, whatever it decided about the shared plane's backstop,
 * which is ISO-13's statement and the reason they are the central plane's and not the shared plane's.
 * A host that declined the row policies still has the functions, so a satellite's policy can name
 * them on a declined host as on a default one, and a host that later stops declining does not have to
 * create them retroactively.
 */
export function renderPlatformPlaneObjects(centralSchema: string): readonly string[] {
  const c = quoteIdent(centralSchema)
  const sessions = `${c}.${quoteIdent(PLATFORM_SESSION_RELATIONS[0])}`
  const closures = `${c}.${quoteIdent(PLATFORM_SESSION_RELATIONS[1])}`
  const designated = `${c}.${quoteIdent(PLATFORM_DESIGNATED_ROLES)}`

  return [
    // THE DESIGNATED SET, append-only and written by the provisioning connection alone. Its reason
    // for existing is the decision of 2026-09-18: a secret presented on any connection read every
    // tenant, so the read is now bound to a connection as well as to a session. What it is worth on a
    // host that has not narrowed its processes is nothing, which ISO-13's eighth weak place states,
    // and the seeding below is why that is the price rather than an oversight.
    `CREATE TABLE IF NOT EXISTS ${designated} (
       role_name     text NOT NULL,
       reason        text NOT NULL,
       designated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
       designated_by text NOT NULL DEFAULT current_user,
       withdrawn_at  timestamptz,
       withdrawn_by  text,
       CONSTRAINT sol_platform_designated_withdrawal_shape CHECK (
         (withdrawn_at IS NULL AND withdrawn_by IS NULL)
         OR (withdrawn_at IS NOT NULL AND withdrawn_by IS NOT NULL)
       )
     )`,

    // ONE LIVE ROW PER ROLE AND ANY NUMBER OF WITHDRAWN ONES, which is what makes the withdrawal a
    // record rather than a deletion: "who designated this role, who withdrew it and when" survives,
    // and the set still cannot say two things about one role at once [F6-R1, F6-R2, F6-R3].
    `CREATE UNIQUE INDEX IF NOT EXISTS sol_platform_designated_roles_live
       ON ${designated} (role_name) WHERE withdrawn_at IS NULL`,

    // Append-only enforced by the engine and not by the command that writes it. A `DELETE` would make
    // a withdrawal indistinguishable from a designation that never happened, and the owner is
    // included because the owner is who runs migrations and the point is that this relation's history
    // is evidence.
    `CREATE OR REPLACE FUNCTION ${c}.${quoteIdent('sol_platform_designated_no_delete')}()
     RETURNS trigger
     LANGUAGE plpgsql
     SECURITY DEFINER
     SET search_path = pg_catalog, pg_temp
     AS $sol$
     BEGIN
       RAISE EXCEPTION
         'sol: ${PLATFORM_DESIGNATED_ROLES} is append-only. Withdraw a role by setting withdrawn_at and withdrawn_by (node ace sol:platform:designate <role> --withdraw), which keeps who designated it and when.'
         USING ERRCODE = '42501';
     END
     $sol$`,
    `DROP TRIGGER IF EXISTS sol_platform_designated_no_delete ON ${designated}`,
    `CREATE TRIGGER sol_platform_designated_no_delete
       BEFORE DELETE OR TRUNCATE ON ${designated}
       FOR EACH STATEMENT EXECUTE FUNCTION ${c}.${quoteIdent('sol_platform_designated_no_delete')}()`,

    // The no-privilege end state, written out rather than assumed. `ALTER DEFAULT PRIVILEGES` on the
    // schema grants DML on a relation created after it, so a host that set one would otherwise leave
    // request-path code able to designate itself, which is the reason SCP-05's own ledger gives for
    // the same two statements.
    `REVOKE ALL ON ${designated} FROM PUBLIC`,

    // 1. THE CLAIM FUNCTION. The one body in the database that names the platform claim, which is
    // section 7's decision 7 in its platform half. `guard.rls_guc_name` reads this body at boot and
    // refuses when the name it finds is not the one `PLANE_ROW_SCOPE` carries.
    `CREATE OR REPLACE FUNCTION ${c}.${quoteIdent('sol_platform_claim')}()
     RETURNS text
     LANGUAGE sql
     STABLE
     SECURITY DEFINER
     SET search_path = pg_catalog, pg_temp
     AS $sol$
       SELECT NULLIF(pg_catalog.current_setting('app.platform_session', true), '')
     $sol$`,

    // 2. THE RESOLVER. Eight refusals, each with its own message, and the designated-connection one
    // before any ledger read. It raises rather than returning false, so a claimed session never reads
    // zero rows in silence where a row policy runs.
    `CREATE OR REPLACE FUNCTION ${c}.${quoteIdent('sol_platform_session_resolve')}()
     RETURNS text[]
     LANGUAGE plpgsql
     STABLE
     SECURITY DEFINER
     SET search_path = pg_catalog, pg_temp
     AS $sol$
     DECLARE
       v_claim   text;
       v_secret  text;
       v_stamp   text;
       v_granted text[];
       v_expires timestamptz;
       v_id      uuid;
     BEGIN
       v_claim := ${c}.${quoteIdent('sol_platform_claim')}();
       IF v_claim IS NULL THEN
         RAISE EXCEPTION
           'sol: no platform session claim is set in this transaction, so a read across tenants cannot be admitted. Open one with tenancy.runAsPlatform and read inside session.readTransaction.'
           USING ERRCODE = '42501';
       END IF;

       -- THE CONNECTION, BEFORE THE LEDGER. The decision of 2026-09-18 binds the read to a connection
       -- the host designated and not to a secret alone, because the same secret presented on the
       -- serving connection read every tenant [F1-C2]. \`session_user\` and not \`current_user\`:
       -- inside a definer function \`current_user\` is the owner, while \`session_user\` is the caller
       -- [F1-D0], and \`SET ROLE\` moves the first and leaves the second [F1-D3].
       IF NOT EXISTS (
         SELECT 1 FROM ${designated} d
         WHERE d.role_name = session_user AND d.withdrawn_at IS NULL
       ) THEN
         RAISE EXCEPTION
           'sol: a read across tenants was presented on a connection whose session_user is %, which this host has not designated for cross-tenant work. Designate it with node ace sol:platform:designate, on the provisioning connection.',
           session_user
           USING ERRCODE = '42501';
       END IF;

       IF v_claim !~ '^[0-9a-f]{64}[.][0-9]+$' THEN
         RAISE EXCEPTION
           'sol: the platform session claim is malformed. It is the session secret and this transaction''s stamp, written by sol''s own mint and by nothing else.'
           USING ERRCODE = '42501';
       END IF;
       v_secret := pg_catalog.split_part(v_claim, '.', 1);
       v_stamp  := pg_catalog.split_part(v_claim, '.', 2);

       -- THE STAMP IS THIS TRANSACTION'S OR THE CLAIM IS NOT THIS TRANSACTION'S. A claim set for the
       -- SESSION survives a COMMIT on a pooled connection and a claim given as a connection startup
       -- option survives everything; both are refused here [N11b, N11c], and without this check the
       -- session-level claim reads every tenant in the next transaction [M2].
       IF v_stamp <> (extract(epoch from pg_catalog.now()) * 1000000)::bigint::text THEN
         RAISE EXCEPTION
           'sol: the platform session claim carries another transaction''s stamp, so it was not set by this transaction''s mint. A claim is transaction-local by construction.'
           USING ERRCODE = '42501';
       END IF;

       -- READ COMMITTED, CHECKED. Without it a session closed from another connection keeps reading
       -- inside a repeatable-read transaction, because the snapshot hides the closure row [M10].
       IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
         RAISE EXCEPTION
           'sol: a platform session claim is only admitted at read committed, and this transaction is at %. A closure performed from another connection is invisible to a repeatable-read snapshot.',
           pg_catalog.current_setting('transaction_isolation')
           USING ERRCODE = '42501';
       END IF;

       -- THE DIGEST IS SPELLED THE WAY THE LEDGER WRITES IT, AND IT NEEDS NO EXTENSION. This line
       -- read encode(digest(v_secret, 'sha256'), 'hex') until check-rls-scope-choke.mjs landed and
       -- asked rule 5 for a qualified name, which is how the larger half came out: digest is
       -- pgcrypto. SCP-05's create_platform_session_ledger.stub writes and compares the secret as
       -- encode(sha256(convert_to(p_secret, 'UTF8')), 'hex') precisely so that the ledger needs no
       -- extension, sha256 being built in since PostgreSQL 11, so this function required one that
       -- the relation it reads deliberately avoids. On a host without pgcrypto every platform read
       -- failed here, at the mint's own assert, with "function digest(text, unknown) does not
       -- exist": the whole of ISO-13's read path, dead, on a default host. Nothing in this
       -- repository could see it, because the two spellings live in a stub and a renderer and there
       -- is no integration tier to run them against each other. The two now agree by construction.
       SELECT s.id, s.grants_granted, s.expires_at
         INTO v_id, v_granted, v_expires
         FROM ${sessions} s
        WHERE s.secret = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_secret, 'UTF8')), 'hex');

       IF v_id IS NULL THEN
         RAISE EXCEPTION
           'sol: no platform session holds the secret this claim presents. The session id audit rows carry is a different value and is not a claim.'
           USING ERRCODE = '42501';
       END IF;

       -- THE WALL CLOCK AND NOT THE TRANSACTION'S. Compared with \`now()\` a session that expires
       -- during a long transaction keeps reading [M3]; compared with \`clock_timestamp()\` its next
       -- statement is refused [N13].
       IF v_expires <= pg_catalog.clock_timestamp() THEN
         RAISE EXCEPTION
           'sol: this platform session expired at %, and the engine stops admitting its reads at its horizon rather than at the statement that opened it.',
           v_expires
           USING ERRCODE = '42501';
       END IF;

       IF EXISTS (SELECT 1 FROM ${closures} x WHERE x.session_id = v_id) THEN
         RAISE EXCEPTION
           'sol: this platform session is closed. Closing is recorded rather than deleted, so a closed session is refused rather than unknown.'
           USING ERRCODE = '42501';
       END IF;

       RETURN v_granted;
     END
     $sol$`,

    // 3. THE READ ANSWER. False with no claim, which is every tenant-path statement, and a raise with
    // its own message for each way a present claim is not admitted.
    `CREATE OR REPLACE FUNCTION ${c}.${quoteIdent('sol_platform_read_allowed')}(p_grant text, p_relation text)
     RETURNS boolean
     LANGUAGE plpgsql
     STABLE
     SECURITY DEFINER
     SET search_path = pg_catalog, pg_temp
     AS $sol$
     DECLARE
       v_granted text[];
     BEGIN
       -- NO CLAIM IS NOT A REFUSAL. Every tenant-path statement reaches this policy with no claim
       -- set, and answering false is what lets the tenant policy beside it do its own work. Raising
       -- here would make every ordinary read of the relation an error.
       IF ${c}.${quoteIdent('sol_platform_claim')}() IS NULL THEN
         RETURN false;
       END IF;

       v_granted := ${c}.${quoteIdent('sol_platform_session_resolve')}();

       IF NOT ('shared-plane:read' = ANY(v_granted)) THEN
         RAISE EXCEPTION
           'sol: this platform session does not hold shared-plane:read, so it cannot read any per-tenant relation of the shared plane. Ask runAsPlatform for it and have the host''s authorizer grant it.'
           USING ERRCODE = '42501';
       END IF;

       IF NOT (p_grant = ANY(v_granted)) THEN
         RAISE EXCEPTION
           'sol: this platform session does not hold %, which relation % requires of a cross-tenant read. The relation''s own model declares that grant.',
           p_grant, p_relation
           USING ERRCODE = '42501';
       END IF;

       RETURN true;
     END
     $sol$`,

    // 4. THE DENIAL. A relation whose model declared `platformRead: { denied }` refuses every claim
    // there can ever be and still serves its own tenant [N14, N14b], which is why this answers false
    // with no claim rather than raising unconditionally.
    `CREATE OR REPLACE FUNCTION ${c}.${quoteIdent('sol_platform_read_denied')}(p_relation text)
     RETURNS boolean
     LANGUAGE plpgsql
     STABLE
     SECURITY DEFINER
     SET search_path = pg_catalog, pg_temp
     AS $sol$
     BEGIN
       IF ${c}.${quoteIdent('sol_platform_claim')}() IS NULL THEN
         RETURN false;
       END IF;
       RAISE EXCEPTION
         'sol: relation % is declared platformRead: { denied }, so no platform session reads it across tenants, whatever grants it holds. Its own tenants read it normally.',
         p_relation
         USING ERRCODE = '42501';
     END
     $sol$`,

    // 5. THE WRITE ANSWER. It carries the designated clause through the same resolver, and it needs
    // it for a reason the read does not: an INSERT requires no visibility, so an undesignated
    // connection would otherwise inject null-tenant rows into an `unattributed` relation while every
    // read of it was refused [F6-Q2, F6-Q3]. Its DELETE half needed nothing extra, and that is
    // measured rather than assumed: a `DELETE ... WHERE` must see the rows it deletes [F6-Q1].
    `CREATE OR REPLACE FUNCTION ${c}.${quoteIdent('sol_platform_unattributed_write_allowed')}(p_grant text, p_relation text)
     RETURNS boolean
     LANGUAGE plpgsql
     STABLE
     SECURITY DEFINER
     SET search_path = pg_catalog, pg_temp
     AS $sol$
     DECLARE
       v_granted text[];
     BEGIN
       IF ${c}.${quoteIdent('sol_platform_claim')}() IS NULL THEN
         RETURN false;
       END IF;

       v_granted := ${c}.${quoteIdent('sol_platform_session_resolve')}();

       IF NOT ('shared-plane:write-unattributed' = ANY(v_granted)) THEN
         RAISE EXCEPTION
           'sol: this platform session does not hold shared-plane:write-unattributed, so it cannot write the rows no tenant owns. The read grant does not imply it, because a sweep that reports is far more common than one that writes.'
           USING ERRCODE = '42501';
       END IF;

       IF NOT (p_grant = ANY(v_granted)) THEN
         RAISE EXCEPTION
           'sol: this platform session does not hold %, which relation % requires of an unattributed write.',
           p_grant, p_relation
           USING ERRCODE = '42501';
       END IF;

       RETURN true;
     END
     $sol$`,

    // 6. THE MINT'S ASSERT. A row policy is not evaluated when a relation yields no row, so an
    // expired claim over an empty relation reads zero rows and raises nothing without this [N18], and
    // is refused before any read with it [N18b].
    `CREATE OR REPLACE FUNCTION ${c}.${quoteIdent('sol_platform_session_assert')}()
     RETURNS void
     LANGUAGE plpgsql
     STABLE
     SECURITY DEFINER
     SET search_path = pg_catalog, pg_temp
     AS $sol$
     BEGIN
       IF ${c}.${quoteIdent('sol_platform_claim')}() IS NULL THEN
         RAISE EXCEPTION
           'sol: session.readTransaction and session.unattributedTransaction set the platform claim before this assert runs, so reaching it with no claim means the claim was not set. This transaction will not be admitted across tenants.'
           USING ERRCODE = '42501';
       END IF;
       PERFORM ${c}.${quoteIdent('sol_platform_session_resolve')}();
     END
     $sol$`,
  ]
}

/**
 * Grant the runtime role and the live designated roles the right to execute the plane's functions.
 *
 * `EXECUTE` on a new function is granted to `PUBLIC` with no `GRANT` anybody writes, which is the
 * very hazard ISO-15's fourth axis exists for, so the revoke comes first and the grant is explicit.
 * It takes the roles rather than reading them, because the runtime role's NAME is a host fact sol
 * carries no configuration field for: the stub that calls this is where the host already writes it.
 */
export function renderPlatformFunctionGrants(
  centralSchema: string,
  roles: readonly string[]
): readonly string[] {
  const c = quoteIdent(centralSchema)
  const signatures = [
    `${quoteIdent('sol_platform_claim')}()`,
    `${quoteIdent('sol_platform_session_resolve')}()`,
    `${quoteIdent('sol_platform_read_allowed')}(text, text)`,
    `${quoteIdent('sol_platform_read_denied')}(text)`,
    `${quoteIdent('sol_platform_unattributed_write_allowed')}(text, text)`,
    `${quoteIdent('sol_platform_session_assert')}()`,
  ]
  const out: string[] = []
  for (const signature of signatures) {
    out.push(`REVOKE ALL ON FUNCTION ${c}.${signature} FROM PUBLIC`)
  }
  for (const role of roles) {
    for (const signature of signatures) {
      out.push(`GRANT EXECUTE ON FUNCTION ${c}.${signature} TO ${quoteIdent(role)}`)
    }
  }
  return out
}

/**
 * Every statement that puts one shared-plane relation behind its policies.
 *
 * It is what a satellite's migration emits for the relation it just created, and it reads the
 * relation's declarations off the model rather than taking them apart: the model is the one place
 * that says which column holds the tenant, what a null in it means and who may read it across
 * tenants, and ISO-09's boot guard compares the catalog against this output for exactly those facts.
 *
 * THE PARTITIONS ARE AN ARGUMENT AND NOTHING IN SOL PASSES THEM TODAY, which is a gap stated rather
 * than hidden. ISO-13 requires `ENABLE`, `FORCE ROW LEVEL SECURITY` and the tenant policy on every
 * partition, and a partitioned relation to be granted to the runtime role on its parent only, because
 * a privilege on a leaf with the leaf's row security removed is a read and a delete of another
 * tenant's rows with no claim at all [M11]. sol has no partitioned relation, so the list is the
 * satellite's to pass; what refuses a partition that arrived without one is ISO-07's boot probe, which
 * reads each leaf's row-security flags through `PROBED_RELKINDS` and names the leaf.
 */
export function renderRelationPolicies(
  model: object,
  options: { readonly partitions?: readonly string[]; readonly grantTo?: readonly string[] } = {}
): readonly string[] {
  const declaration = declarationOf(model)
  const config = getConfig()
  const schema = config.backofficeSchemaName
  const central = config.centralSchemaName
  return renderPoliciesFor(declaration, schema, central, options)
}

/**
 * Every statement that puts EVERY registered shared-plane relation behind its policies.
 *
 * THIS IS THE FUNCTION THE DEFAULT INSTALL WAS MISSING, and its absence is the third defect under
 * finding 3 of the round of 2026-11-04. `PLANE_ROW_SCOPE.backoffice.installedBy` names
 * `enable_rls_backoffice_isolation`, and until 2026-11-05 that stub was the frozen monorepo's: it
 * looped over a hand-written `TABLES` array of eight relation names and told the host to "EDIT
 * `TABLES` to match the satellite tables you actually installed". So the policies a host actually got
 * came from a literal list somebody maintained by hand, while this module existed beside it deriving
 * the same thing from the models. That is the axis declared twice this file's own docblock says
 * ISO-05 exists to prevent, and it had three measured consequences: the list named
 * `tenant_audit_logs` with a `FOR ALL` policy where WRM-11 requires `FOR SELECT`, it named seven
 * relations that left with their satellites and no longer exist on any host, and a satellite that
 * installed a relation and forgot the edit got a relation with no policy at all and no diagnostic.
 *
 * It reads the registry at call time, like `sharedPlaneRelations` does and for the same reason: a
 * migration runs after every provider has booted, so a satellite that registered its models during
 * its own boot is visible here, and a set captured earlier would miss exactly the relations the host
 * installed last.
 *
 * `grantTo` IS THE CALLER'S AND NOT DERIVED, because the roles a relation is granted to are a
 * deployment fact rather than a declaration: the runtime role's name comes from the host's database
 * configuration, which this package reads for its own connections and does not own.
 */
export function renderRegisteredRelationPolicies(
  options: { readonly grantTo?: readonly string[] } = {}
): readonly string[] {
  const config = getConfig()
  const schema = config.backofficeSchemaName
  const central = config.centralSchemaName
  const out: string[] = []
  for (const declaration of sharedPlaneRelations()) {
    out.push(...renderPoliciesFor(declaration, schema, central, options))
  }
  return out
}

// @sol-invariant ISO-13 derivation
// ISO-13's renderer: every statement that puts one shared-plane relation behind its policies, from
// the relation's own declaration. `guard.rls_guc_name` compares the catalog against this output
// field by field, and `check-rls-scope-choke.mjs` rules 4 and 5 judge it as text.
/**
 * The same statements from a declaration rather than a model, so a spec can render for a relation no
 * model in the process declares and so the boot guard can compare without booting Lucid.
 *
 * ISO-13's guard field says the fault-injection spec must install "the functions and policies from
 * the renderer's output rather than from hand-written SQL, since a mutant of the renderer can only
 * turn red a spec that installs what the renderer emits". This is the entry that makes that possible.
 */
export function renderPoliciesFor(
  declaration: SharedPlaneRelation,
  backofficeSchema: string,
  centralSchema: string,
  options: { readonly partitions?: readonly string[]; readonly grantTo?: readonly string[] } = {}
): readonly string[] {
  // A platform-scoped relation carries no per-tenant rows, so there is no predicate to write and no
  // platform policy to write either: its rows belong to the deployment and every read of them is the
  // deployment's own. ISO-05 keeps it out of the protected set for the same reason, and its own
  // `reason` is what makes that a decision rather than an omission.
  if (declaration.scope === 'platform') return []

  const relation = declaration.relation
  const ref = `${quoteIdent(backofficeSchema)}.${quoteIdent(relation)}`
  const c = quoteIdent(centralSchema)
  const entry = PLANE_ROW_SCOPE.backoffice
  // Narrowing rather than asserting: the shared plane's entry is the first member of
  // `PlaneRowScope`, and reading `guc` off the union without this would not compile, which is the tie
  // ISO-09's record exists to make.
  const guc = entry.rowScope ? entry.guc : undefined
  if (!guc) {
    throw new Error(
      `The backoffice plane's PLANE_ROW_SCOPE entry carries no setting, so there is no predicate to ` +
        `render for "${relation}". That entry is the first member of PlaneRowScope by declaration, ` +
        `so reaching this means the record was edited without its readers.`
    )
  }

  const immutable = isImmutableTable(relation)
  const out: string[] = []

  for (const target of [
    ref,
    ...(options.partitions ?? []).map((p) => partitionRef(backofficeSchema, p)),
  ]) {
    out.push(`ALTER TABLE ${target} ENABLE ROW LEVEL SECURITY`)
    // FORCE binds the table's OWNER too, which is what makes a view owned by that owner read zero
    // rows with no claim [O0b, N23] and what ISO-15's boot read exists to keep true: the same view
    // owned by a superuser reads every tenant [M12].
    out.push(`ALTER TABLE ${target} FORCE ROW LEVEL SECURITY`)

    out.push(`DROP POLICY IF EXISTS ${PLANE_POLICY_NAMES.tenant} ON ${target}`)
    const predicate = TENANT_POLICY_PREDICATE[declaration.tenantNull](declaration.tenantColumn, guc)
    if (immutable) {
      // A MEMBER OF `IMMUTABLE_TABLES` GETS `FOR SELECT` AND NEVER `FOR ALL`, which the old stub got
      // wrong for both of its own tables. A tenant half that admits writes lets a tenant append its
      // own row past WRM-11's append function the moment the insert privilege comes back [M8b, M16],
      // and the whole purpose of those two relations is that their rows cannot be written twice.
      out.push(
        `CREATE POLICY ${PLANE_POLICY_NAMES.tenant} ON ${target} FOR SELECT USING (${predicate})`
      )
      // WRM-11's append function runs as the OWNER and numbers the chain by reading its tail, which
      // `FORCE` would otherwise return nothing to (**observed**, A10, A11, mutant M17). This and the
      // append below are the two policies in this renderer whose role list is not the default.
      out.push(`DROP POLICY IF EXISTS ${PLANE_POLICY_NAMES.ownerRead} ON ${target}`)
      out.push(
        `CREATE POLICY ${PLANE_POLICY_NAMES.ownerRead} ON ${target} FOR SELECT TO CURRENT_USER USING (true)`
      )
      // AND THE SAME FUNCTION HAS TO WRITE THE ROW IT JUST NUMBERED, which this renderer did not let
      // it do until 2026-12-01. The argument above was made for the tail READ, observed and fixed in
      // wave 4; the identical argument applies to the `INSERT` that same function performs, and
      // nobody wrote it down. `FORCE` binds the owner, and the engine admits an `INSERT` only under a
      // policy applicable to `INSERT`, so with the three `FOR SELECT` policies above and nothing else
      // every append to a member was refused `42501` on a default host, `sol_audit_append`'s own
      // included, which is the audit floor refusing the rows it exists to keep (**observed**,
      // `_evidence/wave8-2026-12-01/engine/`, claims W1-08, W1-09, W1-10 and W1-11b against
      // PostgreSQL 17.3 with an owner that is neither superuser nor `BYPASSRLS`; the repair is claim
      // W1-12, the three appends it admits are W2-05 to W2-07, and W2-12 drops this policy again and
      // watches the refusal come back).
      //
      // `WITH CHECK (true)` IS THE PREDICATE AND NOT A PLACEHOLDER. WRM-11 admits exactly three
      // appends, a row for tenant A written outside any claim, a row naming no tenant, and a row for
      // tenant B written inside A's claim, so any predicate over the tenant column would refuse one
      // of the three and the statement's "whatever claim the writing transaction carries" would be
      // false. The role list is therefore the whole control here, and it holds: with this policy in
      // place the runtime role handed both the table privilege and the sequence privilege is still
      // refused by row security [W1-13, W2-09], because ISO-15 keeps it out of the owner. It is
      // `FOR INSERT` and not `FOR ALL` for the same reason the tenant policy is `FOR SELECT`: written
      // `FOR ALL` it would pass every append claim identically and hand the migration role the
      // ability to rewrite the chain, which is W2-11.
      out.push(`DROP POLICY IF EXISTS ${PLANE_POLICY_NAMES.ownerAppend} ON ${target}`)
      out.push(
        `CREATE POLICY ${PLANE_POLICY_NAMES.ownerAppend} ON ${target} FOR INSERT TO CURRENT_USER WITH CHECK (true)`
      )
    } else {
      out.push(
        `CREATE POLICY ${PLANE_POLICY_NAMES.tenant} ON ${target} FOR ALL ` +
          `USING (${predicate}) WITH CHECK (${predicate})`
      )
    }
  }

  // THE PLATFORM POLICIES GO ON THE PARENT AND NOT ON THE LEAVES. A partitioned relation's rows are
  // reached through its parent, which is also the only object granted to the runtime role, so the
  // leaves carry the tenant policy as a second layer and the platform read is admitted once.
  out.push(`DROP POLICY IF EXISTS ${PLANE_POLICY_NAMES.platformRead} ON ${ref}`)
  if (declaration.platformRead.denied === undefined) {
    const grant = declaration.platformRead.grant
    out.push(
      `CREATE POLICY ${PLANE_POLICY_NAMES.platformRead} ON ${ref} FOR SELECT ` +
        `USING ((SELECT ${c}.${quoteIdent('sol_platform_read_allowed')}(${quoteLiteral(grant)}, ${quoteLiteral(relation)})))`
    )
  } else {
    out.push(
      `CREATE POLICY ${PLANE_POLICY_NAMES.platformRead} ON ${ref} FOR SELECT ` +
        `USING ((SELECT ${c}.${quoteIdent('sol_platform_read_denied')}(${quoteLiteral(relation)})))`
    )
  }

  out.push(`DROP POLICY IF EXISTS ${PLANE_POLICY_NAMES.platformInsert} ON ${ref}`)
  out.push(`DROP POLICY IF EXISTS ${PLANE_POLICY_NAMES.platformDelete} ON ${ref}`)
  // THE WRITE POLICIES EXIST FOR ONE MEANING AND ONE ONLY. `unattributed` is the declaration that
  // says a null in the tenant column is a row that belongs to no tenant yet, which is the only row a
  // platform session may write; `not-null` has no such row to write and `shared-default` has rows
  // every tenant reads, which no session should be able to plant. A member of `IMMUTABLE_TABLES` gets
  // neither policy whatever it declared, because WRM-11 owns its appends and a second route to them
  // would be a second answer to who may write the evidence. The owner-scoped append added above is
  // not that second route and is the reason this clause survived the repair: it admits the one role
  // WRM-11's definer function already runs as, which no session and no runtime role can become.
  const writable =
    declaration.tenantNull === 'unattributed' &&
    !immutable &&
    declaration.platformRead.denied === undefined
  if (writable) {
    const grant = declaration.platformRead.grant
    const nullRow = `${quoteIdent(declaration.tenantColumn)} IS NULL`
    const admitted = `(SELECT ${c}.${quoteIdent('sol_platform_unattributed_write_allowed')}(${quoteLiteral(grant)}, ${quoteLiteral(relation)}))`
    out.push(
      `CREATE POLICY ${PLANE_POLICY_NAMES.platformInsert} ON ${ref} FOR INSERT ` +
        `WITH CHECK (${nullRow} AND ${admitted})`
    )
    out.push(
      `CREATE POLICY ${PLANE_POLICY_NAMES.platformDelete} ON ${ref} FOR DELETE ` +
        `USING (${nullRow} AND ${admitted})`
    )
  }

  // THE GRANT IS ON THE PARENT ONLY, which is the half of the partition story a policy cannot carry:
  // with privileges on the parent alone, a direct read or delete of a leaf is a privilege refusal
  // [N22], while a leaf privilege granted by mistake with the leaf's row security removed is tenant
  // B's rows read and emptied with no claim [M11].
  for (const role of options.grantTo ?? []) {
    // A MEMBER OF `IMMUTABLE_TABLES` GETS `SELECT` AND NOTHING ELSE, corrected 2026-11-05. This
    // branch granted `SELECT, INSERT` until that date, on the reading that an append-only table is
    // one the runtime role appends to. `13-audit-worm.md`'s WRM-11 says the opposite in those words:
    // "the runtime role holds `SELECT` and nothing else, `INSERT`, `UPDATE`, `DELETE` and
    // `TRUNCATE` explicitly revoked", because the whole construct is that one `SECURITY DEFINER`
    // function is the only route to a row. An `INSERT` here is the privilege whose absence makes
    // that true, so granting it left the function as a convention rather than a boundary: the
    // runtime role could insert a chain row directly, skipping the sequencing and the checksum the
    // append computes. Case E2-P11 of `_evidence/hardening-2026-09-17/engine/e2_chain_owner.txt`
    // measures the shape this now renders, and E2-X13 measures what the revoke buys on a split host.
    out.push(
      immutable
        ? `GRANT SELECT ON ${ref} TO ${quoteIdent(role)}`
        : `GRANT SELECT, INSERT, UPDATE, DELETE ON ${ref} TO ${quoteIdent(role)}`
    )
  }

  return out
}

/**
 * The same, for every registered shared-plane relation, which is what a derived install's `down` owes.
 *
 * It exists because {@link renderRegisteredRelationPolicies} does: a migration whose `up` is derived
 * and whose `down` names relations by hand is a migration that cannot be rolled back on the host it
 * was generated for, and that asymmetry is how the hand-written `TABLES` array survived as long as it
 * did. Both directions read the same registry, so a relation that joined the install leaves it.
 */
export function dropRegisteredRelationPolicies(): readonly string[] {
  const out: string[] = []
  for (const declaration of sharedPlaneRelations()) {
    if (declaration.scope === 'platform') continue
    out.push(...dropPoliciesFor(declaration))
  }
  return out
}

/**
 * The relations a derived install is about to cover, so a migration can SAY what it covered.
 *
 * WHY A HOST NEEDS THIS AT ALL, which is finding 11 of the consolidated round of 2026-11-05. The
 * statements above are rendered from this process's model registry at the moment the migration runs,
 * and a model reaches that registry only when its module is imported. So what a host actually
 * applies is the set of shared-plane models the MIGRATING process happened to import, there was no
 * floor on that set and no diagnostic when it was short, and the stub's own text says there is
 * nothing in the file to edit. A host that declared `invoices` on the shared plane per
 * `06-isolation.md` section 6 and whose model is imported lazily by a controller got a migration
 * that rendered policies for sol's two chain relations, applied them, recorded itself as applied,
 * and left `invoices` with no `ENABLE ROW LEVEL SECURITY`, no `FORCE` and no tenant policy. Nothing
 * warned, and the serving process's boot probe reads the same registry, so it never asked about a
 * relation missing from it either.
 *
 * SOL CANNOT FIX THAT BY DERIVING HARDER, and this reader is the honest shape of what it can do.
 * Enumerating a host's models is not something this package can do: it never imports a host's files,
 * which is the property ISO-01's registration seam exists to preserve. What it can do is stop being
 * SILENT. The migration emits the covered set as a notice, so an operator comparing it against their
 * own models sees the gap at the moment the policies are applied rather than at the first
 * cross-tenant read. `check-model-declarations.mjs` rule 6 does the stronger thing for sol's own
 * tree, deriving per-tenant models from the SOURCE and holding the boot-derived set against it, and
 * a host wanting that guarantee needs the equivalent in its own CI.
 *
 * It returns the relations and not the statements because the statements are already a choke two
 * gates judge as text, and adding a notice to them would change what those gates read.
 */
export function registeredRelationPolicyCoverage(): readonly string[] {
  const out: string[] = []
  for (const declaration of sharedPlaneRelations()) {
    if (declaration.scope === 'platform') continue
    out.push(declaration.relation)
  }
  return out
}

/** The statements that take one relation back out from behind its policies, for a migration's `down`. */
export function dropRelationPolicies(
  model: object,
  options: { readonly partitions?: readonly string[] } = {}
): readonly string[] {
  return dropPoliciesFor(declarationOf(model), options)
}

/**
 * The same statements from a declaration rather than a model, mirroring the render pair above.
 *
 * The split is here for the reason `renderPoliciesFor` gives about its own: a caller that already
 * holds the declaration, which both registry-wide functions do, should not go back through
 * `declarationOf` and re-derive it. It also means the two directions are written once each, so a
 * policy name added to `PLANE_POLICY_NAMES` is dropped by every caller rather than by the ones
 * somebody remembered.
 */
function dropPoliciesFor(
  declaration: SharedPlaneRelation,
  options: { readonly partitions?: readonly string[] } = {}
): readonly string[] {
  if (declaration.scope === 'platform') return []
  const config = getConfig()
  const ref = `${quoteIdent(config.backofficeSchemaName)}.${quoteIdent(declaration.relation)}`
  const targets = [
    ref,
    ...(options.partitions ?? []).map((p) => partitionRef(config.backofficeSchemaName, p)),
  ]
  const out: string[] = []
  for (const name of Object.values(PLANE_POLICY_NAMES)) {
    for (const target of targets) out.push(`DROP POLICY IF EXISTS ${name} ON ${target}`)
  }
  for (const target of targets) {
    out.push(`ALTER TABLE ${target} NO FORCE ROW LEVEL SECURITY`)
    out.push(`ALTER TABLE ${target} DISABLE ROW LEVEL SECURITY`)
  }
  return out
}

/**
 * This model's shared-plane declaration, or a refusal naming it.
 *
 * It runs the whole derivation over one model rather than reading the statics here, so the refusals a
 * satellite meets are the same ones boot meets, written once in
 * `unpublished/shared_plane_relations.ts`. A model on another plane is a refusal rather than an empty
 * list: a satellite asking this renderer for policies on a tenant-plane model has made a mistake
 * whose other outcome is a migration that silently creates nothing.
 */
function declarationOf(model: object): SharedPlaneRelation {
  const [declaration] = deriveSharedPlaneRelations([model])
  if (!declaration) {
    throw new Error(
      `This model is not on the shared plane, so ISO-13's renderer has no policies to write for it. ` +
        `The tenant plane's rows are walled by their schema, their database or the tenant backstop's ` +
        `own migration depending on the driver, and the central plane carries no per-tenant rows at ` +
        `all. Render policies only for a model declaring plane = 'backoffice'.`
    )
  }
  return declaration
}

/** A partition's qualified reference, taking the leaf's name in the plane's own schema. */
function partitionRef(schema: string, partition: string): string {
  return `${quoteIdent(schema)}.${quoteIdent(partition)}`
}

/**
 * The tenant setting as a policy predicate reads it, fail-closed on an unset or empty value.
 *
 * `NULLIF(..., '')` is what makes an unset setting select no row rather than match a row whose column
 * is the empty string, which is the carried stub's one good idea and is kept verbatim.
 */
function settingClaim(guc: string): string {
  return `NULLIF(pg_catalog.current_setting(${quoteLiteral(guc)}, true), '')`
}

/**
 * A SQL identifier, double quoted with embedded quotes doubled.
 *
 * Every name reaching here is a configured schema name, a relation name a model declared or a column
 * a model declared, and `assertSafeIdentifier` has already refused the dangerous shapes at the
 * derivation. Quoting anyway is what makes that defence in depth rather than a dependency: the
 * derivation's check is about the name's shape and this is about this string's placement.
 */
function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`
}

/** A SQL string literal, with embedded single quotes doubled. */
function quoteLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}
// @sol-invariant-end ISO-13
