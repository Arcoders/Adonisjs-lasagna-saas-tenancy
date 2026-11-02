import { type ISOLATION_DRIVERS } from '../../types/contracts.js'
import type { EngineCatalog } from '../engine_catalog.js'
import SchemaPgDriver from './schema_pg_driver.js'
import DatabasePgDriver from './database_pg_driver.js'
import RowScopePgDriver from './rowscope_pg_driver.js'
import SqliteMemoryDriver from './sqlite_memory_driver.js'

/**
 * ISO-06's catalogue over the closed driver set: what each built-in driver answers about its engine.
 *
 * IT IS ASSEMBLED FROM THE DRIVERS' OWN DECLARATIONS AND IS NOT A SECOND STATEMENT OF THEM, which is
 * the one property ISO-06 asks of this record in those words. Each value is the driver class's own
 * `static catalog`, the same declaration its instance member reads, so the record cannot disagree
 * with the driver it describes. Writing `{ 'schema-pg': PG_CATALOG, ... }` here would have compiled
 * and read identically while being exactly the second statement, and a driver whose own answer later
 * changed would have left this record saying the old one.
 *
 * IT IS KEYED ON THE CLOSED TUPLE AND THAT IS THE COMPILE ERROR IT BUYS: a fifth name added to
 * `ISOLATION_DRIVERS` with no driver behind it fails this file in the same build. `06-isolation.md`
 * section 8 records that one input document says "all five isolation drivers" while only four values
 * were ever established, so the fifth name arriving is a real prospect and not a hypothetical, and
 * this is where it gets caught.
 *
 * IT IS UNPUBLISHED, deliberately. ISO-06 publishes four names, the three probe functions and
 * `RlsCatalogRow`, and this record is not among them: it answers a question about sol's OWN built-ins,
 * and a satellite asking it would be asking about drivers rather than about the driver it has. The
 * half that reaches a host-registered driver is requiredness on the contract, which the registry's
 * shape check enforces, and ISO-05's `protection` took the same division for the same reason.
 */
export const DRIVER_CATALOG: Record<(typeof ISOLATION_DRIVERS)[number], EngineCatalog> = {
  'schema-pg': SchemaPgDriver.catalog,
  'database-pg': DatabasePgDriver.catalog,
  'rowscope-pg': RowScopePgDriver.catalog,
  'sqlite-memory': SqliteMemoryDriver.catalog,
}
