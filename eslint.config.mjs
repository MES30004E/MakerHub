import tseslint from 'typescript-eslint';

export default [
  { ignores: ['dist/**', '.data/**', 'playwright-report/**', 'test-results/**', '.local/**'] },
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{mjs,tsx,ts}'],
    rules: {
      'no-constant-binary-expression': 'error', 'no-debugger': 'error', 'no-unsafe-finally': 'error',
      'no-unreachable': 'error', 'no-dupe-keys': 'error', eqeqeq: ['error', 'always'],
    },
  },
];
