'use strict';

const chai = require('chai');
const path = require('path');
const fs = require('fs');

const assert = chai.assert;

// Simple test for configuration validation
describe('Configuration validation', function () {
    const ioPackage = require('../../io-package.json');

    it('should have correct version in io-package.json', function () {
        assert.equal(ioPackage.common.version, '16.0.0');
    });

    it('should have correct name in io-package.json', function () {
        assert.equal(ioPackage.common.name, 'floorplan-visualizer');
    });

    it('should have all 11 languages in titleLang', function () {
        const requiredLangs = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'];
        requiredLangs.forEach(lang => {
            assert.property(ioPackage.common.titleLang, lang, `Missing titleLang for ${lang}`);
            assert.isString(ioPackage.common.titleLang[lang]);
            assert.isAbove(ioPackage.common.titleLang[lang].length, 0);
        });
    });

    it('should have all 11 languages in desc', function () {
        const requiredLangs = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'];
        requiredLangs.forEach(lang => {
            assert.property(ioPackage.common.desc, lang, `Missing desc for ${lang}`);
            assert.isString(ioPackage.common.desc[lang]);
            assert.isAbove(ioPackage.common.desc[lang].length, 0);
        });
    });

    it('should have news entries with all languages', function () {
        const requiredLangs = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'];
        Object.entries(ioPackage.common.news).forEach(([version, translations]) => {
            requiredLangs.forEach(lang => {
                assert.property(translations, lang, `Missing news.${version}.${lang}`);
                assert.isString(translations[lang]);
            });
        });
    });

    it('should have native config with correct defaults', function () {
        assert.equal(ioPackage.native.adminPort, 8083);
        assert.equal(ioPackage.native.presentationPort, 8084);
        assert.equal(ioPackage.native.bind, '0.0.0.0');
    });
});

describe('package.json validation', function () {
    const pkg = require('../../package.json');

    it('should have correct version', function () {
        assert.equal(pkg.version, '16.0.0');
    });

    it('should have correct name', function () {
        assert.equal(pkg.name, 'iobroker.floorplan-visualizer');
    });

    it('should have required dependencies', function () {
        assert.property(pkg.dependencies, '@iobroker/adapter-core');
        assert.property(pkg.dependencies, 'express');
        assert.property(pkg.dependencies, 'socket.io');
    });

    it('should have required devDependencies', function () {
        assert.property(pkg.devDependencies, '@iobroker/testing');
        assert.property(pkg.devDependencies, '@iobroker/adapter-dev');
        assert.property(pkg.devDependencies, 'typescript');
    });

    it('should have correct engines', function () {
        assert.property(pkg.engines, 'node');
        assert.include(pkg.engines.node, '20');
    });

    it('should have test scripts', function () {
        assert.property(pkg.scripts, 'test:package');
        assert.property(pkg.scripts, 'test:integration');
        assert.property(pkg.scripts, 'test:unit');
        assert.property(pkg.scripts, 'lint');
        assert.property(pkg.scripts, 'build');
    });
});

describe('Admin i18n files', function () {
    const i18nDir = path.join(__dirname, '..', '..', 'admin', 'i18n');
    const requiredLangs = ['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk', 'zh-cn'];

    requiredLangs.forEach(lang => {
        it(`should have ${lang}.json`, function () {
            const filePath = path.join(i18nDir, `${lang}.json`);
            assert.isTrue(fs.existsSync(filePath), `Missing ${lang}.json`);
        });

        it(`should have valid JSON in ${lang}.json`, function () {
            const filePath = path.join(i18nDir, `${lang}.json`);
            assert.doesNotThrow(() => {
                JSON.parse(fs.readFileSync(filePath, 'utf8'));
            }, `Invalid JSON in ${lang}.json`);
        });

        it(`should have all required keys in ${lang}.json`, function () {
            const filePath = path.join(i18nDir, `${lang}.json`);
            const content = JSON.parse(fs.readFileSync(filePath, 'utf8'));
            const requiredKeys = [
                'Floor Plan Visualizer Settings',
                'General',
                'Editor port',
                'Port for the visual editor web interface',
                'Presentation port',
                'Port for the presentation mode (embedding in dashboards)',
                'IP address',
                'Network interface to bind (0.0.0.0 = all interfaces)'
            ];
            requiredKeys.forEach(key => {
                assert.property(content, key, `Missing key "${key}" in ${lang}.json`);
                assert.isString(content[key]);
                assert.isAbove(content[key].length, 0);
            });
        });
    });
});

describe('Admin jsonConfig', function () {
    const configPath = path.join(__dirname, '..', '..', 'admin', 'jsonConfig.json');

    it('should exist', function () {
        assert.isTrue(fs.existsSync(configPath));
    });

    it('should have valid JSON', function () {
        assert.doesNotThrow(() => {
            JSON.parse(fs.readFileSync(configPath, 'utf8'));
        });
    });

    it('should have correct structure', function () {
        const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        assert.equal(config.type, 'panel');
        assert.equal(config.title, 'Floor Plan Visualizer Settings');
        assert.isArray(config.items);
        assert.isAbove(config.items.length, 0);
    });

    it('should have adminApiTokenValue field in admin UI config', function () {
        const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        // Find the adminApiTokenValue field in the nested items structure
        let found = false;
        function findField(items) {
            for (const item of items) {
                if (item.name === 'adminApiTokenValue') {
                    found = true;
                    break;
                }
                if (item.items) {
                    findField(item.items);
                }
            }
        }
        findField(config.items);
        assert.isTrue(found, 'adminApiTokenValue field should exist in admin/jsonConfig.json');
    });

    it('should have adminApiTokenValue field marked as readOnly', function () {
        const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        let found = false;
        function findField(items) {
            for (const item of items) {
                if (item.name === 'adminApiTokenValue') {
                    found = true;
                    assert.equal(item.readOnly, true, 'adminApiTokenValue field should be readOnly');
                    break;
                }
                if (item.items) {
                    findField(item.items);
                }
            }
        }
        findField(config.items);
        assert.isTrue(found, 'adminApiTokenValue field should exist in admin/jsonConfig.json');
    });
});

describe('Main module syntax', function () {
    const mainPath = path.join(__dirname, '..', '..', 'main.js');
    const mainContent = fs.readFileSync(mainPath, 'utf8');

    it('should exist', function () {
        assert.isTrue(fs.existsSync(mainPath));
    });

    it('should have valid JavaScript syntax', function () {
        assert.doesNotThrow(() => {
            new Function(mainContent);
        }, 'main.js has syntax errors');
    });

    it('should export adapter class', function () {
        assert.include(mainContent, 'class FloorplanVisualizer');
        assert.include(mainContent, 'extends utils.Adapter');
        assert.include(mainContent, 'module.exports');
    });

    it('should have version matching package.json (16.0.0)', function () {
        assert.include(mainContent, '@version 16.0.0', 'main.js version comment should match package.json version');
    });

    it('should have initAdminApiToken function', function () {
        assert.include(mainContent, 'initAdminApiToken', 'main.js should have initAdminApiToken function');
    });

    it('should have initSessionSecret function', function () {
        assert.include(mainContent, 'initSessionSecret', 'main.js should have initSessionSecret function');
    });

    it('should have buildPublicPresentationConfig function', function () {
        assert.include(mainContent, 'buildPublicPresentationConfig', 'main.js should have buildPublicPresentationConfig function');
    });

    it('should have buildPresentationApp function', function () {
        assert.include(mainContent, 'buildPresentationApp', 'main.js should have buildPresentationApp function');
    });

    it('should have presentation config GET endpoint', function () {
        assert.include(mainContent, '/api/config', 'main.js should have presentation config GET endpoint');
    });

    it('should have requireAdminAuth middleware', function () {
        assert.include(mainContent, 'requireAdminAuth', 'main.js should have requireAdminAuth middleware');
    });

    it('should have requirePresentationAuth middleware', function () {
        assert.include(mainContent, 'requirePresentationAuth', 'main.js should have requirePresentationAuth middleware');
    });

    it('should have adminApiToken in protectedNative', function () {
        const ioPackage = require('../../io-package.json');
        assert.include(ioPackage.protectedNative, 'adminApiToken', 'adminApiToken should be in protectedNative');
    });

    it('should have sessionSecret in protectedNative', function () {
        const ioPackage = require('../../io-package.json');
        assert.include(ioPackage.protectedNative, 'sessionSecret', 'sessionSecret should be in protectedNative');
    });

    it('should have adminApiToken in encryptedNative', function () {
        const ioPackage = require('../../io-package.json');
        assert.include(ioPackage.encryptedNative, 'adminApiToken', 'adminApiToken should be in encryptedNative');
    });

    it('should have sessionSecret in encryptedNative', function () {
        const ioPackage = require('../../io-package.json');
        assert.include(ioPackage.encryptedNative, 'sessionSecret', 'sessionSecret should be in encryptedNative');
    });

    it('should have adminApiTokenValue in native config (not protected)', function () {
        const ioPackage = require('../../io-package.json');
        assert.property(ioPackage.native, 'adminApiTokenValue', 'adminApiTokenValue should be in native config');
    });

    it('should NOT have adminApiTokenValue in protectedNative', function () {
        const ioPackage = require('../../io-package.json');
        assert.notInclude(ioPackage.protectedNative, 'adminApiTokenValue', 'adminApiTokenValue should NOT be in protectedNative');
    });

    it('should NOT have adminApiTokenValue in encryptedNative', function () {
        const ioPackage = require('../../io-package.json');
        assert.notInclude(ioPackage.encryptedNative, 'adminApiTokenValue', 'adminApiTokenValue should NOT be in encryptedNative');
    });
});

describe('Editor HTML version consistency', function () {
    const editorPath = path.join(__dirname, '..', '..', 'www', 'editor.html');
    const pkg = require('../../package.json');

    it('should exist', function () {
        assert.isTrue(fs.existsSync(editorPath));
    });

    it('should display correct version matching package.json', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, `v${pkg.version}`, 'editor.html should display package.json version');
    });

    it('should load editor.js script', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'editor.js', 'editor.html should load editor.js');
    });

    it('should have login modal', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'loginModal', 'editor.html should have login modal');
    });

    it('should have admin token input field', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'loginToken', 'editor.html should have login token input');
    });

    it('should have administrative token label', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'Административный токен', 'editor.html should have administrative token label');
    });
});

describe('Presentation HTML', function () {
    const indexPath = path.join(__dirname, '..', '..', 'www', 'index.html');

    it('should exist', function () {
        assert.isTrue(fs.existsSync(indexPath));
    });

    it('should load config from /api/config', function () {
        const content = fs.readFileSync(indexPath, 'utf8');
        assert.include(content, '/api/config', 'presentation index.html should load config from /api/config');
    });

    it('should have planImageMissing function', function () {
        const content = fs.readFileSync(indexPath, 'utf8');
        assert.include(content, 'planImageMissing', 'presentation index.html should have planImageMissing function');
    });

    it('should have findFloorByParam function', function () {
        const content = fs.readFileSync(indexPath, 'utf8');
        assert.include(content, 'findFloorByParam', 'presentation index.html should have findFloorByParam function');
    });

    it('should read floor parameter from URL', function () {
        const content = fs.readFileSync(indexPath, 'utf8');
        assert.include(content, 'urlParams.get(\'floor\')', 'presentation index.html should read floor parameter from URL');
    });
});

describe('Auth token behavior', function () {
    const mainPath = path.join(__dirname, '..', '..', 'main.js');
    const mainContent = fs.readFileSync(mainPath, 'utf8');

    it('should generate token using crypto.randomBytes', function () {
        assert.include(mainContent, 'crypto.randomBytes(32).toString(\'hex\')', 'main.js should generate token using crypto.randomBytes');
    });

    it('should save token to native config via setForeignObjectAsync', function () {
        assert.include(mainContent, 'setForeignObjectAsync', 'main.js should save token via setForeignObjectAsync');
    });

    it('should check existing token before generating new one', function () {
        assert.include(mainContent, 'adminApiToken && typeof this.config.adminApiToken', 'main.js should check existing token before generating');
    });

    it('should use existing token on restart', function () {
        assert.include(mainContent, 'this.adminApiToken = this.config.adminApiToken', 'main.js should use existing token from config');
    });
});

describe('Session secret behavior', function () {
    const mainPath = path.join(__dirname, '..', '..', 'main.js');
    const mainContent = fs.readFileSync(mainPath, 'utf8');

    it('should generate session secret using crypto.randomBytes', function () {
        assert.include(mainContent, 'crypto.randomBytes(32).toString(\'hex\')', 'main.js should generate session secret using crypto.randomBytes');
    });

    it('should check existing session secret before generating new one', function () {
        assert.include(mainContent, 'sessionSecret && typeof this.config.sessionSecret', 'main.js should check existing session secret before generating');
    });
});

describe('Editor authorization behavior', function () {
    const mainPath = path.join(__dirname, '..', '..', 'main.js');
    const mainContent = fs.readFileSync(mainPath, 'utf8');

    it('should NOT have admin-api-token endpoint (token not exposed via HTTP)', function () {
        assert.notInclude(mainContent, '/api/admin-api-token', 'main.js should NOT have admin-api-token endpoint');
    });

    it('should have admin-login endpoint for token-based authentication', function () {
        assert.include(mainContent, '/api/login', 'main.js should have login endpoint');
    });

    it('should have session check endpoint', function () {
        assert.include(mainContent, '/api/session', 'main.js should have session check endpoint');
    });

    it('should have requireAdminAuth middleware', function () {
        assert.include(mainContent, 'requireAdminAuth', 'main.js should have requireAdminAuth middleware');
    });

    it('should not log token value in logs', function () {
        assert.notInclude(mainContent, 'console.log(token)', 'main.js should not log token');
        assert.notInclude(mainContent, 'this.log.info(token)', 'main.js should not log token');
    });

    it('should not have getAdminToken function exposed via HTTP', function () {
        assert.notInclude(mainContent, 'res.json({ token: self.adminApiToken })', 'main.js should not return token via HTTP response');
    });

    it('should populate adminApiTokenValue when generating new token', function () {
        assert.include(mainContent, 'adminApiTokenValue: this.adminApiToken', 'main.js should populate adminApiTokenValue when generating token');
    });

    it('should populate adminApiTokenValue when loading existing token', function () {
        assert.include(mainContent, 'this.config.adminApiTokenValue = this.adminApiToken', 'main.js should populate adminApiTokenValue when loading token');
    });

    it('should populate adminApiTokenValue when loading token from config state', function () {
        assert.include(mainContent, 'this.config.adminApiTokenValue = this.adminApiToken;', 'main.js should populate adminApiTokenValue when loading token from config state');
    });
});

describe('Editor JavaScript syntax', function () {
    const editorPath = path.join(__dirname, '..', '..', 'www', 'editor.js');

    it('editor.js should exist', function () {
        assert.isTrue(fs.existsSync(editorPath));
    });

    it('editor.js should have valid JavaScript syntax', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.doesNotThrow(() => {
            new Function(content);
        }, 'editor.js has syntax errors');
    });

    it('editor.js should have adminFetch function', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'function adminFetch', 'editor.js should have adminFetch function');
    });

    it('editor.js should have checkAuth function', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'function checkAuth', 'editor.js should have checkAuth function');
    });

    it('editor.js should have doLogin function', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'function doLogin', 'editor.js should have doLogin function');
    });

    it('editor.js should have loadConfig function', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'function loadConfig', 'editor.js should have loadConfig function');
    });

    it('editor.js should NOT have getAdminToken function', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.notInclude(content, 'function getAdminToken', 'editor.js should not have getAdminToken function');
        assert.notInclude(content, '/api/admin-api-token', 'editor.js should not call admin-api-token endpoint');
    });
});

describe('Editor JavaScript syntax', function () {
    const editorPath = path.join(__dirname, '..', '..', 'www', 'editor.js');

    it('editor.js should exist', function () {
        assert.isTrue(fs.existsSync(editorPath));
    });

    it('editor.js should have valid JavaScript syntax', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.doesNotThrow(() => {
            new Function(content);
        }, 'editor.js has syntax errors');
    });

    it('editor.js should have adminFetch function', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'function adminFetch', 'editor.js should have adminFetch function');
    });

    it('editor.js should have checkAuth function', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'function checkAuth', 'editor.js should have checkAuth function');
    });

    it('editor.js should have doLogin function', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'function doLogin', 'editor.js should have doLogin function');
    });

    it('editor.js should have loadConfig function', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'function loadConfig', 'editor.js should have loadConfig function');
    });
});

describe('Presentation HTML', function () {
    const indexPath = path.join(__dirname, '..', '..', 'www', 'index.html');

    it('should exist', function () {
        assert.isTrue(fs.existsSync(indexPath));
    });

    it('should load config from /api/config', function () {
        const content = fs.readFileSync(indexPath, 'utf8');
        assert.include(content, '/api/config', 'presentation index.html should load config from /api/config');
    });

    it('should have planImageMissing function', function () {
        const content = fs.readFileSync(indexPath, 'utf8');
        assert.include(content, 'planImageMissing', 'presentation index.html should have planImageMissing function');
    });

    it('should have findFloorByParam function', function () {
        const content = fs.readFileSync(indexPath, 'utf8');
        assert.include(content, 'findFloorByParam', 'presentation index.html should have findFloorByParam function');
    });

    it('should read floor parameter from URL', function () {
        const content = fs.readFileSync(indexPath, 'utf8');
        assert.include(content, 'urlParams.get(\'floor\')', 'presentation index.html should read floor parameter from URL');
    });

    it('should have valid JavaScript syntax', function () {
        const content = fs.readFileSync(indexPath, 'utf8');
        const scriptMatch = content.match(/<script>([\s\S]*?)<\/script>/);
        assert.isNotNull(scriptMatch, 'index.html should contain a script tag');
        if (scriptMatch) {
            assert.doesNotThrow(() => {
                new Function(scriptMatch[1]);
            }, 'index.html script should have valid JavaScript syntax');
        }
    });
});

describe('Presentation config handling', function () {
    const { sanitizeConfig, getDefaultConfig, validateConfig } = require('../../lib/configValidator');

    it('should return default config for empty input', function () {
        const result = getDefaultConfig();
        assert.isArray(result.floors);
        assert.equal(result.floors.length, 0);
    });

    it('should preserve valid config through sanitize', function () {
        const config = {
            viewBox: '0 0 100 100',
            floors: [{
                id: 'floor_1',
                name: 'Test Floor',
                image: '/uploads/test.png',
                layers: [{
                    id: 'layer_1',
                    name: 'Layer 1',
                    devices: [{
                        id: 'dev_1',
                        name: 'Device 1',
                        objType: 'switch',
                        stateIds: ['switch.0.test'],
                        x: 50,
                        y: 50
                    }]
                }]
            }]
        };
        const result = sanitizeConfig(config);
        assert.equal(result.floors.length, 1);
        assert.equal(result.floors[0].id, 'floor_1');
        assert.equal(result.floors[0].name, 'Test Floor');
    });

    it('should reject invalid config', function () {
        const result = validateConfig({ floors: [{ id: 123 }] });
        assert.isFalse(result.isValid());
    });

    it('should build presentation config with floors', function () {
        const config = {
            floors: [{
                id: 'floor_1',
                name: 'Test Floor',
                image: '/uploads/test.png',
                layers: [{
                    id: 'layer_1',
                    name: 'Layer 1',
                    devices: [{
                        id: 'dev_1',
                        name: 'Device 1',
                        objType: 'switch',
                        stateIds: ['switch.0.test'],
                        x: 50,
                        y: 50
                    }]
                }]
            }]
        };
        const sanitized = sanitizeConfig(config);
        assert.equal(sanitized.floors.length, 1);
        assert.equal(sanitized.floors[0].id, 'floor_1');
        assert.equal(sanitized.floors[0].name, 'Test Floor');
    });
});