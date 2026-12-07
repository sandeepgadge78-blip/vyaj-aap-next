export default [
  {
    files: ['packages/**/*.mjs', 'tests/**/*.mjs', 'scripts/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: {
        atob: 'readonly',
        Blob: 'readonly',
        btoa: 'readonly',
        Buffer: 'readonly',
        clearTimeout: 'readonly',
        console: 'readonly',
        crypto: 'readonly',
        document: 'readonly',
        Event: 'readonly',
        EventTarget: 'readonly',
        File: 'readonly',
        IDBKeyRange: 'readonly',
        IDBObjectStore: 'readonly',
        indexedDB: 'readonly',
        Intl: 'readonly',
        localStorage: 'readonly',
        navigator: 'readonly',
        performance: 'readonly',
        process: 'readonly',
        Response: 'readonly',
        setTimeout: 'readonly',
        structuredClone: 'readonly',
        TextDecoder: 'readonly',
        TextEncoder: 'readonly',
        URL: 'readonly',
        window: 'readonly'
      }
    },
    rules: {
      'eqeqeq': ['error', 'always'],
      'no-constant-condition': 'error',
      'no-dupe-keys': 'error',
      'no-undef': 'error',
      'no-unreachable': 'error',
      'no-unused-vars': ['error', {argsIgnorePattern: '^_', caughtErrors: 'none'}]
    }
  }
];
