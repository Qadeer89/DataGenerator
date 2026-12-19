import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['src/env.d.ts', 'dist', 'dist-ads', '.astro', 'public/runtime', 'test-results', 'playwright-report', 'node_modules'] },
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      'no-console': 'error',
      'no-eval': 'error',
      'no-new-func': 'error',
      'no-implied-eval': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
);
