import { test } from '@japa/runner'
import ts from 'typescript'
import { readFileSync } from 'node:fs'
import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import {
  TOOL_DEFINITION_FIELDS,
  checkToolDefinition,
  type ToolDefinitionField,
} from '../../../src/config/tool_definition_shape.js'
import { assertAiConfig } from '../../../src/config/validate_config.js'
import { resolveToolRegistry } from '../../../src/tools/tool_gate.js'
import type { AIToolHostDefinition } from '../../../src/config/define_config.js'

const HOST_SOURCE = new URL('../../../src/config/define_config.ts', import.meta.url)
const PARENT_SOURCE = new URL('../../../src/config/ai_provider_contract.ts', import.meta.url)

const tenant = { id: 't1' } as unknown as TenantModelContract
const ctx = {} as unknown as HttpContext

/** A definition with nothing wrong with it, the baseline every row below perturbs. */
function wellFormed(): Record<string, unknown> {
  return {
    name: 'count_bookings',
    description: "Count this tenant's bookings.",
    inputSchema: { type: 'object' },
    handler: async () => ({ total: 0 }),
  }
}

/**
 * One row: a candidate, and the ABSOLUTE verdict both entry points owe it.
 *
 * `field` is what a malformed row must name. Asserting the field and not merely the
 * refusal is what makes a row fail when the checker refuses for the wrong reason, which
 * an agreement assertion between two entry points cannot see.
 */
type Row = {
  readonly why: string
  readonly candidate: unknown
  readonly verdict: 'ok' | ToolDefinitionField | 'definition'
}

/**
 * The five divergences that shipped, the field nothing looked at, and the admitted forms.
 *
 * Every row marked with a field below was REFUSED by the boot validator and ADMITTED by
 * the request-path checker before D4-I2, except `summarizeArgs`, which neither looked at.
 * The `mode: 'write'` row is the sharpest: it answered "not an action tool" to every
 * predicate that asks, so it reached the model and was executable with no kill-switch,
 * no human summary and no confirmation.
 */
const ROWS: readonly Row[] = [
  { why: 'the baseline', candidate: wellFormed(), verdict: 'ok' },
  {
    why: 'a read tool naming its mode',
    candidate: { ...wellFormed(), mode: 'read' },
    verdict: 'ok',
  },
  {
    why: 'a well-formed action tool',
    candidate: { ...wellFormed(), mode: 'action', summarizeArgs: () => 'do it' },
    verdict: 'ok',
  },
  { why: 'not an object at all', candidate: null, verdict: 'definition' },
  { why: 'an array', candidate: [wellFormed()], verdict: 'definition' },
  { why: 'a string', candidate: 'count_bookings', verdict: 'definition' },
  { why: 'no name', candidate: { ...wellFormed(), name: undefined }, verdict: 'name' },
  { why: 'an empty name', candidate: { ...wellFormed(), name: '' }, verdict: 'name' },
  {
    why: 'an empty description, refused at boot and admitted on the request path',
    candidate: { ...wellFormed(), description: '' },
    verdict: 'description',
  },
  {
    why: 'an array inputSchema, refused at boot and admitted on the request path',
    candidate: { ...wellFormed(), inputSchema: [] },
    verdict: 'inputSchema',
  },
  {
    why: 'a mode outside the union, the escape that reached the model executable',
    candidate: { ...wellFormed(), mode: 'write' },
    verdict: 'mode',
  },
  { why: 'no handler', candidate: { ...wellFormed(), handler: undefined }, verdict: 'handler' },
  {
    why: 'a non-boolean requiresConfirmation',
    candidate: { ...wellFormed(), requiresConfirmation: 'yes' },
    verdict: 'requiresConfirmation',
  },
  {
    why: 'requiresConfirmation turned off, which D4-I3 made unspellable in a typed host',
    candidate: {
      ...wellFormed(),
      mode: 'action',
      summarizeArgs: () => 'x',
      requiresConfirmation: false,
    },
    verdict: 'requiresConfirmation',
  },
  {
    why: 'requiresConfirmation set to true, which is the only value the field admits',
    candidate: {
      ...wellFormed(),
      mode: 'action',
      summarizeArgs: () => 'x',
      requiresConfirmation: true,
    },
    verdict: 'ok',
  },
  {
    why: 'a non-function summarizeArgs, which NEITHER checker looked at',
    candidate: { ...wellFormed(), mode: 'action', summarizeArgs: 'do it' },
    verdict: 'summarizeArgs',
  },
  {
    why: 'a non-function parseInput',
    candidate: { ...wellFormed(), parseInput: 'vine' },
    verdict: 'parseInput',
  },
]

/** The field names an interface declares, read from the declaration rather than from a list. */
function declaredFields(source: URL, name: string): string[] {
  const text = readFileSync(source, 'utf8')
  const file = ts.createSourceFile('source.ts', text, ts.ScriptTarget.Latest, true)
  let fields: string[] | null = null
  file.forEachChild((node) => {
    if (ts.isInterfaceDeclaration(node) && node.name.text === name) {
      fields = node.members.map((member) => member.name?.getText(file) ?? '')
    }
  })
  if (fields === null) throw new Error(`interface ${name} not found in ${source.pathname}`)
  return fields
}

/**
 * One checker decides whether a value is a usable tool definition, and this spec is what
 * says the two entry points reading it stay one judgement rather than two.
 *
 * The compiler already holds the half that can be held: `FIELD_CHECKS` is a `Record` over
 * the field list and the field list is tied to `keyof AIToolHostDefinition` in both
 * directions, so a field with no check and a field the parent interface gained are both
 * compile errors. What no type can hold is whether each field's check is the RIGHT check,
 * so every row below carries the verdict it is owed and not an agreement between two
 * functions that agreed on nothing before this landed.
 */
test.group('contracts | one tool-definition checker, total over the composed type', () => {
  test('every row gets the verdict it is owed', ({ assert }) => {
    for (const row of ROWS) {
      const verdict = checkToolDefinition(row.candidate)
      if (row.verdict === 'ok') {
        assert.equal(verdict.kind, 'ok', `${row.why} should be admitted`)
        continue
      }
      assert.equal(verdict.kind, 'malformed', `${row.why} should be refused`)
      assert.equal(
        verdict.kind === 'malformed' ? verdict.field : '',
        row.verdict,
        `${row.why} should be refused for ${row.verdict}`
      )
    }
  })

  test('the boot validator refuses exactly the rows the checker refuses', ({ assert }) => {
    for (const row of ROWS) {
      let message: string | null = null
      try {
        assertAiConfig({
          allowedProviders: ['claude'],
          claude: { apiKey: 'k' },
          tools: { registry: [row.candidate as AIToolHostDefinition] },
        } as never)
      } catch (error) {
        message = error instanceof Error ? error.message : String(error)
      }
      if (row.verdict === 'ok') {
        assert.isNull(message, `${row.why} should boot: ${message}`)
        continue
      }
      assert.isString(message, `${row.why} should refuse the boot`)
      assert.include(
        message ?? '',
        row.verdict === 'definition' ? 'registry[0]' : `.${row.verdict}`,
        `${row.why} should name ${row.verdict} in the boot message`
      )
    }
  })

  test('the request path drops exactly the rows the checker refuses', async ({ assert }) => {
    for (const row of ROWS) {
      const resolved = await resolveToolRegistry(ctx, tenant, {
        resolveTools: async () => [row.candidate as AIToolHostDefinition],
      })
      assert.lengthOf(
        resolved.tools,
        row.verdict === 'ok' ? 1 : 0,
        `${row.why} should be ${row.verdict === 'ok' ? 'kept' : 'dropped'} by resolveToolRegistry`
      )
    }
  })

  test('the field list is the composed type and the table covers all of it', ({ assert }) => {
    // Anti-inert, and it is the assertion that would have caught `summarizeArgs`: the two
    // tests above pass over a table that omits a field, and the compiler cannot see a
    // field nobody wrote a ROW for, only one nobody wrote a CHECK for.
    const composed = [
      ...declaredFields(PARENT_SOURCE, 'AIToolDefinition'),
      ...declaredFields(HOST_SOURCE, 'AIToolHostDefinition'),
    ]
    assert.deepEqual(
      [...TOOL_DEFINITION_FIELDS].sort(),
      [...composed].sort(),
      'TOOL_DEFINITION_FIELDS is not the composed interface'
    )
    const covered = new Set(ROWS.map((row) => row.verdict))
    const uncovered = TOOL_DEFINITION_FIELDS.filter((field) => !covered.has(field))
    assert.deepEqual(uncovered, [], `fields with no refusal row: ${uncovered}`)
  })
})
