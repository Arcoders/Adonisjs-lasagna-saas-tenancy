# Satellite packaging fixtures

Three fake satellite packages whose only difference is the `exports` map of their own
`package.json`. `behavior_satellite_discovery.spec.ts` installs them into a throwaway host and
asserts that `discoverSatellites` finds all three.

| Fixture | `exports` | What it exercises |
|---|---|---|
| `exports_string` | `"./index.js"` | the bare string form, which exports no `./package.json` subpath |
| `exports_default` | `{ ".": { "types", "default" } }` | a conditional map whose `default` any condition matches |
| `exports_import` | `{ ".": { "types", "import" } }` | the form `03-abi.md`'s ABI-01 permits and sol publishes its own nineteen entries under |

The third one is the fixture with a reason. It exports no `./package.json` and answers no `require`
condition, so both of the resolution routes the frozen `configure_kit.ts` carried were refused by it
and a satellite packaged the way the kernel is packaged was skipped in silence. That is finding 15 of
`WAVE-2-2026-10-31-the-carry.md`, and the spec holds its conditions against sol's own `package.json`
so the fixture cannot drift away from the shape it stands for.

They ship a `package.json`, an `index.js` and an `index.d.ts`, and nothing else. Both the directories
their manifests name, `stubs/migrations` and `db/migrations`, are absent on purpose:
`satelliteMigrationDirs` computes a path and reads no directory, so a fixture that shipped them would
be asserting about `cpSync` rather than about discovery. A case that needs a stub on disk ships its
own.
