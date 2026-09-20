# @adonisjs-lasagna/sol

Sol is the multitenancy kernel for AdonisJS: schema-based PostgreSQL tenancy, the isolation driver
seam, the platform session, and the satellite ABI the rest of the platform compiles against.

## Status

`0.0.0`, and at this version the package publishes one thing.

```
./providers/sol_provider
```

That is not an oversight and it is not a placeholder. `design/sol-build/20-execution.md` builds sol
in waves, wave 1 is the root and the skeleton, and the kernel itself is carried in wave 2. What this
version carries is the machinery a package needs before it has any code worth reviewing: a build, a
typecheck, a unit suite that cannot pass over zero specs, a coverage floor measured rather than
declared, a lint scope that cannot drift, and a committed api-extractor golden, so that the first
line of behaviour lands with every instrument already watching it.

The one rule that could not wait is inside that provider. Sol and the package it replaces,
`@adonisjs-lasagna/saas-tenancy`, may never both be loaded in one process: both register a provider
binding the same container singletons, so two of them is a race whose symptom is intermittent
cross-tenant routing, and nothing throws. Sol's provider refuses to register in an application that
can reach the other package.

## Installing

```
npm i @adonisjs-lasagna/sol
```

and register the provider in `adonisrc.ts`:

```
providers: [
  () => import('@adonisjs-lasagna/sol/providers/sol_provider'),
]
```

## Where the design lives

`design/sol-build/README.md` in this repository is the front door. `03-abi.md` settles what this
package publishes and why, and `20-execution.md` carries the wave plan and the orderings that may
not be reversed.
