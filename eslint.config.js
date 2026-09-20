import { configApp } from '@adonisjs/eslint-config'

export default [
  // Never lint compiled output, coverage artifacts, or generated code.
  // `.adonisjs/` is the framework's codegen directory: it is gitignored and untracked,
  // so linting it reports formatting errors in a file nobody can fix and that is
  // rewritten on every `ace` run.
  { ignores: ['**/build/**', '**/coverage/**', '**/.adonisjs/**'] },
  ...configApp(),
  {
    // Scope to TypeScript sources only, mirroring configApp so this block does
    // not accidentally pull compiled `.js` into the lint set.
    files: ['**/*.ts'],
    rules: {
      // Leading underscores are the signal for module-private caches and for
      // exported-but-test-only helpers, both of which the kernel carries.
      '@typescript-eslint/naming-convention': [
        'error',
        {
          selector: 'variable',
          format: ['camelCase', 'UPPER_CASE', 'PascalCase'],
          leadingUnderscore: 'allowSingleOrDouble',
        },
        { selector: 'typeLike', format: ['PascalCase'] },
        { selector: 'class', format: ['PascalCase'] },
        { selector: 'interface', format: ['PascalCase'], custom: { regex: '^I[A-Z]', match: false } },
      ],
      // Strict equality everywhere except the `== null` / `!= null` idiom, which
      // intentionally matches both null and undefined.
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      // The flagged sites are idiomatic `(await import('...')).default` dynamic
      // imports and lazy resolver calls. Extracting each to a temporary adds noise.
      '@unicorn/no-await-expression-member': 'off',
    },
  },
  {
    // Extra rigor on the ABI surfaces a satellite compiles against, where an
    // `any` or a `!` is a hole in somebody else's package rather than in ours.
    // These two are ESLint rules and not compiler flags, because `no-explicit-any`
    // and `no-non-null-assertion` have no tsconfig equivalent that scopes to a
    // file set, while `exactOptionalPropertyTypes` and `noUncheckedIndexedAccess`
    // are on repo-wide in the root tsconfig.
    //
    // THIS IS A GLOB AND NOT A FILE LIST, and that is the whole point.
    // `design/sol-build/_evidence/lint-scope-drift.mjs` measured the frozen tree's
    // version of this block, which named 24 files by hand, and found it covering
    // less of the surface it claims than it did the day it was written: a hand
    // list stops covering the surface the moment somebody adds a file to it. The
    // glob cannot drift. It matches nothing today, because wave 2 is what carries
    // `src/sdk/`, and it starts enforcing in the commit that creates the first
    // file under it with no edit here.
    files: ['packages/*/src/sdk/**/*.ts', 'packages/*/src/exceptions/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
    },
  },
]
