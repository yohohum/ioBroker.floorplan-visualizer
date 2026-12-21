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
        fetch: function () {
            return new Promise(function () {}); // never resolves, like socketCall('readDir') in test env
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
        location: { origin: 'http://localhost:8082', hostname: 'localhost' },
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
    socketWriteFile64: socketWriteFile64,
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
    get session() { return adapterSocketSession; },
    get pendingCount() { return pendingRequests.length; },
    get loadConfigCallCount() { return loadConfigCallCount; },
    get config() { return config; },
    get pickerIcon() { return pickerIcon; },
    get iconOpId() { return iconOpId; },
    get slotTarget() { return slotTarget; },
    set slotTarget(v) { slotTarget = v; },
    get editingDevice() { return editingDevice; },
    set editingDevice(v) { editingDevice = v; },
    get barIcon() { return barIcon; },
    set barIcon(v) { barIcon = v; },
    openDiskForSlot: openDiskForSlot,
    openBarDisk: openBarDisk,
    openBarMfd: openBarMfd,
    clearBarIcon: clearBarIcon,
    openEditDeviceModal: openEditDeviceModal,
    openAddDeviceModal: openAddDeviceModal,
    closeDeviceModal: closeDeviceModal,
    closeSettingsModal: closeSettingsModal,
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
            // VIS-2 pattern: authenticate callback is (error, isSecure) — error first
            authCb(isOk ? null : new Error('Authentication failed'), true);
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

    it('socketWriteFile64: вызывает sendTo с правильными аргументами', async function () {
        const { sandbox, socket, emits } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        assert.strictEqual(sandbox.__exposed.ready, true, 'сокет должен быть готов после авторизации');

        // Очищаем историю emits перед вызовом тестируемой функции
        emits.length = 0;

        const p = sandbox.__exposed.socketWriteFile64('floorplan-visualizer', 'test.png', 'base64data');

        // Перехватываем реальный emit, вызванный рабочей функцией
        assert.strictEqual(emits.length, 1, 'должен быть ровно один emit');
        assert.strictEqual(emits[0].event, 'sendTo', 'имя события должно быть sendTo');
        assert.deepStrictEqual(emits[0].args.slice(0, 3), [
            'floorplan-visualizer.0',
            'writeFile',
            { adapterName: 'floorplan-visualizer', fileName: 'test.png', data: 'base64data' }
        ]);
        assert.strictEqual(typeof emits[0].args[3], 'function', 'callback должен быть функцией');

        // Успешное завершение
        emits[0].args[3]({ success: true });
        await p;
    });

    it('socketWriteFile64: отклоняется при ошибке callback { success: false, error }', async function () {
        const { sandbox, socket, emits } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        emits.length = 0;

        let sendToArgs = null;
        socket.once('sendTo', (...args) => {
            sendToArgs = args;
        });

        const p = sandbox.__exposed.socketWriteFile64('floorplan-visualizer', 'test.png', 'base64data');

        assert.strictEqual(emits.length, 1);
        assert.strictEqual(emits[0].event, 'sendTo');
        assert.strictEqual(sendToArgs[0], 'floorplan-visualizer.0');
        assert.strictEqual(sendToArgs[1], 'writeFile');
        assert.deepStrictEqual(sendToArgs[2], {
            adapterName: 'floorplan-visualizer',
            fileName: 'test.png',
            data: 'base64data'
        });
        assert.strictEqual(typeof sendToArgs[3], 'function');

        let error = null;
        sendToArgs[3]({ success: false, error: 'write failed' });
        try {
            await p;
        } catch (e) {
            error = e;
        }

        assert.isNotNull(error, 'Promise должен быть отклонён');
        assert.include(error.message, 'write failed');
    });

    it('socketWriteFile64: отклоняется при синхронном исключении из socket.emit', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const originalEmit = socket.emit;
        let emitCalled = false;
        socket.emit = function () {
            emitCalled = true;
            throw new Error('emit failed');
        };

        let error = null;
        try {
            await sandbox.__exposed.socketWriteFile64('floorplan-visualizer', 'test.png', 'base64data');
        } catch (e) {
            error = e;
        }

        assert.isTrue(emitCalled, 'socket.emit должен быть вызван');
        assert.isNotNull(error, 'Promise должен быть отклонён');
        assert.include(error.message, 'emit failed');

        socket.emit = originalEmit;
    });

    it('socketWriteFile64: таймаут при отсутствии callback', async function () {
        const { sandbox, socket, clock, emits } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        emits.length = 0;

        let sendToArgs = null;
        socket.once('sendTo', (...args) => {
            sendToArgs = args;
        });

        const p = sandbox.__exposed.socketWriteFile64('floorplan-visualizer', 'test.png', 'base64data');

        assert.strictEqual(emits.length, 1);
        assert.strictEqual(emits[0].event, 'sendTo');
        assert.strictEqual(typeof sendToArgs[3], 'function');

        let error = null;
        clock.tick(10000);
        try {
            await p;
        } catch (e) {
            error = e;
        }

        assert.isNotNull(error, 'Promise должен быть отклонён по таймауту');
        assert.include(error.message, 'timeout');
    });

    it('socketWriteFile64: один раз при синхронном callback и исключении в emit', async function () {
        const { sandbox, socket, emits } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const originalEmit = socket.emit;
        let emitCallCount = 0;
        socket.emit = function (event, ...args) {
            emitCallCount++;
            // Вызываем callback синхронно
            args[args.length - 1]({ success: true });
            // Затем выбрасываем исключение
            throw new Error('emit threw after callback');
        };

        const p = sandbox.__exposed.socketWriteFile64('floorplan-visualizer', 'test.png', 'base64data');

        // Promise должен разрешиться (callback вызван первым), не отклониться (исключение после)
        await p;

        assert.strictEqual(emitCallCount, 1, 'emit должен быть вызван один раз');

        socket.emit = originalEmit;
    });

    it('uses same filename for writeFile and pickerIcon.value', async function () {
        const { sandbox, socket, clock } = createSandbox();
        const conn = beginConnect(sandbox, socket);

        let writeFileArgs = null;
        socket.once('sendTo', (...args) => {
            writeFileArgs = args;
        });

        // Authorize first so the socket is ready
        conn.auth(true);

        // Открываем модалку этажа A (устанавливает iconTarget), затем выбираем файл
        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]});
        sandbox.iconTarget = {type:'floor', idx: 0};

        // Trigger pickerFileInput change with a fake FileReader
        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Verify socketWriteFile64 was called
        assert.isNotNull(writeFileArgs, 'sendTo was not called');
        assert.strictEqual(writeFileArgs[0], 'floorplan-visualizer.0');
        assert.strictEqual(writeFileArgs[1], 'writeFile');
        assert.match(writeFileArgs[2].fileName, /^picker_\d+\.png$/);

        // Call the callback to resolve the promise
        assert.strictEqual(typeof writeFileArgs[3], 'function');
        writeFileArgs[3]({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        // Verify pickerIcon.value uses the same fileName
        const pickerIcon = sandbox.__exposed.pickerIcon;
        assert.strictEqual(pickerIcon.kind, 'url');
        assert.strictEqual(pickerIcon.value, '/floorplan-visualizer/' + writeFileArgs[2].fileName);
    });

    it('pickerFileInput: смена цели во время незавершённой загрузки не применяет иконку к новой цели', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push(
            {id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]},
            {id:'floor_b',name:'B',slug:'b',image:'',guides:[],layers:[]}
        );
        sandbox.iconTarget = {type:'floor', idx: 0};
        fakeEl.files = [{}];

        // Регистрируем слушатель ДО вызова change
        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Меняем цель на этаж B до завершения записи
        sandbox.iconTarget = {type:'floor', idx: 1};

        assert.strictEqual(typeof writeFileCb, 'function');
        writeFileCb({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        const a = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        const b = sandbox.__exposed.config.floors.find(f => f.id === 'floor_b');
        assert.isUndefined(a.icon, 'этаж A не должен получить иконку после смены цели');
        assert.isUndefined(b.icon, 'этаж B не должен получить иконку для чужой загрузки');
    });

    it('pickerFileInput: закрытие модалки и повторное открытие — старая загрузка не применяется', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push(
            {id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]},
            {id:'floor_b',name:'B',slug:'b',image:'',guides:[],layers:[]}
        );
        sandbox.iconTarget = {type:'floor', idx: 0};
        fakeEl.files = [{}];

        // Регистрируем слушатель ДО вызова change
        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Закрываем модалку этажа A настоящей функцией и открываем модалку этажа B
        sandbox.closeIconPicker();
        sandbox.openFloorIconModal(1);

        assert.strictEqual(typeof writeFileCb, 'function');
        writeFileCb({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        const a = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        const b = sandbox.__exposed.config.floors.find(f => f.id === 'floor_b');
        assert.isUndefined(a.icon, 'этаж A не должен получить иконку после закрытия модалки');
        assert.isUndefined(b.icon, 'этаж B не должен получить иконку от старой загрузки');
    });

    it('pickerFileInput: старая загрузка этажа A не меняет pickerIcon новой сессии этажа B', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push(
            {id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]},
            {id:'floor_b',name:'B',slug:'b',image:'',guides:[],layers:[]}
        );
        sandbox.iconTarget = {type:'floor', idx: 0};
        fakeEl.files = [{}];

        // Регистрируем слушатель ДО вызова change
        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Закрываем модалку этажа A и открываем модалку этажа B
        sandbox.iconTarget = null;
        sandbox.iconTarget = {type:'floor', idx: 1};

        // Запоминаем pickerIcon и состояние превью сессии этажа B перед завершением старой загрузки
        const pickerIconBefore = sandbox.__exposed.pickerIcon;
        const previewBox = sandbox.document.getElementById('pickerPreviewBox');
        const previewName = sandbox.document.getElementById('pickerPreviewName');
        const previewBoxBefore = previewBox.innerHTML;
        const previewNameBefore = previewName.textContent;

        assert.strictEqual(typeof writeFileCb, 'function');
        writeFileCb({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        // pickerIcon новой сессии не должен измениться (не должен стать URL загруженного файла этажа A)
        assert.strictEqual(sandbox.__exposed.pickerIcon, pickerIconBefore, 'pickerIcon новой сессии не должен измениться после завершения старой загрузки');

        // Превью новой сессии не должно обновиться после завершения старой загрузки
        assert.strictEqual(previewBox.innerHTML, previewBoxBefore, 'pickerPreviewBox не должен обновиться после завершения старой загрузки');
        assert.strictEqual(previewName.textContent, previewNameBefore, 'pickerPreviewName не должен обновиться после завершения старой загрузки');

        // Конфигурация обоих этажей не должна измениться
        const a = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        const b = sandbox.__exposed.config.floors.find(f => f.id === 'floor_b');
        assert.isUndefined(a.icon, 'этаж A не должен получить иконку после смены сессии');
        assert.isUndefined(b.icon, 'этаж B не должен получить иконку от старой загрузки этажа A');
    });

    it('pickerFileInput: два последовательных выбора с ответами сокета в обратном порядке', async function () {
        const { sandbox, socket, clock } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]});
        sandbox.iconTarget = {type:'floor', idx: 0};

        // Первый выбор файла — регистрируем слушатель ДО вызова change
        fakeEl.files = [{}];
        let writeFileCb1 = null;
        let fileName1 = null;
        socket.once('sendTo', (...args) => {
            writeFileCb1 = args[3];
            fileName1 = args[2].fileName;
        });
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Продвигаем часы, чтобы имя второго файла отличалось от первого
        clock.tick(1000);

        // Второй выбор файла (этаж тот же, но другой файл) — регистрируем слушатель ДО вызова change
        fakeEl.files = [{}];
        let writeFileCb2 = null;
        let fileName2 = null;
        socket.once('sendTo', (...args) => {
            writeFileCb2 = args[3];
            fileName2 = args[2].fileName;
        });
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        assert.strictEqual(typeof writeFileCb1, 'function');
        assert.strictEqual(typeof writeFileCb2, 'function');
        assert.notStrictEqual(fileName1, fileName2, 'имена двух файлов должны различаться');

        // Ответ сокета приходит в обратном порядке: сначала второй (новый), потом первый (старый)
        writeFileCb2({ success: true });
        writeFileCb1({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        // Подтверждаем, что в конфигурации остался URL второго файла
        const a = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        assert.strictEqual(a.icon.value, '/floorplan-visualizer/' + fileName2, 'иконка этажа должна быть URL второго файла');
        assert.notStrictEqual(a.icon.value, '/floorplan-visualizer/' + fileName1, 'иконка этажа не должна быть URL первого (устаревшего) файла');
    });

    it('pickerFileInput: устаревшая ошибка после смены сессии не показывается пользователю', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push(
            {id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]},
            {id:'floor_b',name:'B',slug:'b',image:'',guides:[],layers:[]}
        );
        sandbox.iconTarget = {type:'floor', idx: 0};
        fakeEl.files = [{}];

        // Регистрируем слушатель ДО вызова change
        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Закрываем модалку этажа A настоящей функцией и открываем модалку этажа B
        sandbox.closeIconPicker();
        sandbox.openFloorIconModal(1);

        // Устаревшая загрузка этажа A завершается с ошибкой
        assert.strictEqual(typeof writeFileCb, 'function');
        writeFileCb({ success: false, error: 'write failed' });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        // Устаревшая ошибка не должна показываться
        assert.notInclude(sandbox.__debugMessages, 'Ошибка сохранения файла', 'устаревшая ошибка не должна показываться после смены сессии');

        // Состояние этажа B не должно измениться
        const b = sandbox.__exposed.config.floors.find(f => f.id === 'floor_b');
        assert.isUndefined(b.icon, 'этаж B не должен получить иконку от устаревшей загрузки');

        // Состояние этажа A не должно измениться
        const a = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        assert.isUndefined(a.icon, 'этаж A не должен получить иконку от устаревшей загрузки');
    });

    it('pickerFileInput: ошибка актуальной загрузки всё ещё отображается пользователю', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let unhandledRejection = null;
        const onUnhandledRejection = (reason) => { unhandledRejection = reason; };
        process.on('unhandledRejection', onUnhandledRejection);

        try {
            sandbox.__exposed.ensureConfig();
            sandbox.__exposed.config.floors.push({id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]});
            sandbox.iconTarget = {type:'floor', idx: 0};
            fakeEl.files = [{}];

            let writeFileCb = null;
            socket.once('sendTo', (...args) => { writeFileCb = args[3]; });
            const changeCb = fakeEl._listeners.change[0];
            changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

            assert.strictEqual(typeof writeFileCb, 'function');
            writeFileCb({ success: false, error: 'write failed' });

            await Promise.resolve();
            sinon.restore();
            await new Promise(resolve => setImmediate(resolve));

            // Ошибка актуальной загрузки должна показываться
            assert.include(sandbox.__debugMessages, 'Ошибка сохранения файла', 'ошибка актуальной загрузки должна показываться пользователю');

            // pickerIcon не должен измениться
            assert.strictEqual(sandbox.__exposed.pickerIcon, null, 'pickerIcon не должен измениться при ошибке актуальной загрузки');

            // Конфигурация не должна измениться
            const a = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
            assert.isUndefined(a.icon, 'конфигурация этажа не должна измениться при ошибке актуальной загрузки');

            assert.isNull(unhandledRejection, 'не должно быть необработанного отклонения Promise');
        } finally {
            process.removeListener('unhandledRejection', onUnhandledRejection);
        }
    });

    it('pickerFileInput: удаление целевого этажа — нет исключения и конфиг не повреждён', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let unhandledRejection = null;
        const onUnhandledRejection = (reason) => { unhandledRejection = reason; };
        process.on('unhandledRejection', onUnhandledRejection);

        try {
            sandbox.__exposed.ensureConfig();
            sandbox.__exposed.config.floors.push(
                {id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]},
                {id:'floor_b',name:'B',slug:'b',image:'',guides:[],layers:[]}
            );
            sandbox.iconTarget = {type:'floor', idx: 0};
            fakeEl.files = [{}];

            // Регистрируем слушатель ДО вызова change
            let writeFileCb = null;
            socket.once('sendTo', (...args) => { writeFileCb = args[3]; });
            const changeCb = fakeEl._listeners.change[0];
            changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

            // Удаляем целевой этаж A
            sandbox.__exposed.config.floors.splice(0, 1);

            assert.strictEqual(typeof writeFileCb, 'function');
            writeFileCb({ success: true });

            await Promise.resolve();
            sinon.restore();
            await new Promise(resolve => setImmediate(resolve));

            assert.isNull(unhandledRejection, 'не должно быть необработанного отклонения Promise');
            assert.strictEqual(sandbox.__exposed.config.floors.length, 1, 'должен остаться только этаж B');
            assert.strictEqual(sandbox.__exposed.config.floors[0].id, 'floor_b', 'оставшийся этаж — B');
            assert.isUndefined(sandbox.__exposed.config.floors[0].icon, 'этаж B не должен получить иконку удалённого этажа A');
        } finally {
            process.removeListener('unhandledRejection', onUnhandledRejection);
        }
    });

    it('pickerFileInput: удаление целевого слоя — нет исключения и конфиг не повреждён', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let unhandledRejection = null;
        const onUnhandledRejection = (reason) => { unhandledRejection = reason; };
        process.on('unhandledRejection', onUnhandledRejection);

        try {
            sandbox.__exposed.ensureConfig();
            sandbox.__exposed.config.floors.push({
                id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[
                    {id:'layer_x',name:'X',icon:null,devices:[]},
                    {id:'layer_y',name:'Y',icon:null,devices:[]}
                ]
            });
            sandbox.iconTarget = {type:'layer', fIdx: 0, lIdx: 0};
            fakeEl.files = [{}];

            // Регистрируем слушатель ДО вызова change
            let writeFileCb = null;
            socket.once('sendTo', (...args) => { writeFileCb = args[3]; });
            const changeCb = fakeEl._listeners.change[0];
            changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

            // Удаляем целевой слой layer_x
            sandbox.__exposed.config.floors[0].layers.splice(0, 1);

            assert.strictEqual(typeof writeFileCb, 'function');
            writeFileCb({ success: true });

            await Promise.resolve();
            sinon.restore();
            await new Promise(resolve => setImmediate(resolve));

            assert.isNull(unhandledRejection, 'не должно быть необработанного отклонения Promise');
            assert.strictEqual(sandbox.__exposed.config.floors[0].layers.length, 1, 'должен остаться только слой Y');
            assert.strictEqual(sandbox.__exposed.config.floors[0].layers[0].id, 'layer_y', 'оставшийся слой — Y');
        } finally {
            process.removeListener('unhandledRejection', onUnhandledRejection);
        }
    });

    it('pickerFileInput: перестановка этажей во время незавершённой загрузки — иконка применяется к этажу с исходным ID', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push(
            {id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]},
            {id:'floor_b',name:'B',slug:'b',image:'',guides:[],layers:[]}
        );
        sandbox.iconTarget = {type:'floor', idx: 0};
        fakeEl.files = [{}];

        // Регистрируем слушатель ДО вызова change
        let writeFileCb = null;
        let fileName = null;
        socket.once('sendTo', (...args) => {
            writeFileCb = args[3];
            fileName = args[2].fileName;
        });
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Переставляем этажи: floor_a перемещается с индекса 0 на индекс 1
        const floors = sandbox.__exposed.config.floors;
        const tmp = floors[0];
        floors[0] = floors[1];
        floors[1] = tmp;

        assert.strictEqual(typeof writeFileCb, 'function');
        writeFileCb({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        // Иконка должна применяться к floor_a по ID, даже если он теперь на индексе 1
        const a = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        const b = sandbox.__exposed.config.floors.find(f => f.id === 'floor_b');
        assert.strictEqual(a.icon.value, '/floorplan-visualizer/' + fileName, 'этаж A должен получить иконку по ID после перестановки');
        assert.isUndefined(b.icon, 'этаж B не должен получить иконку после перестановки этажей');
    });

    it('pickerFileInput: перестановка слоёв во время незавершённой загрузки — иконка применяется к слою с исходным ID', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({
            id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[
                {id:'layer_x',name:'X',icon:null,devices:[]},
                {id:'layer_y',name:'Y',icon:null,devices:[]}
            ]
        });
        sandbox.iconTarget = {type:'layer', fIdx: 0, lIdx: 0};
        fakeEl.files = [{}];

        // Регистрируем слушатель ДО вызова change
        let writeFileCb = null;
        let fileName = null;
        socket.once('sendTo', (...args) => {
            writeFileCb = args[3];
            fileName = args[2].fileName;
        });
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Переставляем слои: layer_x перемещается с индекса 0 на индекс 1
        const layers = sandbox.__exposed.config.floors[0].layers;
        const tmp = layers[0];
        layers[0] = layers[1];
        layers[1] = tmp;

        assert.strictEqual(typeof writeFileCb, 'function');
        writeFileCb({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        // Иконка должна применяться к layer_x по ID, даже если он теперь на индексе 1
        const floor = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        const layerX = floor.layers.find(l => l.id === 'layer_x');
        const layerY = floor.layers.find(l => l.id === 'layer_y');
        assert.strictEqual(layerX.icon.value, '/floorplan-visualizer/' + fileName, 'слой X должен получить иконку по ID после перестановки');
        assert.strictEqual(layerY.icon, null, 'слой Y не должен получить иконку после перестановки слоёв');
    });

    it('pickerFileInput: загрузка файла, затем emoji — старая загрузка не перезаписывает emoji', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]});
        sandbox.iconTarget = {type:'floor', idx: 0};
        fakeEl.files = [{}];

        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Пользователь выбирает emoji пока загрузка файла не завершена
        sandbox.pickPickerEmoji('💡');

        assert.strictEqual(typeof writeFileCb, 'function');
        writeFileCb({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        const a = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        assert.strictEqual(sandbox.__exposed.pickerIcon.kind, 'emoji', 'pickerIcon остался emoji после завершения загрузки файла');
        assert.strictEqual(sandbox.__exposed.pickerIcon.value, '💡', ' pickerIcon.value остался emoji');
        assert.strictEqual(a.icon.kind, 'emoji', 'конфигурация этажа содержит emoji, не файл');
        assert.strictEqual(a.icon.value, '💡', 'конфигурация этажа содержит emoji значение');
    });

    it('pickerFileInput: загрузка файла, затем MFD-иконка — старая загрузка не перезаписывает MFD', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]});
        sandbox.iconTarget = {type:'floor', idx: 0};
        fakeEl.files = [{}];

        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Пользователь выбирает MFD-иконку пока загрузка файла не завершена
        sandbox.pickPickerMfd('light');

        assert.strictEqual(typeof writeFileCb, 'function');
        writeFileCb({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        const a = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        assert.strictEqual(sandbox.__exposed.pickerIcon.kind, 'mfd', 'pickerIcon остался mfd после завершения загрузки файла');
        assert.strictEqual(sandbox.__exposed.pickerIcon.value, 'light', 'pickerIcon.value остался light');
        assert.strictEqual(a.icon.kind, 'mfd', 'конфигурация этажа содержит mfd, не файл');
        assert.strictEqual(a.icon.value, 'light', 'конфигурация этажа содержит mfd значение');
    });

    it('pickerFileInput: загрузка файла, затем очистка иконки — старая загрузка не восстанавливает иконку', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]});
        sandbox.iconTarget = {type:'floor', idx: 0};
        fakeEl.files = [{}];

        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Пользователь очищает иконку пока загрузка файла не завершена
        sandbox.clearPickerIcon();

        assert.strictEqual(typeof writeFileCb, 'function');
        writeFileCb({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        const a = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        assert.strictEqual(sandbox.__exposed.pickerIcon, null, 'pickerIcon остался null после завершения загрузки файла');
        const previewBox = sandbox.document.getElementById('pickerPreviewBox');
        const previewName = sandbox.document.getElementById('pickerPreviewName');
        assert.strictEqual(previewBox.innerHTML, '📄', 'pickerPreviewBox остался пустым после завершения загрузки файла');
        assert.strictEqual(previewName.textContent, 'не выбрано', 'pickerPreviewName остался пустым после завершения загрузки файла');
        assert.strictEqual(a.icon, null, 'конфигурация этажа не содержит иконки после очистки');
    });

    it('pickerFileInput: устаревшая ошибка не показывает сообщение об ошибке', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]});
        sandbox.iconTarget = {type:'floor', idx: 0};
        fakeEl.files = [{}];

        // Регистрируем слушатель ДО вызова change
        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Пользователь выбирает emoji пока загрузка файла не завершена — инвалидирует старую операцию
        sandbox.pickPickerEmoji('💡');

        assert.strictEqual(typeof writeFileCb, 'function');
        // Завершаем старую загрузку с ошибкой
        writeFileCb({ success: false, error: 'write failed' });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        // Устаревшая операция не должна показывать сообщение об ошибке
        assert.notInclude(sandbox.__debugMessages, 'Ошибка сохранения файла', 'устаревшая ошибка не должна показываться пользователю');
        // Состояние не должно измениться
        assert.strictEqual(sandbox.__exposed.pickerIcon.kind, 'emoji', 'pickerIcon остался emoji');
        assert.strictEqual(sandbox.__exposed.pickerIcon.value, '💡', 'pickerIcon.value остался emoji');
        const a = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        assert.strictEqual(a.icon.kind, 'emoji', 'конфигурация содержит emoji, не файл');
    });

    it('pickerFileInput: этаж без ID — загрузка не изменяет ни один этаж', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let unhandledRejection = null;
        const onUnhandledRejection = (reason) => { unhandledRejection = reason; };
        process.on('unhandledRejection', onUnhandledRejection);

        try {
            sandbox.__exposed.ensureConfig();
            // Два этажа без ID
            sandbox.__exposed.config.floors.push(
                {name:'A',slug:'a',image:'',guides:[],layers:[]},
                {name:'B',slug:'b',image:'',guides:[],layers:[]}
            );
            sandbox.iconTarget = {type:'floor', idx: 0};
            fakeEl.files = [{}];

            let writeFileCb = null;
            socket.once('sendTo', (...args) => { writeFileCb = args[3]; });
            const changeCb = fakeEl._listeners.change[0];
            changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

            // socketWriteFile64 не должен вызываться, так как у этажа нет ID
            assert.strictEqual(writeFileCb, null, 'writeFile не должен быть вызван для этажа без ID');

            await Promise.resolve();
            sinon.restore();
            await new Promise(resolve => setImmediate(resolve));

            assert.isNull(unhandledRejection, 'не должно быть необработанного отклонения Promise');
            const a = sandbox.__exposed.config.floors[0];
            const b = sandbox.__exposed.config.floors[1];
            assert.isUndefined(a.icon, 'этаж A без ID не получил иконку');
            assert.isUndefined(b.icon, 'этаж B без ID не получил иконку');
        } finally {
            process.removeListener('unhandledRejection', onUnhandledRejection);
        }
    });

    it('pickerFileInput: слой без ID — загрузка не изменяет другой слой', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let unhandledRejection = null;
        const onUnhandledRejection = (reason) => { unhandledRejection = reason; };
        process.on('unhandledRejection', onUnhandledRejection);

        try {
            sandbox.__exposed.ensureConfig();
            sandbox.__exposed.config.floors.push({
                id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[
                    {name:'X',icon:null,devices:[]},
                    {name:'Y',icon:null,devices:[]}
                ]
            });
            sandbox.iconTarget = {type:'layer', fIdx: 0, lIdx: 0};
            fakeEl.files = [{}];

            let writeFileCb = null;
            socket.once('sendTo', (...args) => { writeFileCb = args[3]; });
            const changeCb = fakeEl._listeners.change[0];
            changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

            // socketWriteFile64 не должен вызываться, так как у слоя нет ID
            assert.strictEqual(writeFileCb, null, 'writeFile не должен быть вызван для слоя без ID');

            await Promise.resolve();
            sinon.restore();
            await new Promise(resolve => setImmediate(resolve));

            assert.isNull(unhandledRejection, 'не должно быть необработанного отклонения Promise');
            const floor = sandbox.__exposed.config.floors[0];
            assert.strictEqual(floor.layers[0].icon, null, 'слой X без ID не получил иконку');
            assert.strictEqual(floor.layers[1].icon, null, 'слой Y без ID не получил иконку');
        } finally {
            process.removeListener('unhandledRejection', onUnhandledRejection);
        }
    });

    it('pickerFileInput: родительский этаж слоя без ID — конфигурация не изменена', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let unhandledRejection = null;
        const onUnhandledRejection = (reason) => { unhandledRejection = reason; };
        process.on('unhandledRejection', onUnhandledRejection);

        try {
            sandbox.__exposed.ensureConfig();
            // Этаж без ID, но со слоями
            sandbox.__exposed.config.floors.push({
                name:'A',slug:'a',image:'',guides:[],layers:[
                    {id:'layer_x',name:'X',icon:null,devices:[]},
                    {id:'layer_y',name:'Y',icon:null,devices:[]}
                ]
            });
            sandbox.iconTarget = {type:'layer', fIdx: 0, lIdx: 0};
            fakeEl.files = [{}];

            let writeFileCb = null;
            socket.once('sendTo', (...args) => { writeFileCb = args[3]; });
            const changeCb = fakeEl._listeners.change[0];
            changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

            // socketWriteFile64 не должен вызываться, так как у родительского этажа нет ID
            assert.strictEqual(writeFileCb, null, 'writeFile не должен быть вызван, если у родительского этажа нет ID');

            await Promise.resolve();
            sinon.restore();
            await new Promise(resolve => setImmediate(resolve));

            assert.isNull(unhandledRejection, 'не должно быть необработанного отклонения Promise');
            const floor = sandbox.__exposed.config.floors[0];
            assert.strictEqual(floor.layers[0].icon, null, 'слой X не получил иконку');
            assert.strictEqual(floor.layers[1].icon, null, 'слой Y не получил иконку');
        } finally {
            process.removeListener('unhandledRejection', onUnhandledRejection);
        }
    });

    it('pickerFileInput: ошибка чтения после выбора emoji не отображается', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]});
        sandbox.iconTarget = {type:'floor', idx: 0};
        fakeEl.files = [{}];

        // Захватываем экземпляр FileReader
        let capturedReader = null;
        const origFileReader = sandbox.FileReader;
        sandbox.FileReader = function () {
            const inst = new origFileReader();
            capturedReader = inst;
            const origReadAsDataURL = inst.readAsDataURL.bind(inst);
            inst.readAsDataURL = function () {
                origReadAsDataURL();
            };
            return inst;
        };

        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Пользователь выбирает emoji пока чтение файла не завершено — инвалидирует старую операцию
        sandbox.pickPickerEmoji('💡');

        // Триггерим ошибку чтения на старой операции FileReader
        capturedReader.onerror({ target: capturedReader });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        // Устаревшая ошибка чтения не должна показываться
        assert.notInclude(sandbox.__debugMessages, 'Ошибка чтения файла', 'устаревшая ошибка чтения не должна показываться');

        // Состояние не должно измениться (emoji выбран, конфигурация содержит emoji)
        assert.strictEqual(sandbox.__exposed.pickerIcon.kind, 'emoji', 'pickerIcon остался emoji');
        assert.strictEqual(sandbox.__exposed.pickerIcon.value, '💡', 'pickerIcon.value остался emoji');
        const a = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        assert.strictEqual(a.icon.kind, 'emoji', 'конфигурация этажа содержит emoji');
        assert.strictEqual(a.icon.value, '💡', 'конфигурация этажа содержит emoji значение');
    });

    it('pickerFileInput: ошибка чтения после закрытия и повторного открытия модального окна не отображается в новой сессии', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push(
            {id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]},
            {id:'floor_b',name:'B',slug:'b',image:'',guides:[],layers:[]}
        );
        sandbox.iconTarget = {type:'floor', idx: 0};
        fakeEl.files = [{}];

        // Захватываем экземпляр FileReader
        let capturedReader = null;
        const origFileReader = sandbox.FileReader;
        sandbox.FileReader = function () {
            const inst = new origFileReader();
            capturedReader = inst;
            const origReadAsDataURL = inst.readAsDataURL.bind(inst);
            inst.readAsDataURL = function () {
                origReadAsDataURL();
            };
            return inst;
        };

        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Закрываем модалку этажа A и открываем модалку этажа B
        sandbox.closeIconPicker();
        sandbox.openFloorIconModal(1);

        // Триггерим ошибку чтения для старой операции FileReader
        capturedReader.onerror({ target: capturedReader });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        // Устаревшая ошибка чтения не должна показываться
        assert.notInclude(sandbox.__debugMessages, 'Ошибка чтения файла', 'устаревшая ошибка чтения не должна показываться после смены сессии');

        // Состояние этажа B не должно измениться
        const b = sandbox.__exposed.config.floors.find(f => f.id === 'floor_b');
        assert.isUndefined(b.icon, 'этаж B не должен получить иконку');

        // Состояние этажа A не должно измениться
        const a = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        assert.isUndefined(a.icon, 'этаж A не должен получить иконку');
    });

    it('pickerFileInput: ошибка чтения актуального файла всё ещё отображается пользователю', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]});
        sandbox.iconTarget = {type:'floor', idx: 0};
        fakeEl.files = [{}];

        // Захватываем экземпляр FileReader
        let capturedReader = null;
        const origFileReader = sandbox.FileReader;
        sandbox.FileReader = function () {
            const inst = new origFileReader();
            capturedReader = inst;
            const origReadAsDataURL = inst.readAsDataURL.bind(inst);
            inst.readAsDataURL = function () {
                origReadAsDataURL();
            };
            return inst;
        };

        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Триггерим ошибку чтения для актуальной операции FileReader (без смены сессии)
        capturedReader.onerror({ target: capturedReader });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        // Ошибка чтения актуального файла должна показываться
        assert.include(sandbox.__debugMessages, 'Ошибка чтения файла', 'ошибка чтения актуального файла должна показываться пользователю');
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

    it('pickerFileInput: не вызывает writeFile и показывает ошибку при FileReader.onerror', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        makeFileReaderError(sandbox);

        sandbox.__exposed.ensureConfig();
        sandbox.iconTarget = {type:'floor', idx: 0};

        let writeFileCalled = false;
        socket.on('writeFile', () => { writeFileCalled = true; });

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        await Promise.resolve();
        await Promise.resolve();

        assert.isFalse(writeFileCalled, 'writeFile не должен вызываться при ошибке чтения');
        assert.include(sandbox.__debugMessages, 'Ошибка чтения файла');
    });

    it('pickerFileInput: ошибка чтения без iconTarget не отображается', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        makeFileReaderError(sandbox);

        let writeFileCalled = false;
        socket.on('writeFile', () => { writeFileCalled = true; });

        // iconTarget не установлен — цель отсутствует при запуске FileReader
        sandbox.iconTarget = null;

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        await Promise.resolve();
        await Promise.resolve();

        assert.isFalse(writeFileCalled, 'writeFile не должен вызываться при ошибке чтения');
        assert.notInclude(sandbox.__debugMessages, 'Ошибка чтения файла', 'ошибка чтения без целевого объекта не должна отображаться');
    });

    it('diskIconInput: не вызывает writeFile и показывает ошибку при FileReader.onerror', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        makeFileReaderError(sandbox);

        let writeFileCalled = false;
        socket.on('writeFile', () => { writeFileCalled = true; });

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[1];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        await Promise.resolve();
        await Promise.resolve();

        assert.isFalse(writeFileCalled, 'writeFile не должен вызываться при ошибке чтения');
        assert.include(sandbox.__debugMessages, 'Ошибка чтения файла');
    });

    it('barIconInput: не вызывает writeFile и показывает ошибку при FileReader.onerror', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        makeFileReaderError(sandbox);

        let writeFileCalled = false;
        socket.on('writeFile', () => { writeFileCalled = true; });

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[2];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        await Promise.resolve();
        await Promise.resolve();

        assert.isFalse(writeFileCalled, 'writeFile не должен вызываться при ошибке чтения');
        assert.include(sandbox.__debugMessages, 'Ошибка чтения файла');
    });

    it('handleImageUpload: не вызывает writeFile и показывает ошибку при FileReader.onerror', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        makeFileReaderError(sandbox);

        let writeFileCalled = false;
        socket.on('writeFile', () => { writeFileCalled = true; });

        fakeEl.files = [{}];
        sandbox.__exposed.handleImageUpload(fakeEl, 0);

        await Promise.resolve();
        await Promise.resolve();

        assert.isFalse(writeFileCalled, 'writeFile не должен вызываться при ошибке чтения');
        assert.include(sandbox.__debugMessages, 'Ошибка чтения файла');
    });

    it('pickerFileInput: показывает ошибку и не меняет pickerIcon при отказе writeFile', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let unhandledRejection = null;
        const onUnhandledRejection = (reason) => { unhandledRejection = reason; };
        process.on('unhandledRejection', onUnhandledRejection);

        try {
            sandbox.__exposed.ensureConfig();
            sandbox.__exposed.config.floors.push({id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]});
            sandbox.iconTarget = {type:'floor', idx: 0};

            let writeFileCb = null;
            socket.once('sendTo', (...args) => {
                writeFileCb = args[3];
            });

            fakeEl.files = [{}];
            const changeCb = fakeEl._listeners.change[0];
            changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

            assert.strictEqual(typeof writeFileCb, 'function');
            writeFileCb({ success: false, error: 'write failed' });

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

    it('handleImageUpload: обычное загрузку обновляет исходный этаж', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({id:'floor_0',name:'Тест',slug:'test',image:'',guides:[],layers:[]});
        fakeEl.files = [{}];

        // Регистрируем слушатель ДО вызова handleImageUpload
        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        sandbox.__exposed.handleImageUpload(fakeEl, 0);
        assert.isFunction(writeFileCb, 'writeFile callback должен быть перехвачен');

        // Вызываем callback записи
        writeFileCb({ success: true });

        // Сбрасываем микроочередь, чтобы выполнился .then()
        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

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

        // Регистрируем слушатель ДО вызова handleImageUpload
        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        sandbox.__exposed.handleImageUpload(fakeEl, 0);
        assert.isFunction(writeFileCb, 'writeFile callback должен быть перехвачен');

        // Удаляем этаж A перед вызовом callback
        sandbox.__exposed.config.floors.splice(0, 1);

        // Вызываем callback записи
        writeFileCb({ success: true });

        // Сбрасываем микроочередь
        await Promise.resolve();

        // Оставшийся этаж теперь на индексе 0, изображение не должно измениться
        assert.strictEqual(sandbox.__exposed.config.floors.length, 1, 'должен остаться один этаж');
        assert.strictEqual(sandbox.__exposed.config.floors[0].id, 'floor_1', 'оставшийся этаж — floor_1');
        assert.strictEqual(sandbox.__exposed.config.floors[0].image, '/floorplan-visualizer/old_b.png', 'этаж B не должен получить изображение удалённого этажа A');
    });

    it('handleImageUpload: этажи переставлены — изображение получает этаж с исходным ID', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push(
            {id:'floor_a',name:'A',slug:'a',image:'/floorplan-visualizer/old_a.png',guides:[],layers:[]},
            {id:'floor_b',name:'B',slug:'b',image:'/floorplan-visualizer/old_b.png',guides:[],layers:[]}
        );
        fakeEl.files = [{}];

        // Регистрируем слушатель ДО вызова handleImageUpload
        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        // Загрузка для этажа с индексом 1 (floor_b)
        sandbox.__exposed.handleImageUpload(fakeEl, 1);
        assert.isFunction(writeFileCb, 'writeFile callback должен быть перехвачен');

        // Переставляем этажи: floor_b перемещается на индекс 0
        const floors = sandbox.__exposed.config.floors;
        const tmp = floors[0];
        floors[0] = floors[1];
        floors[1] = tmp;

        // Вызываем callback записи после перестановки
        writeFileCb({ success: true });

        // Сбрасываем микроочередь, чтобы выполнился .then()
        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        const b = sandbox.__exposed.config.floors.find(f => f.id==='floor_b');
        assert.match(b.image, /^\/floorplan-visualizer\/floor_\d+_\d+\.png$/, 'этаж B должен получить изображение по ID, а не индексу');
    });

    it('handleImageUpload: удалённый этаж, массив короче — нет исключения и конфиг не повреждён', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({id:'floor_0',name:'A',slug:'a',image:'',guides:[],layers:[]});
        fakeEl.files = [{}];

        // Регистрируем слушатель ДО вызова handleImageUpload
        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        sandbox.__exposed.handleImageUpload(fakeEl, 0);
        assert.isFunction(writeFileCb, 'writeFile callback должен быть перехвачен');

        // Удаляем последний этаж перед вызовом callback
        sandbox.__exposed.config.floors.splice(0, 1);

        // Вызываем callback записи
        writeFileCb({ success: true });

        // Сбрасываем микроочередь
        await Promise.resolve();

        assert.isArray(sandbox.__exposed.config.floors, 'config.floors должен остаться массивом');
        assert.strictEqual(sandbox.__exposed.config.floors.length, 0, 'config.floors должен быть пустым');
    });

    it('diskIconInput: показывает ошибку при отказе writeFile', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let unhandledRejection = null;
        const onUnhandledRejection = (reason) => { unhandledRejection = reason; };
        process.on('unhandledRejection', onUnhandledRejection);

        try {
            let writeFileCb = null;
            socket.once('sendTo', (...args) => {
                writeFileCb = args[3];
            });

            fakeEl.files = [{}];
            const changeCb = fakeEl._listeners.change[1];
            changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

            assert.strictEqual(typeof writeFileCb, 'function');
            writeFileCb({ success: false, error: 'write failed' });

            await Promise.resolve();
            sinon.restore();
            await new Promise(resolve => setImmediate(resolve));

            assert.include(sandbox.__debugMessages, 'Ошибка сохранения файла');
            assert.isNull(unhandledRejection, 'не должно быть необработанного отклонения Promise');
        } finally {
            process.removeListener('unhandledRejection', onUnhandledRejection);
        }
    });

    it('diskIconInput: не заменяет существующий slot и не вызывает buildIconUI при отказе writeFile', async function () {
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
            socket.once('sendTo', (...args) => {
                writeFileCb = args[3];
            });

            fakeEl.files = [{}];
            const changeCb = fakeEl._listeners.change[1];
            changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

            assert.strictEqual(typeof writeFileCb, 'function');
            writeFileCb({ success: false, error: 'write failed' });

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

    it('diskIconInput: не заменяет barIcon и не обновляет превью при отказе writeFile (slotTarget=__bar)', async function () {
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
            socket.once('sendTo', (...args) => {
                writeFileCb = args[3];
            });

            fakeEl.files = [{}];
            const changeCb = fakeEl._listeners.change[1];
            changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

            assert.strictEqual(typeof writeFileCb, 'function');
            writeFileCb({ success: false, error: 'write failed' });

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

    it('barIconInput: показывает ошибку при отказе writeFile', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let unhandledRejection = null;
        const onUnhandledRejection = (reason) => { unhandledRejection = reason; };
        process.on('unhandledRejection', onUnhandledRejection);

        try {
            let writeFileCb = null;
            socket.once('sendTo', (...args) => {
                writeFileCb = args[3];
            });

            fakeEl.files = [{}];
            const changeCb = fakeEl._listeners.change[2];
            changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

            assert.strictEqual(typeof writeFileCb, 'function');
            writeFileCb({ success: false, error: 'write failed' });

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

    it('barIconInput: сохраняет предыдущий barIcon и не обновляет превью при отказе writeFile', async function () {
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
            socket.once('sendTo', (...args) => {
                writeFileCb = args[3];
            });

            fakeEl.files = [{}];
            const changeCb = fakeEl._listeners.change[2];
            changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

            assert.strictEqual(typeof writeFileCb, 'function');
            writeFileCb({ success: false, error: 'write failed' });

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

    it('handleImageUpload: показывает ошибку и не меняет config.floors[fIdx].image при отказе writeFile', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        let unhandledRejection = null;
        const onUnhandledRejection = (reason) => { unhandledRejection = reason; };
        process.on('unhandledRejection', onUnhandledRejection);

        try {
            let writeFileCb = null;
            socket.once('sendTo', (...args) => {
                writeFileCb = args[3];
            });

            fakeEl.files = [{}];
            sandbox.__exposed.ensureConfig();
            sandbox.__exposed.config.floors.push({id:'floor_0',name:'Тест',slug:'test',image:'',guides:[],layers:[]});
            sandbox.__exposed.handleImageUpload(fakeEl, 0);

            assert.strictEqual(typeof writeFileCb, 'function');
            writeFileCb({ success: false, error: 'write failed' });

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

    it('handleFloorEditImage: при FileReader.onerror не вызывает writeFile, показывает ошибку и сохраняет прежнее состояние', async function () {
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
        socket.on('writeFile', () => { writeFileCalled = true; });

        fakeEl.files = [{}];
        sandbox.__exposed.handleFloorEditImage(fakeEl);

        await Promise.resolve();
        await Promise.resolve();

        assert.isFalse(writeFileCalled, 'writeFile не должен вызываться при ошибке чтения');
        assert.include(sandbox.__debugMessages, 'Ошибка чтения файла');
        assert.strictEqual(sandbox.__exposed.config.floors[0].image, '/floorplan-visualizer/old.png', 'config.floors[0].image не должен измениться при ошибке чтения');
        assert.strictEqual(fakeEl.src, '/floorplan-visualizer/old.png', 'floorEditPreview.src не должен измениться при ошибке чтения');
        assert.strictEqual(fakeEl.style.display, originalDisplay, 'видимость предпросмотра не должна измениться при ошибке чтения');
    });

    it('handleFloorEditImage: при отказе writeFile показывает ошибку, не меняет изображение этажа и не обновляет предпросмотр', async function () {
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
            socket.once('sendTo', (...args) => {
                writeFileCb = args[3];
            });

            fakeEl.files = [{}];
            sandbox.__exposed.handleFloorEditImage(fakeEl);

            assert.strictEqual(typeof writeFileCb, 'function');
            writeFileCb({ success: false, error: 'write failed' });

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
        socket.once('sendTo', (...args) => {
            writeFileCb = args[3];
        });

        fakeEl.files = [{}];
        sandbox.__exposed.handleFloorEditImage(fakeEl);

        assert.strictEqual(typeof writeFileCb, 'function');
        writeFileCb({ success: true });

        // Wait for the .then() callback to execute (may need multiple
        // microtask flushes under sinon fake timers).
        for (let i = 0; i < 100 && sandbox.__exposed.config.floors[0].image === '/floorplan-visualizer/old.png'; i++) {
            await Promise.resolve();
        }

        assert.match(sandbox.__exposed.config.floors[0].image, /^\/floorplan-visualizer\/floor_0_\d+\.png$/, 'config.floors[0].image должен быть обновлён после успешной загрузки');
        assert.match(fakeEl.src, /^http:\/\/localhost:8084\/floorplan-visualizer\/floor_0_\d+\.png\?v=\d+$/, 'floorEditPreview.src должен быть обновлён после успешной загрузки');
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
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        fakeEl.files = [{}];
        sandbox.__exposed.handleFloorEditImage(fakeEl);
        assert.strictEqual(typeof writeFileCb, 'function');

        // Переключаем редактор на этаж B до завершения записи
        sandbox.__exposed.editingFloorIdx = 1;
        fakeEl.src = '/floorplan-visualizer/old_b.png';

        writeFileCb({ success: true });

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
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        fakeEl.files = [{}];
        sandbox.__exposed.handleFloorEditImage(fakeEl);
        assert.strictEqual(typeof writeFileCb, 'function');

        // Закрываем окно редактирования до завершения записи
        sandbox.__exposed.editingFloorIdx = null;
        fakeEl.src = '';

        writeFileCb({ success: true });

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
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        fakeEl.files = [{}];
        sandbox.__exposed.handleFloorEditImage(fakeEl);
        assert.strictEqual(typeof writeFileCb, 'function');

        // Удаляем исходный этаж A — этаж B занимает его прежний индекс 0,
        // editingFloorIdx=0 теперь указывает на B
        sandbox.__exposed.config.floors.splice(0, 1);
        fakeEl.src = '/floorplan-visualizer/old_b.png';

        writeFileCb({ success: true });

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
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        fakeEl.files = [{}];
        sandbox.__exposed.handleFloorEditImage(fakeEl);
        assert.strictEqual(typeof writeFileCb, 'function');

        // Удаляем этаж X, который шёл перед A — A смещается с индекса 1 на индекс 0
        sandbox.__exposed.config.floors.splice(0, 1);

        writeFileCb({ success: true });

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
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        fakeEl.files = [{}];
        sandbox.__exposed.handleFloorEditImage(fakeEl);
        assert.strictEqual(typeof writeFileCb, 'function');

        // Удаляем этаж A — этаж B занимает его прежний индекс 0, но editingFloorIdx=0 теперь указывает на B
        sandbox.__exposed.config.floors.splice(0, 1);
        fakeEl.src = '/floorplan-visualizer/old_b.png';

        writeFileCb({ success: true });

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
        authCb2(null, true);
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

    it('initAutoAuth: initial connection with _authIoBroker === false skips authenticate', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.window._authIoBroker = false;
        sandbox.initAutoAuth();

        socket.emit('connect');

        await Promise.resolve();

        // authenticate must NOT be called
        const authEmits = sandbox.emits.filter(e => e.event === 'authenticate');
        assert.strictEqual(authEmits.length, 0, 'authenticate не должен вызываться при _authIoBroker === false');

        assert.strictEqual(sandbox.__exposed.ready, true, 'socketReady должен быть true при _authIoBroker === false');
        assert.strictEqual(sandbox.__exposed.state, 'authenticated', 'состояние должно быть authenticated');
    });

    it('initAutoAuth: initial connection with _authIoBroker === true calls authenticate', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.window._authIoBroker = true;
        sandbox.initAutoAuth();

        socket.emit('connect');

        await Promise.resolve();

        const authEmits = sandbox.emits.filter(e => e.event === 'authenticate');
        assert.strictEqual(authEmits.length, 1, 'authenticate должен вызываться при _authIoBroker === true');

        // Simulate successful auth callback
        const authCb = authEmits[0].args[1];
        authCb(null, true);

        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.ready, true, 'socketReady должен быть true после успешного authenticate');
        assert.strictEqual(sandbox.__exposed.state, 'authenticated', 'состояние должно быть authenticated');
    });

    it('initAutoAuth: disconnect/reconnect with _authIoBroker === false restores connection', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.window._authIoBroker = false;
        sandbox.initAutoAuth();

        socket.emit('connect');

        await Promise.resolve();

        // Disconnect
        socket.emit('disconnect');

        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.ready, false, 'socketReady должен быть false после disconnect');
        assert.strictEqual(sandbox.__exposed.state, 'disconnected', 'состояние должно быть disconnected');

        // Reconnect (auto-reconnect from Socket.IO)
        socket.emit('connect');

        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.ready, true, 'socketReady должен быть true после reconnect');
        assert.strictEqual(sandbox.__exposed.state, 'authenticated', 'состояние должно быть authenticated после reconnect');

        // authenticate must NOT be called again
        const authEmits = sandbox.emits.filter(e => e.event === 'authenticate');
        assert.strictEqual(authEmits.length, 0, 'authenticate не должен вызываться при reconnect с _authIoBroker === false');
    });

    it('initAutoAuth: disconnect/reconnect with _authIoBroker === true re-authenticates', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.window._authIoBroker = true;
        sandbox.initAutoAuth();

        socket.emit('connect');

        await Promise.resolve();

        // First authenticate
        const firstAuthEmits = sandbox.emits.filter(e => e.event === 'authenticate');
        assert.strictEqual(firstAuthEmits.length, 1);
        firstAuthEmits[0].args[1](null, true);

        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.ready, true);

        // Disconnect
        socket.emit('disconnect');

        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.ready, false);

        // Reconnect
        socket.emit('connect');

        await Promise.resolve();

        // authenticate must be called again
        const authEmits = sandbox.emits.filter(e => e.event === 'authenticate');
        assert.strictEqual(authEmits.length, 2, 'authenticate должен вызываться повторно при reconnect с _authIoBroker === true');

        // Successful re-auth
        authEmits[1].args[1](null, true);

        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.ready, true, 'socketReady должен быть true после повторного authenticate');
        assert.strictEqual(sandbox.__exposed.state, 'authenticated', 'состояние должно быть authenticated');
    });

    it('initAutoAuth: checkAuth returns true after reconnect with _authIoBroker === false', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.window._authIoBroker = false;
        sandbox.initAutoAuth();

        socket.emit('connect');

        await Promise.resolve();

        socket.emit('disconnect');

        await Promise.resolve();

        socket.emit('connect');

        await Promise.resolve();

        const authResult = await sandbox.checkAuth();
        assert.strictEqual(authResult, true, 'checkAuth должен возвращать true после reconnect');
        assert.strictEqual(sandbox.__exposed.state, 'authenticated', 'состояние должно быть authenticated');
    });

    it('initAutoAuth: socketCall works after reconnect with _authIoBroker === false', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.window._authIoBroker = false;
        sandbox.initAutoAuth();

        socket.emit('connect');

        await Promise.resolve();

        socket.emit('disconnect');

        await Promise.resolve();

        socket.emit('connect');

        await Promise.resolve();

        // New socketCall after reconnect should work
        let getStateCalled = false;
        socket.once('getState', (...args) => {
            getStateCalled = true;
            args[args.length - 1](null, { val: 'test' });
        });

        const p = sandbox.socketCall('getState', 'test.sid');
        const result = await p;

        assert.strictEqual(getStateCalled, true, 'getState должен быть вызван после reconnect');
        assert.strictEqual(result.val, 'test', 'результат getState должен быть корректным');
    });

    it('initAutoAuth: no duplicate socket connections on reconnect', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.window._authIoBroker = false;
        sandbox.initAutoAuth();

        socket.emit('connect');

        await Promise.resolve();

        const initialConnectCount = sandbox.emits.filter(e => e.event === 'connect').length;

        socket.emit('disconnect');

        await Promise.resolve();

        socket.emit('connect');

        await Promise.resolve();

        const finalConnectCount = sandbox.emits.filter(e => e.event === 'connect').length;

        assert.strictEqual(finalConnectCount, 2, 'должно быть два connect события (initial + reconnect)');
        assert.strictEqual(sandbox.__exposed.ready, true, 'socketReady должен быть true');
    });

    // --- Fix #4 regression tests ---

    it('A: stale successful authenticate callback after disconnect (no reconnect) does not restore socketReady', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.window._authIoBroker = true;
        sandbox.initAutoAuth();

        socket.emit('connect');

        await Promise.resolve();

        // Capture the authenticate callback from the initial attempt
        const authEmits = sandbox.emits.filter(e => e.event === 'authenticate');
        assert.strictEqual(authEmits.length, 1, 'authenticate должен быть вызван один раз при первоначальном подключении');
        const cb1 = authEmits[0].args[1];

        // Disconnect without reconnect
        socket.emit('disconnect');

        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.ready, false, 'socketReady должен быть false после disconnect');
        assert.strictEqual(sandbox.__exposed.state, 'disconnected', 'состояние должно быть disconnected');

        // Stale successful callback arrives later — must NOT restore state
        cb1(null, true);

        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.ready, false, 'socketReady должен оставаться false после устаревшего успешного callback');
        assert.strictEqual(sandbox.__exposed.state, 'disconnected', 'состояние должно оставаться disconnected');

        // authenticate не должен быть вызван повторно
        const allAuthEmits = sandbox.emits.filter(e => e.event === 'authenticate');
        assert.strictEqual(allAuthEmits.length, 1, 'authenticate не должен быть вызван повторно для устаревшего callback');
    });

    it('B: stale unsuccessful authenticate callback after disconnect does not affect new attempt', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.window._authIoBroker = true;
        sandbox.initAutoAuth();

        socket.emit('connect');

        await Promise.resolve();

        // Capture the authenticate callback from the initial attempt
        const authEmits1 = sandbox.emits.filter(e => e.event === 'authenticate');
        assert.strictEqual(authEmits1.length, 1);
        const cb1 = authEmits1[0].args[1];

        // Disconnect
        socket.emit('disconnect');

        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.ready, false);

        // Start a new attempt
        sandbox.connectSocket();

        await Promise.resolve();

        socket.emit('connect');

        await Promise.resolve();

        // Capture the authenticate callback from the new attempt
        const authEmits2 = sandbox.emits.filter(e => e.event === 'authenticate');
        assert.strictEqual(authEmits2.length, 2, 'authenticate должен быть вызван повторно для новой попытки');
        const cb2 = authEmits2[1].args[1];

        // Stale unsuccessful callback from attempt #1 arrives — must NOT affect attempt #2
        cb1(new Error('Authentication failed'), false);

        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.ready, false, 'состояние не должно быть изменено устаревшим callback');

        // Successful callback from attempt #2 — must work
        cb2(null, true);

        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.ready, true, 'socketReady должен быть true после успешного callback новой попытки');
        assert.strictEqual(sandbox.__exposed.state, 'authenticated', 'состояние должно быть authenticated');
    });

    it('C: late connect event after timeout does not restore socketReady', async function () {
        const { sandbox, socket, clock } = createSandbox();
        sandbox.window._authIoBroker = false;
        sandbox.initAutoAuth();

        await Promise.resolve();

        // connectionState === 'connecting', таймер запущен (10 с)
        assert.strictEqual(sandbox.__exposed.state, 'connecting');

        // Истекает таймаут подключения
        clock.tick(10000);

        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.state, 'disconnected', 'состояние должно быть disconnected после таймаута');
        assert.strictEqual(sandbox.__exposed.ready, false, 'socketReady должен быть false после таймаута');

        // Позднее событие connect (отменённая попытка) — не должно восстанавливать socketReady
        socket.emit('connect');

        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.ready, false, 'socketReady должен оставаться false после позднего connect по истёкшей попытке');
        assert.strictEqual(sandbox.__exposed.state, 'disconnected', 'состояние должно оставаться disconnected');
    });

    it('D: late callback of previous attempt does not affect already started new attempt', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.window._authIoBroker = true;
        sandbox.initAutoAuth();

        socket.emit('connect');

        await Promise.resolve();

        // Callback первой попытки (ещё не вызван)
        const authEmits1 = sandbox.emits.filter(e => e.event === 'authenticate');
        assert.strictEqual(authEmits1.length, 1);
        const cb1 = authEmits1[0].args[1];

        // Disconnect — завершает первую попытку
        socket.emit('disconnect');

        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.ready, false);

        // Вторая попытка подключения
        sandbox.connectSocket();

        await Promise.resolve();

        socket.emit('connect');

        await Promise.resolve();

        // Callback второй попытки
        const authEmits2 = sandbox.emits.filter(e => e.event === 'authenticate');
        assert.strictEqual(authEmits2.length, 2);
        const cb2 = authEmits2[1].args[1];

        // Поздний callback первой попытки — не должен повлиять на вторую попытку
        cb1(null, true);

        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.ready, false, 'состояние не должно быть изменено устаревшим callback первой попытки');

        // Успешный callback второй попытки — должен сработать
        cb2(null, true);

        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.ready, true, 'socketReady должен быть true после успешного callback второй попытки');
        assert.strictEqual(sandbox.__exposed.state, 'authenticated', 'состояние должно быть authenticated');
    });

    it('E: repeat authenticate after reconnect fails — full scenario', async function () {
        const { sandbox, socket } = createSandbox();
        sandbox.window._authIoBroker = true;
        sandbox.initAutoAuth();

        // 1. Первоначальное подключение успешно
        socket.emit('connect');

        await Promise.resolve();

        const authEmits1 = sandbox.emits.filter(e => e.event === 'authenticate');
        assert.strictEqual(authEmits1.length, 1);
        authEmits1[0].args[1](null, true);

        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.ready, true, 'socketReady должен быть true после первоначального успешного authenticate');
        assert.strictEqual(sandbox.__exposed.state, 'authenticated');

        // 2. Происходит disconnect
        socket.emit('disconnect');

        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.ready, false, 'socketReady должен быть false после disconnect');
        assert.strictEqual(sandbox.__exposed.state, 'disconnected');

        // 3. Автоматический reconnect
        socket.emit('connect');

        await Promise.resolve();

        const authEmits2 = sandbox.emits.filter(e => e.event === 'authenticate');
        assert.strictEqual(authEmits2.length, 2, 'authenticate должен быть вызван повторно при reconnect');

        // 4. Повторный authenticate возвращает isOk === false
        authEmits2[1].args[1](new Error('Authentication failed'), false);

        await Promise.resolve();

        // 5. Проверки
        assert.strictEqual(sandbox.__exposed.ready, false, 'socketReady должен быть false после неудачного повторного authenticate');
        assert.strictEqual(sandbox.__exposed.state, 'disconnected', 'connectionState не должен быть authenticated');

        const authResult = await sandbox.checkAuth();
        assert.strictEqual(authResult, false, 'checkAuth должен возвращать false после неудачной повторной авторизации');

        // Pending-запросы должны быть отклонены
        assert.strictEqual(sandbox.__exposed.pendingCount, 0, 'очередь pending-запросов должна быть пуста');

        // После нового явного вызова connectSocket() возможна новая попытка подключения
        sandbox.connectSocket();

        await Promise.resolve();

        socket.emit('connect');

        await Promise.resolve();

        const authEmits3 = sandbox.emits.filter(e => e.event === 'authenticate');
        assert.strictEqual(authEmits3.length, 3, 'authenticate должен быть вызван для новой попытки');
        authEmits3[2].args[1](null, true);

        await Promise.resolve();

        assert.strictEqual(sandbox.__exposed.ready, true, 'socketReady должен быть true после новой успешной попытки');
        assert.strictEqual(sandbox.__exposed.state, 'authenticated', 'состояние должно быть authenticated');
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

    function captureFileReaderNoAuto(sandbox) {
        let captured = null;
        const orig = sandbox.FileReader;
        sandbox.FileReader = function () {
            const inst = new orig();
            captured = inst;
            inst.readAsDataURL = function () {
                this.result = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
            };
            return inst;
        };
        return { get reader() { return captured; } };
    }

    it('pickerFileInput: старый onload не вызывает writeFile после выбора emoji', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]});
        sandbox.iconTarget = {type:'floor', idx: 0};
        fakeEl.files = [{}];

        let writeFileCalled = false;
        socket.on('writeFile', () => { writeFileCalled = true; });
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Инвалидация: выбор emoji после запуска загрузки файла
        sandbox.pickPickerEmoji('💡');

        // Старый onload срабатывает после инвалидации
        capturedReader.reader.onload({ target: capturedReader.reader });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.isFalse(writeFileCalled, 'writeFile не должен вызываться после инвалидации выбором emoji');
        assert.strictEqual(sandbox.__exposed.pickerIcon.kind, 'emoji', 'pickerIcon остался emoji');
    });

    it('pickerFileInput: старый onload не вызывает writeFile после выбора MFD', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]});
        sandbox.iconTarget = {type:'floor', idx: 0};
        fakeEl.files = [{}];

        let writeFileCalled = false;
        socket.on('writeFile', () => { writeFileCalled = true; });
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Инвалидация: выбор MFD после запуска загрузки файла
        sandbox.pickPickerMfd('light');

        // Старый onload срабатывает после инвалидации
        capturedReader.reader.onload({ target: capturedReader.reader });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.isFalse(writeFileCalled, 'writeFile не должен вызываться после инвалидации выбором MFD');
        assert.strictEqual(sandbox.__exposed.pickerIcon.kind, 'mfd', 'pickerIcon остался mfd');
    });

    it('pickerFileInput: старый onload не вызывает writeFile после очистки иконки', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]});
        sandbox.iconTarget = {type:'floor', idx: 0};
        fakeEl.files = [{}];

        let writeFileCalled = false;
        socket.on('writeFile', () => { writeFileCalled = true; });
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Инвалидация: очистка иконки после запуска загрузки файла
        sandbox.clearPickerIcon();

        // Старый onload срабатывает после инвалидации
        capturedReader.reader.onload({ target: capturedReader.reader });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.isFalse(writeFileCalled, 'writeFile не должен вызываться после инвалидации очисткой иконки');
        assert.strictEqual(sandbox.__exposed.pickerIcon, null, 'pickerIcon должен остаться null');
    });

    it('pickerFileInput: старый onload не вызывает writeFile после смены цели', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push(
            {id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]},
            {id:'floor_b',name:'B',slug:'b',image:'',guides:[],layers:[]}
        );
        sandbox.iconTarget = {type:'floor', idx: 0};
        fakeEl.files = [{}];

        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Инвалидация: смена цели на этаж B после запуска загрузки файла
        sandbox.iconTarget = {type:'floor', idx: 1};

        // Старый onload срабатывает после инвалидации — socketWriteFile64 может быть вызван,
        // но результат не должен применяться (защита в .then() через iconTarget!==target)
        capturedReader.reader.onload({ target: capturedReader.reader });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        const a = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        const b = sandbox.__exposed.config.floors.find(f => f.id === 'floor_b');
        assert.isUndefined(a.icon, 'этаж A не должен получить иконку после смены цели');
        assert.isUndefined(b.icon, 'этаж B не должен получить иконку после смены цели');
    });

    it('pickerFileInput: актуальная загрузка успешно применяет иконку', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.__exposed.ensureConfig();
        sandbox.__exposed.config.floors.push({id:'floor_a',name:'A',slug:'a',image:'',guides:[],layers:[]});
        sandbox.iconTarget = {type:'floor', idx: 0};
        fakeEl.files = [{}];

        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });
        const changeCb = fakeEl._listeners.change[0];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Старый onload срабатывает без инвалидации
        capturedReader.reader.onload({ target: capturedReader.reader });
        assert.strictEqual(typeof writeFileCb, 'function');

        writeFileCb({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        const a = sandbox.__exposed.config.floors.find(f => f.id === 'floor_a');
        assert.strictEqual(a.icon.kind, 'url', 'актуальная загрузка применяет иконку');
        assert.strictEqual(a.icon.value.indexOf('/floorplan-visualizer/'), 0, 'иконка имеет корректный URL');
    });

    it('diskIconInput: ошибка чтения старой операции не вызывает showDebug после смены цели', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.slotTarget = 'slot_a';
        sandbox.editingDevice = { id: 'dev_a', icon: { slots: {} } };

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[1];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Инвалидация: смена цели на другой слот
        sandbox.iconOpId++;
        sandbox.slotTarget = 'slot_b';

        capturedReader.reader.onerror({ target: capturedReader.reader });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.notInclude(sandbox.__debugMessages, 'Ошибка чтения файла');
    });

    it('diskIconInput: ошибка сохранения старой операции не вызывает showDebug после инвалидации', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.slotTarget = 'slot_a';
        sandbox.editingDevice = { id: 'dev_a', icon: { slots: {} } };

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[1];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        capturedReader.reader.onload({ target: capturedReader.reader });
        assert.strictEqual(typeof writeFileCb, 'function');

        // Инвалидация: закрытие модала устройства
        sandbox.iconOpId++;
        sandbox.slotTarget = null;
        sandbox.editingDevice = null;

        writeFileCb({ success: false, error: 'write failed' });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.notInclude(sandbox.__debugMessages, 'Ошибка сохранения файла');
    });

    it('diskIconInput: старый onload не записывает иконку в другое устройство после замены editingDevice', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.slotTarget = 'slot_power';
        const oldDevice = { id: 'dev_a', icon: { slots: { slot_power: { kind: 'emoji', value: '🔌' } } } };
        sandbox.editingDevice = oldDevice;

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[1];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        capturedReader.reader.onload({ target: capturedReader.reader });
        assert.strictEqual(typeof writeFileCb, 'function');

        // Заменяем устройство на другое
        const newDevice = { id: 'dev_b', icon: { slots: {} } };
        sandbox.iconOpId++;
        sandbox.editingDevice = newDevice;

        writeFileCb({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.strictEqual(newDevice.icon.slots['slot_power'], undefined, 'новое устройство не должно получить иконку');
        assert.strictEqual(oldDevice.icon.slots['slot_power'].value, '🔌', 'стaroе устройство не должно быть изменено');
    });

    it('diskIconInput: старый onload не записывает иконку в другой слот', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.slotTarget = 'slot_a';
        sandbox.editingDevice = { id: 'dev_a', icon: { slots: { slot_a: { kind: 'emoji', value: '🔌' } } } };

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[1];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        capturedReader.reader.onload({ target: capturedReader.reader });
        assert.strictEqual(typeof writeFileCb, 'function');

        // Переключаем слот на другой
        sandbox.iconOpId++;
        sandbox.slotTarget = 'slot_b';

        writeFileCb({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.strictEqual(sandbox.editingDevice.icon.slots['slot_b'], undefined, 'другой слот не должен получить иконку');
        assert.strictEqual(sandbox.editingDevice.icon.slots['slot_a'].value, '🔌', 'исходный слот не должен быть изменён');
    });

    it('barIconInput: ошибка чтения старой операции не отображается после смены контекста', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.slotTarget = '__bar';
        sandbox.barIcon = { kind: 'emoji', value: '💡' };

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[2];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Инвалидация: переключение на контекст устройства
        sandbox.iconOpId++;
        sandbox.slotTarget = 'slot_power';

        capturedReader.reader.onerror({ target: capturedReader.reader });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.notInclude(sandbox.__debugMessages, 'Ошибка чтения файла');
    });

    it('barIconInput: ошибка сохранения старой операции не отображается после смены контекста', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.slotTarget = '__bar';
        sandbox.barIcon = { kind: 'emoji', value: '💡' };

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[2];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        capturedReader.reader.onload({ target: capturedReader.reader });
        assert.strictEqual(typeof writeFileCb, 'function');

        // Инвалидация: закрытие настроек (контекст бара)
        sandbox.iconOpId++;
        sandbox.slotTarget = null;

        writeFileCb({ success: false, error: 'write failed' });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.notInclude(sandbox.__debugMessages, 'Ошибка сохранения файла');
    });

    it('barIconInput: старый onload не перезаписывает barIcon после инвалидации', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.slotTarget = '__bar';
        sandbox.barIcon = { kind: 'emoji', value: '💡' };

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[2];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        capturedReader.reader.onload({ target: capturedReader.reader });
        assert.strictEqual(typeof writeFileCb, 'function');

        // Инвалидация: новый выбор файла для бара
        sandbox.iconOpId++;
        sandbox.slotTarget = '__bar';

        writeFileCb({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.deepStrictEqual(sandbox.barIcon, { kind: 'emoji', value: '💡' }, 'barIcon не должен быть перезаписан старой операцией');
    });

    it('diskIconInput и barIconInput: повторный выбор файла не применяет состояние старой операции к новой', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        // diskIconInput: первая операция
        const capturedReader1 = captureFileReaderNoAuto(sandbox);
        sandbox.slotTarget = 'slot_a';
        sandbox.editingDevice = { id: 'dev_a', icon: { slots: {} } };
        fakeEl.files = [{}];
        const diskChangeCb = fakeEl._listeners.change[1];
        diskChangeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // barIconInput: вторая операция (инвалидирует первую)
        const capturedReader2 = captureFileReaderNoAuto(sandbox);
        sandbox.iconOpId++;
        sandbox.slotTarget = '__bar';
        sandbox.barIcon = { kind: 'emoji', value: '💡' };
        fakeEl.files = [{}];
        const barChangeCb = fakeEl._listeners.change[2];
        barChangeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Завершаем первую (стaruю) операцию - не должна примениться
        let writeFileCb1 = null;
        socket.once('sendTo', (...args) => { writeFileCb1 = args[3]; });
        capturedReader1.reader.onload({ target: capturedReader1.reader });
        assert.strictEqual(typeof writeFileCb1, 'function');
        writeFileCb1({ success: true });

        await Promise.resolve();
        assert.strictEqual(sandbox.editingDevice.icon.slots['slot_a'], undefined, 'старая операция diskIconInput не должна примениться');

        // Завершаем вторую (актуальную) операцию
        let writeFileCb2 = null;
        socket.once('sendTo', (...args) => { writeFileCb2 = args[3]; });
        capturedReader2.reader.onload({ target: capturedReader2.reader });
        assert.strictEqual(typeof writeFileCb2, 'function');
        writeFileCb2({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.strictEqual(sandbox.barIcon.kind, 'url', 'актуальная операция barIconInput должна примениться');
        assert.strictEqual(sandbox.barIcon.value.indexOf('/floorplan-visualizer/'), 0, 'barIcon должен иметь URL загруженного файла');
    });

    it('diskIconInput: актуальная операция успешно устанавливает иконку в слот устройства', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.slotTarget = 'slot_power';
        sandbox.editingDevice = { id: 'dev_a', icon: { slots: { slot_power: { kind: 'emoji', value: '🔌' } } } };

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[1];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        capturedReader.reader.onload({ target: capturedReader.reader });
        assert.strictEqual(typeof writeFileCb, 'function');

        writeFileCb({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.strictEqual(sandbox.editingDevice.icon.slots['slot_power'].kind, 'url');
        assert.strictEqual(sandbox.editingDevice.icon.slots['slot_power'].value.indexOf('/floorplan-visualizer/'), 0);
    });

    it('barIconInput: актуальная операция успешно устанавливает barIcon', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.slotTarget = '__bar';
        sandbox.barIcon = { kind: 'emoji', value: '💡' };

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[2];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        capturedReader.reader.onload({ target: capturedReader.reader });
        assert.strictEqual(typeof writeFileCb, 'function');

        writeFileCb({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.strictEqual(sandbox.barIcon.kind, 'url');
        assert.strictEqual(sandbox.barIcon.value.indexOf('/floorplan-visualizer/'), 0);
    });

    it('diskIconInput: ошибка чтения актуальной операции всё ещё показывается пользователю', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        // FileReader вызывает onerror сразу
        const origFileReader = sandbox.FileReader;
        sandbox.FileReader = function () {
            const inst = new origFileReader();
            inst.readAsDataURL = function () {
                this.result = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
                if (inst.onerror) inst.onerror({ target: inst });
            };
            return inst;
        };

        sandbox.slotTarget = 'slot_a';
        sandbox.editingDevice = { id: 'dev_a', icon: { slots: {} } };

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[1];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.include(sandbox.__debugMessages, 'Ошибка чтения файла');
    });

    it('barIconInput: ошибка сохранения актуальной операции всё ещё показывается пользователю', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.slotTarget = '__bar';
        sandbox.barIcon = { kind: 'emoji', value: '💡' };

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[2];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        capturedReader.reader.onload({ target: capturedReader.reader });
        assert.strictEqual(typeof writeFileCb, 'function');

        writeFileCb({ success: false, error: 'write failed' });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.include(sandbox.__debugMessages, 'Ошибка сохранения файла');
    });

    it('barIconInput: старая операция не применяется после openBarMfd', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.slotTarget = '__bar';
        sandbox.barIcon = { kind: 'emoji', value: '💡' };

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[2];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Инвалидация: выбор MFD-иконки для baru
        sandbox.__exposed.openBarMfd();

        let writeFileCalled = false;
        socket.on('writeFile', () => { writeFileCalled = true; });

        capturedReader.reader.onload({ target: capturedReader.reader });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.isFalse(writeFileCalled, 'writeFile не должен вызываться после инвалидации openBarMfd');
        assert.deepStrictEqual(sandbox.barIcon, { kind: 'emoji', value: '💡' }, 'barIcon не должен быть изменён старой операцией после openBarMfd');
    });

    it('barIconInput: старая операция не восстанавливает barIcon после clearBarIcon', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.slotTarget = '__bar';
        sandbox.barIcon = { kind: 'emoji', value: '💡' };

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[2];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // Инвалидация: очистка иконки бара
        sandbox.__exposed.clearBarIcon();
        assert.strictEqual(sandbox.barIcon, null, 'barIcon должен быть очищен');

        let writeFileCalled = false;
        socket.on('writeFile', () => { writeFileCalled = true; });

        capturedReader.reader.onload({ target: capturedReader.reader });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.isFalse(writeFileCalled, 'writeFile не должен вызываться после инвалидации clearBarIcon');
        assert.strictEqual(sandbox.barIcon, null, 'barIcon должен остаться null после устаревшей операции');
    });

    it('barIconInput: актуальная операция работает после openBarMfd', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.slotTarget = '__bar';
        sandbox.barIcon = { kind: 'emoji', value: '💡' };

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[2];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        capturedReader.reader.onload({ target: capturedReader.reader });
        assert.strictEqual(typeof writeFileCb, 'function');

        writeFileCb({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.strictEqual(sandbox.barIcon.kind, 'url');
        assert.strictEqual(sandbox.barIcon.value.indexOf('/floorplan-visualizer/'), 0);
    });

    it('clearBarIcon: очистка иконки работает', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        sandbox.slotTarget = '__bar';
        sandbox.barIcon = { kind: 'emoji', value: '💡' };

        sandbox.__exposed.clearBarIcon();
        assert.strictEqual(sandbox.barIcon, null);
    });

    it('barIconInput: старый .then() не применяется после openBarMfd при незавершённом Promise', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.slotTarget = '__bar';
        sandbox.barIcon = { kind: 'emoji', value: '💡' };
        fakeEl.innerHTML = '<span style="font-size:28px;line-height:1">💡</span>';

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[2];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // onload вызывается ДО инвалидации — socketWriteFile64 вызывается, Promise остаётся pending
        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        capturedReader.reader.onload({ target: capturedReader.reader });
        assert.strictEqual(typeof writeFileCb, 'function');

        // Инвалидация: выбор MFD-иконки для baru — iconOpId увеличивается
        sandbox.__exposed.openBarMfd();

        // Разрешаем ранее созданный Promise ПОСЛЕ инвалидации
        writeFileCb({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.deepStrictEqual(sandbox.barIcon, { kind: 'emoji', value: '💡' }, 'старый .then() не должен изменить barIcon после openBarMfd');
        const previewBox = sandbox.document.getElementById('barIconPreview');
        assert.include(previewBox.innerHTML, '💡', 'превью бара всё ещё содержит emoji-иконку после устаревшего .then()');
    });

    it('barIconInput: старый .then() не восстанавливает barIcon после clearBarIcon при незавершённом Promise', async function () {
        const { sandbox, socket } = createSandbox();
        const conn = beginConnect(sandbox, socket);
        conn.auth(true);

        const capturedReader = captureFileReaderNoAuto(sandbox);

        sandbox.slotTarget = '__bar';
        sandbox.barIcon = { kind: 'emoji', value: '💡' };
        fakeEl.innerHTML = '<span style="font-size:28px;line-height:1">💡</span>';

        fakeEl.files = [{}];
        const changeCb = fakeEl._listeners.change[2];
        changeCb.call(fakeEl, { target: { files: [fakeEl.files[0]] } });

        // onload вызывается ДО инвалидации — socketWriteFile64 вызывается, Promise остаётся pending
        let writeFileCb = null;
        socket.once('sendTo', (...args) => { writeFileCb = args[3]; });

        capturedReader.reader.onload({ target: capturedReader.reader });
        assert.strictEqual(typeof writeFileCb, 'function');

        // Инвалидация: очистка иконки бара — iconOpId увеличивается, barIcon = null
        sandbox.__exposed.clearBarIcon();
        assert.strictEqual(sandbox.barIcon, null, 'barIcon должен быть очищен');

        // Разрешаем ранее созданный Promise ПОСЛЕ инвалидации
        writeFileCb({ success: true });

        await Promise.resolve();
        sinon.restore();
        await new Promise(resolve => setImmediate(resolve));

        assert.strictEqual(sandbox.barIcon, null, 'barIcon должен остаться null после устаревшего .then()');
        const previewBox = sandbox.document.getElementById('barIconPreview');
        assert.strictEqual(previewBox.innerHTML, '', 'превью бара остаётся пустым после устаревшего .then()');
    });
});
