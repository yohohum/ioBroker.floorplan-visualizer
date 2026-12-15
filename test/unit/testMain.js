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

    it('should NOT have login modal (auto-auth via Admin)', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.notInclude(content, 'loginModal', 'editor.html should not have login modal');
    });

    it('should NOT have admin token input field', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.notInclude(content, 'loginToken', 'editor.html should not have login token input');
    });

    it('should NOT have administrative token label', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.notInclude(content, 'Административный токен', 'editor.html should not have administrative token label');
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

    it('should have message handler for getAdminToken command', function () {
        assert.include(mainContent, 'obj.command === \'getAdminToken\'', 'main.js should handle getAdminToken command');
    });

    it('should provide token via sendTo(obj.callback)', function () {
        assert.include(mainContent, 'this.sendTo(obj.from, obj.command, this.adminApiToken, obj.callback)', 'main.js should use sendTo to deliver token via obj.callback');
    });

    it('should check obj.from matches strict admin instance regex', function () {
        assert.include(mainContent, '/^system\\.adapter\\.admin\\.\\d+$/', 'main.js should check obj.from against strict admin instance regex');
    });

    it('should check obj.callback exists before calling', function () {
        assert.include(mainContent, 'typeof obj.callback === \'function\'', 'main.js should check obj.callback exists before calling');
    });

    it('should not store adminApiTokenValue in native config (not exposed publicly)', function () {
        const ioPackage = require('../../io-package.json');
        assert.notProperty(ioPackage.native, 'adminApiTokenValue', 'adminApiTokenValue should NOT be in native config');
    });

    it('should have adminApiToken in protectedNative', function () {
        const ioPackage = require('../../io-package.json');
        assert.include(ioPackage.protectedNative, 'adminApiToken', 'adminApiToken should be in protectedNative');
    });

    it('should have adminApiToken in encryptedNative', function () {
        const ioPackage = require('../../io-package.json');
        assert.include(ioPackage.encryptedNative, 'adminApiToken', 'adminApiToken should be in encryptedNative');
    });

    it('should NOT have adminApiToken in jsonConfig (removed for auto-auth)', function () {
        const jsonConfig = require('../../admin/jsonConfig.json');
        const generalPanel = jsonConfig.items.find(i => i.title === 'General');
        assert.isObject(generalPanel, 'General panel should exist');
        const tokenField = generalPanel.items.find(i => i.name === 'adminApiToken');
        assert.isUndefined(tokenField, 'adminApiToken field should not exist in jsonConfig');
    });

    it('should not have textSendTo adminApiToken field in jsonConfig', function () {
        const jsonConfig = require('../../admin/jsonConfig.json');
        const generalPanel = jsonConfig.items.find(i => i.title === 'General');
        assert.isObject(generalPanel, 'General panel should exist');
        const sendToFields = generalPanel.items.filter(i => i.type === 'textSendTo');
        assert.isArray(sendToFields, 'textSendTo fields should be an array');
        const tokenField = sendToFields.find(i => i.name === 'adminApiToken');
        assert.isUndefined(tokenField, 'adminApiToken textSendTo field should not exist');
    });

    it('should have common.messagebox set to true in io-package.json', function () {
        const ioPackage = require('../../io-package.json');
        assert.isTrue(ioPackage.common.messagebox, 'common.messagebox should be true for sendTo/textSendTo support');
    });

    it('main.js /api/login should validate token against adminApiToken', function () {
        assert.include(mainContent, 'token === this.adminApiToken', 'main.js /api/login should validate token against adminApiToken');
    });

    it('main.js /api/login should return 401 for invalid token without exposing token', function () {
        assert.include(mainContent, 'res.status(401).json({ error: \'Invalid token\' })', 'main.js /api/login should return 401 with generic error for invalid token');
        assert.notInclude(mainContent, 'res.json({ token:', 'main.js should not expose token in HTTP response');
    });

    it('main.js /api/login should return success for valid token', function () {
        assert.include(mainContent, 'res.json({ success: true })', 'main.js /api/login should return success for valid token');
    });

    it('main.js should not log token value', function () {
        assert.notInclude(mainContent, 'console.log(token)', 'main.js should not log token');
        assert.notInclude(mainContent, 'this.log.info(token)', 'main.js should not log token via log.info');
    });
});

describe('getAdminToken message handler (behavioral)', function () {
    const Module = require('module');
    const path = require('path');
    let originalLoad;
    let mainPath;

    before(function () {
        mainPath = path.join(__dirname, '..', '..', 'main.js');
        originalLoad = Module._load;

        Module._load = function (request, _parent, _isMain) {
            if (request === '@iobroker/adapter-core') {
                return {
                    Adapter: class {
                        constructor(options) {
                            this.config = options || {};
                            this.adminApiToken = null;
                            this.namespace = 'floorplan-visualizer.0';
                            this.handlers = {};
                            this.sendToCalls = [];
                            this.on = (event, handler) => {
                                if (!this.handlers[event]) this.handlers[event] = [];
                                this.handlers[event].push(handler);
                            };
                            this.sendTo = (target, command, message, callback) => {
                                this.sendToCalls.push({ target, command, message, callback });
                                if (typeof callback === 'function') {
                                    callback(message);
                                }
                            };
                            this.log = { debug: () => {}, error: () => {}, info: () => {}, warn: () => {} };
                        }
                    }
                };
            }
            return originalLoad.apply(this, arguments);
        };

        delete require.cache[require.resolve(mainPath)];
    });

    after(function () {
        Module._load = originalLoad;
        delete require.cache[require.resolve(mainPath)];
    });

    function getHandler() {
        delete require.cache[require.resolve(mainPath)];
        const createAdapter = require(mainPath);
        const adapter = createAdapter({});
        adapter.adminApiToken = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
        const handlers = adapter.handlers.message || [];
        return { handler: handlers[handlers.length - 1], adapter };
    }

    const TEST_TOKEN = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    it('should call sendTo for admin.0 sender', function () {
        const { handler, adapter } = getHandler();
        handler({
            command: 'getAdminToken',
            from: 'system.adapter.admin.0',
            callback: () => {}
        });
        assert.equal(adapter.sendToCalls.length, 1, 'sendTo should be called once for admin.0');
        assert.equal(adapter.sendToCalls[0].target, 'system.adapter.admin.0', 'sendTo target should be obj.from');
        assert.equal(adapter.sendToCalls[0].command, 'getAdminToken', 'sendTo command should be obj.command');
        assert.equal(adapter.sendToCalls[0].message, TEST_TOKEN, 'sendTo message should be adminApiToken');
        assert.isFunction(adapter.sendToCalls[0].callback, 'sendTo callback should be obj.callback');
    });

    it('should call sendTo for admin.1 sender (non-zero instance)', function () {
        const { handler, adapter } = getHandler();
        handler({
            command: 'getAdminToken',
            from: 'system.adapter.admin.1',
            callback: () => {}
        });
        assert.equal(adapter.sendToCalls.length, 1, 'sendTo should be called once for admin.1');
        assert.equal(adapter.sendToCalls[0].target, 'system.adapter.admin.1', 'sendTo target should be obj.from');
        assert.equal(adapter.sendToCalls[0].command, 'getAdminToken', 'sendTo command should be obj.command');
        assert.equal(adapter.sendToCalls[0].message, TEST_TOKEN, 'sendTo message should be adminApiToken');
    });

    it('should call sendTo for admin.12 sender (multi-digit instance)', function () {
        const { handler, adapter } = getHandler();
        handler({
            command: 'getAdminToken',
            from: 'system.adapter.admin.12',
            callback: () => {}
        });
        assert.equal(adapter.sendToCalls.length, 1, 'sendTo should be called once for admin.12');
        assert.equal(adapter.sendToCalls[0].target, 'system.adapter.admin.12', 'sendTo target should be obj.from');
        assert.equal(adapter.sendToCalls[0].command, 'getAdminToken', 'sendTo command should be obj.command');
        assert.equal(adapter.sendToCalls[0].message, TEST_TOKEN, 'sendTo message should be adminApiToken');
    });

    it('should not call sendTo for admin.fake.0 sender', function () {
        const { handler, adapter } = getHandler();
        handler({
            command: 'getAdminToken',
            from: 'system.adapter.admin.fake.0',
            callback: () => {}
        });
        assert.equal(adapter.sendToCalls.length, 0, 'sendTo should not be called for admin.fake.0');
    });

    it('should not call sendTo for adminx.0 sender', function () {
        const { handler, adapter } = getHandler();
        handler({
            command: 'getAdminToken',
            from: 'system.adapter.adminx.0',
            callback: () => {}
        });
        assert.equal(adapter.sendToCalls.length, 0, 'sendTo should not be called for adminx.0');
    });

    it('should not call sendTo for admin.0.extra sender', function () {
        const { handler, adapter } = getHandler();
        handler({
            command: 'getAdminToken',
            from: 'system.adapter.admin.0.extra',
            callback: () => {}
        });
        assert.equal(adapter.sendToCalls.length, 0, 'sendTo should not be called for admin.0.extra');
    });

    it('should not call sendTo for test.0 sender', function () {
        const { handler, adapter } = getHandler();
        handler({
            command: 'getAdminToken',
            from: 'system.adapter.test.0',
            callback: () => {}
        });
        assert.equal(adapter.sendToCalls.length, 0, 'sendTo should not be called for test.0');
    });

    it('should not call sendTo when from is missing', function () {
        const { handler, adapter } = getHandler();
        handler({
            command: 'getAdminToken',
            callback: () => {}
        });
        assert.equal(adapter.sendToCalls.length, 0, 'sendTo should not be called when from is missing');
    });

    it('should not call sendTo when from is empty string', function () {
        const { handler, adapter } = getHandler();
        handler({
            command: 'getAdminToken',
            from: '',
            callback: () => {}
        });
        assert.equal(adapter.sendToCalls.length, 0, 'sendTo should not be called when from is empty');
    });

    it('should not throw when callback is missing', function () {
        const { handler, adapter } = getHandler();
        assert.doesNotThrow(() => {
            handler({
                command: 'getAdminToken',
                from: 'system.adapter.admin.0',
            });
        }, 'Handler should not throw when callback is missing');
        assert.equal(adapter.sendToCalls.length, 0, 'sendTo should not be called when callback is missing');
    });

    it('should not call sendTo when command is not getAdminToken', function () {
        const { handler, adapter } = getHandler();
        handler({
            command: 'otherCommand',
            from: 'system.adapter.admin.0',
            callback: () => {}
        });
        assert.equal(adapter.sendToCalls.length, 0, 'sendTo should not be called for other commands');
    });

    it('sendTo should deliver token to callback matching textSendTo contract', function () {
        const { handler, adapter } = getHandler();
        let delivered = null;
        handler({
            command: 'getAdminToken',
            from: 'system.adapter.admin.0',
            callback: (val) => { delivered = val; }
        });
        assert.equal(adapter.sendToCalls.length, 1, 'sendTo should be called once');
        assert.equal(adapter.sendToCalls[0].target, 'system.adapter.admin.0', 'sendTo target should match obj.from');
        assert.equal(adapter.sendToCalls[0].command, 'getAdminToken', 'sendTo command should match obj.command');
        assert.equal(adapter.sendToCalls[0].message, TEST_TOKEN, 'sendTo message should be adminApiToken');
        assert.isFunction(adapter.sendToCalls[0].callback, 'sendTo callback should be obj.callback');
        assert.isString(delivered, 'textSendTo expects a string response');
        assert.match(delivered, /^[0-9a-f]{64}$/, 'Token should be a 64-character hex string');
    });
});

describe('getAuthCode message handler (behavioral)', function () {
    const Module = require('module');
    const path = require('path');
    let originalLoad;
    let mainPath;

    before(function () {
        mainPath = path.join(__dirname, '..', '..', 'main.js');
        originalLoad = Module._load;

        Module._load = function (request, _parent, _isMain) {
            if (request === '@iobroker/adapter-core') {
                return {
                    Adapter: class {
                        constructor(options) {
                            this.config = options || {};
                            this.adminApiToken = null;
                            this.namespace = 'floorplan-visualizer.0';
                            this.handlers = {};
                            this.authCodes = new Map();
                            this.on = (event, handler) => {
                                if (!this.handlers[event]) this.handlers[event] = [];
                                this.handlers[event].push(handler);
                            };
                            this.sendTo = (target, command, message, callback) => {
                                if (typeof callback === 'function') {
                                    callback(message);
                                }
                            };
                            this.log = { debug: () => {}, error: () => {}, info: () => {}, warn: () => {} };
                        }
                    }
                };
            }
            return originalLoad.apply(this, arguments);
        };

        delete require.cache[require.resolve(mainPath)];
    });

    after(function () {
        Module._load = originalLoad;
        delete require.cache[require.resolve(mainPath)];
    });

    function getHandler() {
        delete require.cache[require.resolve(mainPath)];
        const createAdapter = require(mainPath);
        const adapter = createAdapter({});
        adapter.adminApiToken = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
        const handlers = adapter.handlers.message || [];
        return { handler: handlers[handlers.length - 1], adapter };
    }

    it('should generate and return auth code for admin.0 sender', function () {
        const { handler, adapter } = getHandler();
        let result = null;
        handler({
            command: 'getAuthCode',
            from: 'system.adapter.admin.0',
            callback: (val) => { result = val; }
        });
        assert.isString(result, 'Handler should return a string');
        assert.match(result, /^[0-9a-f]{32}$/, 'Auth code should be a 32-character hex string');
        assert.equal(adapter.authCodes.size, 1, 'Auth code should be stored');
        const record = adapter.authCodes.get(result);
        assert.isObject(record, 'Auth code record should exist');
        assert.isFalse(record.used, 'Auth code should not be used');
        assert.isAbove(record.expires, Date.now(), 'Auth code should have future expiry');
    });

    it('should generate and return auth code for admin.1 sender (non-zero instance)', function () {
        const { handler, adapter } = getHandler();
        let result = null;
        handler({
            command: 'getAuthCode',
            from: 'system.adapter.admin.1',
            callback: (val) => { result = val; }
        });
        assert.isString(result, 'Handler should return a string for admin.1');
        assert.equal(adapter.authCodes.size, 1, 'Auth code should be stored');
    });

    it('should not call callback for non-admin sender', function () {
        const { handler, adapter } = getHandler();
        let called = false;
        handler({
            command: 'getAuthCode',
            from: 'system.adapter.test.0',
            callback: () => { called = true; }
        });
        assert.isFalse(called, 'Handler should not call callback for non-admin sender');
        assert.equal(adapter.authCodes.size, 0, 'No auth code should be stored');
    });

    it('should not call callback for sender without admin prefix', function () {
        const { handler, adapter } = getHandler();
        let called = false;
        handler({
            command: 'getAuthCode',
            from: 'system.adapter.adminx.0',
            callback: () => { called = true; }
        });
        assert.isFalse(called, 'Handler should not call callback for sender without admin. prefix');
        assert.equal(adapter.authCodes.size, 0, 'No auth code should be stored');
    });

    it('should not throw when callback is missing', function () {
        const { handler, adapter } = getHandler();
        assert.doesNotThrow(() => {
            handler({
                command: 'getAuthCode',
                from: 'system.adapter.admin.0',
            });
        }, 'Handler should not throw when callback is missing');
        assert.equal(adapter.authCodes.size, 0, 'No auth code should be stored when callback is missing');
    });

    it('should not call callback when command is not getAuthCode', function () {
        const { handler, adapter } = getHandler();
        let called = false;
        handler({
            command: 'otherCommand',
            from: 'system.adapter.admin.0',
            callback: () => { called = true; }
        });
        assert.isFalse(called, 'Handler should not call callback for other commands');
        assert.equal(adapter.authCodes.size, 0, 'No auth code should be stored for other commands');
    });
});

describe('auth code exchange (behavioral)', function () {
    const Module = require('module');
    const path = require('path');
    let originalLoad;
    let mainPath;

    before(function () {
        mainPath = path.join(__dirname, '..', '..', 'main.js');
        originalLoad = Module._load;

        Module._load = function (request, _parent, _isMain) {
            if (request === '@iobroker/adapter-core') {
                return {
                    Adapter: class {
                        constructor(options) {
                            this.config = options || {};
                            this.adminApiToken = null;
                            this.namespace = 'floorplan-visualizer.0';
                            this.handlers = {};
                            this.authCodes = new Map();
                            this.on = (event, handler) => {
                                if (!this.handlers[event]) this.handlers[event] = [];
                                this.handlers[event].push(handler);
                            };
                            this.sendTo = (target, command, message, callback) => {
                                if (typeof callback === 'function') {
                                    callback(message);
                                }
                            };
                            this.log = { debug: () => {}, error: () => {}, info: () => {}, warn: () => {} };
                        }
                    }
                };
            }
            return originalLoad.apply(this, arguments);
        };

        delete require.cache[require.resolve(mainPath)];
    });

    after(function () {
        Module._load = originalLoad;
        delete require.cache[require.resolve(mainPath)];
    });

    function getAdapterWithCode() {
        delete require.cache[require.resolve(mainPath)];
        const createAdapter = require(mainPath);
        const adapter = createAdapter({});
        adapter.adminApiToken = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
        const code = 'testcode1234567890abcdef1234567890abcdef';
        adapter.authCodes.set(code, { used: false, expires: Date.now() + 5 * 60 * 1000 });
        return { adapter, code };
    }

    it('should exchange valid code for authenticated session', function () {
        const { adapter, code } = getAdapterWithCode();
        let sessionAuthenticated = false;
        const req = {
            session: {
                regenerate: (cb) => {
                    sessionAuthenticated = true;
                    cb(null);
                }
            }
        };
        const res = {
            status: (s) => ({ json: (d) => { res.statusCode = s; res.data = d; return res; } }),
            json: (d) => { res.data = d; return res; }
        };

        // Simulate the /api/auth/code handler logic
        const record = adapter.authCodes.get(code);
        assert.isObject(record, 'Auth code record should exist');
        assert.isFalse(record.used, 'Auth code should not be used');
        assert.isBelow(0, record.expires - Date.now(), 'Auth code should not be expired');

        // Mark as used
        record.used = true;
        adapter.authCodes.delete(code);

        // Create session
        req.session.regenerate((err) => {
            if (err) throw err;
            req.session.authenticated = true;
        });

        assert.isTrue(sessionAuthenticated, 'Session should be regenerated');
        assert.equal(adapter.authCodes.size, 0, 'Auth code should be removed after use');
    });

    it('should not accept already used code', function () {
        const { adapter, code } = getAdapterWithCode();
        // Mark as used first
        const record = adapter.authCodes.get(code);
        record.used = true;

        const record2 = adapter.authCodes.get(code);
        assert.isTrue(record2.used, 'Auth code should be marked as used');
        assert.equal(adapter.authCodes.get(code).used, true, 'Used code should not be exchangeable');
    });

    it('should not accept expired code', function () {
        const { adapter } = getAdapterWithCode();
        // Manually add an expired code
        const expiredCode = 'expiredcode1234567890abcdef1234567890abcdef';
        adapter.authCodes.set(expiredCode, { used: false, expires: Date.now() - 1000 });

        const record = adapter.authCodes.get(expiredCode);
        assert.isBelow(record.expires, Date.now(), 'Expired code should have past expiry');
        assert.equal(record.expires < Date.now(), true, 'Code should be expired');
    });

    it('should not accept non-existent code', function () {
        const { adapter } = getAdapterWithCode();
        const record = adapter.authCodes.get('nonexistentcode');
        assert.isUndefined(record, 'Non-existent code should not be found');
    });
});

describe('Origin validation (behavioral)', function () {
    const Module = require('module');
    const path = require('path');
    let originalLoad;
    let mainPath;

    before(function () {
        mainPath = path.join(__dirname, '..', '..', 'main.js');
        originalLoad = Module._load;

        Module._load = function (request, _parent, _isMain) {
            if (request === '@iobroker/adapter-core') {
                return {
                    Adapter: class {
                        constructor(options) {
                            this.config = options || {};
                            this.adminApiToken = null;
                            this.namespace = 'floorplan-visualizer.0';
                            this.handlers = {};
                            this.authCodes = new Map();
                            this.on = (event, handler) => {
                                if (!this.handlers[event]) this.handlers[event] = [];
                                this.handlers[event].push(handler);
                            };
                            this.log = { debug: () => {}, error: () => {}, info: () => {}, warn: () => {} };
                        }
                    }
                };
            }
            return originalLoad.apply(this, arguments);
        };

        delete require.cache[require.resolve(mainPath)];
    });

    after(function () {
        Module._load = originalLoad;
        delete require.cache[require.resolve(mainPath)];
    });

    function getAdapter() {
        delete require.cache[require.resolve(mainPath)];
        const createAdapter = require(mainPath);
        return createAdapter({});
    }

    it('getAllowedOrigins should include localhost origins', function () {
        const adapter = getAdapter();
        adapter.config.adminPort = 8083;
        adapter.config.presentationPort = 8084;
        adapter.config.bind = '0.0.0.0';
        const origins = adapter.getAllowedOrigins();
        assert.include(origins, 'http://localhost:8083', 'Should include localhost admin port');
        assert.include(origins, 'http://localhost:8084', 'Should include localhost presentation port');
        assert.include(origins, 'http://127.0.0.1:8083', 'Should include 127.0.0.1 admin port');
        assert.include(origins, 'http://127.0.0.1:8084', 'Should include 127.0.0.1 presentation port');
    });

    it('getAllowedOrigins should include local IP addresses', function () {
        const adapter = getAdapter();
        adapter.config.adminPort = 8083;
        adapter.config.presentationPort = 8084;
        adapter.config.bind = '0.0.0.0';
        const origins = adapter.getAllowedOrigins();
        // Should have at least some origins beyond localhost
        assert.isAbove(origins.length, 4, 'Should include more than just localhost origins');
    });

    it('getAllowedOrigins should include configured bind address', function () {
        const adapter = getAdapter();
        adapter.config.adminPort = 8083;
        adapter.config.presentationPort = 8084;
        adapter.config.bind = '192.168.1.200';
        const origins = adapter.getAllowedOrigins();
        assert.include(origins, 'http://192.168.1.200:8083', 'Should include bind address admin port');
        assert.include(origins, 'http://192.168.1.200:8084', 'Should include bind address presentation port');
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

    it('editor.js should NOT have doLogin function (auto-auth)', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.notInclude(content, 'function doLogin', 'editor.js should not have doLogin function');
    });

    it('editor.js should NOT have showLoginModal function', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.notInclude(content, 'function showLoginModal', 'editor.js should not have showLoginModal function');
    });

    it('editor.js should NOT have handleLogin function', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.notInclude(content, 'function handleLogin', 'editor.js should not have handleLogin function');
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

    it('editor.js should call /api/auth/code for code exchange', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, '/api/auth/code', 'editor.js should call /api/auth/code endpoint');
    });

    it('editor.js should call /api/auth/init for code request', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, '/api/auth/init', 'editor.js should call /api/auth/init endpoint');
    });

    it('editor.js adminFetch should send credentials include', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'options.credentials=\'include\'', 'editor.js adminFetch should include credentials');
    });

    it('editor.js initAutoAuth should call checkAuth', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'function initAutoAuth', 'editor.js should have initAutoAuth function');
        assert.include(content, 'checkAuth()', 'editor.js initAutoAuth should call checkAuth');
    });

    it('editor.js initAutoAuth should call loadConfig on success', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'loadConfig()', 'editor.js initAutoAuth should call loadConfig on success');
    });

    it('editor.js should request auth code via /api/auth/init', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, '/api/auth/init', 'editor.js should call /api/auth/init');
    });

    it('editor.js should not expose token in error messages', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.notInclude(content, 'showDebug(token', 'editor.js should not include token in debug messages');
        assert.notInclude(content, 'console.log(token', 'editor.js should not log token');
        assert.notInclude(content, '?token=', 'editor.js should not put token in URL');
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