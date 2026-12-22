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

    it('should have localLinks with editor entry', function () {
        assert.property(ioPackage.common, 'localLinks');
        assert.property(ioPackage.common.localLinks, 'editor');
        assert.include(ioPackage.common.localLinks.editor.link, 'web_port');
        assert.include(ioPackage.common.localLinks.editor.link, 'editor.html');
    });

    it('should NOT have localLink (deprecated)', function () {
        assert.notProperty(ioPackage.common, 'localLink');
    });

    it('should NOT have adminApiToken in native', function () {
        assert.notProperty(ioPackage.native, 'adminApiToken');
    });

    it('should NOT have sessionSecret in native', function () {
        assert.notProperty(ioPackage.native, 'sessionSecret');
    });

    it('should NOT have adminApiToken in protectedNative', function () {
        assert.notInclude(ioPackage.protectedNative, 'adminApiToken');
    });

    it('should NOT have sessionSecret in protectedNative', function () {
        assert.notInclude(ioPackage.protectedNative, 'sessionSecret');
    });

    it('should NOT have adminApiToken in encryptedNative', function () {
        assert.notInclude(ioPackage.encryptedNative, 'adminApiToken');
    });

    it('should NOT have sessionSecret in encryptedNative', function () {
        assert.notInclude(ioPackage.encryptedNative, 'sessionSecret');
    });

    it('should have messagebox enabled', function () {
        assert.isTrue(ioPackage.common.messagebox, 'common.messagebox should be true');
    });

    it('should have instanceObjects at top level for FileDB meta object', function () {
        assert.isArray(ioPackage.instanceObjects, 'io-package.json should have instanceObjects array');
        assert.isTrue(ioPackage.instanceObjects.length > 0, 'instanceObjects should not be empty');
    });

    it('instanceObjects should declare a meta object for the adapter instance', function () {
        const metaObj = ioPackage.instanceObjects[0];
        assert.strictEqual(metaObj._id, '', 'instanceObjects _id should be empty (refers to the instance itself)');
        assert.strictEqual(metaObj.type, 'meta', 'instanceObjects type should be meta');
        assert.property(metaObj.common, 'name', 'meta object should have common.name');
        assert.strictEqual(metaObj.common.type, 'meta.user', 'meta object common.type should be meta.user');
        assert.property(metaObj, 'native', 'meta object should have native');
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
});

describe('admin jsonConfig validation', function () {
    const jsonConfig = require('../../admin/jsonConfig.json');

    it('should be valid JSON config', function () {
        assert.equal(jsonConfig.type, 'panel');
        assert.property(jsonConfig, 'items');
        assert.isObject(jsonConfig.items);
    });

    it('should have non-saving _general panel', function () {
        assert.property(jsonConfig.items, '_general', '_general panel should exist');
        assert.strictEqual(jsonConfig.items._general.type, 'panel');
        assert.strictEqual(jsonConfig.items._general.label, 'General');
        assert.property(jsonConfig.items._general, 'items');
        assert.isObject(jsonConfig.items._general.items);
    });

    it('should have presentationPort item in _general panel', function () {
        assert.property(jsonConfig.items._general.items, 'presentationPort');
        const portItem = jsonConfig.items._general.items.presentationPort;
        assert.strictEqual(portItem.type, 'number');
        assert.strictEqual(portItem.label, 'Presentation port');
        assert.strictEqual(portItem.default, 8084);
        assert.strictEqual(portItem.min, 1024);
        assert.strictEqual(portItem.max, 65535);
        assert.strictEqual(portItem.step, 1);
        assert.property(portItem, 'help');
    });

    it('should have bind item in _general panel', function () {
        assert.property(jsonConfig.items._general.items, 'bind');
        const bindItem = jsonConfig.items._general.items.bind;
        assert.strictEqual(bindItem.type, 'text');
        assert.strictEqual(bindItem.label, 'IP address');
        assert.strictEqual(bindItem.default, '0.0.0.0');
        assert.property(bindItem, 'help');
    });

    it('should NOT have description property on items', function () {
        const portItem = jsonConfig.items._general.items.presentationPort;
        assert.notProperty(portItem, 'description');
        const bindItem = jsonConfig.items._general.items.bind;
        assert.notProperty(bindItem, 'description');
    });

    it('should NOT have general (non-underscore) key', function () {
        assert.notProperty(jsonConfig.items, 'general');
    });

    it('should NOT have adminApiToken field', function () {
        assert.notProperty(jsonConfig.items._general.items, 'adminApiToken');
    });

    it('should NOT have textSendTo fields', function () {
        const sendToFields = Object.values(jsonConfig.items._general.items).filter(i => i.type === 'textSendTo');
        assert.lengthOf(sendToFields, 0, 'No textSendTo fields should exist');
    });
});

describe('Main module syntax', function () {
    const mainPath = path.join(__dirname, '..', '..', 'main.js');

    it('main.js should exist', function () {
        assert.isTrue(fs.existsSync(mainPath));
    });

    it('main.js should have valid JavaScript syntax', function () {
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.doesNotThrow(() => {
            new Function(content);
        }, 'main.js has syntax errors');
    });

    it('main.js should NOT have adminApiToken', function () {
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.notInclude(content, 'adminApiToken', 'main.js should not reference adminApiToken');
    });

    it('main.js should NOT have sessionSecret', function () {
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.notInclude(content, 'sessionSecret', 'main.js should not reference sessionSecret');
    });

    it('main.js should NOT have /api/login endpoint', function () {
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.notInclude(content, '/api/login', 'main.js should not have /api/login endpoint');
    });

    it('main.js should NOT have /api/logout endpoint', function () {
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.notInclude(content, '/api/logout', 'main.js should not have /api/logout endpoint');
    });

    it('main.js should NOT have /api/session endpoint', function () {
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.notInclude(content, '/api/session', 'main.js should not have /api/session endpoint');
    });

    it('main.js should NOT have /api/auth/code endpoint', function () {
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.notInclude(content, '/api/auth/code', 'main.js should not have /api/auth/code endpoint');
    });

    it('main.js should NOT have authCodes map', function () {
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.notInclude(content, 'authCodes', 'main.js should not have authCodes');
    });

    it('main.js should NOT have getAuthCode handler', function () {
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.notInclude(content, 'getAuthCode', 'main.js should not have getAuthCode handler');
    });

    it('main.js should NOT have getAdminToken handler', function () {
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.notInclude(content, 'getAdminToken', 'main.js should not have getAdminToken handler');
    });

    it('main.js should have uploadEditorFiles method', function () {
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.include(content, 'uploadEditorFiles', 'main.js should have uploadEditorFiles method');
    });

    it('main.js should only start presentation server', function () {
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.include(content, 'buildPresentationApp', 'main.js should use buildPresentationApp');
        assert.notInclude(content, 'buildAdminApp', 'main.js should not use buildAdminApp');
    });

    it('main.js writeFile should use official writeFileAsync with this.namespace', function () {
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.include(content, 'writeFileAsync(this.namespace', 'writeFileAsync should be called with this.namespace');
        assert.notInclude(content, 'setObjectAsync', 'main.js should not use setObjectAsync for file storage');
    });

    it('main.js deleteFile should use official unlinkAsync with this.namespace', function () {
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.include(content, 'unlinkAsync(this.namespace', 'unlinkAsync should be called with this.namespace');
        assert.notInclude(content, 'delObjectAsync', 'main.js should not use delObjectAsync for file deletion');
    });

    it('main.js serveFileFromFileDB should use official readFileAsync with self.namespace', function () {
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.include(content, 'readFileAsync(self.namespace', 'readFileAsync should be called with self.namespace');
    });

    it('main.js onMessage should not reference msg.adapterName for FileDB namespace', function () {
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.notMatch(content, /writeFileAsync\(msg/, 'writeFileAsync should not be called with msg.adapterName');
        assert.notMatch(content, /writeFileAsync\(adapterName/, 'writeFileAsync should not be called with adapterName variable');
    });

    it('main.js should not store files as Base64 in Objects DB', function () {
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.notInclude(content, 'native: { data: data.toString(', 'files should not be stored as Base64 in Objects DB native data');
        assert.notInclude(content, 'setObjectAsync', 'main.js should not use setObjectAsync for file storage');
        assert.notInclude(content, 'delObjectAsync', 'main.js should not use delObjectAsync for file deletion');
    });

    it('main.js serveFileFromFileDB should not use getObjectAsync for file reading', function () {
        const content = fs.readFileSync(mainPath, 'utf8');
        assert.notMatch(content, /getObjectAsync\(.*files\./, 'getObjectAsync should not be used to read files from Objects DB');
    });
});

describe('Editor HTML', function () {
    const editorPath = path.join(__dirname, '..', '..', 'www', 'editor.html');

    it('editor.html should exist', function () {
        assert.isTrue(fs.existsSync(editorPath));
    });

    it('editor.html should have valid HTML syntax', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.doesNotThrow(() => {
            new Function(`return \`${content}\`;`);
        }, 'editor.html has template syntax errors');
    });

    it('editor.html should NOT have login modal', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.notInclude(content, 'loginModal', 'editor.html should not have login modal');
    });

    it('editor.html should load /_socket/info.js', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, '_socket/info.js', 'editor.html should load /_socket/info.js');
    });

    it('editor.html should load Socket.IO client', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'socket.io', 'editor.html should load Socket.IO client');
    });
});

describe('Editor JavaScript', function () {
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

    it('editor.js should NOT have doLogin function', function () {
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

    it('editor.js should NOT reference adminApiToken', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.notInclude(content, 'adminApiToken', 'editor.js should not reference adminApiToken');
    });

    it('editor.js should NOT reference /api/login', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.notInclude(content, '/api/login', 'editor.js should not call /api/login');
    });

    it('editor.js should NOT reference /api/auth', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.notInclude(content, '/api/auth', 'editor.js should not call /api/auth');
    });

    it('editor.js should NOT reference /api/session', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.notInclude(content, '/api/session', 'editor.js should not call /api/session');
    });

    it('editor.js should use Socket.IO connection', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'io.connect', 'editor.js should use io.connect');
        assert.include(content, 'socket.emit', 'editor.js should use socket.emit');
        assert.include(content, 'socket.on', 'editor.js should use socket.on');
    });

    it('editor.js should use authenticate socket method', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'authenticate', 'editor.js should use authenticate socket method');
    });

    it('editor.js should use getObject socket method', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'getObject', 'editor.js should use getObject socket method');
    });

    it('editor.js should use sendTo socket method', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'sendTo', 'editor.js should use sendTo socket method');
    });

    it('editor.js should use getState socket method', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'getState', 'editor.js should use getState socket method');
    });

    it('editor.js should use setState socket method', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'setState', 'editor.js should use setState socket method');
    });

    it('editor.js should use readFile socket method', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'readFile', 'editor.js should use readFile socket method');
    });

    it('editor.js should use writeFile socket method', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.include(content, 'writeFile', 'editor.js should use writeFile socket method');
    });

    it('editor.js should NOT expose token in URL', function () {
        const content = fs.readFileSync(editorPath, 'utf8');
        assert.notInclude(content, '?token=', 'editor.js should not put token in URL');
        assert.notInclude(content, 'console.log(token', 'editor.js should not log token');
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
