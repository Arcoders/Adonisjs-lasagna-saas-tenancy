import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { AI_ROUTE_CRITERIA } from '../../../src/config/model_catalog.js'
import { ROUTE_CRITERIA } from '../../../src/egress/model_router.js'
import type { RouteCriterionName } from '../../../src/egress/model_router.js'

/**
 * W6 of `design/ai-rebuild/05-egress.md`: the sentence a host reads about a ranking criterion is
 * the sentence the router carries.
 *
 * THE DEFECT THIS PINS ALREADY HAPPENED, which is the whole argument for the spec. The published
 * TSDoc on `AiRouteCriterion` promised that an entry declaring no context window is "neutral, never
 * last: a bound nobody stated is not one this package invents". The router had been changed to sort
 * undeclared LAST, and its own docblock argued at length why neutral is intransitive and had
 * produced an 8k model outranking a 200k one. So the one criterion whose implementation had been
 * repaired was the one the published prose was wrong about, in the direction an operator would plan
 * around, and nothing could see it: a docblock is not a control.
 *
 * It is a control now because there is ONE string. `ROUTE_CRITERIA[name].description` is data and
 * this spec holds it against the prose in BOTH directions, so a sentence nobody carries is red and
 * a criterion whose sentence is missing is red.
 *
 * ## What this does NOT reach, in those words
 *
 * W6 asks for three artifacts: the source TSDoc, the EMITTED `build/src/config/model_catalog.d.ts`,
 * and `docs/reference/configuration.md`, "because checking only the source is checking the source
 * when the rendering is what a host reads". Two of those three cannot be held from here and both
 * reasons are structural rather than an omission:
 *
 *   - the emitted declaration exists only after `npm run build:ai`, and the unit runner does not
 *     build. A case reading `build/` would be green or absent depending on what somebody ran last,
 *     which is worse than not asserting it: `scripts/check-api-report.mjs` is what reads the
 *     emitted surface in this repository, and it runs on the committed golden.
 *   - `docs/reference/configuration.md` does not exist in this repository. `bin/test.ts` names the
 *     whole `docs` tier out for exactly that reason and says so: twelve carried specs read a
 *     documentation tree that is still wave 2's work. A witness written into that tier would not
 *     run, which is the trap D7 measured and recorded.
 *
 * So the rendering half of W6 is OWED, and it is owed loudly here rather than satisfied by a case
 * that reads the source twice.
 */

const SOURCE = new URL('../../../src/config/model_catalog.ts', import.meta.url)

/**
 * The bullet list on `AiRouteCriterion`, as criterion name to sentence.
 *
 * A bullet wraps across lines, so a continuation (` *   `, three spaces) joins the line above it.
 * Reading one line per bullet would have compared half a sentence, which passes for a short
 * description and silently stops checking the long ones.
 */
function publishedDescriptions(): Map<string, string> {
  const lines = readFileSync(SOURCE, 'utf8').split('\n')
  const start = lines.findIndex((line) => line.includes('Each bullet below is the published'))
  if (start < 0) throw new Error('no criterion bullet list in the AiRouteCriterion docblock')
  const found = new Map<string, string>()
  let current: string | undefined
  let text: string[] = []
  const settle = (): void => {
    if (current !== undefined) found.set(current, text.join(' ').replace(/\.$/, ''))
    current = undefined
    text = []
  }
  for (let at = start; at < lines.length; at += 1) {
    const line = lines[at] ?? ''
    if (line.startsWith('export type AiRouteCriterion')) break
    const bullet = /^ \* - `(\w+)`: (.*)$/.exec(line)
    if (bullet !== null) {
      settle()
      current = bullet[1]
      text = [bullet[2] ?? '']
      continue
    }
    if (current !== undefined) {
      const continuation = /^ \* {3}(\S.*)$/.exec(line)
      if (continuation !== null) {
        text.push(continuation[1] ?? '')
        continue
      }
      settle()
    }
  }
  settle()
  return found
}

test.group('contracts | the route criteria are documented in one place', () => {
  test('every criterion in the closed tuple has a table entry', ({ assert }) => {
    const missing = AI_ROUTE_CRITERIA.filter((name) => !Object.hasOwn(ROUTE_CRITERIA, name))
    assert.deepEqual(
      missing,
      [],
      'a criterion the tuple declares with no comparator. The compiler holds this too, since ' +
        'ROUTE_CRITERIA is a Record over the tuple, and the case is here so the claim is readable.'
    )
  })

  test('the table has nothing the tuple does not', ({ assert }) => {
    const extra = Object.keys(ROUTE_CRITERIA).filter(
      (name) => !(AI_ROUTE_CRITERIA as readonly string[]).includes(name)
    )
    assert.deepEqual(extra, [], 'a comparator for a criterion boot would refuse')
  })

  test('every table description is the published bullet, word for word', ({ assert }) => {
    const published = publishedDescriptions()
    for (const name of AI_ROUTE_CRITERIA) {
      const prose = published.get(name)
      assert.isDefined(prose, `\`${name}\` has no bullet on AiRouteCriterion`)
      assert.equal(
        ROUTE_CRITERIA[name as RouteCriterionName].description,
        prose,
        `the \`${name}\` description and its published bullet have drifted. One string, two ` +
          'readers: change both or change neither.'
      )
    }
  })

  test('the published list has no bullet for a criterion that does not exist', ({ assert }) => {
    const orphans = [...publishedDescriptions().keys()].filter(
      (name) => !(AI_ROUTE_CRITERIA as readonly string[]).includes(name)
    )
    assert.deepEqual(
      orphans,
      [],
      'a bullet promising a criterion no version implements, which is the direction a host plans ' +
        'around and the direction the `context` bullet was wrong in for a whole rail'
    )
  })

  test('the context bullet says what the router does, which it did not before W6', ({ assert }) => {
    const prose = publishedDescriptions().get('context') ?? ''
    assert.include(prose, 'sorts LAST')
    assert.notInclude(
      prose,
      'neutral, never last',
      'this is the sentence that was false: the router sorts an undeclared window last and has ' +
        'done since the intransitivity was found'
    )
  })
})
