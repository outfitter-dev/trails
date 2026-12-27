import { defineConfig } from 'oxlint';
import ultracite from 'ultracite/oxlint/core';

export default defineConfig({
  extends: [ultracite],
  globals: {
    Bun: 'readonly',
  },
  ignorePatterns: [
    'node_modules/**',
    'dist/**',
    '**/dist/**',
    '.turbo/**',
    '**/trails-adrs/scripts/lib/markdown-parser.generated.js',
    'adapters/cloudflare/src/deploy/node.generated.js',
  ],
  jsPlugins: [
    {
      name: 'trails-local',
      specifier: '@ontrails/oxlint-plugin',
    },
  ],
  overrides: [
    {
      // A helper defined beside the one test that uses it is easier to read.
      files: ['**/__tests__/**', '**/*.test.ts'],
      rules: { 'unicorn/consistent-function-scoping': 'off' },
    },
  ],
  rules: {
    'import/no-nodejs-modules': 'off',
    'import/no-relative-parent-imports': 'off',
    'jsdoc/check-tag-names': [
      'error',
      {
        definedTags: ['remarks'],
      },
    ],
    'no-warning-comments': [
      'error',
      {
        location: 'start',
        terms: ['todo:', 'fixme', 'xxx'],
      },
    ],
    'require-await': 'off',
    'trails-local/no-console-in-packages': [
      'error',
      {
        allowedPackages: [
          'cloudflare',
          'drizzle',
          'hono',
          'http',
          'observability',
          'test-support',
        ],
      },
    ],
    'trails-local/no-deep-relative-import': ['warn', { maxParentSegments: 2 }],
    'trails-local/no-nested-barrel': ['warn', { maxDepth: 2 }],
    'trails-local/no-process-env-in-packages': [
      'warn',
      { allowedPackages: ['cli', 'config', 'core', 'test-support'] },
    ],
    'trails-local/no-process-exit-in-packages': [
      'error',
      { allowedPackages: ['commander'] },
    ],
    'trails-local/no-retired-lexicon-terms': 'error',
    'trails-local/prefer-bun-api': 'warn',
    'trails-local/snapshot-location': 'warn',
    'trails-local/temp-audit-direct-framework-writes': 'warn',
    'trails-local/test-file-naming': 'warn',
    'typescript/require-await': 'off',
    'unicorn/custom-error-definition': 'off',
    'unicorn/prefer-import-meta-properties': 'off',
    'unicorn/text-encoding-identifier-case': 'off',
  },
});
