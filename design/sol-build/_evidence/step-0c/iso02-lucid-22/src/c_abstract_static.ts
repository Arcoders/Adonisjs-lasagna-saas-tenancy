/*
 * Probe C, NEGATIVE: the "abstract static" spelling the audit's finding 4 leans on.
 * Expected: tsc exit 2 with TS1243 ('static' modifier cannot be used with 'abstract' modifier).
 */
import { BaseModel } from '@adonisjs/lucid/orm'

export type Plane = 'tenant' | 'backoffice' | 'central'

export abstract class PlaneBase extends BaseModel {
  abstract static plane: Plane
}
