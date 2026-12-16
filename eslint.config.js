'use strict';

const js = require('@eslint/js');

const nodeGlobals = {
  require: 'readonly',
  module: 'writable',
  exports: 'writable',
  __dirname: 'readonly',
  __filename: 'readonly',
  process: 'readonly',
  console: 'readonly',
  Buffer: 'readonly',
  setTimeout: 'readonly',
  clearTimeout: 'readonly',
  setInterval: 'readonly',
  clearInterval: 'readonly',
  fetch: 'readonly',
  URL: 'readonly',
  URLSearchParams: 'readonly',
  TextEncoder: 'readonly',
  structuredClone: 'readonly'
};

module.exports = [
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'commonjs',
      globals: nodeGlobals
    },
    rules: {
      // 潜在缺陷
      eqeqeq: ['error', 'smart'],
      'no-var': 'error',
      'prefer-const': 'error',
      'no-unused-vars': ['error', { args: 'after-used', caughtErrors: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      'consistent-return': 'warn',
      'no-prototype-builtins': 'warn',
      // 命令行横幅使用全角空格对齐，属于有意为之，不按缺陷处理。
      'no-irregular-whitespace': ['error', { skipTemplates: true }],
      'no-fallthrough': 'error',
      'no-shadow': 'warn',
      'no-return-await': 'warn',

      // 复杂度与可维护性
      complexity: ['warn', 20],
      'max-depth': ['warn', 4],
      'max-lines-per-function': ['warn', { max: 160, skipBlankLines: true, skipComments: true }],
      'max-params': ['warn', 6]
    }
  },
  {
    files: ['**/*.test.js', 'tests/unit/**/*.js'],
    rules: {
      'max-lines-per-function': 'off',
      'max-params': 'off'
    }
  },
  {
    ignores: ['node_modules/**', 'public/**', 'legacy/**', 'evidence/**',
      'perf/results/**', 'perf/tools/**']
  }
];
