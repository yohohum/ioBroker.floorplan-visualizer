// ioBroker ESLint flat config file.
// Uses the official @iobroker/eslint-config (JavaScript-relevant parts),
// skipping TypeScript-only and prettier rules. Array indexes below reference
// @iobroker/eslint-config@2.3.4 output (verified against its eslint.config.mjs source).
// Indexes 0, 4, 9, 11 are used; the rest (TypeScript / prettier / shared globals /
// per-file jsdoc js rules) are intentionally skipped so environments can be set
// per file type without introducing new rule errors.
import config from '@iobroker/eslint-config';
import globals from 'globals';

const [
    baseRules,      // 0: base eslint rules for all files
    ,               // 1: TypeScript languageOptions - SKIP (JS-only project)
    ,               // 2: TypeScript rules for .ts files - SKIP
    ,               // 3: TypeScript type-checked rules - SKIP (requires projectService)
    jsdocImportRules, // 4: jsdoc + import plugins for all files
    ,               // 5: Prettier rules for all files - SKIP
    ,               // 6: languageOptions (globals.node applied to every file) - SKIP
    ,               // 7: jsdoc + import rules for .js files - SKIP (adds jsdoc/tag-lines as error)
    ,               // 8: TypeScript jsdoc/import rules - SKIP
    importRules,    // 9: import plugin rules for all files
    ,               // 10: TypeScript rules for .ts files - SKIP
    jsRules,        // 11: JavaScript rules for .js files
] = config;

// `globals.node` (v17) does not list `self`, which is a real Node.js global since v22.
const nodeGlobals = {
    ...globals.node,
    self: true,
};

export default [
    baseRules,
    jsdocImportRules,
    importRules,
    jsRules,
    {
        // Lint the flat config file itself with Node.js globals (ESM).
        files: ['eslint.config.mjs'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            globals: nodeGlobals,
        },
    },
    {
        // Node.js backend files (main.js, lib/**/*.js) - Node.js globals only.
        files: ['main.js', 'lib/**/*.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'commonjs',
            globals: nodeGlobals,
        },
    },
    {
        // Test files - Node.js globals plus the Mocha globals really used by tests.
        files: ['test/**/*.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'commonjs',
            globals: {
                ...nodeGlobals,
                describe: 'readonly',
                it: 'readonly',
                before: 'readonly',
                after: 'readonly',
                beforeEach: 'readonly',
                afterEach: 'readonly',
                assert: 'readonly',
                expect: 'readonly',
                should: 'readonly',
            },
        },
    },
    {
        // Browser scripts (www/editor.js) - browser globals only, sourceType script.
        files: ['www/editor.js', 'www/**/*.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: {
                ...globals.browser,
                io: 'readonly',
            },
        },
    },
    {
        // External tooling (opencode skill submodule) is not project source.
        ignores: ['.opencode/**'],
    },
    {
        // Rules that conflict with the existing code style (kept as warnings/off per rule).
        rules: {
            curly: 'off',
            'brace-style': 'off',
            'prefer-template': 'off',
            '@typescript-eslint/no-unused-vars': 'off',
            'no-unused-vars': 'warn',
            'no-regex-spaces': 'off',
            'quote-props': 'off',
            'no-redeclare': 'off',
        },
    },
];
