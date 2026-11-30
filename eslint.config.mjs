import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import security from 'eslint-plugin-security'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default defineConfig([
    globalIgnores(['coverage/', 'dist/']),
    {
        files: ['**/*.{js,mjs,cjs,ts,mts,cts}'],
        extends: [js.configs.recommended, security.configs.recommended],
    },
    {
        files: ['**/*.{ts,mts,cts}'],
        extends: [tseslint.configs.recommended],
        rules: {
            '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
        },
    },
    {
        files: ['tests/e2e/**/*.mjs'],
        languageOptions: { globals: globals.node },
    },
    {
        files: ['tests/load/**/*.js'],
        languageOptions: { sourceType: 'module', globals: { __ENV: 'readonly' } },
    },
    {
        files: ['.docker/init-mongo.js'],
        languageOptions: {
            globals: { db: 'readonly', quit: 'readonly', rs: 'readonly', sleep: 'readonly' },
        },
    },
])
