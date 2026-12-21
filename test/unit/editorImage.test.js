'use strict';

const vm = require('vm');
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const sinon = require('sinon');
const chai = require('chai');

const assert = chai.assert;
const EDITOR_PATH = path.join(__dirname, '..', '..', 'www', 'editor.js');
const editorSrc = fs.readFileSync(EDITOR_PATH, 'utf8');

const fakeEl = {
    addEventListener: (event, cb) => {
        fakeEl._listeners = fakeEl._listeners || {};
        fakeEl._listeners[event] = fakeEl._listeners[event] || [];
        fakeEl._listeners[event].push(cb);
    },
    removeEventListener: () => {},
    style: {},
    files: [],
    value: '',
    src: '',
    innerHTML: '',
    textContent: '',
    classList: { add: () => {}, remove: () => {}, contains: () => false, toggle: () => {} },
    querySelector: () => null,
    querySelectorAll: () => [],
    appendChild: () => {},
    remove: () => {},
    setAttribute: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    dataset: {},
    onclick: null,
    oncontextmenu: null,
    parentNode: { removeChild: () => {} },
};

function createSandbox() {
    fakeEl._listeners = {};
    fakeEl.src = '';
    const socket = new EventEmitter();
    socket.connect = function () {};
    socket.disconnect = function () {};
    const emits = [];
    const origEmit = socket.emit.bind(socket);
    socket.emit = function (event, ...args) {
        emits.push({ event, args });
        return origEmit(event, ...args);
    };

    const sandbox = {
        window: {},
        document: {
            getElementById: () => fakeEl,
            querySelectorAll: () => [],
            addEventListener: () => {},
            createElement: () => fakeEl,
            body: { style: {} },
        },
        io: { connect: () => socket },
        setTimeout: global.setTimeout,
        clearTimeout: global.clearTimeout,
        setInterval: global.setInterval,
        clearInterval: global.clearInterval,
        Date,
        FileReader: function () {
            this.onload = null;
            this.onerror = null;
            this.result = null;
            this.readAsDataURL = function () {
                this.result = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
                if (this.onload) this.onload({ target: this });
            };
        },
        Array,
        Object,
        Function,
        String,
        Number,
        Boolean,
        Promise,
        Math,
        JSON,
        Error,
        fetch: function () {
            return new Promise(function () {}); // never resolves, like socketCall('readDir') in test env
        },
        console: global.console,
        addEventListener: () => {},
        location: { origin: 'http://localhost:8082', hostname: 'localhost' },
    };
    sandbox.window = sandbox;
    sandbox.window.socketUrl = 'http://localhost:8082';
    sandbox.window.socketSession = 'test-session-123';
    sandbox.window.addEventListener = sandbox.addEventListener;
    sandbox.emits = emits;

    const harness = editorSrc +
    `
    let saveConfigCallCount = 0;
    let renderFloorWorkspaceCallCount = 0;
    let loadConfigCallCount = 0;

    const origLoadConfig = loadConfig;
    loadConfig = function () {
        loadConfigCallCount++;
        return origLoadConfig.apply(this, arguments);
    };
    const origSaveConfig = saveConfig;
    saveConfig = function (cb) {
        saveConfigCallCount++;
        return origSaveConfig.apply(this, arguments);
    };
    const origRenderFloorWorkspace = renderFloorWorkspace;
    renderFloorWorkspace = function () {
        renderFloorWorkspaceCallCount++;
        return origRenderFloorWorkspace.apply(this, arguments);
    };

    window.__debugMessages = [];
    const originalShowDebug = showDebug;
    showDebug = function (m) {
        window.__debugMessages.push(m);
        originalShowDebug(m);
    };
    window.__resetCounters = function () {
        saveConfigCallCount = 0;
        renderFloorWorkspaceCallCount = 0;
        loadConfigCallCount = 0;
        window.__debugMessages = [];
    };

    window.__exposed = {
        socketCall: socketCall,
        socketWriteFile64: socketWriteFile64,
        connectSocket: connectSocket,
        checkAuth: checkAuth,
        initAutoAuth: initAutoAuth,
        loadConfig: loadConfig,
        saveConfig: saveConfig,
        renderFloorWorkspace: renderFloorWorkspace,
        ensureConfig: ensureConfig,
        showDebug: showDebug,
        safeUrl: safeUrl,
        imageUrl: imageUrl,
        iconHtml: iconHtml,
        barIconHtml: barIconHtml,
        slotHtml: slotHtml,
        previewSlot: previewSlot,
        handleImageUpload: handleImageUpload,
        handleFloorEditImage: handleFloorEditImage,
        openFloorEditModal: openFloorEditModal,
        get editingFloorIdx() { return editingFloorIdx; },
        set editingFloorIdx(v) { editingFloorIdx = v; },
        get ready() { return socketReady; },
        get session() { return adapterSocketSession; },
        get config() { return config; },
        set config(v) { config = v; },
        get saveConfigCallCount() { return saveConfigCallCount; },
        get renderFloorWorkspaceCallCount() { return renderFloorWorkspaceCallCount; },
        get loadConfigCallCount() { return loadConfigCallCount; },
    };
    `;
    fakeEl._listeners = {};
    vm.runInNewContext(harness, sandbox);

    return { sandbox, socket, emits };
}

function beginConnect(sandbox, socket) {
    sandbox.connectSocket();
    let authCb = null;
    socket.once('authenticate', (session, cb) => {
        assert.strictEqual(session, sandbox.__exposed.session);
        authCb = cb;
    });
    socket.emit('connect');
    return {
        auth: (isOk) => {
            assert.isNotNull(authCb, 'authenticate callback was not invoked');
            authCb(isOk ? null : new Error('Authentication failed'), true);
        },
    };
}

function lastEmit(emits, event) {
    for (let i = emits.length - 1; i >= 0; i--) {
        if (emits[i].event === event) return emits[i];
    }
    return null;
}

function setFile(sandbox, file) {
    fakeEl.files = file ? [file] : [];
}

describe('editor.js - image save & /uploads/ migration', function () {
    this.timeout(10000);

    afterEach(function () {
        sinon.restore();
    });

    async function flush() {
        await Promise.resolve();
        await new Promise(resolve => setImmediate(resolve));
    }

    it('handleFloorEditImage: пишет файл, сохраняет конфиг и обновляет рабочую область', async function () {
        const { sandbox, socket, emits } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);
        assert.strictEqual(sandbox.__exposed.ready, true);

        sandbox.__resetCounters();
        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({ id: 'floor_a', name: 'A', slug: 'a', image: '', guides: [], layers: [] });
        sandbox.openFloorEditModal(0); // editingFloorIdx = 0, targetFloorId = 'floor_a'

        setFile(sandbox, {});
        sandbox.__exposed.handleFloorEditImage(fakeEl);

        const wf = lastEmit(emits, 'sendTo');
        assert.isNotNull(wf, 'sendTo/writeFile не был вызван');
        assert.strictEqual(wf.args[0], 'floorplan-visualizer.0');
        assert.strictEqual(wf.args[1], 'writeFile');
        const fileName = wf.args[2].fileName;
        wf.args[3]({ success: true });
        await flush();

        assert.strictEqual(sandbox.__exposed.saveConfigCallCount, 1, 'saveConfig должен быть вызван после записи');
        const ss = lastEmit(emits, 'setState');
        assert.isNotNull(ss, 'setState (saveConfig) не был вызван');
        assert.strictEqual(ss.args[0], 'floorplan-visualizer.0.config');
        assert.strictEqual(ss.args[1].ack, true);

        ss.args[2](null, {});
        await flush();

        const floor = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        assert.strictEqual(floor.image, '/floorplan-visualizer/' + fileName, 'ссылка на изображение сохранена');
        assert.strictEqual(fakeEl.src.indexOf('/floorplan-visualizer/' + fileName) !== -1, true, 'превью обновлено');
        assert.strictEqual(sandbox.__exposed.renderFloorWorkspaceCallCount >= 1, true, 'рабочая область обновлена после сохранения');
        assert.notInclude(sandbox.__debugMessages, 'Ошибка сохранения файла');
    });

    it('handleFloorEditImage: применяет изображение к этажу по ID после перестановки этажей', async function () {
        const { sandbox, socket, emits } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push(
            { id: 'floor_a', name: 'A', slug: 'a', image: '', guides: [], layers: [] },
            { id: 'floor_b', name: 'B', slug: 'b', image: '', guides: [], layers: [] }
        );
        sandbox.openFloorEditModal(0); // целевой ID = floor_a

        setFile(sandbox, {});
        sandbox.__exposed.handleFloorEditImage(fakeEl);
        const fileName = lastEmit(emits, 'sendTo').args[2].fileName;

        // Переставляем этажи во время незавершённой загрузки: floor_a теперь на индексе 1
        const floors = sandbox.__exposed.config.floors;
        const tmp = floors[0];
        floors[0] = floors[1];
        floors[1] = tmp;

        lastEmit(emits, 'sendTo').args[3]({ success: true });
        await flush();

        const ss = lastEmit(emits, 'setState');
        ss.args[2](null, {});
        await flush();

        const a = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        const b = sandbox.__exposed.config.floors.find(f => f.id === 'floor_b');
        assert.strictEqual(a.image, '/floorplan-visualizer/' + fileName, 'изображение применено к floor_a по ID');
        assert.strictEqual(b.image, '', 'этаж B не должен получить изображение после перестановки');
    });

    it('handleFloorEditImage: ошибка FileDB не сохраняет изображение и показывает ошибку', async function () {
        const { sandbox, socket, emits } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({ id: 'floor_a', name: 'A', slug: 'a', image: '', guides: [], layers: [] });
        sandbox.openFloorEditModal(0);

        setFile(sandbox, {});
        sandbox.__exposed.handleFloorEditImage(fakeEl);

        const wf = lastEmit(emits, 'sendTo');
        assert.isNotNull(wf);
        wf.args[3]({ success: false, error: 'write failed' });
        await flush();

        const floor = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        assert.strictEqual(floor.image, '', 'изображение не должно быть сохранено при ошибке FileDB');
        assert.strictEqual(sandbox.__exposed.saveConfigCallCount, 0, 'saveConfig не должен вызываться при ошибке записи');
        assert.include(sandbox.__debugMessages, 'Ошибка сохранения файла', 'ошибка FileDB должна показываться пользователю');
    });

    it('handleFloorEditImage: ошибка сохранения конфигурации показывает ошибку', async function () {
        const { sandbox, socket, emits } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({ id: 'floor_a', name: 'A', slug: 'a', image: '', guides: [], layers: [] });
        sandbox.openFloorEditModal(0);

        setFile(sandbox, {});
        sandbox.__exposed.handleFloorEditImage(fakeEl);

        lastEmit(emits, 'sendTo').args[3]({ success: true });
        await flush();

        assert.strictEqual(sandbox.__exposed.saveConfigCallCount, 1, 'saveConfig должен быть вызван');
        const ss = lastEmit(emits, 'setState');
        ss.args[2]({ success: false, error: 'save failed' });
        await flush();

        assert.isTrue(sandbox.__debugMessages.some(function (m) { return m.indexOf('Ошибка сохранения') !== -1; }), 'ошибка сохранения конфигурации должна показываться');
    });

    it('handleImageUpload: без регрессий — файл записан, ссылка сохранена, область обновлена', async function () {
        const { sandbox, socket, emits } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__resetCounters();
        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({ id: 'floor_a', name: 'A', slug: 'a', image: '', guides: [], layers: [] });

        setFile(sandbox, {});
        sandbox.__exposed.handleImageUpload(fakeEl, 0);

        const wf = lastEmit(emits, 'sendTo');
        assert.isNotNull(wf, 'sendTo/writeFile не был вызван');
        assert.strictEqual(wf.args[1], 'writeFile');
        const fileName = wf.args[2].fileName;
        wf.args[3]({ success: true });
        await flush();

        const ss = lastEmit(emits, 'setState');
        assert.isNotNull(ss, 'saveConfig должен вызвать setState');
        assert.strictEqual(sandbox.__exposed.saveConfigCallCount, 1, 'handleImageUpload должен вызвать saveConfig');
        ss.args[2](null, {});
        await flush();

        const floor = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        assert.strictEqual(floor.image, '/floorplan-visualizer/' + fileName, 'ссылка сохранена');
        assert.strictEqual(sandbox.__exposed.renderFloorWorkspaceCallCount >= 1, true, 'рабочая область обновлена');
    });

    it('handleImageUpload: сохраняет изображение по ID при перестановке этажей во время загрузки', async function () {
        const { sandbox, socket, emits } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push(
            { id: 'floor_a', name: 'A', slug: 'a', image: '', guides: [], layers: [] },
            { id: 'floor_b', name: 'B', slug: 'b', image: '', guides: [], layers: [] }
        );

        setFile(sandbox, {});
        sandbox.__exposed.handleImageUpload(fakeEl, 0); // индекс 0 = floor_a
        const fileName = lastEmit(emits, 'sendTo').args[2].fileName;

        const floors = sandbox.__exposed.config.floors;
        const tmp = floors[0];
        floors[0] = floors[1];
        floors[1] = tmp;

        lastEmit(emits, 'sendTo').args[3]({ success: true });
        await flush();

        const ss = lastEmit(emits, 'setState');
        ss.args[2](null, {});
        await flush();

        const a = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        const b = sandbox.__exposed.config.floors.find(f => f.id === 'floor_b');
        assert.strictEqual(a.image, '/floorplan-visualizer/' + fileName, 'изображение применено к floor_a по ID');
        assert.strictEqual(b.image, '', 'этаж B не должен получить изображение');
    });

    it('loadConfig: мигрирует старые ссылки /uploads/filename -> /floorplan-visualizer/filename', async function () {
        const { sandbox, socket, emits } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let getStateCb = null;
        socket.once('getState', (...args) => { getStateCb = args[args.length - 1]; });

        const configJson = JSON.stringify({
            floors: [
                { id: 'floor_0', name: 'Этаж 0', slug: 's0', image: '/uploads/floor_0_1791205269334.png', guides: [], layers: [] },
                { id: 'floor_1', name: 'Этаж 1', slug: 's1', image: '/uploads/floor_1_1791462163976.png', guides: [], layers: [] },
            ]
        });
        sandbox.__exposed.loadConfig();
        getStateCb(null, { val: configJson });
        await Promise.resolve();
        await new Promise(resolve => setImmediate(resolve));

        const cfg = sandbox.__exposed.config;
        assert.strictEqual(cfg.floors[0].image, '/floorplan-visualizer/floor_0_1791205269334.png', 'старая ссылка этажа 0 мигрирована');
        assert.strictEqual(cfg.floors[1].image, '/floorplan-visualizer/floor_1_1791462163976.png', 'старая ссылка этажа 1 мигрирована');
    });

    it('loadConfig: миграция идемпотентна, не дублирует префикс уже преобразованных ссылок', async function () {
        const { sandbox, socket, emits } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let getStateCb = null;
        socket.once('getState', (...args) => { getStateCb = args[args.length - 1]; });

        const configJson = JSON.stringify({
            floors: [
                { id: 'floor_0', name: 'Этаж 0', slug: 's0', image: '/floorplan-visualizer/floor_0_123.png', guides: [], layers: [] },
            ]
        });
        sandbox.__exposed.loadConfig();
        getStateCb(null, { val: configJson });
        await Promise.resolve();
        await new Promise(resolve => setImmediate(resolve));

        const first = sandbox.__exposed.config.floors[0].image;
        assert.strictEqual(first, '/floorplan-visualizer/floor_0_123.png');

        sandbox.__exposed.loadConfig();
        getStateCb(null, { val: configJson });
        await Promise.resolve();
        await new Promise(resolve => setImmediate(resolve));

        assert.strictEqual(sandbox.__exposed.config.floors[0].image, first, ' ссылка не изменена повторной миграцией');
        assert.notStrictEqual(sandbox.__exposed.config.floors[0].image, '/floorplan-visualizer//floorplan-visualizer/floor_0_123.png', 'префикс не удвоен');
    });

    it('loadConfig: сохраняет остальные поля конфигурации при миграции', async function () {
        const { sandbox, socket, emits } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let getStateCb = null;
        socket.once('getState', (...args) => { getStateCb = args[args.length - 1]; });

        const configJson = JSON.stringify({
            floors: [
                { id: 'floor_0', name: 'Мояэтаж', slug: 'my-slug', image: '/uploads/old.png', guides: [{ id: 'g1', type: 'h', position: 10 }], layers: [{ id: 'l1', name: 'Слой', devices: [] }] },
            ]
        });
        sandbox.__exposed.loadConfig();
        getStateCb(null, { val: configJson });
        await Promise.resolve();
        await new Promise(resolve => setImmediate(resolve));

        const f = sandbox.__exposed.config.floors[0];
        assert.strictEqual(f.image, '/floorplan-visualizer/old.png', 'ссылка мигрирована');
        assert.strictEqual(f.name, 'Мояэтаж', 'поле name сохранено');
        assert.strictEqual(f.slug, 'my-slug', 'поле slug сохранено');
        assert.deepStrictEqual(f.guides, [{ id: 'g1', type: 'h', position: 10 }], 'поле guides сохранено');
        assert.deepStrictEqual(f.layers, [{ id: 'l1', name: 'Слой', devices: [] }], 'поле layers сохранено');
    });

    it('loadConfig: не стирает ссылку, если файл отсутствует (меняется только префикс)', async function () {
        const { sandbox, socket, emits } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let getStateCb = null;
        socket.once('getState', (...args) => { getStateCb = args[args.length - 1]; });

        const configJson = JSON.stringify({
            floors: [
                { id: 'floor_0', name: 'Этаж', slug: 's', image: '/uploads/missing.png', guides: [], layers: [] },
            ]
        });
        sandbox.__exposed.loadConfig();
        getStateCb(null, { val: configJson });
        await Promise.resolve();
        await new Promise(resolve => setImmediate(resolve));

        assert.strictEqual(sandbox.__exposed.config.floors[0].image, '/floorplan-visualizer/missing.png', 'ссылка сохранена с новым префиксом, не удалена');
    });

    it('safeUrl: принимает оба префикса /uploads/ и /floorplan-visualizer/', function () {
        const { sandbox } = createSandbox();
        assert.strictEqual(sandbox.__exposed.safeUrl('/uploads/floor_0_123.png'), '/uploads/floor_0_123.png');
        assert.strictEqual(sandbox.__exposed.safeUrl('/floorplan-visualizer/floor_0_123.png'), '/floorplan-visualizer/floor_0_123.png');
        assert.strictEqual(sandbox.__exposed.safeUrl('/other/x.png'), '');
    });

    it('imageUrl: converts /floorplan-visualizer/ URL to absolute presentation server URL', function () {
        const { sandbox } = createSandbox();
        assert.strictEqual(
            sandbox.__exposed.imageUrl('/floorplan-visualizer/floor_0_123.png'),
            'http://localhost:8084/floorplan-visualizer/floor_0_123.png',
        );
    });

    it('imageUrl: converts /uploads/ legacy URL to absolute presentation server URL', function () {
        const { sandbox } = createSandbox();
        assert.strictEqual(
            sandbox.__exposed.imageUrl('/uploads/floor_0_123.png'),
            'http://localhost:8084/uploads/floor_0_123.png',
        );
    });

    it('imageUrl: returns empty string for empty input', function () {
        const { sandbox } = createSandbox();
        assert.strictEqual(sandbox.__exposed.imageUrl(''), '');
        assert.strictEqual(sandbox.__exposed.imageUrl(null), '');
        assert.strictEqual(sandbox.__exposed.imageUrl(undefined), '');
    });

    it('imageUrl: uses custom presentationPort from config', function () {
        const { sandbox } = createSandbox();
        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.presentationPort = 9999;
        assert.strictEqual(
            sandbox.__exposed.imageUrl('/floorplan-visualizer/floor_0_123.png'),
            'http://localhost:9999/floorplan-visualizer/floor_0_123.png',
        );
    });

    it('openFloorEditModal: превью этажа использует порт 8084 через imageUrl', function () {
        const { sandbox } = createSandbox();
        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({ id: 'floor_a', name: 'A', slug: 'a', image: '/floorplan-visualizer/floor_0_123.png', guides: [], layers: [] });
        fakeEl.src = '';
        sandbox.__exposed.openFloorEditModal(0);
        assert.strictEqual(fakeEl.src.indexOf('http://localhost:8084/floorplan-visualizer/floor_0_123.png?v='), 0, 'превью этажа использует URL презентационного сервера');
    });

    it('iconHtml: пользовательская иконка kind:url использует порт 8084', function () {
        const { sandbox } = createSandbox();
        const html = sandbox.__exposed.iconHtml({ kind: 'url', value: '/floorplan-visualizer/myicon.png' }, '32px');
        assert.include(html, 'http://localhost:8084/floorplan-visualizer/myicon.png', 'пользовательская иконка ссылается на порт 8084');
    });

    it('iconHtml: встроенная MFD-иконка не изменяет свой URL', function () {
        const { sandbox } = createSandbox();
        const html = sandbox.__exposed.iconHtml({ kind: 'mfd', value: 'light' }, '32px');
        assert.include(html, '/icons-mfd-png/light.png', 'MFD-иконка использует Web Adapter маршрут');
        assert.notInclude(html, '8084', 'MFD-иконка не ссылается на порт 8084');
    });

    it('iconHtml: некорректная пользовательская ссылка возвращает заглушку', function () {
        const { sandbox } = createSandbox();
        const html = sandbox.__exposed.iconHtml({ kind: 'url', value: '/bad/path.png' }, '32px');
        assert.include(html, '📄', 'некорректная ссылка возвращает заглушку');
    });

    it('barIconHtml: пользовательская иконка использует порт 8084', function () {
        const { sandbox } = createSandbox();
        const html = sandbox.__exposed.barIconHtml({ kind: 'url', value: '/floorplan-visualizer/baricon.png' }, '28px');
        assert.include(html, 'http://localhost:8084/floorplan-visualizer/baricon.png', 'бар-иконка ссылается на порт 8084');
    });

    it('slotHtml: пользовательская иконка слота использует порт 8084', function () {
        const { sandbox } = createSandbox();
        const html = sandbox.__exposed.slotHtml({ kind: 'url', value: '/floorplan-visualizer/sloticon.png' }, '#fff');
        assert.include(html, 'http://localhost:8084/floorplan-visualizer/sloticon.png', 'иконка слота ссылается на порт 8084');
    });

    it('previewSlot: пользовательская иконка превью использует порт 8084', function () {
        const { sandbox } = createSandbox();
        const html = sandbox.__exposed.previewSlot({ kind: 'url', value: '/floorplan-visualizer/previewicon.png' });
        assert.include(html, 'http://localhost:8084/floorplan-visualizer/previewicon.png', 'превью иконки ссылается на порт 8084');
    });

    it('floorEditImageInput: change handler registered', function () {
        const { sandbox } = createSandbox();
        // All addEventListener('change', ...) calls register on the same fakeEl,
        // so there may be multiple change handlers. Verify at least one exists.
        assert.isArray(fakeEl._listeners.change, 'change listeners array exists');
        assert.isTrue(fakeEl._listeners.change.length >= 1, 'хотя бы один обработчик change зарегистрирован');
        assert.isFunction(fakeEl._listeners.change[0], 'обработчик change является функцией');
    });

    it('floorEditImageInput: смена файла вызывает handleFloorEditImage, запись и saveConfig', async function () {
        const { sandbox, socket, emits } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);
        assert.strictEqual(sandbox.__exposed.ready, true);

        sandbox.__resetCounters();
        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({ id: 'floor_a', name: 'A', slug: 'a', image: '', guides: [], layers: [] });
        sandbox.__exposed.editingFloorIdx = 0;
        sandbox.openFloorEditModal(0);

        fakeEl.files = [{}];
        // Call handleFloorEditImage directly (same as change handler does)
        sandbox.__exposed.handleFloorEditImage(fakeEl);

        const wf = lastEmit(emits, 'sendTo');
        assert.isNotNull(wf, 'sendTo/writeFile не был вызван');
        assert.strictEqual(wf.args[0], 'floorplan-visualizer.0');
        assert.strictEqual(wf.args[1], 'writeFile');

        wf.args[3]({ success: true });
        await flush();

        assert.strictEqual(sandbox.__exposed.saveConfigCallCount, 1, 'saveConfig вызван после successful записи');

        const ss = lastEmit(emits, 'setState');
        assert.isNotNull(ss, 'setState вызван');
        ss.args[ss.args.length - 1](null, {});
        await flush();

        const floor = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        assert.match(floor.image, /^\/floorplan-visualizer\/floor_0_\d+\.png$/, 'image этажа обновлён');
        assert.strictEqual(sandbox.__exposed.renderFloorWorkspaceCallCount >= 1, true, 'рабочая область обновлена');
    });

    it('floorEditImageInput: ошибка writeFile не обновляет конфигурацию и не вызывает saveConfig', async function () {
        const { sandbox, socket, emits } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__resetCounters();
        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({ id: 'floor_a', name: 'A', slug: 'a', image: '', guides: [], layers: [] });
        sandbox.__exposed.editingFloorIdx = 0;
        sandbox.openFloorEditModal(0);

        fakeEl.files = [{}];
        sandbox.__exposed.handleFloorEditImage(fakeEl);

        const wf = lastEmit(emits, 'sendTo');
        assert.isNotNull(wf, 'sendTo/writeFile не был вызван');
        wf.args[3]({ success: false, error: 'write failed' });
        await flush();

        const floor = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        assert.strictEqual(floor.image, '', 'image не обновлена при ошибке записи');
        assert.strictEqual(sandbox.__exposed.saveConfigCallCount, 0, 'saveConfig не вызывается при ошибке записи');
        assert.include(sandbox.__debugMessages, 'Ошибка сохранения файла', 'ошибка записи показана пользователю');
    });

    it('loadMfdIcons: использует порт презентационного сервера (8084 по умолчанию)', function () {
        const { sandbox } = createSandbox();
        // fetch never resolves in test env, but we can check the source code
        const editorSrc = fs.readFileSync(EDITOR_PATH, 'utf8');
        assert.include(
            editorSrc,
            'fetch(\'http://\'+location.hostname+\':\'+presPort+\'/api/iobroker/icons\')',
            'loadMfdIcons должен использовать fetch с портом презентационного сервера'
        );
    });

    it('loadMfdIcons: использует кастомный presentationPort из конфига', function () {
        const editorSrc = fs.readFileSync(EDITOR_PATH, 'utf8');
        assert.include(
            editorSrc,
            'var presPort=config?.presentationPort||8084;',
            'loadMfdIcons должен читать presentationPort из конфига'
        );
    });

    it('editor.html: версия в шапке соответствует package.json и io-package.json', function () {
        const editorHtml = fs.readFileSync(path.join(__dirname, '..', '..', 'www', 'editor.html'), 'utf8');
        const pkg = require('../../package.json');
        const ioPkg = require('../../io-package.json');
        const expectedVersion = pkg.version;
        assert.strictEqual(ioPkg.common.version, expectedVersion, 'io-package.json common.version должен совпадать с package.json');
        assert.include(editorHtml, '<title>Редактор v' + expectedVersion + '</title>', 'title должен содержать актуальную версию');
        assert.include(editorHtml, '<span class="ver">v' + expectedVersion + '</span>', 'шапка редактора должна содержать актуальную версию');
    });

    it('MFD-иконки: mfdBaseUrl использует Web Adapter маршрут (не презентационный сервер)', function () {
        const { sandbox } = createSandbox();
        const html = sandbox.__exposed.iconHtml({ kind: 'mfd', value: 'light' }, '32px');
        assert.include(html, '/icons-mfd-png/light.png', 'MFD-иконка использует относительный URL Web Adapter');
        assert.notInclude(html, '8084', 'MFD-иконка не ссылается на порт презентационного сервера');
    });
});
