import type { TableLocation } from '@adonisjs-lasagna/saas-tenancy/services'
import type {
  VectorDb,
  VectorQueryClient,
  VectorStoreDeps,
} from '../../src/services/vector_store_service.js'

export interface FakeVectorEnvOptions {
  /** The placement the fake driver reports. Default `'schema'`. */
  kind?: 'schema' | 'database' | 'rowscope' | 'connection'
  /** The migrated dimension. Default 8. */
  dimension?: number
  /** What `SELECT count(*)` returns. Default 0. */
  count?: number
  /** The active tenancy scope id (the ContextSeal). Default undefined (seal passes). */
  activeScope?: string
  /** Rows the id-lookup SELECT returns ({ id, content_hash }). Default []. */
  existing?: Array<{ id: string; content_hash: string }>
  /** Rows a similarity SEARCH returns, nearest first, in the projection the store selects. Default []. */
  searchHits?: Array<{
    id: string
    source: string
    content_hash: string
    content: string
    metadata: unknown
    distance: number
  }>
  /** Rows the INSERT ... RETURNING returns (newly inserted). Default []. */
  insertedHashes?: string[]
  /** Affected rows a DELETE reports. Default 0. */
  deleted?: number
  /**
   * The tenant binding the rows PHYSICALLY in this fake table carry, i.e. which
   * tenant the table the connection actually reached belongs to. Set it to a
   * foreign tenant's binding to model a misrouted connection (a search_path bug,
   * a pooled connection leaking across tenants).
   *
   * The fake then behaves like the real CHECK-constrained table: a read whose
   * supplied binding differs matches nothing, a write whose supplied binding
   * differs raises `check_violation` (SQLSTATE 23514), and the one-row probe the
   * store runs after an empty read reports the table's own binding. A query that
   * supplies NO binding at all is not filtered, which is exactly the pre-Wave-12
   * behavior a red-first spec needs to observe.
   *
   * Absent ⇒ no binding semantics at all (every other spec in the suite is
   * unaffected).
   */
  tableBinding?: string
  /** Seal the `content` column at rest. Default false. */
  encryptContent?: boolean
  /** Seal the `metadata` column at rest. Default false. */
  encryptMetadata?: boolean
  /**
   * A reversible fake content cipher. When provided, the store's
   * `sealContent`/`openContent` seams are wired to it; `open` may throw to simulate a
   * shredded or corrupt row. Absent ⇒ no seams (plaintext columns, today's behavior).
   */
  cipher?: {
    seal: (tenantId: string, plaintext: string) => Promise<string>
    open: (tenantId: string, ciphertext: string) => Promise<string>
  }
}

export interface FakeVectorEnv {
  deps: VectorStoreDeps
  queries: Array<{ sql: string; bindings: readonly unknown[] }>
  connections: string[]
  /** Best-effort per-tenant metrics the store emitted (content-undecryptable drop). */
  metrics: Array<{ tenantId: string; name: string; value: number }>
}

/**
 * A reversible fake content cipher for the at-rest specs: `seal` prefixes `enc:`,
 * `open` strips it. `shredded: true` makes `open` throw (a crypto-shred / corrupt row),
 * so a spec can prove the fail-safe search drop and the fail-closed memory degrade.
 */
export function fakeContentCipher(opts: { shredded?: boolean } = {}) {
  return {
    seal: async (_tenantId: string, plaintext: string) => `enc:${plaintext}`,
    open: async (_tenantId: string, ciphertext: string) => {
      if (opts.shredded) throw new Error('dek_missing')
      if (!ciphertext.startsWith('enc:')) throw new Error('not sealed at rest')
      return ciphertext.slice(4)
    },
  }
}

function buildLocation(kind: NonNullable<FakeVectorEnvOptions['kind']>): TableLocation {
  switch (kind) {
    case 'schema':
      return { kind: 'schema', schema: 'tenant_fake', connectionName: 'tenant_conn' }
    case 'database':
      return { kind: 'database', database: 'tenant_fake', connectionName: 'tenant_conn' }
    case 'connection':
      return { kind: 'connection', connectionName: 'tenant_conn' }
    case 'rowscope':
      return { kind: 'rowscope', scopeColumn: 'tenant_id', rls: false, connectionName: 'central' }
  }
}

/**
 * A fake Lucid db + isolation driver for VectorStoreService unit tests. It
 * records every raw query and connection name, and answers by SQL shape (count,
 * id-lookup, insert-returning, delete), so the store's guards, SQL shape and
 * driver dispatch are exercised without a real Postgres.
 */
export function fakeVectorEnv(opts: FakeVectorEnvOptions = {}): FakeVectorEnv {
  const dimension = opts.dimension ?? 8
  const queries: FakeVectorEnv['queries'] = []
  const connections: string[] = []
  const metrics: FakeVectorEnv['metrics'] = []

  /**
   * Whether this statement reaches rows that do NOT belong to the tenant it was
   * built for. Only meaningful with `tableBinding` set. The binding is recognised
   * by shape (the only 64-char lowercase-hex bind these specs pass), which keeps
   * the fake from having to count `?` placeholders to find it.
   */
  function misrouted(sql: string, bindings: readonly unknown[]): boolean {
    if (opts.tableBinding === undefined) return false
    if (!sql.includes('tenant_binding')) return false
    const supplied = bindings.find((b) => typeof b === 'string' && /^[0-9a-f]{64}$/.test(b))
    return supplied !== undefined && supplied !== opts.tableBinding
  }

  const client: VectorQueryClient = {
    async rawQuery(sql, bindings = []) {
      queries.push({ sql: sql.replace(/\s+/g, ' ').trim(), bindings })
      const s = sql.toLowerCase()
      if (s.includes('pg_advisory_xact_lock')) return { rows: [] }
      // The store's post-empty-read probe: one row of whatever the table holds.
      if (s.includes('select tenant_binding')) {
        return opts.tableBinding === undefined
          ? { rows: [] }
          : { rows: [{ tenant_binding: opts.tableBinding }] }
      }
      const wrong = misrouted(sql, bindings)
      if (s.includes('count(*)')) return { rows: [{ n: wrong ? 0 : (opts.count ?? 0) }] }
      if (s.includes('insert into')) {
        // The real table refuses the row: the CHECK pins every row here to the
        // binding of the tenant that owns this placement.
        if (wrong)
          throw Object.assign(new Error('new row violates check constraint'), {
            code: '23514',
            constraint: 'ai_embeddings_tenant_binding',
          })
        return { rows: (opts.insertedHashes ?? []).map((content_hash) => ({ content_hash })) }
      }
      // The similarity search is the only query with an ORDER BY; match it before
      // the id-lookup branch, which its `SELECT id, content, ...` prefix would
      // otherwise shadow.
      if (s.includes('order by embedding')) return { rows: wrong ? [] : (opts.searchHits ?? []) }
      if (s.startsWith('select id')) return { rows: wrong ? [] : (opts.existing ?? []) }
      if (s.startsWith('delete')) return { rowCount: wrong ? 0 : (opts.deleted ?? 0) }
      return { rows: [] }
    },
    async transaction(callback) {
      return callback(client)
    },
  }

  const db: VectorDb = {
    connection(name) {
      connections.push(name)
      return client
    },
  }

  const deps: VectorStoreDeps = {
    getDriver: async () => ({
      name: `${opts.kind ?? 'schema'}-pg`,
      tableLocation: () => buildLocation(opts.kind ?? 'schema'),
    }),
    getDb: async () => db,
    activeScopeTenantId: () => opts.activeScope,
    dimension,
    emitMetric: (tenantId, name, value) => metrics.push({ tenantId, name, value }),
    ...(opts.encryptContent !== undefined ? { encryptContent: opts.encryptContent } : {}),
    ...(opts.encryptMetadata !== undefined ? { encryptMetadata: opts.encryptMetadata } : {}),
    ...(opts.cipher ? { sealContent: opts.cipher.seal, openContent: opts.cipher.open } : {}),
  }

  return { deps, queries, connections, metrics }
}

/** A deterministic finite vector of the given length (for store specs). */
export function vec(length: number, seed = 1): number[] {
  return Array.from({ length }, (_, i) => (seed + i) / (length + seed))
}
