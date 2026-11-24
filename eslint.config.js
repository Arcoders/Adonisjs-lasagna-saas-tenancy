import { configApp } from '@adonisjs/eslint-config'

export default [
  // Never lint compiled output, coverage artifacts, or generated code.
  // `.adonisjs/` is the framework's codegen directory: it is gitignored and untracked,
  // so linting it reports formatting errors in a file nobody can fix and that is
  // rewritten on every `ace` run.
  // `*.generated.ts` joined the list with B3 of the AI bundle, which landed the first generated
  // file that lives in `src` rather than in a build directory. A formatting error in a file nobody
  // edits by hand is a lint failure with no fix: the only way to change it is to change the
  // generator, and teaching a generator prettier's line-breaking is a second implementation of
  // prettier. THE SUFFIX IS NOT AN ESCAPE HATCH, and that is held rather than asserted: rule 1 of
  // `check-ai-config-bounds.mjs` demands that the set of `*.generated.ts` files under
  // `packages/ai/src` is exactly the one file a generator reproduces, in both directions, so a
  // hand-written module cannot leave the lint set by taking the name.
  { ignores: ['**/build/**', '**/coverage/**', '**/.adonisjs/**', '**/*.generated.ts'] },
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
    // `src/runtime/` joined the list in wave 1 of the AI bundle, and the reason is a correction to
    // the paragraph above rather than a new subject. A glob cannot drift as a hand list drifts, but
    // it is keyed to a directory NAME, so it loses a file the moment a move renames the directory
    // out from under it. Measured: the move put `contract_version.ts` and `ai_exception.ts` into
    // `src/runtime/`, and with no edit here both would have left this block silently, which is the
    // same failure in a slower form. sol has no `src/runtime/` today, so this costs nothing there
    // and starts enforcing on the day it does.
    files: [
      'packages/*/src/sdk/**/*.ts',
      'packages/*/src/exceptions/**/*.ts',
      'packages/*/src/runtime/**/*.ts',
    ],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
    },
  },
]
