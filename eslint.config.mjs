// ioBroker ESLint flat config file
// Uses JavaScript-relevant configs from @iobroker/eslint-config,
// skipping TypeScript type-checked rules that require parserOptions.project
// and prettier rules that would disable other ESLint rules
import config from '@iobroker/eslint-config';
import globals from 'globals';

const [
    baseRules,           // 0: Base eslint rules for all files
    tsLanguageOptions,   // 1: TypeScript languageOptions - SKIP (JS-only project)
    tsRules,             // 2: TypeScript rules for .ts files - SKIP
    tsTypeCheckedRules,  // 3: TypeScript type-checked rules - SKIP (requires projectService)
    jsdocImportRules,    // 4: jsdoc + import plugins for all files
    prettierRules,       // 5: Prettier rules for all files - SKIP
    languageOptions,     // 6: Globals + projectService: true - SKIP (disables Node.js globals)
    jsdocImportJsRules,  // 7: jsdoc + import rules for .js files
    jsdocImportTsRules,  // 8: jsdoc + import rules for .ts files - SKIP
    importRules,         // 9: import plugin rules for all files
    tsRules2,            // 10: TypeScript rules for .ts files - SKIP
    jsRules,             // 11: JavaScript rules for .js files
] = config;

export default [
    baseRules,
    jsdocImportRules,
    importRules,
    jsRules,
    {
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'commonjs',
            globals: {
                ...globals.node,
                ...globals.browser,
                describe: 'readonly',
                it: 'readonly',
                before: 'readonly',
                after: 'readonly',
                beforeEach: 'readonly',
                afterEach: 'readonly',
                assert: 'readonly',
            },
        },
    },
    {
        // Browser-specific globals for www/editor.js
        files: ['www/editor.js', 'www/**/*.js'],
        languageOptions: {
            globals: {
                ...globals.browser,
                window: 'readonly',
                document: 'readonly',
                navigator: 'readonly',
                localStorage: 'readonly',
                sessionStorage: 'readonly',
                location: 'readonly',
                fetch: 'readonly',
                console: 'readonly',
                setTimeout: 'readonly',
                setInterval: 'readonly',
                clearTimeout: 'readonly',
                clearInterval: 'readonly',
                io: 'readonly',
            },
        },
    },
    {
        // ES modules (.mjs files) - test files use import/export
        files: ['**/*.mjs'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            globals: {
                ...globals.node,
                ...globals.browser,
                describe: 'readonly',
                it: 'readonly',
                before: 'readonly',
                after: 'readonly',
                beforeEach: 'readonly',
                afterEach: 'readonly',
                assert: 'readonly',
            },
        },
    },
    {
        // Rules that conflict with existing code style
        rules: {
            curly: 'off',
            'brace-style': 'off',
            'prefer-template': 'off',
            // @typescript-eslint/no-unused-vars requires the TypeScript plugin
            // which is not included for JS-only projects. Base no-unused-vars
            // from config 0 handles unused variables instead.
            '@typescript-eslint/no-unused-vars': 'off',
            // Original config had no-unused-vars as 'warn', keep it as warning
            'no-unused-vars': 'warn',
            // Existing regex code uses spaces in regex literals
            'no-regex-spaces': 'off',
            // Existing code uses quoted property names for non-ASCII keys
            'quote-props': 'off',
            // Test code has redeclared variables in loops
            'no-redeclare': 'off',
        },
    },
];
