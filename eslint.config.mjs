// ioBroker ESLint flat config file
// Uses JavaScript-relevant configs from @iobroker/eslint-config,
// skipping TypeScript type-checked rules that require parserOptions.project
// and prettier rules that would disable other ESLint rules
import config from '@iobroker/eslint-config';

const [
    baseRules,           // 0: Base eslint rules for all files
    tsLanguageOptions,   // 1: TypeScript languageOptions (sets parser)
    tsRules,             // 2: TypeScript rules for .ts files - SKIP
    tsTypeCheckedRules,  // 3: TypeScript type-checked rules - SKIP (requires projectService)
    jsdocImportRules,    // 4: jsdoc + import plugins for all files
    prettierRules,       // 5: Prettier rules for all files - SKIP (disables other rules)
    languageOptions,     // 6: Globals + projectService: true
    jsdocImportJsRules,  // 7: jsdoc + import rules for .js files
    jsdocImportTsRules,  // 8: jsdoc + import rules for .ts files - SKIP
    importRules,         // 9: import plugin rules for all files
    tsRules2,            // 10: TypeScript rules for .ts files - SKIP
    jsRules,             // 11: JavaScript rules for .js files
] = config;

export default [
    baseRules,
    tsLanguageOptions,
    languageOptions,
    jsdocImportRules,
    importRules,
    jsRules,
    {
        // Override ignores to include test files and www/editor.js
        ignores: [
            '.dev-server/',
            '.vscode/',
            '*.config.mjs',
            'build',
            'dist',
            'admin/words.js',
            'admin/admin.d.ts',
            'admin/blockly.js',
            '**/adapter-config.d.ts',
        ],
    },
    {
        // Additional rules for JavaScript files
        files: ['**/*.js'],
        rules: {
            // Allow unused vars pattern _ for callback parameters in test files
            '@typescript-eslint/no-unused-vars': [
                'error',
                {
                    ignoreRestSiblings: true,
                    argsIgnorePattern: '^_',
                    caughtErrors: 'all',
                },
            ],
        },
    },
];
