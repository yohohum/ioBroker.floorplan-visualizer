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
    const clock = sinon.useFakeTimers();
    const socket = new EventEmitter();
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
        console: global.console,
        addEventListener: () => {},
        location: { origin: 'http://localhost:8082' },
    };
    sandbox.window = sandbox;
    sandbox.window.socketUrl = 'http://localhost:8082';
    sandbox.window.socketSession = 'test-session-123';
    sandbox.window.addEventListener = sandbox.addEventListener;
    sandbox.emits = emits;

    const harness =
        editorSrc +
        `
let loadConfigCallCount = 0;
const origLoadConfig = loadConfig;
loadConfig = function() {
    loadConfigCallCount++;
    return origLoadConfig.apply(this, arguments);
};
window.__exposed = {
    socketCall: socketCall,
    connectSocket: connectSocket,
    checkAuth: checkAuth,
    initAutoAuth: initAutoAuth,
    loadConfig: loadConfig,
    renderFloorWorkspace: renderFloorWorkspace,
    ensureConfig: ensureConfig,
    showDebug: showDebug,
    safeUrl: safeUrl,
    handleImageUpload: handleImageUpload,
    handleFloorEditImage: handleFloorEditImage,
    get editingFloorIdx() { return editingFloorIdx; },
    set editingFloorIdx(v) { editingFloorIdx = v; },
    get ready() { return socketReady; },
    get state() { return connectionState; },
    get session() { return socketSession; },
    get pendingCount() { return pendingRequests.length; },
    get loadConfigCallCount() { return loadConfigCallCount; },
    get config() { return config; },
    get pickerIcon() { return pickerIcon; },
};
window.__debugMessages = [];
window.__originalShowDebug = showDebug;
showDebug = function(m) {
    window.__debugMessages.push(m);
    console.log('SHOWDEBUG_CALLED:', m);
    window.__originalShowDebug(m);
}
    `;
    fakeEl._listeners = {};
    vm.runInNewContext(harness, sandbox);

    return { sandbox, socket, clock, emits };
}

// Establish a Socket.IO connection and return a controller to drive authentication.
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
            authCb(isOk, true);
        },
    };
}

describe('editor.js - socketCall() behavior', function () {
    this.timeout(5000);

    afterEach(function () {
        sinon.restore();
    });

    it('exposes socketCall, connectSocket and checkAuth', function () {
        const { sandbox } = createSandbox();
        assert.isFunction(sandbox.__exposed.socketCall);
        assert.isFunction(sandbox.__exposed.connectSocket);
        assert.isFunction(sandbox.__exposed.checkAuth);
    });

    it('passes one argument to socket.emit in order, callback last', async function () {
        const { sandbox, socket, clock } = createSandbox();
        const conn = beginConnect(sandbox, socket);

        let captured = null;
        socket.once('getState', (...args) => {
            captured = args;
        });

        const p = sandbox.socketCall('getState', 'floorplan-visualizer.0.config');
        assert.strictEqual(sandbox.__exposed.pendingCount, 1);
        assert.strictEqual(sandbox.__exposed.ready, false);

        conn.auth(true);
        assert.strictEqual(sandbox.__exposed.ready, true);
        assert.strictEqual(sandbox.__exposed.state, 'authenticated');

        assert.isArray(captured);
        assert.strictEqual(captured[0], 'floorplan-visualizer.0.config');
        assert.strictEqual(typeof captured[1], 'function'); // callback is last
        assert.strictEqual(captured.length, 2);

        captured[1](null, { val: '{"floors":[]}' });
        const res = await p;
        assert.deepStrictEqual(res, { val: '{"floors":[]}' });
    });

    it('passes two arguments in order', async function () {
        const { sandbox, socket, clock } = createSandbox();
        const conn = beginConnect(sandbox, socket);

        let captured = null;
        socket.once('setState', (...args) => {
            captured = args;
        });
        const p = sandbox.socketCall('setState', 'floorplan-visualizer.0.config', { val: '1', ack: true });
        conn.auth(true);

        assert.deepStrictEqual(captured.slice(0, 2), ['floorplan-visualizer.0.config', { val: '1', ack: true }]);
        assert.strictEqual(typeof captured[2], 'function');
        assert.strictEqual(captured.length, 3); // 2 args + callback last
        captured[2](null, {});
        await p;
    });

    it('passes three and more arguments in order', async function () {
        const { sandbox, socket, clock } = createSandbox();
        const conn = beginConnect(sandbox, socket);

        let captured = null;
        socket.once('writeFile64', (...args) => {
            captured = args;
        });
        const p = sandbox.socketCall('writeFile64', 'floorplan-visualizer', 'picker.png', 'base64data');
        conn.auth(true);

        assert.deepStrictEqual(captured.slice(0, 3), ['floorplan-visualizer', 'picker.png', 'base64data']);
        assert.strictEqual(typeof captured[3], 'function');
        assert.strictEqual(captured.length, 4); // 3 args + callback last
        captured[3](null, {});
        await p;
    });

    it('uses same filename for writeFile64 and pickerIcon.value', async function () {
        const { sandbox, socket, clock } = createSandbox();
        const conn = beginConnect(sandbox, socket);

        let writeFileArgs = null;
        socket.once('writeFile64', (...args) => {
            writeFileArgs = args;
        });

        // Authorize first so the socket is ready, then trigger pickerFileInput change
        conn.auth(true);

        // Trigger pickerFileInput change with a fake FileReader
        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Verify socketWriteFile64 was called
        assert.isNotNull(writeFileArgs, 'writeFile64 was not called');
        assert.strictEqual(writeFileArgs[0], 'floorplan-visualizer');
        assert.match(writeFileArgs[1], /^picker_\d+\.png$/);

        // Call the callback to resolve the promise
        assert.strictEqual(typeof writeFileArgs[3], 'function');
        writeFileArgs[3](null, {});

        for (let i = 0; i < 100 && sandbox.__exposed.pickerIcon === null; i++) {
            await Promise.resolve();
        }

        // Verify pickerIcon.value uses the same fileName
        const pickerIcon = sandbox.__exposed.pickerIcon;
        assert.strictEqual(pickerIcon.kind, 'url');
        assert.strictEqual(pickerIcon.value, '/floorplan-visualizer/' + writeFileArgs[1]);
    });

    function makeFileReaderError(sandbox) {
        const origFileReader = sandbox.FileReader;
        sandbox.FileReader = function () {
            const inst = new origFileReader();
            inst.readAsDataURL = function () {
                if (inst.onerror) inst.onerror({ target: inst });
            };
            return inst;
        };
    }

    it('pickerFileInput: не вызывает writeFile64 и показывает ошибку при FileReader.onerror', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        makeFileReaderError(sandbox);

        let writeFileCalled = false;
        socket.on('writeFile64', () => { writeFileCalled = true; });

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        await Promise.resolve();
        await Promise.resolve();

        assert.isFalse(writeFileCalled, 'writeFile64 не должен вызываться при ошибке чтения');
        assert.include(sandbox.__debugMessages, 'Ошибка чтения файла');
    });

    it('diskIconInput: не вызывает writeFile64 и показывает ошибку при FileReader.onerror', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        makeFileReaderError(sandbox);

        let writeFileCalled = false;
        socket.on('writeFile64', () => { writeFileCalled = true; });

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[1];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        await Promise.resolve();
        await Promise.resolve();

        assert.isFalse(writeFileCalled, 'writeFile64 не должен вызываться при ошибке чтения');
        assert.include(sandbox.__debugMessages, 'Ошибка чтения файла');
    });

    it('barIconInput: не вызывает writeFile64 и показывает ошибку при FileReader.onerror', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        makeFileReaderError(sandbox);

        let writeFileCalled = false;
        socket.on('writeFile64', () => { writeFileCalled = true; });

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[2];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        await Promise.resolve();
        await Promise.resolve();

        assert.isFalse(writeFileCalled, 'writeFile64 не должен вызываться при ошибке чтения');
        assert.include(sandbox.__debugMessages, 'Ошибка чтения файла');
    });

    it('handleImageUpload: не вызывает writeFile64 и показывает ошибку при FileReader.onerror', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        makeFileReaderError(sandbox);

        let writeFileCalled = false;
        socket.on('writeFile64', () => { writeFileCalled = true; });

        fakeEl.files = [{}];
        sandbox.__exposed.handleImageUpload(fakeEl, 0);

        await Promise.resolve();
        await Promise.resolve();

        assert.isFalse(writeFileCalled, 'writeFile64 не должен вызываться при ошибке чтения');
        assert.include(sandbox.__debugMessages, 'Ошибка чтения файла');
    });

    it('handleImageUpload: обычное загрузку назначает изображение исходному этажу', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({id:'floor_0',name:'Тест',slug:'test',image:'',guides:[],layers:[]});
        fakeEl.files = [{}];
        sandbox.__exposed.handleImageUpload(fakeEl, 0);

        // Wait for the promise to resolve
        for (let i = 0; i < 100 && sandbox.__exposed.config.floors[0].image === ''; i++) {
            await Promise.resolve();
        }

        assert.match(sandbox.__exposed.config.floors[0].image, /^\/floorplan-visualizer\/floor_\d+_\d+\.png$/, 'config.floors[0].image должен быть обновлён после успешной загрузки');
    });

    it('handleImageUpload: удалённый этаж не ломает другой этаж при гонке', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push(
            {id:'floor_0',name:'A',slug:'a',image:'/floorplan-visualizer/old_a.png',guides:[],layers:[]},
            {id:'floor_1',name:'B',slug:'b',image:'/floorplan-visualizer/old_b.png',guides:[],layers:[]}
        );
        fakeEl.files = [{}];
        sandbox.__exposed.handleImageUpload(fakeEl, 0);

        // Удаляем этаж A до завершения записи
        sandbox.__exposed.config.floors.splice(0, 1);

        // Проверяем, что этаж B не получил изображение удалённого этажа A
        for (let i = 0; i < 100 && sandbox.__exposed.config.floors[1].image !== '/floorplan-visualizer/old_b.png'; i++) {
            await Promise.resolve();
        }

        assert.strictEqual(sandbox.__exposed.config.floors[1].image, '/floorplan-visualizer/old_b.png', 'этаж B не должен получить изображение удалённого этажа A');
    });

    it('handleImageUpload: этажи переставлены — изображение назначается по ID, а не индексу', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push(
            {id:'floor_a',name:'A',slug:'a',image:'/floorplan-visualizer/old_a.png',guides:[],layers:[]},
            {id:'floor_b',name:'B',slug:'b',image:'/floorplan-visualizer/old_b.png',guides:[],layers:[]}
        );
        fakeEl.files = [{}];
        sandbox.__exposed.handleImageUpload(fakeEl, 1); // Upload for floor at index 1 (floor_b)

        // Проверяем, что этаж B получил изображение по ID
        for (let i = 0; i < 100 && !sandbox.__exposed.config.floors.some(function(f){return f.id==='floor_b'&&/^\/floorplan-visualizer\/floor_\d+_\d+\.png$/.test(f.image);}); i++) {
            await Promise.resolve();
        }

        const b=sandbox.__exposed.config.floors.find(function(f){return f.id==='floor_b';});
        assert.match(b.image, /^\/floorplan-visualizer\/floor_\d+_\d+\.png$/, 'этаж B должен получить изображение по ID, а не индексу');
    });

    it('handleImageUpload: удалённый этаж, массив короче — нет исключения', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({id:'floor_0',name:'A',slug:'a',image:'',guides:[],layers:[]});
        fakeEl.files = [{}];
        sandbox.__exposed.handleImageUpload(fakeEl, 0);

        // Удаляем последний оставшийся этаж
        sandbox.__exposed.config.floors.splice(0, 1);

        // Функция не должна выбросить исключение при пустом массиве
        assert.isArray(sandbox.__exposed.config.floors, 'config.floors должен остаться массивом');
    });

    it('pickerFileInput: показывает ошибку и не меняет pickerIcon при отказе writeFile64', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let unhandledRejection = null;
        const onUnhandledRejection = (reason) => { unhandledRejection = reason; };
        process.on('unhandledRejection', onUnhandledRejection);

        try {
            let writeFileCb = null;
            socket.once('writeFile64', (...args) => {
                writeFileCb = args[3];
            });

            fakeEl.files = [{}];
            const changeCb = fakeEl._listeners.change[0];
            changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

            assert.strictEqual(typeof writeFileCb, 'function');
            writeFileCb(new Error('write failed'), {});

            // Flush microtasks (catch handler runs) then restore real timers
            // (sinon fakes setImmediate) and wait for the next event loop
            // iteration where Node.js emits unhandledRejection.
            await Promise.resolve();
            sinon.restore();
            await new Promise(resolve => setImmediate(resolve));

            assert.include(sandbox.__debugMessages, 'Ошибка сохранения файла');
            assert.isNull(unhandledRejection, 'не должно быть необработанного отклонения Promise');
            assert.strictEqual(sandbox.__exposed.pickerIcon, null, 'pickerIcon не должен измениться при ошибке записи');
        } finally {
            process.removeListener('unhandledRejection', onUnhandledRejection);
        }
    });

    it('diskIconInput: показывает ошибку при отказе writeFile64', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let unhandledRejection = null;
        const onUnhandledRejection = (reason) => { unhandledRejection = reason; };
        process.on('unhandledRejection', onUnhandledRejection);

        try {
            let writeFileCb = null;
            socket.once('writeFile64', (...args) => {
                writeFileCb = args[3];
            });

            fakeEl.files = [{}];
            const changeCb = fakeEl._listeners.change[1];
            changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

            assert.strictEqual(typeof writeFileCb, 'function');
            writeFileCb(new Error('write failed'), {});

            await Promise.resolve();
            sinon.restore();
            await new Promise(resolve => setImmediate(resolve));

            assert.include(sandbox.__debugMessages, 'Ошибка сохранения файла');
            assert.isNull(unhandledRejection, 'не должно быть необработанного отклонения Promise');
        } finally {
            process.removeListener('unhandledRejection', onUnhandledRejection);
        }
    });

    it('diskIconInput: не заменяет существующий slot и не вызывает buildIconUI при отказе writeFile64', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let unhandledRejection = null;
        const onUnhandledRejection = (reason) => { unhandledRejection = reason; };
        process.on('unhandledRejection', onUnhandledRejection);

        try {
            sandbox.slotTarget = 'slot_power';
            sandbox.editingDevice = {
                icon: { slots: { slot_power: { kind: 'url', value: '/floorplan-visualizer/old_icon.png' } } }
            };

            let writeFileCb = null;
            socket.once('writeFile64', (...args) => {
                writeFileCb = args[3];
            });

            fakeEl.files = [{}];
            const changeCb = fakeEl._listeners.change[1];
            changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

            assert.strictEqual(typeof writeFileCb, 'function');
            writeFileCb(new Error('write failed'), {});

            await Promise.resolve();
            sinon.restore();
            await new Promise(resolve => setImmediate(resolve));

            assert.include(sandbox.__debugMessages, 'Ошибка сохранения файла');
            assert.isNull(unhandledRejection, 'не должно быть необработанного отклонения Promise');
            assert.strictEqual(
                sandbox.editingDevice.icon.slots[sandbox.slotTarget].value,
                '/floorplan-visualizer/old_icon.png',
                'существующий slot не должен быть заменен при ошибке записи'
            );
        } finally {
            process.removeListener('unhandledRejection', onUnhandledRejection);
        }
    });

    it('diskIconInput: не заменяет barIcon и не обновляет превью при отказе writeFile64 (slotTarget=__bar)', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let unhandledRejection = null;
        const onUnhandledRejection = (reason) => { unhandledRejection = reason; };
        process.on('unhandledRejection', onUnhandledRejection);

        try {
            sandbox.slotTarget = '__bar';
            sandbox.barIcon = { kind: 'url', value: '/floorplan-visualizer/old_bar.png' };
            fakeEl.innerHTML = '';

            let writeFileCb = null;
            socket.once('writeFile64', (...args) => {
                writeFileCb = args[3];
            });

            fakeEl.files = [{}];
            const changeCb = fakeEl._listeners.change[1];
            changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

            assert.strictEqual(typeof writeFileCb, 'function');
            writeFileCb(new Error('write failed'), {});

            await Promise.resolve();
            sinon.restore();
            await new Promise(resolve => setImmediate(resolve));

            assert.include(sandbox.__debugMessages, 'Ошибка сохранения файла');
            assert.isNull(unhandledRejection, 'не должно быть необработанного отклонения Promise');
            assert.strictEqual(sandbox.barIcon.value, '/floorplan-visualizer/old_bar.png', 'barIcon не должен быть заменен при ошибке записи');
            assert.strictEqual(fakeEl.innerHTML, '', 'updateBarIconPreview не должен вызываться при ошибке записи');
        } finally {
            process.removeListener('unhandledRejection', onUnhandledRejection);
        }
    });

    it('barIconInput: показывает ошибку при отказе writeFile64', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let unhandledRejection = null;
        const onUnhandledRejection = (reason) => { unhandledRejection = reason; };
        process.on('unhandledRejection', onUnhandledRejection);

        try {
            let writeFileCb = null;
            socket.once('writeFile64', (...args) => {
                writeFileCb = args[3];
            });

            fakeEl.files = [{}];
            const changeCb = fakeEl._listeners.change[2];
            changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

            assert.strictEqual(typeof writeFileCb, 'function');
            writeFileCb(new Error('write failed'), {});

            // Flush microtasks (catch handler runs) then restore real timers
            // (sinon fakes setImmediate) and wait for the next event loop
            // iteration where Node.js emits unhandledRejection.
            await Promise.resolve();
            sinon.restore();
            await new Promise(resolve => setImmediate(resolve));

            assert.include(sandbox.__debugMessages, 'Ошибка сохранения файла');
            assert.isNull(unhandledRejection, 'не должно быть необработанного отклонения Promise');
        } finally {
            process.removeListener('unhandledRejection', onUnhandledRejection);
        }
    });

    it('barIconInput: сохраняет предыдущий barIcon и не обновляет превью при отказе writeFile64', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let unhandledRejection = null;
        const onUnhandledRejection = (reason) => { unhandledRejection = reason; };
        process.on('unhandledRejection', onUnhandledRejection);

        try {
            sandbox.barIcon = { kind: 'url', value: '/floorplan-visualizer/old_bar.png' };
            fakeEl.innerHTML = '';

            let writeFileCb = null;
            socket.once('writeFile64', (...args) => {
                writeFileCb = args[3];
            });

            fakeEl.files = [{}];
            const changeCb = fakeEl._listeners.change[2];
            changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

            assert.strictEqual(typeof writeFileCb, 'function');
            writeFileCb(new Error('write failed'), {});

            await Promise.resolve();
            sinon.restore();
            await new Promise(resolve => setImmediate(resolve));

            assert.include(sandbox.__debugMessages, 'Ошибка сохранения файла');
            assert.isNull(unhandledRejection, 'не должно быть необработанного отклонения Promise');
            assert.strictEqual(sandbox.barIcon.value, '/floorplan-visualizer/old_bar.png', 'предыдущий barIcon должен сохраняться при ошибке записи');
            assert.strictEqual(fakeEl.innerHTML, '', 'updateBarIconPreview не должен вызываться при ошибке записи');
        } finally {
            process.removeListener('unhandledRejection', onUnhandledRejection);
        }
    });

    it('handleImageUpload: показывает ошибку и не меняет config.floors[fIdx].image при отказе writeFile64', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let unhandledRejection = null;
        const onUnhandledRejection = (reason) => { unhandledRejection = reason; };
        process.on('unhandledRejection', onUnhandledRejection);

        try {
            let writeFileCb = null;
            socket.once('writeFile64', (...args) => {
                writeFileCb = args[3];
            });

            fakeEl.files = [{}];
            sandbox.__exposed.ensureConfig();
            sandbox.__exposed.config.floors.push({id:'floor_0',name:'Тест',slug:'test',image:'',guides:[],layers:[]});
            sandbox.__exposed.handleImageUpload(fakeEl, 0);

            assert.strictEqual(typeof writeFileCb, 'function');
            writeFileCb(new Error('write failed'), {});

            await Promise.resolve();
            sinon.restore();
            await new Promise(resolve => setImmediate(resolve));

            assert.include(sandbox.__debugMessages, 'Ошибка сохранения файла');
            assert.isNull(unhandledRejection, 'не должно быть необработанного отклонения Promise');
            assert.strictEqual(sandbox.__exposed.config.floors[0].image, '', 'config.floors[0].image не должен измениться при ошибке записи');
        } finally {
            process.removeListener('unhandledRejection', onUnhandledRejection);
        }
    });

    it('unhandledRejection detection mechanism works (positive control)', async function () {
        createSandbox();

        let unhandledRejection = null;
        const onUnhandledRejection = (reason) => { unhandledRejection = reason; };
        process.on('unhandledRejection', onUnhandledRejection);

        try {
            // Create an unhandled rejection with no .catch() attached
            Promise.reject(new Error('positive control unhandled rejection'));

            // Flush microtasks so Node.js detects the rejection is unhandled
            await Promise.resolve();

            // Restore real timers (sinon fakes setImmediate) and wait for the
            // next event loop iteration where Node.js emits unhandledRejection.
            sinon.restore();
            await new Promise(resolve => setImmediate(resolve));

            assert.isNotNull(unhandledRejection, 'должно быть обнаружено необработанное отклонение Promise');
        } finally {
            process.removeListener('unhandledRejection', onUnhandledRejection);
        }
    });

    it('handleFloorEditImage: при FileReader.onerror не вызывает writeFile64, показывает ошибку и сохраняет прежнее состояние', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        makeFileReaderError(sandbox);

        sandbox.__exposed.editingFloorIdx = 0;
        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({id:'floor_0',name:'Тест',slug:'test',image:'/floorplan-visualizer/old.png',guides:[],layers:[]});
        fakeEl.src = '/floorplan-visualizer/old.png';
        const originalDisplay = fakeEl.style.display;

        let writeFileCalled = false;
        socket.on('writeFile64', () => { writeFileCalled = true; });

        fakeEl.files = [{}];
        sandbox.__exposed.handleFloorEditImage(fakeEl);

        await Promise.resolve();
        await Promise.resolve();

        assert.isFalse(writeFileCalled, 'writeFile64 не должен вызываться при ошибке чтения');
        assert.include(sandbox.__debugMessages, 'Ошибка чтения файла');
        assert.strictEqual(sandbox.__exposed.config.floors[0].image, '/floorplan-visualizer/old.png', 'config.floors[0].image не должен измениться при ошибке чтения');
        assert.strictEqual(fakeEl.src, '/floorplan-visualizer/old.png', 'floorEditPreview.src не должен измениться при ошибке чтения');
        assert.strictEqual(fakeEl.style.display, originalDisplay, 'видимость предпросмотра не должна измениться при ошибке чтения');
    });

    it('handleFloorEditImage: при отказе writeFile64 показывает ошибку, не меняет изображение этажа и не обновляет предпросмотр', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let unhandledRejection = null;
        const onUnhandledRejection = (reason) => { unhandledRejection = reason; };
        process.on('unhandledRejection', onUnhandledRejection);

        try {
            sandbox.__exposed.editingFloorIdx = 0;
            sandbox.__exposed.ensureConfig();
            sandbox.__exposed.config.floors.push({id:'floor_0',name:'Тест',slug:'test',image:'/floorplan-visualizer/old.png',guides:[],layers:[]});
            fakeEl.src = '/floorplan-visualizer/old.png';
            const originalDisplay = fakeEl.style.display;

            let writeFileCb = null;
            socket.once('writeFile64', (...args) => {
                writeFileCb = args[3];
            });

            fakeEl.files = [{}];
            sandbox.__exposed.handleFloorEditImage(fakeEl);

            assert.strictEqual(typeof writeFileCb, 'function');
            writeFileCb(new Error('write failed'), {});

            await Promise.resolve();
            sinon.restore();
            await new Promise(resolve => setImmediate(resolve));

            assert.include(sandbox.__debugMessages, 'Ошибка сохранения файла');
            assert.isNull(unhandledRejection, 'не должно быть необработанного отклонения Promise');
            assert.strictEqual(sandbox.__exposed.config.floors[0].image, '/floorplan-visualizer/old.png', 'config.floors[0].image не должен измениться при ошибке записи');
            assert.strictEqual(fakeEl.src, '/floorplan-visualizer/old.png', 'floorEditPreview.src не должен измениться при ошибке записи');
            assert.strictEqual(fakeEl.style.display, originalDisplay, 'видимость предпросмотра не должна измениться при ошибке записи');
        } finally {
            process.removeListener('unhandledRejection', onUnhandledRejection);
        }
    });

    it('handleFloorEditImage: при успешной загрузке обновляет изображение и предпросмотр', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.editingFloorIdx = 0;
        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({id:'floor_0',name:'Тест',slug:'test',image:'/floorplan-visualizer/old.png',guides:[],layers:[]});
        fakeEl.src = '/floorplan-visualizer/old.png';
        fakeEl.style.display = 'none';

        let writeFileCb = null;
        socket.once('writeFile64', (...args) => {
            writeFileCb = args[3];
        });

        fakeEl.files = [{}];
        sandbox.__exposed.handleFloorEditImage(fakeEl);

        assert.strictEqual(typeof writeFileCb, 'function');
        writeFileCb(null, {});

        // Wait for the .then() callback to execute (may need multiple
        // microtask flushes under sinon fake timers).
        for (let i = 0; i < 100 && sandbox.__exposed.config.floors[0].image === '/floorplan-visualizer/old.png'; i++) {
            await Promise.resolve();
        }

        assert.match(sandbox.__exposed.config.floors[0].image, /^\/floorplan-visualizer\/floor_0_\d+\.png$/, 'config.floors[0].image должен быть обновлён после успешной загрузки');
        assert.match(fakeEl.src, /^\/floorplan-visualizer\/floor_0_\d+\.png\?v=\d+$/, 'floorEditPreview.src должен быть обновлён после успешной загрузки');
        assert.strictEqual(fakeEl.style.display, 'block', 'видимость предпросмотра должна быть block после успешной загрузки');
    });

    it('handleFloorEditImage: загрузка для этажа A, переключение на этаж B — обновляется только A, превью B не меняется', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.editingFloorIdx = 0;
        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push(
            {id:'floor_a',name:'A',slug:'a',image:'/floorplan-visualizer/old_a.png',guides:[],layers:[]},
            {id:'floor_b',name:'B',slug:'b',image:'/floorplan-visualizer/old_b.png',guides:[],layers:[]}
        );
        fakeEl.src = '/floorplan-visualizer/old_a.png';

        let writeFileCb = null;
        socket.once('writeFile64', (...args) => { writeFileCb = args[3]; });

        fakeEl.files = [{}];
        sandbox.__exposed.handleFloorEditImage(fakeEl);
        assert.strictEqual(typeof writeFileCb, 'function');

        // Переключаем редактор на этаж B до завершения записи
        sandbox.__exposed.editingFloorIdx = 1;
        fakeEl.src = '/floorplan-visualizer/old_b.png';

        writeFileCb(null, {});

        for (let i = 0; i < 100 && !sandbox.__exposed.config.floors.some(function(f){return f.id==='floor_a'&&/^\/floorplan-visualizer\/floor_\d+_\d+\.png$/.test(f.image);}); i++) {
            await Promise.resolve();
        }

        const a=sandbox.__exposed.config.floors.find(function(f){return f.id==='floor_a';});
        const b=sandbox.__exposed.config.floors.find(function(f){return f.id==='floor_b';});
        assert.isDefined(a, 'этаж A должен остаться в конфигурации');
        assert.match(a.image, /^\/floorplan-visualizer\/floor_\d+_\d+\.png$/, 'этаж A должен получить новое изображение');
        assert.strictEqual(b.image, '/floorplan-visualizer/old_b.png', 'этаж B не должен измениться');
        assert.strictEqual(fakeEl.src, '/floorplan-visualizer/old_b.png', 'превью этажа B не должно измениться');
    });

    it('handleFloorEditImage: закрытие окна редактирования перед завершением записи — нет исключения, другой этаж не меняется', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.editingFloorIdx = 0;
        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({id:'floor_a',name:'A',slug:'a',image:'/floorplan-visualizer/old_a.png',guides:[],layers:[]});
        fakeEl.src = '/floorplan-visualizer/old_a.png';

        let writeFileCb = null;
        socket.once('writeFile64', (...args) => { writeFileCb = args[3]; });

        fakeEl.files = [{}];
        sandbox.__exposed.handleFloorEditImage(fakeEl);
        assert.strictEqual(typeof writeFileCb, 'function');

        // Закрываем окно редактирования до завершения записи
        sandbox.__exposed.editingFloorIdx = null;
        fakeEl.src = '';

        writeFileCb(null, {});

        for (let i = 0; i < 100 && !sandbox.__exposed.config.floors.some(function(f){return f.id==='floor_a'&&/^\/floorplan-visualizer\/floor_\d+_\d+\.png$/.test(f.image);}); i++) {
            await Promise.resolve();
        }

        const a=sandbox.__exposed.config.floors.find(function(f){return f.id==='floor_a';});
        assert.match(a.image, /^\/floorplan-visualizer\/floor_\d+_\d+\.png$/, 'изображение исходного этажа должно быть обновлено');
        assert.strictEqual(fakeEl.src, '', 'превью не должно обновляться после закрытия окна редактирования');
        assert.notInclude(sandbox.__debugMessages, 'Ошибка сохранения файла', 'не должно быть сообщения об ошибке при успешной записи');
    });

    it('handleFloorEditImage: удаление исходного этажа перед завершением записи — другой этаж не получает его изображение', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.editingFloorIdx = 0;
        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push(
            {id:'floor_a',name:'A',slug:'a',image:'/floorplan-visualizer/old_a.png',guides:[],layers:[]},
            {id:'floor_b',name:'B',slug:'b',image:'',guides:[],layers:[]}
        );
        fakeEl.src = '/floorplan-visualizer/old_a.png';

        let writeFileCb = null;
        socket.once('writeFile64', (...args) => { writeFileCb = args[3]; });

        fakeEl.files = [{}];
        sandbox.__exposed.handleFloorEditImage(fakeEl);
        assert.strictEqual(typeof writeFileCb, 'function');

        // Удаляем исходный этаж A — этаж B занимает его прежний индекс 0,
        // editingFloorIdx=0 теперь указывает на B
        sandbox.__exposed.config.floors.splice(0, 1);
        fakeEl.src = '/floorplan-visualizer/old_b.png';

        writeFileCb(null, {});

        for (let i = 0; i < 100 && sandbox.__exposed.config.floors[0].image === ''; i++) {
            await Promise.resolve();
        }

        assert.strictEqual(sandbox.__exposed.config.floors.length, 1, 'должен остаться только этаж B');
        assert.strictEqual(sandbox.__exposed.config.floors[0].id, 'floor_b', 'оставшийся этаж — B');
        assert.strictEqual(sandbox.__exposed.config.floors[0].image, '', 'этаж B не должен получить изображение удалённого этажа A');
        assert.strictEqual(fakeEl.src, '/floorplan-visualizer/old_b.png', 'превью этажа B не должно быть обновлено, так как исходный этаж удалён');
    });

    it('handleFloorEditImage: исходный этаж A переместился на другой индекс после удаления этажа перед ним — обновляется A', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.editingFloorIdx = 1;
        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push(
            {id:'floor_x',name:'X',slug:'x',image:'',guides:[],layers:[]},
            {id:'floor_a',name:'A',slug:'a',image:'/floorplan-visualizer/old_a.png',guides:[],layers:[]}
        );
        fakeEl.src = '/floorplan-visualizer/old_a.png';

        let writeFileCb = null;
        socket.once('writeFile64', (...args) => { writeFileCb = args[3]; });

        fakeEl.files = [{}];
        sandbox.__exposed.handleFloorEditImage(fakeEl);
        assert.strictEqual(typeof writeFileCb, 'function');

        // Удаляем этаж X, который шёл перед A — A смещается с индекса 1 на индекс 0
        sandbox.__exposed.config.floors.splice(0, 1);

        writeFileCb(null, {});

        for (let i = 0; i < 100 && !sandbox.__exposed.config.floors.some(function(f){return f.id==='floor_a'&&/^\/floorplan-visualizer\/floor_\d+_\d+\.png$/.test(f.image);}); i++) {
            await Promise.resolve();
        }

        assert.strictEqual(sandbox.__exposed.config.floors.length, 1, 'должен остаться только этаж A');
        assert.strictEqual(sandbox.__exposed.config.floors[0].id, 'floor_a', 'этаж A теперь на индексе 0');
        assert.match(sandbox.__exposed.config.floors[0].image, /^\/floorplan-visualizer\/floor_\d+_\d+\.png$/, 'этаж A должен быть обновлён независимо от сдвига индекса');
    });

    it('handleFloorEditImage: исходный этаж A удалён, а другой этаж B занял его прежний индекс — предпросмотр B не меняется', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.editingFloorIdx = 0;
        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push(
            {id:'floor_a',name:'A',slug:'a',image:'/floorplan-visualizer/old_a.png',guides:[],layers:[]},
            {id:'floor_b',name:'B',slug:'b',image:'/floorplan-visualizer/old_b.png',guides:[],layers:[]}
        );
        fakeEl.src = '/floorplan-visualizer/old_a.png';

        let writeFileCb = null;
        socket.once('writeFile64', (...args) => { writeFileCb = args[3]; });

        fakeEl.files = [{}];
        sandbox.__exposed.handleFloorEditImage(fakeEl);
        assert.strictEqual(typeof writeFileCb, 'function');

        // Удаляем этаж A — этаж B занимает его прежний индекс 0, но editingFloorIdx=0 теперь указывает на B
        sandbox.__exposed.config.floors.splice(0, 1);
        fakeEl.src = '/floorplan-visualizer/old_b.png';

        writeFileCb(null, {});

        for (let i = 0; i < 100 && !sandbox.__exposed.config.floors.some(function(f){return f.id==='floor_a'&&/^\/floorplan-visualizer\/floor_\d+_\d+\.png$/.test(f.image);}); i++) {
            await Promise.resolve();
        }

        assert.strictEqual(sandbox.__exposed.config.floors.length, 1, 'должен остаться только этаж B');
        assert.strictEqual(sandbox.__exposed.config.floors[0].id, 'floor_b', 'этаж B занял индекс 0');
        assert.strictEqual(sandbox.__exposed.config.floors[0].image, '/floorplan-visualizer/old_b.png', 'этаж B не должен получить изображение удалённого этажа A');
        assert.strictEqual(fakeEl.src, '/floorplan-visualizer/old_b.png', 'превью не должно обновляться, так как editingFloorIdx теперь указывает на другой этаж');
    });

    it('saves all arguments while waiting for connection and sends them after auth', async function () {
        const { sandbox, socket, clock } = createSandbox();
        sandbox.connectSocket(); // state = connecting, not yet authed

        let captured = null;
        socket.once('readDir', (...args) => {
            captured = args;
        });

        const p = sandbox.socketCall('readDir', 'floorplan-visualizer', 'icons-mfd-png/');
        assert.strictEqual(sandbox.__exposed.pendingCount, 1);
        assert.strictEqual(sandbox.__exposed.ready, false);

        // not sent yet
        assert.isNull(captured);

        // finish the connection that was already started
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);
        assert.deepStrictEqual(captured.slice(0, 2), ['floorplan-visualizer', 'icons-mfd-png/']);
        assert.strictEqual(typeof captured[2], 'function');
        captured[2](null, { files: [] });
        await p;
    });

    it('rejects on unsuccessful authentication, no recursion', async function () {
        const { sandbox, socket, clock } = createSandbox();
        const conn = beginConnect(sandbox, socket);

        let getStateEmits = 0;
        socket.on('getState', () => {
            getStateEmits++;
        });

        const p = sandbox.socketCall('getState', 'sid');
        assert.strictEqual(sandbox.__exposed.pendingCount, 1);

        conn.auth(false); // unsuccessful authorization
        assert.strictEqual(sandbox.__exposed.ready, false);
        assert.strictEqual(sandbox.__exposed.state, 'disconnected');

        try { await p; assert.fail('should have rejected'); } catch(e) { assert.include(e.message, 'Socket authentication failed'); }
        // request must not have been sent
        assert.strictEqual(getStateEmits, 0);

        // authenticate was emitted exactly once (no recursive reconnect attempts)
        const authEmits = sandbox.emits.filter((e) => e.event === 'authenticate').length;
        assert.strictEqual(authEmits, 1);

        // a subsequent call is rejected immediately (no recursion, no infinite loop)
        const p2 = sandbox.socketCall('getState', 'sid2');
        try { await p2; assert.fail('should have rejected'); } catch(e) { assert.include(e.message, 'Socket not connected'); }
    });

    it('rejects on timeout', async function () {
        const { sandbox, socket, clock } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true); // connected + authed

        let captured = null;
        socket.once('getState', (...args) => {
            captured = args;
        });

        const p = sandbox.socketCall('getState', 'sid');
        assert.deepStrictEqual(captured.slice(0, 1), ['sid']);
        assert.strictEqual(typeof captured[1], 'function');

        // never acknowledge -> request timeout fires after 10s
        clock.tick(10000);
        try { await p; assert.fail('should have rejected'); } catch(e) { assert.include(e.message, 'Socket request timeout: getState'); }
    });

    it('disconnect does not leave a Promise waiting forever', async function () {
        const { sandbox, socket, clock } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let captured = null;
        socket.once('getState', (...args) => {
            captured = args;
        });

        const p = sandbox.socketCall('getState', 'sid');
        assert.deepStrictEqual(captured.slice(0, 1), ['sid']);

        // disconnect while the request is pending
        socket.emit('disconnect');
        try { await p; assert.fail('should have rejected'); } catch(e) { assert.include(e.message, 'Socket disconnected'); }
        assert.strictEqual(sandbox.__exposed.ready, false);
    });

    it('reconnect restores authorization and allows a new request', async function () {
        const { sandbox, socket, clock } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        socket.emit('disconnect');
        assert.strictEqual(sandbox.__exposed.ready, false);

        // reconnect: emit connect again on the same socket
        let authCb2 = null;
        socket.once('authenticate', (session, cb) => {
            authCb2 = cb;
        });
        socket.emit('connect');
        authCb2(true);
        assert.strictEqual(sandbox.__exposed.ready, true);
        assert.strictEqual(sandbox.__exposed.state, 'authenticated');

        let second = null;
        socket.once('getState', (...args) => {
            second = args;
        });
        const p2 = sandbox.socketCall('getState', 'sid2');
        assert.deepStrictEqual(second.slice(0, 1), ['sid2']);
        assert.strictEqual(typeof second[1], 'function');
        second[1](null, { val: '1' });
        const res = await p2;
        assert.deepStrictEqual(res, { val: '1' });
    });
});

describe('editor.js - initAutoAuth() behavior', function () {
    this.timeout(5000);

    afterEach(function () {
        sinon.restore();
    });

    it('initAutoAuth triggers connectSocket and enters connecting state', function () {
        const { sandbox } = createSandbox();
        sandbox.initAutoAuth();
        assert.strictEqual(sandbox.__exposed.state, 'connecting');
        assert.strictEqual(sandbox.__exposed.ready, false);
    });

    it('initAutoAuth with successful auth renders floor workspace', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.initAutoAuth();

        socket.once('getState', (sid, cb) => {
            if (sid === 'floorplan-visualizer.0.config') {
                cb(null, { val: '{"floors":[]}' });
            }
        });

        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();

        const fwInnerHTML = sandbox.document.getElementById('fw').innerHTML;
        assert.notStrictEqual(fwInnerHTML, '',
            'renderFloorWorkspace should populate fw innerHTML after successful auth');
    });

    it('initAutoAuth with failed auth still renders workspace', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.initAutoAuth();

        const conn = beginConnect(sandbox, socket);
        conn.auth(false);

        await Promise.resolve();
        await Promise.resolve();

        const fwInnerHTML = sandbox.document.getElementById('fw').innerHTML;
        assert.notStrictEqual(fwInnerHTML, '',
            'renderFloorWorkspace should populate fw even on auth failure');

        assert.include(sandbox.__debugMessages, 'Авторизуйтесь через ioBroker Web Adapter',
            'debug message should be shown on auth failure');
    });

    it('initAutoAuth with disconnect before auth resolves checkAuth', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.initAutoAuth();

        socket.emit('disconnect');

        const authResult = await sandbox.checkAuth();
        assert.strictEqual(authResult, false);
        assert.strictEqual(sandbox.__exposed.state, 'disconnected');
    });

    it('initAutoAuth renders workspace after disconnect before auth', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.initAutoAuth();

        socket.emit('disconnect');

        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();

        const fwInnerHTML = sandbox.document.getElementById('fw').innerHTML;
        assert.notStrictEqual(fwInnerHTML, '',
            'renderFloorWorkspace should populate fw even on disconnect before auth');
    });

    it('successful auth calls loadConfig exactly once', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.initAutoAuth();

        socket.once('getState', (sid, cb) => {
            if (sid === 'floorplan-visualizer.0.config') {
                cb(null, { val: '{"floors":[]}' });
            }
        });

        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.loadConfigCallCount, 1,
            'loadConfig should be called exactly once on successful auth');
    });

    it('successful auth loads saved config with floors and layers', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.initAutoAuth();

        // Intercept getState for config and return saved config
        socket.once('getState', (sid, cb) => {
            if (sid === 'floorplan-visualizer.0.config') {
                cb(null, { val: JSON.stringify({
                    floors: [{
                        id: 'floor_1',
                        name: 'Test Floor',
                        slug: 'test',
                        image: '',
                        guides: [],
                        layers: [{
                            id: 'layer_1',
                            name: 'Test Layer',
                            icon: null,
                            devices: []
                        }]
                    }]
                }) });
            }
        });

        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();

        const cfg = sandbox.__exposed.config;
        assert.isObject(cfg, 'config should be loaded');
        assert.strictEqual(cfg.floors.length, 1, 'should have one saved floor');
        assert.strictEqual(cfg.floors[0].id, 'floor_1', 'floor id should match');
        assert.strictEqual(cfg.floors[0].name, 'Test Floor', 'floor name should match');
        assert.strictEqual(cfg.floors[0].layers.length, 1, 'should have one saved layer');
        assert.strictEqual(cfg.floors[0].layers[0].id, 'layer_1', 'layer id should match');
    });

    it('successful auth does not replace saved config with empty', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.initAutoAuth();

        // Return a non-empty config
        socket.once('getState', (sid, cb) => {
            if (sid === 'floorplan-visualizer.0.config') {
                cb(null, { val: JSON.stringify({
                    floors: [{ id: 'floor_1', name: 'Existing', slug: 'existing', image: '', guides: [], layers: [] }]
                }) });
            }
        });

        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();

        const cfg = sandbox.__exposed.config;
        assert.strictEqual(cfg.floors.length, 1, 'saved floor should be preserved');
        assert.strictEqual(cfg.floors[0].name, 'Existing', 'saved floor name should be preserved');
    });

    it('failed auth does not call loadConfig', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.initAutoAuth();

        const conn = beginConnect(sandbox, socket);
        conn.auth(false);

        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.loadConfigCallCount, 0,
            'loadConfig should not be called on failed auth');
        assert.strictEqual(sandbox.__exposed.config.floors.length, 0,
            'config should be empty on failed auth');
    });

    it('disconnect before auth does not hang checkAuth', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.initAutoAuth();

        socket.emit('disconnect');

        const authResult = await sandbox.checkAuth();
        assert.strictEqual(authResult, false);
        assert.strictEqual(sandbox.__exposed.state, 'disconnected');
    });

    it('loadConfig error shows diagnostic message and renders workspace', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.initAutoAuth();

        const conn = beginConnect(sandbox, socket);

        // Return an error from getState config
        socket.once('getState', (sid, cb) => {
            if (sid === 'floorplan-visualizer.0.config') {
                cb(new Error('ioBroker connection error'), null);
            }
        });

        conn.auth(true);

        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.loadConfigCallCount, 1,
            'loadConfig should be called on successful auth');
        const getStateEmits = sandbox.emits.filter(e => e.event === 'getState');
        assert.strictEqual(getStateEmits.length, 1,
            'getState should be emitted by loadConfig');
        const fwInnerHTML = sandbox.document.getElementById('fw').innerHTML;
        assert.notStrictEqual(fwInnerHTML, '',
            'workspace should be rendered even on loadConfig error');
    });
});

describe('editor.js - safeUrl() behavior', function () {
    this.timeout(5000);

    afterEach(function () {
        sinon.restore();
    });

    it('safeUrl accepts /floorplan-visualizer/... URLs', function () {
        const { sandbox } = createSandbox();
        const result = sandbox.__exposed.safeUrl('/floorplan-visualizer/floor_0_1234567890.png');
        assert.strictEqual(result, '/floorplan-visualizer/floor_0_1234567890.png');
    });

    it('safeUrl accepts /uploads/... URLs', function () {
        const { sandbox } = createSandbox();
        const result = sandbox.__exposed.safeUrl('/uploads/floor_0_1234567890.png');
        assert.strictEqual(result, '/uploads/floor_0_1234567890.png');
    });

    it('safeUrl accepts /icons-mfd-png/... URLs', function () {
        const { sandbox } = createSandbox();
        const result = sandbox.__exposed.safeUrl('/icons-mfd-png/light.png');
        assert.strictEqual(result, '/icons-mfd-png/light.png');
    });

    it('safeUrl rejects empty string', function () {
        const { sandbox } = createSandbox();
        assert.strictEqual(sandbox.__exposed.safeUrl(''), '');
    });

    it('safeUrl rejects null', function () {
        const { sandbox } = createSandbox();
        assert.strictEqual(sandbox.__exposed.safeUrl(null), '');
    });

    it('safeUrl rejects undefined', function () {
        const { sandbox } = createSandbox();
        assert.strictEqual(sandbox.__exposed.safeUrl(undefined), '');
    });

    it('safeUrl rejects path traversal in /floorplan-visualizer/', function () {
        const { sandbox } = createSandbox();
        assert.strictEqual(sandbox.__exposed.safeUrl('/floorplan-visualizer/../../../etc/passwd'), '');
        assert.strictEqual(sandbox.__exposed.safeUrl('/floorplan-visualizer/..%2F..%2F..%2Fetc%2Fpasswd'), '');
    });

    it('safeUrl rejects path traversal in /uploads/', function () {
        const { sandbox } = createSandbox();
        assert.strictEqual(sandbox.__exposed.safeUrl('/uploads/../../../etc/passwd'), '');
        assert.strictEqual(sandbox.__exposed.safeUrl('/uploads/..%2F..%2F..%2Fetc%2Fpasswd'), '');
    });

    it('safeUrl rejects external URLs', function () {
        const { sandbox } = createSandbox();
        assert.strictEqual(sandbox.__exposed.safeUrl('http://evil.com/a.svg'), '');
        assert.strictEqual(sandbox.__exposed.safeUrl('https://evil.com/a.svg'), '');
        assert.strictEqual(sandbox.__exposed.safeUrl('//evil.com/a.svg'), '');
        assert.strictEqual(sandbox.__exposed.safeUrl('data:image/svg+xml,...'), '');
        assert.strictEqual(sandbox.__exposed.safeUrl('javascript:alert(1)'), '');
    });

    it('safeUrl rejects data: and javascript: schemes', function () {
        const { sandbox } = createSandbox();
        assert.strictEqual(sandbox.__exposed.safeUrl('data:text/html,<script>alert(1)</script>'), '');
        assert.strictEqual(sandbox.__exposed.safeUrl('javascript:alert(1)'), '');
        assert.strictEqual(sandbox.__exposed.safeUrl('vbscript:msgbox(1)'), '');
    });

    it('safeUrl rejects file:// URLs', function () {
        const { sandbox } = createSandbox();
        assert.strictEqual(sandbox.__exposed.safeUrl('file:///etc/passwd'), '');
    });

    it('safeUrl rejects arbitrary paths not under allowed prefixes', function () {
        const { sandbox } = createSandbox();
        assert.strictEqual(sandbox.__exposed.safeUrl('/etc/passwd'), '');
        assert.strictEqual(sandbox.__exposed.safeUrl('/some/other/path'), '');
        assert.strictEqual(sandbox.__exposed.safeUrl('/floorplan-visualizer/../../../../etc/passwd'), '');
    });

    it('safeUrl accepts floor image filename pattern', function () {
        const { sandbox } = createSandbox();
        const result = sandbox.__exposed.safeUrl('/floorplan-visualizer/floor_0_1234567890.png');
        assert.strictEqual(result, '/floorplan-visualizer/floor_0_1234567890.png');
    });

    it('safeUrl accepts uploads image filename pattern', function () {
        const { sandbox } = createSandbox();
        const result = sandbox.__exposed.safeUrl('/uploads/floor_0_1234567890.png');
        assert.strictEqual(result, '/uploads/floor_0_1234567890.png');
    });

    it('safeUrl rejects uppercase traversal attempts', function () {
        const { sandbox } = createSandbox();
        assert.strictEqual(sandbox.__exposed.safeUrl('/floorplan-visualizer/..%2F..%2Fetc/passwd'), '');
        assert.strictEqual(sandbox.__exposed.safeUrl('/FLOORPLAN-VISUALIZER/../../../etc/passwd'), '');
    });
});
