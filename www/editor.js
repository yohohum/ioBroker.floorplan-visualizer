'use strict';
/**
 * Возвращает DOM-элемент по идентификатору через document.getElementById.
 * Может вернуть null, если элемент не найден.
 * @param id идентификатор элемента
 * @returns DOM-элемент или null
 */
function $(id){return document.getElementById(id);}
var config=null,currentFloorId=null,currentLayerId=null,liveStates={};
var allIoBrokerObjects=null,ioBrokerTree=null,expandedPaths=new Set(),objectTreeContext=null;
var allMfdIcons=null,mfdBaseUrl='/icons-mfd-png/';
var editingDevice=null,editingLayerRef=null,editingIsNew=false,slotTarget=null,liveTimer=null,barIcon=null,iconTarget=null;
var pickerTab='emoji',pickerIcon=null,pickerOpId=0,iconOpId=0;
var selectedDevices=new Set();
var CACHE_BUSTER='?v='+Date.now();
var lastRenderedFloorId=null;
var editingFloorIdx=null;
var editingLayerIdx=null;
var DEF_VF={family:'Arial',weight:'400',size:'12px',color:'#fff',bgColor:'transparent',position:'overlay'};
var DEF_NF={family:'Arial',weight:'400',size:'12px',color:'#fff',bgColor:'transparent',position:'bottom'};
var FONTS=['Arial','Arial Black','Verdana','Tahoma','Trebuchet MS','Segoe UI','Roboto','Open Sans','Lato','Montserrat','Times New Roman','Georgia','Garamond','Courier New','Lucida Console','Impact','Comic Sans MS'];
var WEIGHTS=[['300','Light (300)'],['400','Regular (400)'],['500','Medium (500)'],['600','SemiBold (600)'],['700','Bold (700)']];
var emojiGroups={'Освещение':['💡','🔆','💫','🕯️','✨'],'Розетки':['🔌','⚡','🔋'],'Климат':['🌡️','💧','❄️'],'Безопасность':['🔒','📹','🚪'],'Мультимедиа':['🔊','📻','📺']};
/**
 * Показывает отладочное сообщение в баннере #debugBanner.
 * Если элемент найден, делает его видимым (display='block') и записывает сообщение m в textContent.
 * @param m сообщение для отображения
 */
function showDebug(m){var b=$('debugBanner');if(b){b.style.display='block';b.textContent=m;}}
window.addEventListener('error',function(e){showDebug('JS: '+e.message+' ('+e.lineno+')');});
/**
 * Экранирует HTML-значимые символы в строке.
 * Возвращает пустую строку для null и undefined.
 * @param s значение для экранирования
 * @returns экранированная строка
 */
function esc(s){return(s==null)?'':String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/'/g,'&#039;');}
const NAMED_COLORS = new Set([
    'aliceblue','antiquewhite','aqua','aquamarine','azure','beige','bisque','black','blanchedalmond','blue','blueviolet','brown','burlywood','cadetblue','chartreuse','chocolate','coral','cornflowerblue','cornsilk','crimson','cyan','darkblue','darkcyan','darkgoldenrod','darkgray','darkgreen','darkgrey','darkkhaki','darkmagenta','darkolivegreen','darkorange','darkorchid','darkred','darksalmon','darkseagreen','darkslateblue','darkslategray','darkslategrey','darkturquoise','darkviolet','deeppink','deepskyblue','dimgray','dimgrey','dodgerblue','firebrick','floralwhite','forestgreen','fuchsia','gainsboro','ghostwhite','gold','goldenrod','gray','grey','green','greenyellow','honeydew','hotpink','indianred','indigo','ivory','khaki','lavender','lavenderblush','lawngreen','lemonchiffon','lightblue','lightcoral','lightcyan','lightgoldenrodyellow','lightgray','lightgrey','lightgreen','lightpink','lightsalmon','lightseagreen','lightskyblue','lightslategray','lightslategrey','lightsteelblue','lightyellow','lime','limegreen','linen','magenta','maroon','mediumaquamarine','mediumblue','mediumorchid','mediumpurple','mediumseagreen','mediumslateblue','mediumspringgreen','mediumturquoise','mediumvioletred','midnightblue','mintcream','mistyrose','moccasin','navy','navajowhite','oldlace','olive','olivedrab','orange','orangered','orchid','palegoldenrod','palegreen','paleturquoise','palevioletred','papayawhip','peachpuff','peru','pink','plum','powderblue','purple','rebeccapurple','red','rosybrown','royalblue','saddlebrown','salmon','sandybrown','seagreen','seashell','sienna','silver','skyblue','slateblue','slategray','slategrey','snow','springgreen','steelblue','tan','teal','thistle','tomato','turquoise','violet','wheat','white','whitesmoke','yellow','yellowgreen',
    'transparent','currentcolor','inherit','initial','unset'
]);
/**
 * Проверяет, является ли значение валидным CSS-цветом.
 * Поддерживает HEX (#RGB, #RRGGBB, #RRGGBBAA), RGB/RGBA, HSL/HSLA и именованные цвета.
 * @param value значение для проверки
 * @returns true если значение является валидным CSS-цветом, иначе false
 */
function isValidCssColor(value){
if(typeof value!=='string'||value.length===0||value.length>64)return false;
if(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/i.test(value))return true;
if(/^[a-z-]+$/i.test(value)&&NAMED_COLORS.has(value.toLowerCase()))return true;
const m=value.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(0(?:\.\d+)?|[01](?:\.\d+)?|\.\d+))?\s*\)$/i);
if(m){const r=parseInt(m[1],10),g=parseInt(m[2],10),b=parseInt(m[3],10);if(r<0||r>255||g<0||g>255||b<0||b>255)return false;if(m[4]!==undefined){const a=parseFloat(m[4]);if(a<0||a>1)return false;}return true;}
const h=value.match(/^hsla?\(\s*(\d{1,3})\s*,\s*(\d{1,3})%\s*,\s*(\d{1,3})%\s*(?:,\s*(0(?:\.\d+)?|[01](?:\.\d+)?|\.\d+))?\s*\)$/i);
if(h){const hh=parseInt(h[1],10),s=parseInt(h[2],10),l=parseInt(h[3],10);if(hh<0||hh>360||s<0||s>100||l<0||l>100)return false;if(h[4]!==undefined){const a=parseFloat(h[4]);if(a<0||a>1)return false;}return true;}
return false;}
/**
 * Возвращает значение, если это валидный CSS-цвет, иначе возвращает def.
 * @param value цветовое значение для проверки
 * @param def значение по умолчанию, возвращаемое при невалидном цвете
 * @returns валидный CSS-цвет или def
 */
function safeColor(value,def){return typeof value==='string'&&isValidCssColor(value)?value:def;}
/**
 * Возвращает координату в диапазоне 0–100, иначе 50 по умолчанию.
 * @param v проверяемое значение координаты
 * @returns валидная координата или 50
 */
function coordDef(v){return typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100?v:50;}
/**
 * Проверяет, является ли значение безопасным локальным URL.
 * Разрешены только пути /uploads/, /floorplan-visualizer/ и /icons-mfd-png/.
 * Возвращает пустую строку для невалидных значений.
 * @param value URL-значение для проверки
 * @returns исходное значение если URL валиден, иначе пустая строка
 */
function safeUrl(value){if(typeof value!=='string')return'';if(/^\/uploads\/[A-Za-z0-9._-]+$/i.test(value))return value;if(/^\/floorplan-visualizer\/[A-Za-z0-9._-]+$/i.test(value))return value;if(/^\/icons-mfd-png\/[A-Za-z0-9._-]+\.png$/i.test(value))return value;return'';}
/**
 * Формирует абсолютный URL изображения для порта презентации.
 * Возвращает пустую строку для отсутствующего или пустого значения.
 * @param url относительный URL изображения
 * @returns абсолютный URL изображения или пустая строка
 */
function imageUrl(url){if(!url)return'';var presPort=config?.presentationPort||8084;return'http://'+location.hostname+':'+presPort+url;}
/**
 * Проверяет, является ли значение безопасным именем MFD-иконки.
 * Разрешены только латинские буквы, цифры, точка, подчёркивание и дефис.
 * Возвращает пустую строку для невалидных значений.
 * @param value имя файла MFD-иконки для проверки
 * @returns исходное значение если имя валидно, иначе пустая строка
 */
function safeMfdName(value){if(typeof value!=='string')return'';if(/^[A-Za-z0-9._-]+$/.test(value))return value;return'';}
/**
 * Преобразует значение в строку и экранирует его для безопасного использования в JS и HTML.
 * Экранирует обратный слэш, одинарную кавычку, перевод строки, HTML-сущности.
 * @param s значение для преобразования и экранирования
 * @returns экранированная строка
 */
function jsHtmlSafe(s){var js=String(s).replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/\n/g,'\\n').replace(/\r/g,'\\r');return js.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
/**
 * Разделяет строку по запятым.
 * Преобразует null и undefined в пустую строку, пустую строку — в пустой массив.
 * @param v значение для разделения
 * @returns массив частей строки или пустой массив
 */
function splitKeep(v){v=String(v==null?'':v);if(v==='')return[];return v.split(',');}
/**
 * Читает свойство value DOM-элемента по идентификатору.
 * @param id идентификатор элемента
 * @returns значение свойства value элемента
 */
function gv(id){return $(id).value;}
/**
 * Устанавливает свойство value DOM-элемента по идентификатору.
 * Изменяет DOM-элемент.
 * @param id идентификатор элемента
 * @param v значение для записи в свойство value
 */
function sv(id,v){$(id).value=v;}

// Socket.IO connection to Web Adapter (ioBroker standard)
// Uses /_socket/info.js which provides socketUrl, socketSession and other parameters
// Connection pattern follows ioBroker VIS-2 (assets/version-BBmLKhhx.js):
//   1. io.connect(socketUrl, { transports, query, ... })
//   2. on 'connect' → if _authIoBroker === false, ready immediately;
//      else socket.emit('authenticate', session, (error, isSecure) => ...)
//   3. on 'disconnect' → reject pending, set disconnected
//   4. on 'connect_error' → reject pending, set disconnected
let socket = null;
let socketReady = false;
let adapterSocketSession = '';
let pendingRequests = [];

// Connection state tracking
// 'disconnected' | 'connecting' | 'connected' | 'authenticated'
let connectionState = 'disconnected';

// Generation counter to distinguish late connect events from cancelled/timed-out
// attempts vs. legitimate reconnects. Incremented at each new connectSocket()
// attempt and on timeout. The connect handler ignores events whose generation
// no longer matches the current attempt.
let connectionGeneration = 0;

// Callbacks waiting for the current connectSocket() attempt to complete
let connectionWaiters = [];

// Generation counter for authenticate callback protection.
// Incremented when emitting 'authenticate' and on disconnect/timeout.
// The callback ignores itself if its generation no longer matches current.
let authGeneration = 0;

/**
 * Выполняет все ожидающие(callback) ожидание соединения Socket.IO.
 * Передаёт каждому ожидающему результат готовности соединения и очищает очередь.
 * @param ready готовность соединения
 */
function resolveWaiters(ready) {
    var waiters = connectionWaiters.slice(0);
    connectionWaiters = [];
    waiters.forEach(function(waiter) { waiter(ready); });
}

/**
 * Обрабатывает все отложенные запросы в очереди Socket.IO.
 * Если соединение не готово, ничего не делает.
 */
function processQueued() {
    if (!socketReady) {
        return;
    }
    var queue = pendingRequests.slice(0);
    queue.forEach(function(entry) {
        processPendingRequest(entry);
    });
}

/**
 * Отклоняет все ожидающие запросы Socket.IO с переданной ошибкой.
 * Очищает таймеры и список ожидающих запросов.
 * @param error ошибка для отклонения запросов
 */
function rejectPending(error) {
    pendingRequests.forEach(function(pr) {
        if (pr.timer) {
            clearTimeout(pr.timer);
            pr.timer = null;
        }
        pr.reject(error);
    });
    pendingRequests = [];
}

function connectSocket() {
    // Load socket info from /_socket/info.js (provided by Web Adapter)
    const socketUrl = window.socketUrl || window.location.origin;
    adapterSocketSession = window.socketSession || '';

    // Already authenticated — nothing to do
    if (connectionState === 'authenticated') {
        return Promise.resolve(socketReady);
    }

    // Already connecting — wait for the in-progress attempt
    if (connectionState === 'connecting') {
        return new Promise(function(resolve) {
            connectionWaiters.push(function(ready) { resolve(ready); });
            setTimeout(function() { resolve(socketReady); }, 10000);
        });
    }

    connectionState = 'connecting';
    socketReady = false;
    const attemptGen = ++connectionGeneration;

    // Create Socket.IO connection on first start; reuse existing socket afterwards
    if (!socket) {
        socket = io.connect(socketUrl, {
            transports: ['websocket', 'polling'],
            query: 'r=' + Math.random()
        });

        socket.on('connect', function() {
            // Ignore late connect events from cancelled/timed-out attempts
            if (socket._connectGen !== connectionGeneration) {
                return;
            }
            if (window._authIoBroker === false) {
                // Если авторизация отключена на Web Adapter (_authIoBroker === false),
                // пропускаем этап authenticate и считаем соединение валидным.
                socketReady = true;
                connectionState = 'authenticated';
                processQueued();
                resolveWaiters(true);
            } else {
                // VIS-2 pattern: authenticate callback is (error, isSecure) — error first
                const authGen = ++authGeneration;
                socket.emit('authenticate', adapterSocketSession, function(error) {
                    // Ignore stale callbacks from cancelled/disconnected attempts
                    if (authGen !== authGeneration) {
                        return;
                    }
                    if (error) {
                        socketReady = false;
                        connectionState = 'disconnected';
                        showDebug('Ошибка авторизации ioBroker');
                        rejectPending(new Error('Socket authentication failed'));
                        resolveWaiters(false);
                    } else {
                        socketReady = true;
                        connectionState = 'authenticated';
                        processQueued();
                        resolveWaiters(true);
                    }
                });
            }
        });

        socket.on('disconnect', function() {
            connectionState = 'disconnected';
            socketReady = false;
            // Invalidate any pending authenticate callbacks from this attempt
            authGeneration++;
            rejectPending(new Error('Socket disconnected'));
            resolveWaiters(false);
        });

        socket.on('connect_error', function(err) {
            connectionState = 'disconnected';
            socketReady = false;
            rejectPending(new Error('Socket connection error: ' + err.message));
            resolveWaiters(false);
        });
    } else {
        socket.connect();
    }
    socket._connectGen = attemptGen;

    return new Promise(function(resolve) {
        connectionWaiters.push(function(ready) { resolve(ready); });
        setTimeout(function() {
            if (connectionState === 'connecting') {
                connectionGeneration++;
                connectionState = 'disconnected';
                socketReady = false;
                rejectPending(new Error('Socket connection timeout'));
                resolveWaiters(false);
            }
            resolve(socketReady);
        }, 10000);
    });
}

function socketCall() {
    // Save the original arguments BEFORE creating the Promise: the `arguments`
    // object inside the Promise executor refers to (resolve, reject), not to
    // socketCall(), so we must capture socketCall()'s arguments up front.
    var args = Array.prototype.slice.call(arguments);
    var method = args.shift();

    return new Promise(function(resolve, reject) {
        var entry = {
            method: method,
            args: args,
            resolve: resolve,
            reject: reject,
            timer: null
        };

        // Set timeout for the request
        entry.timer = setTimeout(function() {
            var idx = pendingRequests.indexOf(entry);
            if (idx >= 0) {
                pendingRequests.splice(idx, 1);
            }
            entry.timer = null;
            reject(new Error('Socket request timeout: ' + method));
        }, 10000);

        pendingRequests.push(entry);

        if (socketReady && socket) {
            processPendingRequest(entry);
        } else if (connectionState === 'connecting') {
            // Will be processed once the connection is authenticated.
            // No recursive socketCall() - the entry stays queued.
        } else {
            // Not connected and not connecting - reject immediately
            var idx = pendingRequests.indexOf(entry);
            if (idx >= 0) {
                pendingRequests.splice(idx, 1);
            }
            entry.timer = null;
            reject(new Error('Socket not connected'));
        }
    });
}

function processPendingRequest(entry) {
    if (!socketReady || !socket) {
        entry.reject(new Error('Socket not ready'));
        return;
    }

    // All original arguments are passed in their original order, the
    // acknowledgement callback is appended last.
    var args = entry.args.slice();
    var callback = function(err, res) {
        // Clear timeout
        if (entry.timer) {
            clearTimeout(entry.timer);
            entry.timer = null;
        }
        var idx = pendingRequests.indexOf(entry);
        if (idx >= 0) {
            pendingRequests.splice(idx, 1);
        }
        if (err) {
            entry.reject(new Error(err || 'Socket error'));
        } else {
            entry.resolve(res);
        }
    };
    args.push(callback);
    socket.emit.apply(socket, [entry.method].concat(args));
}

function checkAuth() {
    return new Promise(function(resolve) {
        if (socketReady && socket) {
            resolve(true);
        } else if (connectionState === 'disconnected') {
            resolve(false);
        } else {
            // Connection in progress - wait for it via waiter callback
            connectionWaiters.push(function(ready) {
                resolve(ready);
            });
            setTimeout(function() { resolve(socketReady === true); }, 10000);
        }
    });
}

async function socketGetState(sid) {
    var res = await socketCall('getState', sid);
    return res && res.val !== undefined ? res.val : null;
}

async function socketSetState(sid, val) {
    await socketCall('setState', sid, val);
}

async function socketReadFile64(adapter, fileName) {
    return await socketCall('readFile64', adapter, fileName);
}

async function socketWriteFile64(adapter, fileName, data) {
    // Web Adapter 9.1.12 does not handle Socket.IO 'writeFile' event.
    // Route through 'sendTo' to floorplan-visualizer.0's onMessage(),
    // which calls writeFileAsync('floorplan-visualizer', fileName, Buffer.from(data,'base64')).
    // sendTo signature: socket.emit('sendTo', adapterInstance, command, message, callback)
    // callback receives { success: true } or { success: false, error: '...' } as single argument.
    if (!socketReady || !socket) {
        return Promise.reject(new Error('Socket not connected'));
    }
    return new Promise(function(resolve, reject) {
        var settled = false;
        var timer = setTimeout(function() {
            if (settled) return;
            settled = true;
            reject(new Error('Socket request timeout: sendTo/writeFile'));
        }, 10000);
        try {
            socket.emit('sendTo', adapter + '.0', 'writeFile', {
                adapterName: adapter,
                fileName: fileName,
                data: data
            }, function(result) {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                if (result && result.success === true) {
                    resolve(result);
                } else {
                    var msg = result && (result.error || result.message) || (typeof result === 'string' ? result : 'writeFile failed');
                    reject(new Error(msg));
                }
            });
        } catch (e) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(e);
        }
    });
}

async function socketReadDir(adapter, dirName) {
    return await socketCall('readDir', adapter, dirName);
}

// Initialize automatic authentication via ioBroker Web Adapter Socket.IO
function initAutoAuth() {
    connectSocket();
    checkAuth().then(function(auth) {
        if (auth) {
            loadConfig();
        } else {
            showDebug('Авторизуйтесь через ioBroker Web Adapter');
            ensureConfig();
            renderFloorWorkspace();
        }
    });
}

/**
 * Обеспечивает базовую структуру конфигурации: создаёт объект, если отсутствует,
 * инициализирует массивы этажей и шаблонов, переносит направляющие из корня
 * конфига в первый этаж и гарантирует наличие массива направляющих у каждого этажа.
 * Модифицирует объект конфигурации на месте.
 */
function ensureConfig(){
if(!config||typeof config!=='object')config={};
if(!Array.isArray(config.floors))config.floors=[];
if(!Array.isArray(config.templates))config.templates=[];
if(Array.isArray(config.guides)&&config.guides.length>0){
if(config.floors.length>0){
if(!Array.isArray(config.floors[0].guides))config.floors[0].guides=[];
config.floors[0].guides=config.floors[0].guides.concat(config.guides);
}
delete config.guides;
}
config.floors.forEach(function(f){
if(!Array.isArray(f.guides))f.guides=[];
});
}
/**
 * Мигрирует URL изображений этажей со старого префикса /uploads/ на новый
 * /floorplan-visualizer/. Изменяет только строки ссылок, файлы не перемещает
 * и не удаляет. Модифицирует объект конфигурации на месте.
 */
function migrateImageUrls(){
if(!config||!Array.isArray(config.floors))return;
config.floors.forEach(function(f){
if(typeof f.image==='string'&&/^\/uploads\/[A-Za-z0-9._-]+$/i.test(f.image)){
var fileName=f.image.slice('/uploads/'.length);
f.image='/floorplan-visualizer/'+fileName;
}
});
}
/**
 * Нормализует тип устройства в каноническое значение.
 * 'value_read', 'value_write' и 'value' приводятся к 'value',
 * 'list' приводится к 'switch', иначе возвращается исходное значение
 * или 'switch' по умолчанию.
 * @param t исходный тип устройства
 * @returns нормализованный тип устройства
 */
function normalizeType(t){if(t==='value_read'||t==='value_write'||t==='value')return'value';if(t==='list')return'switch';return t||'switch';}
/**
 * Проверяет, является ли тип устройства значением ('value').
 * @param t тип устройства для проверки
 * @returns true если тип равен 'value', иначе false
 */
function isValue(t){return t==='value';}
/**
 * Возвращает набор слотов иконки в зависимости от типа устройства.
 * Для value-типа возвращает слоты min/norm/max, для остальных — on/off.
 * @returns объект со слотами иконки и их подписями
 */
function iconStates(){return isValue(gv('deviceObjType'))?[{k:'min',l:'Тревога мин'},{k:'norm',l:'Норма'},{k:'max',l:'Тревога макс'}]:[{k:'on',l:'Вкл'},{k:'off',l:'Выкл'}];}
/**
 * Возвращает цвет по ключу состояния устройства.
 * При неизвестном ключе возвращает '#000'.
 * @param k ключ состояния (on, off, min, norm, max)
 * @returns цвет в формате HEX
 */
function defColor(k){return{on:'#0cbaba',off:'#7f8c8d',min:'#e74c3c',norm:'#2ecc71',max:'#e74c3c'}[k]||'#000';}
/**
 * Определяет ключ состояния устройства для отображения.
 * Для типа value использует warnBelow/warnAbove и возвращает min/norm/max.
 * Для остальных типов возвращает on/off в зависимости от значения.
 * @param dev объект устройства
 * @param v значение состояния
 * @returns ключ состояния (min, norm, max, on или off)
 */
function getStateKey(dev,v){if(isValue(dev.objType)){var n=parseFloat(v);if(!isNaN(n)){if(dev.warnBelow!==''&&dev.warnBelow!=null&&n<+dev.warnBelow)return'min';if(dev.warnAbove!==''&&dev.warnAbove!=null&&n>+dev.warnAbove)return'max';}return'norm';}return v?'on':'off';}
/**
 * Возвращает набор слотов иконки для типа устройства.
 * Для value-типа — min/norm/max, для switch-типа — on/off.
 * @param t тип устройства ('value' или иной)
 * @returns объект со слотами иконки
 */
function defaultSlots(t){return isValue(t)?{min:{kind:'emoji',value:'⚠️'},norm:{kind:'emoji',value:'🟢'},max:{kind:'emoji',value:'🔺'}}:{on:{kind:'emoji',value:'💡'},off:{kind:'emoji',value:'🌑'}};}
/**
 * Формирует объект настроек иконки устройства.
 * Использует defColor и defaultSlots для заполнения цветов и слотов.
 * @param t тип устройства ('value' или иной)
 * @returns объект настроек иконки
 */
function defaultIcon(t){var keys=isValue(t)?['min','norm','max']:['on','off'];var bg={},co={},bd={};keys.forEach(function(k){bg[k]='#fff';co[k]=defColor(k);bd[k]=defColor(k);});return{size:48,opacity:1,bg:bg,color:co,border:bd,slots:defaultSlots(t)};}
/**
 * Применяет настройки шрифта к DOM-элементу.
 * Записывает fontFamily, fontWeight, fontSize и color в el.style.
 * Если f.bgColor задан и не равен 'transparent', устанавливает backgroundColor.
 * @param el DOM-элемент
 * @param f объект настроек шрифта
 */
function applyFont(el,f){el.style.fontFamily=f.family;el.style.fontWeight=f.weight;el.style.fontSize=f.size;el.style.color=f.color;if(f.bgColor&&f.bgColor!=='transparent')el.style.backgroundColor=f.bgColor;}
/**
 * Заполняет DOM-элемент вариантами шрифтов из перечня FONTS.
 * При отсутствии `cur` используется 'Arial'.
 * Если текущее значение отсутствует в FONTS, добавляет отдельную опцию с этим значением и выбирает её.
 * Изменяет содержимое DOM-элемента.
 * @param el DOM-элемент для заполнения
 * @param cur текущее имя шрифта
 */
function fillFont(el,cur){cur=cur||'Arial';el.innerHTML='';var found=false;FONTS.forEach(function(f){var o=document.createElement('option');o.value=f;o.textContent=f;if(f===cur){o.selected=true;found=true;}el.appendChild(o);});if(!found){var o=document.createElement('option');o.value=cur;o.textContent=cur;o.selected=true;el.appendChild(o);}}
/**
 * Заполняет DOM-элемент вариантами начертания из перечня WEIGHTS.
 * При отсутствии `cur` используется '400'.
 * Нормализует 'normal' в '400', 'bold' в '700'.
 * Добавляет только варианты из WEIGHTS; неизвестное значение `cur` не добавляется в список.
 * Изменяет содержимое DOM-элемента.
 * @param el DOM-элемент для заполнения
 * @param cur текущее начертание
 */
function fillWeight(el,cur){cur=String(cur||'400');if(cur==='normal')cur='400';if(cur==='bold')cur='700';el.innerHTML='';WEIGHTS.forEach(function(w){var o=document.createElement('option');o.value=w[0];o.textContent=w[1];if(w[0]===cur)o.selected=true;el.appendChild(o);});}
/**
 * Возвращает объект настроек панели этажа или слоя со значениями по умолчанию.
 * @returns объект настроек панели
 */
function barDefaults(){return{height:40,width:120,gap:8,radius:100,orient:'h',position:'top',align:'center',textAlign:'left',icon:null,iconPos:'left',active:{bg:'#0cbaba',border:'#0cbaba',font:{family:'Roboto',weight:'500',size:'14px',color:'#ffffff'}},inactive:{bg:'#2a2f36',border:'#3a4048',font:{family:'Roboto',weight:'500',size:'14px',color:'#e8eaed'}}};}
document.addEventListener('DOMContentLoaded',function(){initAutoAuth();});
function loadConfig(){
    socketCall('getState', 'floorplan-visualizer.0.config').then(function(state){
        config = state && state.val ? JSON.parse(state.val) : {floors:[]};
        ensureConfig();
        migrateImageUrls();
        applyScreenBg();
        if(!currentFloorId && config.floors[0]) currentFloorId = config.floors[0].id;
        renderFloorWorkspace();
    }).catch(function(e){
        ensureConfig();
        renderFloorWorkspace();
        showDebug('Ошибка: ' + e.message);
    });
}
function saveConfig(cb){
    socketCall('setState', 'floorplan-visualizer.0.config', { val: JSON.stringify(config), ack: true }).then(function(){
        if(cb) cb();
    }).catch(function(e){
        showDebug('Ошибка сохранения: ' + e.message);
    });
}
// === ОСНОВНОЙ ФОН ЭКРАНА И РАДИУС ПОДЛОЖКИ ===
/**
 * Возвращает цвет фона экрана из конфигурации или '#f7f9fc' по умолчанию.
 * @returns цвет фона в формате HEX
 */
function screenBg(){return(config&&config.screenBg)||'#f7f9fc';}
/**
 * Возвращает радиус подложки из конфигурации или 16 по умолчанию.
 * @returns радиус подложки
 */
function backdropRadius(){return(config&&config.backdropRadius!=null)?config.backdropRadius:16;}
/**
 * Применяет цвет фона страницы, фон элементов .pea и радиус скругления элементов .plan-inner.
 * Использует настройки конфигурации и предусмотренные значения по умолчанию.
 * Изменяет стили DOM-элементов.
 */
function applyScreenBg(){
document.body.style.background=safeColor(screenBg(),'#f7f9fc');
var peas=document.querySelectorAll('.pea');
peas.forEach(function(p){p.style.background=safeColor(planBg(),'#2a2f36');});
var inners=document.querySelectorAll('.plan-inner');
inners.forEach(function(p){p.style.borderRadius=backdropRadius()+'px';});
}
// === НАПРАВЛЯЮЩИЕ (уникальные для каждого этажа) ===
function getGuides(){
var cur=getCurrentFloor();
if(!cur)return[];
if(!Array.isArray(cur.floor.guides))cur.floor.guides=[];
return cur.floor.guides;
}
function setGuides(guides){
var cur=getCurrentFloor();
if(!cur)return;
cur.floor.guides=guides;
}
function deleteAllGuides(){
var guides=getGuides();
if(!guides||guides.length===0)return;
if(!confirm('Удалить все направляющие ('+guides.length+') на этом этаже?'))return;
setGuides([]);
saveConfig(renderFloorWorkspace);
}
function moveFloor(i,dir){var a=config.floors;var j=i+dir;if(j<0||j>=a.length)return;var t=a[i];a[i]=a[j];a[j]=t;saveConfig(renderFloorWorkspace);}
function moveLayer(fIdx,i,dir){var a=config.floors[fIdx].layers;var j=i+dir;if(j<0||j>=a.length)return;var t=a[i];a[i]=a[j];a[j]=t;saveConfig(renderFloorWorkspace);}
function openPreview(fId){var presPort=config?.presentationPort||8084;window.open('http://'+location.hostname+':'+presPort+'/?floor='+fId,'_blank');}
document.addEventListener('keydown',function(e){
if(selectedDevices.size===0)return;
if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].indexOf(e.key)===-1)return;
if(document.activeElement&&['INPUT','SELECT','TEXTAREA'].indexOf(document.activeElement.tagName)!==-1)return;
e.preventDefault();
var step=e.shiftKey?1:0.2;
var dx=0,dy=0;
if(e.key==='ArrowLeft')dx=-step;
if(e.key==='ArrowRight')dx=step;
if(e.key==='ArrowUp')dy=-step;
if(e.key==='ArrowDown')dy=step;
var cur=getCurrentFloor();if(!cur)return;
var layer=cur.floor.layers.find(function(l){return l.id===currentLayerId;});
if(!layer)return;
layer.devices.forEach(function(d){
if(selectedDevices.has(d.id)){
d.x=Math.max(0,Math.min(100,d.x+dx));
d.y=Math.max(0,Math.min(100,d.y+dy));
}
});
saveConfig();
renderPlanMarkers(cur.floor,cur.idx);
});
/**
 * Возвращает режим масштаба из конфигурации или 'height' по умолчанию.
 * @returns режим масштаба
 */
function scaleMode(){return(config&&config.scaleMode)||'height';}
function renderGuides(){
var inner=document.querySelector('.plan-inner');if(!inner)return;
inner.querySelectorAll('.guide').forEach(function(g){g.remove();});
var guides=getGuides();
if(!guides||guides.length===0)return;
guides.forEach(function(g){
var el=document.createElement('div');
el.className='guide '+(g.type==='h'?'horizontal':'vertical');
if(g.type==='h')el.style.top=g.position+'%';
else el.style.left=g.position+'%';
el.dataset.guideId=g.id;
var label=document.createElement('div');
label.className='guide-label';
label.textContent=g.position.toFixed(1)+'%';
el.appendChild(label);
// el.addEventListener('dblclick',function(e){e.stopPropagation();if(confirm('Удалить направляющую?')){setGuides(getGuides().filter(function(x){return x.id!==g.id;}));saveConfig(renderFloorWorkspace);});
el.addEventListener('contextmenu',function(e){
e.preventDefault();
e.stopPropagation();
showCtxMenu(e.clientX,e.clientY,[
{label:'🗑 Удалить направляющую',danger:true,action:function(){
setGuides(getGuides().filter(function(x){return x.id!==g.id;}));
saveConfig(renderFloorWorkspace);
}},
{label:'🗑 Удалить все направляющие',danger:true,action:function(){
deleteAllGuides();
}}
]);
});
el.addEventListener('mousedown',function(e){
if(e.button!==0)return;
e.preventDefault();e.stopPropagation();
var r=inner.getBoundingClientRect();
function mv(ev){
var pos=g.type==='h'?((ev.clientY-r.top)/r.height)*100:((ev.clientX-r.left)/r.width)*100;
pos=Math.max(0,Math.min(100,pos));
pos=Math.round(pos*10)/10;
g.position=pos;
if(g.type==='h')el.style.top=pos+'%';
else el.style.left=pos+'%';
label.textContent=pos.toFixed(1)+'%';
}
function up(){
document.removeEventListener('mousemove',mv);
document.removeEventListener('mouseup',up);
if(g.position<1||g.position>99){
setGuides(getGuides().filter(function(x){return x.id!==g.id;}));
}
saveConfig(renderFloorWorkspace);
}
document.addEventListener('mousemove',mv);
document.addEventListener('mouseup',up);
});
inner.appendChild(el);
});
}
function attachGuideZones(){
var pea=document.querySelector('.pea');if(!pea)return;
pea.querySelectorAll('.guide-zone').forEach(function(z){z.remove();});
['top','left'].forEach(function(side){
var zone=document.createElement('div');
zone.className='guide-zone '+side;
zone.addEventListener('mousedown',function(e){
if(e.button!==0)return;
e.preventDefault();e.stopPropagation();
var type=(side==='top')?'h':'v';
var guide={id:'guide_'+Date.now(),type:type,position:50};
var guides=getGuides();
guides.push(guide);
renderGuides();
var el=document.querySelector('[data-guide-id="'+guide.id+'"]');
if(!el)return;
var peaRect=pea.getBoundingClientRect();
var r=document.querySelector('.plan-inner').getBoundingClientRect();
var planLeft=r.left-peaRect.left;
var planTop=r.top-peaRect.top;
var planWidth=r.width;
var planHeight=r.height;
function mv(ev){
var p;
if(type==='h'){p=(ev.clientY-peaRect.top-planTop)/planHeight*100;}
else{p=(ev.clientX-peaRect.left-planLeft)/planWidth*100;}
p=Math.round(p*10)/10;
guide.position=p;
if(type==='h')el.style.top=p+'%';
else el.style.left=p+'%';
var lbl=el.querySelector('.guide-label');
if(lbl)lbl.textContent=p.toFixed(1)+'%';
}
function up(){
document.removeEventListener('mousemove',mv);
document.removeEventListener('mouseup',up);
if(guide.position<1||guide.position>99){
setGuides(getGuides().filter(function(x){return x.id!==guide.id;}));
}
saveConfig(renderFloorWorkspace);
}
document.addEventListener('mousemove',mv);
document.addEventListener('mouseup',up);
});
pea.appendChild(zone);
});
}
function snapToGuides(dev,size){
var guides=getGuides();
if(!guides||guides.length===0)return{x:dev.x,y:dev.y};
var threshold=1.5;
var inner=document.querySelector('.plan-inner');if(!inner)return{x:dev.x,y:dev.y};
var halfW=(size/inner.clientWidth)*100/2;
var halfH=(size/inner.clientHeight)*100/2;
var left=dev.x-halfW;
var right=dev.x+halfW;
var top=dev.y-halfH;
var bottom=dev.y+halfH;
var centerX=dev.x;
var centerY=dev.y;
var newX=dev.x,newY=dev.y;
var snappedX=false,snappedY=false;
guides.forEach(function(g){
if(g.type==='v'&&!snappedX){
var edges=[left,centerX,right];
for(var i=0;i<edges.length;i++){
if(Math.abs(edges[i]-g.position)<threshold){
newX=g.position-(edges[i]-dev.x);
snappedX=true;
break;
}
}
}else if(g.type==='h'&&!snappedY){
var edges=[top,centerY,bottom];
for(var i=0;i<edges.length;i++){
if(Math.abs(edges[i]-g.position)<threshold){
newY=g.position-(edges[i]-dev.y);
snappedY=true;
break;
}
}
}
});
return{x:Math.round(newX*10)/10,y:Math.round(newY*10)/10};
}
function handleMarkerClick(dev,e){
if(e.shiftKey){if(selectedDevices.has(dev.id))selectedDevices.delete(dev.id);else selectedDevices.add(dev.id);}
else{selectedDevices.clear();selectedDevices.add(dev.id);}
updateSelectionVisuals();updateAlignPanel();
}
/**
 * Очищает выделение устройств.
 * Вызывает updateSelectionVisuals() и updateAlignPanel() для обновления
 * визуального выделения и панели выравнивания.
 */
function clearSelection(){selectedDevices.clear();updateSelectionVisuals();updateAlignPanel();}
/**
 * Обновляет CSS-класс `selected` у элементов `.marker`.
 * Ориентируется на глобальный набор `selectedDevices`: добавляет класс выбранным маркерам
 * и удаляет у остальных. Изменяет DOM.
 */
function updateSelectionVisuals(){document.querySelectorAll('.marker').forEach(function(m){var id=m.dataset.devId;if(selectedDevices.has(id))m.classList.add('selected');else m.classList.remove('selected');});}
/**
 * Показывает панель #alignPanel, если выбрано не менее двух устройств, обновляя счётчик #alignCount.
 * При меньшем количестве выбранных устройств скрывает панель.
 * При скрытии панели счётчик не сбрасывается.
 */
function updateAlignPanel(){var p=$('alignPanel');if(selectedDevices.size>=2){p.classList.add('active');$('alignCount').textContent=selectedDevices.size;}else{p.classList.remove('active');}}
/**
 * Возвращает выбранные устройства текущего этажа и слоя.
 * Возвращает пустой массив, если текущий этаж или слой отсутствует.
 * @returns массив выбранных устройств
 */
function getSelectedDevices(){var cur=getCurrentFloor();if(!cur)return[];var layer=cur.floor.layers.find(function(l){return l.id===currentLayerId;});if(!layer)return[];return layer.devices.filter(function(d){return selectedDevices.has(d.id);});}
function alignLeft(){var devs=getSelectedDevices();if(devs.length<2)return;var minX=Math.min.apply(null,devs.map(function(d){return d.x;}));devs.forEach(function(d){d.x=minX;});saveConfig();renderPlanMarkers(getCurrentFloor().floor,getCurrentFloor().idx);}
function alignRight(){var devs=getSelectedDevices();if(devs.length<2)return;var maxX=Math.max.apply(null,devs.map(function(d){return d.x;}));devs.forEach(function(d){d.x=maxX;});saveConfig();renderPlanMarkers(getCurrentFloor().floor,getCurrentFloor().idx);}
function alignCenterH(){var devs=getSelectedDevices();if(devs.length<2)return;var avgX=devs.reduce(function(s,d){return s+d.x;},0)/devs.length;devs.forEach(function(d){d.x=avgX;});saveConfig();renderPlanMarkers(getCurrentFloor().floor,getCurrentFloor().idx);}
function alignTop(){var devs=getSelectedDevices();if(devs.length<2)return;var minY=Math.min.apply(null,devs.map(function(d){return d.y;}));devs.forEach(function(d){d.y=minY;});saveConfig();renderPlanMarkers(getCurrentFloor().floor,getCurrentFloor().idx);}
function alignBottom(){var devs=getSelectedDevices();if(devs.length<2)return;var maxY=Math.max.apply(null,devs.map(function(d){return d.y;}));devs.forEach(function(d){d.y=maxY;});saveConfig();renderPlanMarkers(getCurrentFloor().floor,getCurrentFloor().idx);}
function alignCenterV(){var devs=getSelectedDevices();if(devs.length<2)return;var avgY=devs.reduce(function(s,d){return s+d.y;},0)/devs.length;devs.forEach(function(d){d.y=avgY;});saveConfig();renderPlanMarkers(getCurrentFloor().floor,getCurrentFloor().idx);}
function distributeH(){var devs=getSelectedDevices();if(devs.length<3)return;devs.sort(function(a,b){return a.x-b.x;});var minX=devs[0].x;var maxX=devs[devs.length-1].x;var step=(maxX-minX)/(devs.length-1);devs.forEach(function(d,i){d.x=minX+step*i;});saveConfig();renderPlanMarkers(getCurrentFloor().floor,getCurrentFloor().idx);}
function distributeV(){var devs=getSelectedDevices();if(devs.length<3)return;devs.sort(function(a,b){return a.y-b.y;});var minY=devs[0].y;var maxY=devs[devs.length-1].y;var step=(maxY-minY)/(devs.length-1);devs.forEach(function(d,i){d.y=minY+step*i;});saveConfig();renderPlanMarkers(getCurrentFloor().floor,getCurrentFloor().idx);}
/**
 * Формирует HTML-строку иконки для отображения.
 * Возвращает резервный маркер при отсутствии иконки.
 * Поддерживает виды emoji, mfd и url.
 * @param icon объект иконки
 * @param size размер иконки
 * @returns HTML-строка иконки
 */
function iconHtml(icon,size){if(!icon)return'<span style="font-size:'+size+';line-height:1">📄</span>';if(icon.kind==='emoji')return'<span style="font-size:'+size+';line-height:1">'+esc(icon.value)+'</span>';var u='';if(icon.kind==='mfd'){var n=safeMfdName(icon.value);if(!n)return'<span style="font-size:'+size+';line-height:1">📄</span>';u=mfdBaseUrl+n+'.png';}else{u=imageUrl(safeUrl(icon.value));if(!u)return'<span style="font-size:'+size+';line-height:1">📄</span>';}return'<span class="im" style="width:'+size+';height:'+size+';background-color:currentColor;-webkit-mask-image:url('+u+');mask-image:url('+u+');"></span>';}
function openFloorIconModal(fIdx){iconTarget={type:'floor',idx:fIdx};pickerIcon=config.floors[fIdx].icon||null;pickerTab='emoji';$('pickerTitle').textContent='Иконка этажа: '+config.floors[fIdx].name;openIconPicker();}
function openLayerIconModal(fIdx,lIdx){iconTarget={type:'layer',fIdx:fIdx,lIdx:lIdx};var l=config.floors[fIdx].layers[lIdx];pickerIcon=l.icon||null;pickerTab='emoji';$('pickerTitle').textContent='Иконка слоя: '+l.name;openIconPicker();}
function openIconPicker(){$('iconPickerModal').classList.add('active');renderPickerTabs();renderPickerContent();updatePickerPreview();}
/**
 * Закрывает окно выбора иконки.
 * Удаляет класс active у #iconPickerModal и сбрасывает iconTarget и pickerIcon в null.
 */
function closeIconPicker(){$('iconPickerModal').classList.remove('active');iconTarget=null;pickerIcon=null;}
/**
 * Активирует вкладку пикера иконок, соответствующую текущему pickerTab.
 * Находит все элементы .picker-tab и переключает класс active
 * в зависимости от совпадения t.dataset.tab со значением pickerTab.
 */
function renderPickerTabs(){document.querySelectorAll('.picker-tab').forEach(function(t){t.classList.toggle('active',t.dataset.tab===pickerTab);});}
function switchPickerTab(tab){pickerTab=tab;renderPickerTabs();renderPickerContent();if(tab==='mfd'&&!allMfdIcons)loadMfdIcons();}
/**
 * Обновляет предварительный просмотр выбранной иконки.
 * При наличии pickerIcon формирует HTML через iconHtml и показывает значение pickerIcon.value
 * (для emoji и MFD) или текст 'файл' (для остальных вариантов).
 * При отсутствии выбранной иконки показывает '📄' и 'не выбрано'.
 * Обновляет элементы #pickerPreviewBox и #pickerPreviewName.
 */
function updatePickerPreview(){var box=$('pickerPreviewBox');var name=$('pickerPreviewName');if(pickerIcon){box.innerHTML=iconHtml(pickerIcon,'40px');name.textContent=pickerIcon.kind==='emoji'?pickerIcon.value:(pickerIcon.kind==='mfd'?pickerIcon.value:'файл');}else{box.innerHTML='📄';name.textContent='не выбрано';}}
function renderPickerContent(){var c=$('pickerContent');
if(pickerTab==='emoji'){var h='<div class="ip">';for(var g in emojiGroups){h+='<div style="grid-column:1/-1;font-weight:500;color:var(--p);padding:4px 0;border-bottom:1px solid var(--ov)">'+g+'</div>';emojiGroups[g].forEach(function(e){h+='<div class="io" onclick="pickPickerEmoji(\''+e+'\')"><div class="ipv">'+e+'</div></div>';});}h+='</div>';c.innerHTML=h;}
else if(pickerTab==='mfd'){if(!allMfdIcons){c.innerHTML='<div class="tl">Загрузка MFD-иконок...</div>';return;}
var h='<div class="ots"><input id="pickerMfdSearch" oninput="filterPickerMfd()" placeholder="Поиск"></div><div class="ip" id="pickerMfdPalette"></div>';c.innerHTML=h;renderPickerMfd(allMfdIcons);}
else if(pickerTab==='file'){c.innerHTML='<div class="picker-file-area"><div style="font-size:48px">📁</div><div style="color:var(--v)">Выберите изображение с диска</div><button class="md-btn filled" onclick="$(\'pickerFileInput\').click()">Выбрать файл</button></div>';}}
function pickPickerEmoji(e){pickerOpId++;pickerIcon={kind:'emoji',value:e};updatePickerPreview();applyPickerIcon();}
function pickPickerMfd(n){pickerOpId++;pickerIcon={kind:'mfd',value:n};updatePickerPreview();applyPickerIcon();}
function applyPickerIcon(){if(!iconTarget)return;if(iconTarget.type==='floor'){config.floors[iconTarget.idx].icon=pickerIcon;saveConfig(renderFloorWorkspace);}else if(iconTarget.type==='layer'){config.floors[iconTarget.fIdx].layers[iconTarget.lIdx].icon=pickerIcon;saveConfig(renderFloorWorkspace);}}
function clearPickerIcon(){pickerOpId++;pickerIcon=null;updatePickerPreview();applyPickerIcon();}
function renderPickerMfd(icons){var s=gv('pickerMfdSearch').toLowerCase().trim();var f=icons.filter(function(n){return!s||n.indexOf(s)!==-1;});var p=$('pickerMfdPalette');if(!p)return;if(!f.length){p.innerHTML='<div class="tl">Нет</div>';return;}var h='';f.forEach(function(n){var sn=safeMfdName(n);if(!sn)return;var u=mfdBaseUrl+sn+'.png'+CACHE_BUSTER;var sel=pickerIcon&&pickerIcon.kind==='mfd'&&pickerIcon.value===sn?' style="background:var(--pc);border-color:var(--p)"':'';h+='<div class="io"'+sel+' onclick="pickPickerMfd(\''+jsHtmlSafe(sn)+'\')"><div class="ipv"><span class="im" style="width:32px;height:32px;background-color:#000;-webkit-mask-image:url('+u+');mask-image:url('+u+');"></span></div><div class="in">'+esc(n)+'</div></div>';});p.innerHTML=h;}
function filterPickerMfd(){if(allMfdIcons)renderPickerMfd(allMfdIcons);}
$('pickerFileInput').addEventListener('change',function(){var f=this.files[0];if(!f)return;var r=new FileReader();var target=iconTarget;var targetId=null;var floorId=null;if(target&&target.type==='floor'&&config.floors[target.idx])targetId=config.floors[target.idx].id;else if(target&&target.type==='layer'&&config.floors[target.fIdx]&&config.floors[target.fIdx].layers[target.lIdx]){targetId=config.floors[target.fIdx].layers[target.lIdx].id;floorId=config.floors[target.fIdx].id;}var opId=++pickerOpId;r.onerror=function(){if(opId!==pickerOpId)return;if(!target||iconTarget!==target)return;showDebug('Ошибка чтения файла');};r.onload=function(e){if(opId!==pickerOpId)return;var base64=e.target.result.split(',')[1];var fileName='picker_'+Date.now()+'.png';if(!target||(target.type==='floor'&&!targetId)||(target.type==='layer'&&(!targetId||!floorId)))return;socketWriteFile64('floorplan-visualizer',fileName,base64).then(function(){if(opId!==pickerOpId)return;if(!target||iconTarget!==target)return;var targetObj=null;if(target.type==='floor'){for(var i=0;i<config.floors.length;i++){if(config.floors[i].id===targetId){targetObj=config.floors[i];break;}}if(!targetObj)return;}else if(target.type==='layer'){var fl=null;for(var j=0;j<config.floors.length;j++){if(config.floors[j].id===floorId){fl=config.floors[j];break;}}if(!fl)return;targetObj=null;for(var k=0;k<fl.layers.length;k++){if(fl.layers[k].id===targetId){targetObj=fl.layers[k];break;}}if(!targetObj)return;}pickerIcon={kind:'url',value:'/floorplan-visualizer/'+fileName};updatePickerPreview();targetObj.icon=pickerIcon;saveConfig(renderFloorWorkspace);}).catch(function(){if(opId!==pickerOpId)return;if(!target||iconTarget!==target)return;showDebug('Ошибка сохранения файла');});};r.readAsDataURL(f);this.value='';});
/**
 * Возвращает настройки панели этажа.
 * Если config.floorBar существует и у него пустой textAlign, записывает 'left'
 * непосредственно в объект config.floorBar. При отсутствии config.floorBar
 * используется объект из barDefaults().
 * @returns объект настроек панели этажа
 */
function floorBarSettings(){var s=config.floorBar||barDefaults();if(!s.textAlign)s.textAlign='left';return s;}
/**
 * Возвращает настройки панели слоя.
 * Если config.layerBar существует и у него пустой textAlign, записывает 'left'
 * непосредственно в объект config.layerBar. При отсутствии config.layerBar
 * используется объект из barDefaults().
 * @returns объект настроек панели слоя
 */
function layerBarSettings(){var s=config.layerBar||barDefaults();if(!s.textAlign)s.textAlign='left';return s;}
function renderFloorTabs(){
var c=$('fte');var h='';
var fs=floorBarSettings();
var ta=fs.textAlign||'left';
h+='<strong>Этажи:</strong>';
for(var i=0;i<config.floors.length;i++){var f=config.floors[i];
h+='<div class="lc'+(f.id===currentFloorId?' active':'')+'" onclick="selectFloor(\''+jsHtmlSafe(f.id)+'\')" style="text-align:'+ta+'">';
h+='<span class="btn-ic">'+iconHtml(f.icon,'14px')+'</span>';
h+='<span class="btn-label" style="text-align:'+ta+'">'+esc(f.name)+'</span>';
h+='<button class="act" onclick="event.stopPropagation();openFloorEditModal('+i+')" title="Редактировать этаж">✏️</button>';
h+='<button class="act" onclick="event.stopPropagation();moveFloor('+i+',-1)" title="Переместить вперед">↑</button>';
h+='<button class="act" onclick="event.stopPropagation();moveFloor('+i+',1)" title="Переместить назад">↓</button>';
h+='<button class="act" onclick="event.stopPropagation();removeFloor('+i+',event)" title="Удалить этаж">×</button>';
h+='</div>';}
h+='<button class="md-btn tonal small" onclick="addFloor()">+ Этаж</button><span class="spacer"></span>'+(currentFloorId?'<button class="md-btn tonal small" onclick="openPreview(\''+jsHtmlSafe(currentFloorId)+'\')">👁 Просмотр</button>':'');c.innerHTML=h;}
// === РЕДАКТИРОВАНИЕ ЭТАЖА ===
function openFloorEditModal(fIdx){
editingFloorIdx=fIdx;
var f=config.floors[fIdx];
sv('floorEditName',f.name||'');
sv('floorEditSlug',f.slug||'');
var img=$('floorEditPreview');
if(f.image){img.src=imageUrl(f.image)+CACHE_BUSTER;img.style.display='block';}
else{img.src='';img.style.display='none';}
var ip=$('floorEditIconPreview');
if(ip){ip.innerHTML=iconHtml(f.icon,'32px');}
$('floorEditModal').classList.add('active');
}
function openFloorIconFromEditor(){iconTarget={type:'floor',idx:editingFloorIdx};pickerIcon=config.floors[editingFloorIdx].icon||null;pickerTab='emoji';$('pickerTitle').textContent='Иконка этажа: '+config.floors[editingFloorIdx].name;openIconPicker();}
function openLayerEditModal(fIdx,lIdx){
var f=config.floors[fIdx];var l=f.layers[lIdx];
editingFloorIdx=fIdx;
editingLayerIdx=lIdx;
sv('layerEditName',l.name||'');
var ip=$('layerEditIconPreview');
if(ip){ip.innerHTML=iconHtml(l.icon,'32px');}
$('layerEditModal').classList.add('active');
}
function closeLayerEditModal(){$('layerEditModal').classList.remove('active');editingFloorIdx=null;editingLayerIdx=null;}
function saveLayerEdit(){
if(editingFloorIdx==null||editingLayerIdx==null)return;
var f=config.floors[editingFloorIdx];var l=f.layers[editingLayerIdx];
l.name=gv('layerEditName')||'Слой';
saveConfig(renderFloorWorkspace);
closeLayerEditModal();
}
function openLayerIconFromEditor(){iconTarget={type:'layer',fIdx:editingFloorIdx,lIdx:editingLayerIdx};var f=config.floors[editingFloorIdx];var l=f.layers[editingLayerIdx];pickerIcon=l.icon||null;pickerTab='emoji';$('pickerTitle').textContent='Иконка слоя: '+l.name;openIconPicker();}
function closeFloorEditModal(){
$('floorEditModal').classList.remove('active');
editingFloorIdx=null;
}
function saveFloorEdit(){
if(editingFloorIdx==null)return;
var f=config.floors[editingFloorIdx];
f.name=gv('floorEditName')||'Без названия';
var slug=gv('floorEditSlug').trim();
if(slug){
f.slug=slug;
}
saveConfig(renderFloorWorkspace);
closeFloorEditModal();
}
function handleFloorEditImage(input){
var file=input.files[0];
if(!file)return;
if(editingFloorIdx==null)return;
var targetIdx=editingFloorIdx;
var targetFloorId=config.floors[targetIdx]&&config.floors[targetIdx].id;
var reader=new FileReader();
reader.onerror=function(){showDebug('Ошибка чтения файла');};
reader.onload=function(e){
var fileName='floor_'+targetIdx+'_'+Date.now()+'.png';
var base64=e.target.result.split(',')[1];
socketWriteFile64('floorplan-visualizer',fileName,base64).then(function(){
var f=null;
for(var i=0;i<config.floors.length;i++){
if(config.floors[i].id===targetFloorId){f=config.floors[i];break;}
}
if(!f)return;
f.image='/floorplan-visualizer/'+fileName;
lastRenderedFloorId=null;
if(editingFloorIdx!=null&&config.floors[editingFloorIdx]&&config.floors[editingFloorIdx].id===targetFloorId){
var img=$('floorEditPreview');
img.src=imageUrl('/floorplan-visualizer/'+fileName)+CACHE_BUSTER;
img.style.display='block';
}
saveConfig(function(){
renderFloorWorkspace();
});
}).catch(function(){showDebug('Ошибка сохранения файла');});
};
reader.readAsDataURL(file);
input.value='';
}
function addFloor(){ensureConfig();var id='floor_'+Date.now();var slug='floor_'+(config.floors.length+1);config.floors.push({id:id,name:'Новый этаж',slug:slug,image:'',guides:[],layers:[]});currentFloorId=id;currentLayerId=null;saveConfig(renderFloorWorkspace);}
function removeFloor(i,e){if(e)e.stopPropagation();if(!confirm('Удалить этаж?'))return;var rid=config.floors[i].id;config.floors.splice(i,1);if(currentFloorId===rid)currentFloorId=config.floors[0]?config.floors[0].id:null;saveConfig(renderFloorWorkspace);}
function selectFloor(id){
if(currentFloorId===id)return;
currentFloorId=id;
currentLayerId=null;
clearSelection();
lastRenderedFloorId=null;
renderFloorWorkspace();
}
/**
 * Возвращает текущий этаж и его индекс из config.floors.
 * Ищет этаж по текущему currentFloorId.
 * Возвращает null, если этаж не найден.
 * @returns объект со свойствами floor (этаж) и idx (индекс), или null
 */
function getCurrentFloor(){for(var i=0;i<config.floors.length;i++)if(config.floors[i].id===currentFloorId)return{floor:config.floors[i],idx:i};return null;}
/**
 * Возвращает цвет фона плана из конфигурации или '#2a2f36' по умолчанию.
 * @returns цвет фона в формате HEX
 */
function planBg(){return(config&&config.planBg)||'#2a2f36';}
function renderFloorWorkspace(){
renderFloorTabs();
var w=$('fw');var cur=getCurrentFloor();
if(!cur){w.innerHTML='<div class="pempty" style="background:'+safeColor(planBg(),'#2a2f36')+'">🏠 Добавьте этаж</div>';stopLive();return;}
var floor=cur.floor,fIdx=cur.idx;
if(!currentLayerId||!floor.layers.some(function(l){return l.id===currentLayerId;}))currentLayerId=floor.layers[0]?floor.layers[0].id:null;
// Если этаж не менялся — не пересоздаём изображение (избегаем мигания)
if(lastRenderedFloorId===floor.id){
updateLayerChips(floor,fIdx);
renderPlanMarkers(floor,fIdx);
renderGuides();
attachGuideZones();
updateAlignPanel();
return;
}
var ls=layerBarSettings();
var ta=ls.textAlign||'left';
var chips='';floor.layers.forEach(function(l,i){
chips+='<div class="lc'+(l.id===currentLayerId?' active':'')+'" onclick="selectLayer(\''+jsHtmlSafe(l.id)+'\')" style="text-align:'+ta+'">';
chips+='<span class="btn-ic">'+iconHtml(l.icon,'14px')+'</span>';
chips+='<span class="btn-label" style="text-align:'+ta+'">'+esc(l.name)+'</span>';
chips+='<button class="act" onclick="event.stopPropagation();renameLayer('+fIdx+','+i+')" title="Переименовать">✏️</button>';
chips+='<button class="act" onclick="event.stopPropagation();moveLayer('+fIdx+','+i+',-1)" title="Переместить вперед">↑</button>';
chips+='<button class="act" onclick="event.stopPropagation();moveLayer('+fIdx+','+i+',1)" title="Переместить назад">↓</button>';
chips+='<button class="act" onclick="event.stopPropagation();removeLayer('+fIdx+',\''+jsHtmlSafe(l.id)+'\',event)" title="Удалить слой">×</button>';
chips+='</div>';});
var imgUrl=safeUrl(floor.image);
var h='<div class="ftb"><strong>Слои:</strong><div class="ls">'+chips+'<button class="md-btn tonal small" onclick="addLayer('+fIdx+')">+ Слой</button></div><span class="spacer"></span><button class="md-btn filled small" onclick="openAddDeviceModal('+fIdx+')">+ Объект</button></div>';
var sm=scaleMode();
var safePlanBg=safeColor(planBg(),'#2a2f36');
if(floor.image)h+='<div class="pea scale-'+sm+'" id="pea" style="background:'+safePlanBg+';border-radius:'+backdropRadius()+'px" onclick="handlePlanClick(event)" oncontextmenu="handlePlanContextMenu(event)"><div class="plan-inner" id="planInner" style="border-radius:'+backdropRadius()+'px"><img src="'+imageUrl(imgUrl)+CACHE_BUSTER+'" id="peaImg"></div></div>';
else h+='<div class="pea scale-'+sm+'" style="background:'+safePlanBg+';border-radius:'+backdropRadius()+'px"><div class="pempty">🖼️ Загрузите план</div></div>';
w.innerHTML=h;
lastRenderedFloorId=floor.id;
applyScreenBg();
if(floor.image){renderPlanMarkers(floor,fIdx);renderGuides();attachGuideZones();startLive();}
else stopLive();
updateAlignPanel();
}
function updateLayerChips(floor,fIdx){
var lsEl=document.querySelector('.ls');
if(!lsEl)return;
var ls=layerBarSettings();
var ta=ls.textAlign||'left';
var chips='';
floor.layers.forEach(function(l,i){
chips+='<div class="lc'+(l.id===currentLayerId?' active':'')+'" onclick="selectLayer(\''+jsHtmlSafe(l.id)+'\')" style="text-align:'+ta+'">';
chips+='<span class="btn-ic">'+iconHtml(l.icon,'14px')+'</span>';
chips+='<span class="btn-label" style="text-align:'+ta+'">'+esc(l.name)+'</span>';
chips+='<button class="act" onclick="event.stopPropagation();renameLayer('+fIdx+','+i+')" title="Переименовать">✏️</button>';
chips+='<button class="act" onclick="event.stopPropagation();moveLayer('+fIdx+','+i+',-1)" title="Переместить вперед">↑</button>';
chips+='<button class="act" onclick="event.stopPropagation();moveLayer('+fIdx+','+i+',1)" title="Переместить назад">↓</button>';
chips+='<button class="act" onclick="event.stopPropagation();removeLayer('+fIdx+',\''+jsHtmlSafe(l.id)+'\',event)" title="Удалить слой">×</button>';
chips+='</div>';});
lsEl.innerHTML=chips;
}
function handlePlanClick(e){if(e.target.id==='pea'||e.target.id==='peaImg'||e.target.id==='planInner'){clearSelection();}}
/**
 * Отменяет стандартное контекстное меню браузера для события плана.
 * @param e событие мыши (MouseEvent)
 */
function handlePlanContextMenu(e){e.preventDefault();}
function selectLayer(id){
currentLayerId=id;
clearSelection();
updateLayerChips(getCurrentFloor().floor,getCurrentFloor().idx);
renderPlanMarkers(getCurrentFloor().floor,getCurrentFloor().idx);
updateAlignPanel();
}
function addLayer(fIdx){var n=prompt('Название слоя:','Новый слой');if(!n)return;var f=config.floors[fIdx];if(!f.layers)f.layers=[];var nl={id:'layer_'+Date.now(),name:n,devices:[]};f.layers.push(nl);currentLayerId=nl.id;saveConfig(renderFloorWorkspace);}
function renameLayer(fIdx,lIdx){openLayerEditModal(fIdx,lIdx);}
function removeLayer(fIdx,lId,e){if(e)e.stopPropagation();if(!confirm('Удалить слой?'))return;var f=config.floors[fIdx];var i=f.layers.findIndex(function(l){return l.id===lId;});if(i>=0)f.layers.splice(i,1);if(currentLayerId===lId)currentLayerId=null;saveConfig(renderFloorWorkspace);}
function handleImageUpload(inp,fIdx){var f=inp.files[0];if(!f)return;var r=new FileReader();var floorId=(config&&config.floors&&config.floors[fIdx]&&config.floors[fIdx].id)||null;r.onerror=function(){showDebug('Ошибка чтения файла');};r.onload=function(e){var fileName='floor_'+fIdx+'_'+Date.now()+'.png';var base64=e.target.result.split(',')[1];socketWriteFile64('floorplan-visualizer',fileName,base64).then(function(){if(floorId&&config.floors&&config.floors.length>0){for(var i=0;i<config.floors.length;i++){if(config.floors[i].id===floorId){config.floors[i].image='/floorplan-visualizer/'+fileName;lastRenderedFloorId=null;saveConfig(renderFloorWorkspace);break;}}}}).catch(function(){showDebug('Ошибка сохранения файла');});};r.readAsDataURL(f)}
/**
 * Открывает модальное окно настроек и заполняет его поля значениями из конфигурации.
 * Также заполняет поля настроек панелей, активирует окно и прокручивает его содержимое к началу.
 */
function openSettingsModal(){sv('screenBg',config.screenBg||'#f7f9fc');sv('planBg',config.planBg||'#2a2f36');sv('backdropRadius',config.backdropRadius!=null?config.backdropRadius:16);sv('scaleMode',config.scaleMode||'height');fillBarFields();$('settingsModal').classList.add('active');$('settingsModal').querySelector('.modal').scrollTop=0;}
/**
 * Закрывает модальное окно настроек.
 * Увеличивает iconOpId и удаляет класс active у элемента #settingsModal.
 */
function closeSettingsModal(){iconOpId++;$('settingsModal').classList.remove('active');}
/**
 * Возвращает настройки панели этажа или слоя.
 * При t === 'floor' возвращает config.floorBar, иначе config.layerBar.
 * Если выбранное значение ложно, возвращает результат barDefaults().
 * Возвращает существующий объект конфигурации без клонирования.
 * @param t тип панели ('floor' или иное)
 * @returns объект настроек панели
 */
function getBar(t){return(t==='floor'?config.floorBar:config.layerBar)||barDefaults();}
/**
 * Формирует HTML-строку иконки панели.
 * Возвращает пустую строку при отсутствии иконки.
 * Поддерживает виды emoji, mfd и url.
 * @param icon объект иконки
 * @param h размер иконки
 * @returns HTML-строка иконки
 */
function barIconHtml(icon,h){if(!icon)return'';if(icon.kind==='emoji')return'<span style="font-size:'+h+';line-height:1">'+esc(icon.value)+'</span>';var u='';if(icon.kind==='mfd'){var n=safeMfdName(icon.value);if(!n)return'';u=mfdBaseUrl+n+'.png';}else{u=imageUrl(safeUrl(icon.value));if(!u)return'';}return'<span class="im" style="width:'+h+';height:'+h+';background-color:currentColor;-webkit-mask-image:url('+u+');mask-image:url('+u+');"></span>';}
/**
 * Обновляет превью иконки панели.
 * При наличии barIcon формирует HTML через barIconHtml(barIcon,'28px').
 * При отсутствии barIcon записывает пустую строку.
 * Обновляет innerHTML элемента #barIconPreview.
 */
function updateBarIconPreview(){$('barIconPreview').innerHTML=barIcon?barIconHtml(barIcon,'28px'):'';}
function openBarDisk(){iconOpId++;slotTarget='__bar';$('barIconInput').click();}
function openBarMfd(){iconOpId++;slotTarget='__bar';openMfdPalette();}
function clearBarIcon(){iconOpId++;barIcon=null;updateBarIconPreview();}
function fillBarFields(){var s=getBar(gv('barTarget'));sv('bar-height',s.height);sv('bar-width',s.width);sv('bar-gap',s.gap);sv('bar-radius',s.radius);sv('bar-orient',s.orient);sv('bar-position',s.position);sv('bar-align',s.align);sv('bar-textalign',s.textAlign||'left');sv('bar-iconpos',s.iconPos||'left');
barIcon=s.icon||null;updateBarIconPreview();
fillFont($('bar-a-ff'),s.active.font.family);fillWeight($('bar-a-fw'),s.active.font.weight);
fillFont($('bar-i-ff'),s.inactive.font.family);fillWeight($('bar-i-fw'),s.inactive.font.weight);
sv('bar-a-bg',s.active.bg);sv('bar-a-bd',s.active.border);sv('bar-a-fs',s.active.font.size);sv('bar-a-fc',s.active.font.color);
sv('bar-i-bg',s.inactive.bg);sv('bar-i-bd',s.inactive.border);sv('bar-i-fs',s.inactive.font.size);sv('bar-i-fc',s.inactive.font.color);}
function saveSettingsModal(){
config.screenBg=gv('screenBg');
config.planBg=gv('planBg');
config.backdropRadius=parseInt(gv('backdropRadius'),10);
if(isNaN(config.backdropRadius)||config.backdropRadius<0)config.backdropRadius=16;
config.scaleMode=gv('scaleMode');
var t=gv('barTarget');var s={height:+gv('bar-height'),width:+gv('bar-width'),gap:+gv('bar-gap'),radius:+gv('bar-radius'),orient:gv('bar-orient'),position:gv('bar-position'),align:gv('bar-align'),textAlign:gv('bar-textalign'),icon:barIcon,iconPos:gv('bar-iconpos'),
active:{bg:gv('bar-a-bg'),border:gv('bar-a-bd'),font:{family:gv('bar-a-ff'),weight:gv('bar-a-fw'),size:gv('bar-a-fs'),color:gv('bar-a-fc')}},
inactive:{bg:gv('bar-i-bg'),border:gv('bar-i-bd'),font:{family:gv('bar-i-ff'),weight:gv('bar-i-fw'),size:gv('bar-i-fs'),color:gv('bar-i-fc')}}};
if(t==='floor')config.floorBar=s;else config.layerBar=s;
closeSettingsModal();
lastRenderedFloorId=null;
saveConfig(renderFloorWorkspace);
applyScreenBg();
}
function checkLocks(){
var now=Date.now();
var changed=false;
var cur=getCurrentFloor();
if(!cur)return;
(cur.floor.layers||[]).forEach(function(l){
(l.devices||[]).forEach(function(d){
if(d.lockedUntil&&now>d.lockedUntil){
d.locked=true;
d.lockedUntil=null;
changed=true;
}
});
});
if(changed){
saveConfig();
updateLocksOnly();
}
}
function updateLocksOnly(){
var cur=getCurrentFloor();if(!cur||!cur.floor.image)return;
var layer=cur.floor.layers.find(function(l){return l.id===currentLayerId;});
if(!layer)return;
(layer.devices||[]).forEach(function(dev){
var m=document.querySelector('.marker[data-dev-id="'+dev.id+'"]');
if(!m)return;
var lockEl=m.querySelector('.lock-icon');
var hasLock=!!dev.locked;
if(hasLock&&!lockEl){
var lk=document.createElement('div');
lk.className='lock-icon';
lk.textContent='🔒';
m.appendChild(lk);
}else if(!hasLock&&lockEl){
lockEl.remove();
}
});
}
/**
 * Собирает уникальные идентификаторы состояний устройств всех слоёв текущего этажа.
 * Пропускает пустые идентификаторы и исключает дубликаты.
 * Возвращает пустой массив, если текущий этаж отсутствует.
 * @returns массив уникальных идентификаторов состояний устройств всех слоёв текущего этажа
 */
function collectStates(){var ids=[];var cur=getCurrentFloor();if(!cur)return ids;(cur.floor.layers||[]).forEach(function(l){(l.devices||[]).forEach(function(d){(d.stateIds||[]).forEach(function(s){if(s&&ids.indexOf(s)<0)ids.push(s);});});});return ids;}
function startLive(){stopLive();pollLive();checkLocks();liveTimer=setInterval(function(){pollLive();checkLocks();},2000);}
/**
 * Останавливает периодический опрос live-состояний.
 * Если liveTimer задан, вызывает clearInterval(liveTimer) и сбрасывает liveTimer в null.
 * Если таймер отсутствует, ничего не делает.
 */
function stopLive(){if(liveTimer){clearInterval(liveTimer);liveTimer=null;}}
function pollLive(){
var changed=false;
collectStates().forEach(function(sid){
socketGetState(sid).then(function(val){
if(val!==undefined&&liveStates[sid]!==val){
liveStates[sid]=val;
changed=true;
}
}).catch(function(){});
});
if(changed)updateLiveVisuals();
}
function updateLiveVisuals(){
var cur=getCurrentFloor();if(!cur||!cur.floor.image)return;
var layer=cur.floor.layers.find(function(l){return l.id===currentLayerId;});
if(!layer)return;
(layer.devices||[]).forEach(function(dev){
var m=document.querySelector('.marker[data-dev-id="'+dev.id+'"]');
if(!m)return;
var stateVal=dev.stateIds&&dev.stateIds[0]?liveStates[dev.stateIds[0]]:null;
var ic=dev.icon||defaultIcon(dev.objType);
var key=getStateKey(dev,stateVal);
var newBg=(ic.bg&&ic.bg[key])||'#fff';
var newBd=(ic.border&&ic.border[key])||defColor(key);
if(m.style.backgroundColor!==newBg)m.style.backgroundColor=newBg;
if(m.style.borderColor!==newBd)m.style.borderColor=newBd;
var newShadow=stateVal?'0 0 15px '+newBd:'none';
if(m.style.boxShadow!==newShadow)m.style.boxShadow=newShadow;
var iconEl=m.querySelector('.mi,.im');
var newIcon=slotHtml((ic.slots||{})[key],(ic.color&&ic.color[key])||defColor(key));
if(iconEl&&iconEl.outerHTML!==newIcon)iconEl.outerHTML=newIcon;
var lockEl=m.querySelector('.lock-icon');
var hasLock=!!dev.locked;
if(hasLock&&!lockEl){var lk=document.createElement('div');lk.className='lock-icon';lk.textContent='🔒';m.appendChild(lk);}
else if(!hasLock&&lockEl)lockEl.remove();
if(dev.showValue!==false&&dev.stateIds&&dev.stateIds.length){
var vd=m.querySelector('.lbl');
if(!vd){
vd=document.createElement('span');
vd.className='lbl lp-'+({bottom:'b',top:'t',right:'r',left:'l',overlay:'o'}[(dev.valueFont&&dev.valueFont.position)||'overlay']);
applyFont(vd,dev.valueFont||DEF_VF);
m.appendChild(vd);
}
var newText='';
dev.stateIds.forEach(function(s,idx){
var val=liveStates[s];
var pr=(dev.prefixes&&dev.prefixes[idx]!=null)?dev.prefixes[idx]:'';
var po=(dev.postfixes&&dev.postfixes[idx]!=null)?dev.postfixes[idx]:'';
newText+=pr+((val!==undefined&&val!==null)?val:'N/A')+po+'\n';
});
newText=newText.trim();
if(vd.textContent!==newText){
vd.innerHTML='';
dev.stateIds.forEach(function(s,idx){
var val=liveStates[s];
var pr=(dev.prefixes&&dev.prefixes[idx]!=null)?dev.prefixes[idx]:'';
var po=(dev.postfixes&&dev.postfixes[idx]!=null)?dev.postfixes[idx]:'';
var ln=document.createElement('span');
ln.style.display='block';
ln.textContent=pr+((val!==undefined&&val!==null)?val:'N/A')+po;
vd.appendChild(ln);
});
}
}
});
}
/**
 * Формирует HTML-строку слота иконки.
 * Возвращает резервный маркер при отсутствии слота или неподходящем значении.
 * Поддерживает виды emoji, mfd и url.
 * Цвет оформления применяет через safeColor(color, '#fff'), то есть при неподходящем цвете используется #fff.
 * @param slot объект слота иконки
 * @param color цвет иконки
 * @returns HTML-строка слота иконки
 */
function slotHtml(slot,color){if(!slot)return'<span class="mi">•</span>';if(slot.kind==='emoji')return'<span class="mi">'+esc(slot.value)+'</span>';var u='';if(slot.kind==='mfd'){var n=safeMfdName(slot.value);if(!n)return'<span class="mi">•</span>';u=mfdBaseUrl+n+'.png';}else{u=imageUrl(safeUrl(slot.value));if(!u)return'<span class="mi">•</span>';}return'<span class="im" style="width:100%;height:100%;background-color:'+safeColor(color,'#fff')+';-webkit-mask-image:url('+u+');mask-image:url('+u+');"></span>';}
/**
 * Формирует HTML-строку превью слота иконки.
 * Возвращает символ • при отсутствии слота или неподходящем значении.
 * Поддерживает виды emoji, mfd и url.
 * Для emoji используется font-size:22px, для графической иконки — width:28px и height:28px.
 * @param slot объект слота иконки
 * @returns HTML-строка превью слота
 */
function previewSlot(slot){if(!slot)return'•';if(slot.kind==='emoji')return'<span style="font-size:22px">'+esc(slot.value)+'</span>';var u='';if(slot.kind==='mfd'){var n=safeMfdName(slot.value);if(!n)return'•';u=mfdBaseUrl+n+'.png';}else{u=imageUrl(safeUrl(slot.value));if(!u)return'•';}return'<span class="im" style="width:28px;height:28px;background-color:#000;-webkit-mask-image:url('+u+');mask-image:url('+u+');"></span>';}
function buildMarker(dev,stateVal){var ic=dev.icon||defaultIcon(dev.objType);var key=getStateKey(dev,stateVal);
var m=document.createElement('div');m.className='marker';m.dataset.devId=dev.id;m.style.left=coordDef(dev.x)+'%';m.style.top=coordDef(dev.y)+'%';m.style.width=(ic.size||48)+'px';m.style.height=(ic.size||48)+'px';m.style.opacity=ic.opacity!=null?ic.opacity:1;
m.style.backgroundColor=(ic.bg&&ic.bg[key])||'#fff';m.style.borderColor=(ic.border&&ic.border[key])||defColor(key);
if(stateVal)m.style.boxShadow='0 0 15px '+((ic.border&&ic.border[key])||defColor(key));
m.innerHTML=slotHtml((ic.slots||{})[key],(ic.color&&ic.color[key])||defColor(key));
if(dev.locked){var lock=document.createElement('div');lock.className='lock-icon';lock.textContent='🔒';m.appendChild(lock);}
if(dev.showValue!==false&&dev.stateIds&&dev.stateIds.length){var vd=document.createElement('span');vd.className='lbl lp-'+({bottom:'b',top:'t',right:'r',left:'l',overlay:'o'}[(dev.valueFont&&dev.valueFont.position)||'overlay']);applyFont(vd,dev.valueFont||DEF_VF);
dev.stateIds.forEach(function(sid,idx){var val=liveStates[sid];var pr=(dev.prefixes&&dev.prefixes[idx]!=null)?dev.prefixes[idx]:'';var po=(dev.postfixes&&dev.postfixes[idx]!=null)?dev.postfixes[idx]:'';var ln=document.createElement('span');ln.style.display='block';ln.textContent=pr+((val!==undefined&&val!==null)?val:'N/A')+po;vd.appendChild(ln);});m.appendChild(vd);}
if(dev.showName!==false){var nm=document.createElement('span');nm.className='lbl lp-'+({bottom:'b',top:'t',right:'r',left:'l',overlay:'o'}[(dev.nameFont&&dev.nameFont.position)||'bottom']);nm.textContent=dev.name||'';applyFont(nm,dev.nameFont||DEF_NF);m.appendChild(nm);}
return m;}
var ctxMenuEl=null;
/**
 * Скрывает существующее контекстное меню.
 * Если ctxMenuEl существует, удаляет у него класс active.
 * Сам DOM-элемент не удаляется.
 */
function hideCtxMenu(){if(ctxMenuEl)ctxMenuEl.classList.remove('active');}
/**
 * Создаёт контекстное меню при первом вызове и повторно использует созданный элемент.
 * `x`, `y` — координаты позиционирования.
 * `items` — массив пунктов с `label`, `action` и необязательным `danger`.
 * При выборе пункта скрывает меню и вызывает его `action`.
 * Позиционирует меню с ограничением координат через текущие размеры окна.
 * Изменяет DOM и использует глобальную переменную `ctxMenuEl`.
 * @param x координата X позиционирования
 * @param y координата Y позиционирования
 * @param items массив пунктов меню с полями label, action и необязательным danger
 */
function showCtxMenu(x,y,items){if(!ctxMenuEl){ctxMenuEl=document.createElement('div');ctxMenuEl.className='cm';document.body.appendChild(ctxMenuEl);document.addEventListener('click',hideCtxMenu);}ctxMenuEl.innerHTML='';items.forEach(function(it){var d=document.createElement('div');d.className='ci'+(it.danger?' d':'');d.textContent=it.label;d.onclick=function(e){e.stopPropagation();hideCtxMenu();it.action();};ctxMenuEl.appendChild(d);});ctxMenuEl.style.left=Math.min(x,innerWidth-190)+'px';ctxMenuEl.style.top=Math.min(y,innerHeight-140)+'px';ctxMenuEl.classList.add('active');}
function renderPlanMarkers(floor,fIdx){var inner=document.querySelector('.plan-inner');if(!inner)return;inner.querySelectorAll('.marker').forEach(function(m){m.remove();});if(!currentLayerId)return;
var layer=null,lIdx=-1;for(var i=0;i<floor.layers.length;i++)if(floor.layers[i].id===currentLayerId){layer=floor.layers[i];lIdx=i;break;}if(!layer)return;
(layer.devices||[]).forEach(function(dev){var m=buildMarker(dev,liveStates[dev.stateIds&&dev.stateIds[0]]);
if(selectedDevices.has(dev.id))m.classList.add('selected');
attachDrag(m,dev);
m.addEventListener('click',function(e){e.stopPropagation();handleMarkerClick(dev,e);});
m.addEventListener('dblclick',function(e){e.preventDefault();openEditDeviceModal(fIdx,lIdx,dev.id);});
m.addEventListener('contextmenu',function(e){e.preventDefault();showCtxMenu(e.clientX,e.clientY,[{label:'✏️ Редактировать',action:function(){openEditDeviceModal(fIdx,lIdx,dev.id);}},{label:'⧉ Копировать',action:function(){copyDevice(fIdx,lIdx,dev.id);}},{label:'🗑 Удалить',danger:true,action:function(){deleteDeviceById(fIdx,lIdx,dev.id);}}]);});
inner.appendChild(m);});}
function copyDevice(fIdx,lIdx,id){var l=config.floors[fIdx].layers[lIdx];var s=l.devices.find(function(d){return d.id===id;});if(!s)return;var c=JSON.parse(JSON.stringify(s));c.id='dev_'+Date.now();c.x=Math.min(100,coordDef(s.x)+4);c.y=Math.min(100,coordDef(s.y)+4);l.devices.push(c);saveConfig();renderPlanMarkers(getCurrentFloor().floor,getCurrentFloor().idx);}
function deleteDeviceById(fIdx,lIdx,id){if(!confirm('Удалить?'))return;var l=config.floors[fIdx].layers[lIdx];l.devices=l.devices.filter(function(d){return d.id!==id;});selectedDevices.delete(id);saveConfig();renderPlanMarkers(getCurrentFloor().floor,getCurrentFloor().idx);}
function attachDrag(m,dev){m.addEventListener('mousedown',function(e){
if(e.button!==0||e.shiftKey)return;
e.preventDefault();
var st=false;
var inner=document.querySelector('.plan-inner');if(!inner)return;
var size=(dev.icon&&dev.icon.size)||48;
function mv(ev){
var r=inner.getBoundingClientRect();
var x=((ev.clientX-r.left)/r.width)*100;
var y=((ev.clientY-r.top)/r.height)*100;
x=Math.max(0,Math.min(100,x));
y=Math.max(0,Math.min(100,y));
x=Math.round(x*10)/10;
y=Math.round(y*10)/10;
var snapped=snapToGuides({x:x,y:y},size);
dev.x=snapped.x;
dev.y=snapped.y;
m.style.left=dev.x+'%';
m.style.top=dev.y+'%';
st=true;
}
function up(){
document.removeEventListener('mousemove',mv);
document.removeEventListener('mouseup',up);
if(st)saveConfig();
}
document.addEventListener('mousemove',mv);
document.addEventListener('mouseup',up);
});}
function fillTemplateSelect(){var s=$('templateSelect');var cur=s.value||'';s.innerHTML='<option value="">— не применять —</option>';(config.templates||[]).forEach(function(t){var o=document.createElement('option');o.value=t.name;o.textContent=t.name;s.appendChild(o);});s.value=cur;}
function saveTemplate(){readDeviceFields();readIcon();var name=prompt('Имя шаблона:');if(!name)return;var d=JSON.parse(JSON.stringify(editingDevice));delete d.id;delete d.name;delete d.x;delete d.y;delete d.stateIds;
config.templates=config.templates||[];var ex=config.templates.find(function(t){return t.name===name;});if(ex)ex.data=d;else config.templates.push({name:name,data:d});
saveConfig(function(){fillTemplateSelect();alert('Шаблон сохранён: '+name);});}
function applyTemplate(name){if(!name)return;var t=(config.templates||[]).find(function(x){return x.name===name;});if(!t)return;
var keep={id:editingDevice.id,name:editingDevice.name,x:editingDevice.x,y:editingDevice.y,stateIds:editingDevice.stateIds};
editingDevice=Object.assign({},JSON.parse(JSON.stringify(t.data)),keep);fillDeviceModal();}
function openAddDeviceModal(fIdx){iconOpId++;var f=config.floors[fIdx];if(!f.layers||!f.layers.length){alert('Добавьте слой');return;}var lIdx=f.layers.findIndex(function(l){return l.id===currentLayerId;});if(lIdx<0)lIdx=0;
editingDevice={id:'dev_'+Date.now(),name:'',stateIds:[],objType:'switch',prefixes:[],postfixes:[],x:50,y:50,showValue:true,showName:true,locked:false};editingDevice.icon=defaultIcon('switch');
editingLayerRef={fIdx:fIdx,lIdx:lIdx};editingIsNew=true;sv('dmt','Новый объект');fillDeviceModal();$('deviceModal').classList.add('active');$('deviceModal').querySelector('.modal').scrollTop=0;}
function openEditDeviceModal(fIdx,lIdx,id){iconOpId++;var l=config.floors[fIdx].layers[lIdx];var d=l.devices.find(function(x){return x.id===id;});if(!d)return;editingDevice=JSON.parse(JSON.stringify(d));editingDevice.objType=normalizeType(d.objType);editingLayerRef={fIdx:fIdx,lIdx:lIdx};editingIsNew=false;sv('dmt','Объект: '+(d.name||''));fillDeviceModal();$('deviceModal').classList.add('active');$('deviceModal').querySelector('.modal').scrollTop=0;}
function fillDeviceModal(){var d=editingDevice,f=config.floors[editingLayerRef.fIdx];
sv('deviceName',d.name||'');sv('deviceObjType',normalizeType(d.objType));sv('deviceId',(d.stateIds&&d.stateIds[0])||'');sv('warnBelow',d.warnBelow!=null?d.warnBelow:'');sv('warnAbove',d.warnAbove!=null?d.warnAbove:'');
$('deviceLocked').checked=!!d.locked;
$('lockField').style.display=normalizeType(d.objType)==='switch'?'block':'none';
var ls=$('deviceLayer');ls.innerHTML='';f.layers.forEach(function(l,i){var o=document.createElement('option');o.value=l.id;o.textContent=l.name;if(i===editingLayerRef.lIdx)o.selected=true;ls.appendChild(o);});
fillTemplateSelect();
$('extraIdsContainer').innerHTML='';if(d.stateIds)for(var j=1;j<d.stateIds.length;j++)addExtraIdRow(d.stateIds[j]);
if(!d.icon)d.icon=defaultIcon(d.objType);if(!d.icon.slots)d.icon.slots=defaultSlots(d.objType);
sv('iconSize',d.icon.size||48);sv('iconOpacity',d.icon.opacity!=null?d.icon.opacity:1);
var vf=d.valueFont||{};$('vf-show').checked=d.showValue!==false;fillFont($('vf-family'),vf.family);fillWeight($('vf-weight'),vf.weight);sv('vf-size',vf.size||'12px');sv('vf-color',vf.color||'#ffffff');sv('vf-bg',vf.bgColor&&vf.bgColor!=='transparent'?vf.bgColor:'#000000');$('vf-nobg').checked=(vf.bgColor==='transparent'||!vf.bgColor);sv('vf-position',vf.position||'overlay');
var nf=d.nameFont||{};$('nf-show').checked=d.showName!==false;fillFont($('nf-family'),nf.family);fillWeight($('nf-weight'),nf.weight);sv('nf-size',nf.size||'12px');sv('nf-color',nf.color||'#ffffff');sv('nf-bg',nf.bgColor&&nf.bgColor!=='transparent'?nf.bgColor:'#000000');$('nf-nobg').checked=(nf.bgColor==='transparent'||!nf.bgColor);sv('nf-position',nf.position||'bottom');
sv('devicePrefixes',(d.prefixes||[]).join(','));sv('devicePostfixes',(d.postfixes||[]).join(','));
$('btnDel').style.display=editingIsNew?'none':'inline-block';onObjTypeChange();}
function buildIconUI(){var ic=editingDevice.icon,states=iconStates();var sh='';states.forEach(function(st){var slot=(ic.slots||{})[st.k];
sh+='<div class="sr"><div class="sl">'+st.l+'</div><div class="sp">'+previewSlot(slot)+'</div><button class="md-btn tonal small" onclick="openEmojiForSlot(\''+st.k+'\')">Emoji</button><button class="md-btn tonal small" onclick="openMfdForSlot(\''+st.k+'\')">MFD</button><button class="md-btn tonal small" onclick="openDiskForSlot(\''+st.k+'\')">📁 С диска</button></div>';});
$('iconSlots').innerHTML=sh;
['colBg','colIc','colBd'].forEach(function(cid,idx){var prop=['bg','color','border'][idx];var el=$(cid);el.style.gridTemplateColumns='repeat('+states.length+',1fr)';var h='';states.forEach(function(st){var v=(ic[prop]&&ic[prop][st.k])||(prop==='bg'?'#ffffff':defColor(st.k));h+='<div class="color-item"><input type="color" data-prop="'+prop+'" data-key="'+st.k+'" value="'+v+'"><span>'+st.l+'</span></div>';});el.innerHTML=h;});}
function onObjTypeChange(){var t=gv('deviceObjType');var val=isValue(t);$('thresholdFields').style.display=val?'block':'none';
$('lockField').style.display=normalizeType(t)==='switch'?'block':'none';
var d=editingDevice;if(!d.icon)d.icon=defaultIcon(t);var keys=val?['min','norm','max']:['on','off'];if(!d.icon.slots)d.icon.slots={};keys.forEach(function(k){if(!d.icon.slots[k])d.icon.slots[k]=defaultSlots(t)[k];});['bg','color','border'].forEach(function(p){if(!d.icon[p])d.icon[p]={};keys.forEach(function(k){if(!d.icon[p][k])d.icon[p][k]=(p==='bg'?'#ffffff':defColor(k));});});buildIconUI();}
function readDeviceFields(){var d=editingDevice;d.name=gv('deviceName');d.objType=gv('deviceObjType');
var main=gv('deviceId').trim();var ids=[];if(main)ids.push(main);document.querySelectorAll('.extra-id-input').forEach(function(i){var v=i.value;if(v!=='')ids.push(v);});d.stateIds=ids;
d.warnBelow=gv('warnBelow');d.warnAbove=gv('warnAbove');
d.locked=$('deviceLocked').checked;
d.showValue=$('vf-show').checked;d.showName=$('nf-show').checked;
d.valueFont={family:gv('vf-family'),weight:gv('vf-weight'),size:gv('vf-size'),color:gv('vf-color'),bgColor:$('vf-nobg').checked?'transparent':gv('vf-bg'),position:gv('vf-position')};
d.nameFont={family:gv('nf-family'),weight:gv('nf-weight'),size:gv('nf-size'),color:gv('nf-color'),bgColor:$('nf-nobg').checked?'transparent':gv('nf-bg'),position:gv('nf-position')};
d.prefixes=splitKeep(gv('devicePrefixes'));d.postfixes=splitKeep(gv('devicePostfixes'));}
function readIcon(){var ic=editingDevice.icon;ic.size=+gv('iconSize');ic.opacity=+gv('iconOpacity');document.querySelectorAll('#colBg input,#colIc input,#colBd input').forEach(function(inp){var p=inp.dataset.prop,k=inp.dataset.key;if(!ic[p])ic[p]={};ic[p][k]=inp.value;});}
function saveDevice(){readDeviceFields();readIcon();var d=editingDevice;if(!d.name){alert('Введите название');return;}
var f=config.floors[editingLayerRef.fIdx];var toIdx=f.layers.findIndex(function(l){return l.id===gv('deviceLayer');});if(toIdx<0)toIdx=editingLayerRef.lIdx;
if(editingIsNew)f.layers[toIdx].devices.push(d);else{var from=f.layers[editingLayerRef.lIdx];var i=from.devices.findIndex(function(x){return x.id===d.id;});if(i>=0)from.devices.splice(i,1);f.layers[toIdx].devices.push(d);}
closeDeviceModal();saveConfig();renderPlanMarkers(f,toIdx);}
function cancelDevice(){closeDeviceModal();}
function deleteDevice(){if(editingIsNew)return;if(!confirm('Удалить?'))return;config.floors[editingLayerRef.fIdx].layers[editingLayerRef.lIdx].devices=config.floors[editingLayerRef.fIdx].layers[editingLayerRef.lIdx].devices.filter(function(x){return x.id!==editingDevice.id;});closeDeviceModal();saveConfig();renderPlanMarkers(getCurrentFloor().floor,getCurrentFloor().idx);}
function closeDeviceModal(){iconOpId++;$('deviceModal').classList.remove('active');editingDevice=null;}
function addExtraIdRow(v){var c=$('extraIdsContainer');var r=document.createElement('div');r.className='er';r.innerHTML='<input type="text" class="extra-id-input" value="'+esc(v||'')+'"><button class="md-btn tonal small" onclick="openObjectTreeForExtra(this)">🔍</button><button class="md-btn danger small" onclick="this.parentNode.remove()">×</button>';c.appendChild(r);}
function setExtraIdValue(i,v){var r=document.querySelectorAll('.extra-id-input');if(r[i])r[i].value=v;}
function openObjectTreeForExtra(btn){var c=$('extraIdsContainer');openObjectTree('extra',Array.prototype.indexOf.call(c.children,btn.parentNode));}
function openEmojiForSlot(k){iconOpId++;slotTarget=k;var p=$('emojiPalette');var h='';for(var g in emojiGroups){h+='<div style="grid-column:1/-1;font-weight:500;color:var(--p)">'+g+'</div>';emojiGroups[g].forEach(function(e){h+='<div class="io" onclick="selectEmoji(\''+e+'\')"><div class="ipv">'+e+'</div></div>';});}p.innerHTML=h;$('emojiModal').classList.add('active');}
function selectEmoji(e){if(slotTarget==='__bar'){barIcon={kind:'emoji',value:e};updateBarIconPreview();closeEmojiModal();}else if(slotTarget&&editingDevice){if(!editingDevice.icon.slots)editingDevice.icon.slots={};editingDevice.icon.slots[slotTarget]={kind:'emoji',value:e};buildIconUI();closeEmojiModal();}}
function closeEmojiModal(){$('emojiModal').classList.remove('active');}
function openMfdForSlot(k){iconOpId++;slotTarget=k;openMfdPalette();}
function openDiskForSlot(k){iconOpId++;slotTarget=k;$('diskIconInput').click();}
function openMfdPalette(){CACHE_BUSTER='?v='+Date.now();$('mfdModal').classList.add('active');sv('mfdSearch','');if(!allMfdIcons)loadMfdIcons();else renderMfdPalette(allMfdIcons);}
function closeMfdModal(){$('mfdModal').classList.remove('active');}
function loadMfdIcons(){
var presPort=config?.presentationPort||8084;
fetch('http://'+location.hostname+':'+presPort+'/api/iobroker/icons').then(function(r){
return r.json();
}).then(function(data){
var icons=(data&&data.icons)||[];
allMfdIcons=icons;
mfdBaseUrl=data&&data.baseUrl?data.baseUrl:'/icons-mfd-png/';
renderPickerContent();
}).catch(function(){
allMfdIcons=[];
mfdBaseUrl='/icons-mfd-png/';
renderPickerContent();
});
}
function renderMfdPalette(icons){var s=gv('mfdSearch').toLowerCase().trim();var f=icons.filter(function(n){return!s||n.indexOf(s)!==-1;});var p=$('mfdPalette');if(!f.length){p.innerHTML='<div class="tl">Нет</div>';return;}var h='';f.forEach(function(n){var sn=safeMfdName(n);if(!sn)return;var u=mfdBaseUrl+sn+'.png'+CACHE_BUSTER;h+='<div class="io" onclick="selectMfd(\''+jsHtmlSafe(sn)+'\')"><div class="ipv"><span class="im" style="width:32px;height:32px;background-color:#000;-webkit-mask-image:url('+u+');mask-image:url('+u+');"></span></div><div class="in">'+esc(n)+'</div></div>';});p.innerHTML=h;}
function filterMfdPalette(){if(allMfdIcons)renderMfdPalette(allMfdIcons);}
function selectMfd(n){if(slotTarget==='__bar'){barIcon={kind:'mfd',value:n};updateBarIconPreview();closeMfdModal();}else if(slotTarget&&editingDevice){if(!editingDevice.icon.slots)editingDevice.icon.slots={};editingDevice.icon.slots[slotTarget]={kind:'mfd',value:n};buildIconUI();closeMfdModal();}}
$('diskIconInput').addEventListener('change',function(){var f=this.files[0];if(!f)return;var opId=++iconOpId;var opSlotTarget=slotTarget;var opDevice=editingDevice;var r=new FileReader();r.onerror=function(){if(opId!==iconOpId)return;showDebug('Ошибка чтения файла');};r.onload=function(e){if(opId!==iconOpId)return;if(slotTarget!==opSlotTarget)return;var fileName='icon_'+Date.now()+'.png';var base64=e.target.result.split(',')[1];socketWriteFile64('floorplan-visualizer',fileName,base64).then(function(){if(opId!==iconOpId)return;if(slotTarget!==opSlotTarget)return;if(!opDevice||editingDevice!==opDevice)return;var iconUrl='/floorplan-visualizer/'+fileName;if(slotTarget==='__bar'){barIcon={kind:'url',value:iconUrl};updateBarIconPreview();}else if(slotTarget&&editingDevice){if(!editingDevice.icon.slots)editingDevice.icon.slots={};editingDevice.icon.slots[slotTarget]={kind:'url',value:iconUrl};buildIconUI();}}).catch(function(){if(opId!==iconOpId)return;showDebug('Ошибка сохранения файла');});};r.readAsDataURL(f);this.value=''});
$('barIconInput').addEventListener('change',function(){var f=this.files[0];if(!f)return;var opId=++iconOpId;var opSlotTarget=slotTarget;var r=new FileReader();r.onerror=function(){if(opId!==iconOpId)return;showDebug('Ошибка чтения файла');};r.onload=function(e){if(opId!==iconOpId)return;if(slotTarget!==opSlotTarget)return;var fileName='baricon_'+Date.now()+'.png';var base64=e.target.result.split(',')[1];socketWriteFile64('floorplan-visualizer',fileName,base64).then(function(){if(opId!==iconOpId)return;if(slotTarget!==opSlotTarget)return;barIcon={kind:'url',value:'/floorplan-visualizer/'+fileName};updateBarIconPreview();}).catch(function(){if(opId!==iconOpId)return;showDebug('Ошибка сохранения файла');});};r.readAsDataURL(f);this.value=''});
$('floorEditImageInput').addEventListener('change',function(){handleFloorEditImage(this);});
/**
 * Строит дерево объектов ioBroker по сегментам идентификаторов.
 * Для каждого объекта проходит по сегментам obj.id, разделённым точками,
 * создаёт отсутствующие промежуточные узлы и записывает исходный объект в leaf конечного узла.
 * Исходные объекты используются как значения leaf, не копируются.
 * При совпадающих ID значение leaf перезаписывается последним объектом.
 * @param o массив объектов с идентификаторами id
 * @returns корневой узел дерева
 */
function buildIoBrokerTree(o){var r={children:{},leaf:null};o.forEach(function(obj){var p=obj.id.split('.');var n=r;for(var i=0;i<p.length;i++){var k=p[i];if(!n.children[k])n.children[k]={children:{},leaf:null};n=n.children[k];if(i===p.length-1)n.leaf=obj;}});return r;}
/**
 * Рекурсивно считает количество листьев в дереве объектов.
 * Узел с непустым leaf считается за один, плюс рекурсивный подсчёт дочерних узлов.
 * @param n узел дерева
 * @returns количество листьев
 */
function countLeaves(n){var c=n.leaf?1:0;for(var k in n.children)c+=countLeaves(n.children[k]);return c;}
/**
 * Возвращает экранированные метаданные узла (room, func) в скобках.
 * Для отсутствующего объекта возвращает пустую строку.
 * @param o объект узла дерева
 * @returns строка с метаданными или пустая строка
 */
function nodeMeta(o){if(!o)return'';var a=[esc(o.room),esc(o.func)].filter(Boolean);return a.length?' ('+a.join(', ')+')':'';}
/**
 * Проверяет вхождение строки фильтра в идентификатор или имя объекта.
 * При пустом фильтре возвращает true. Сравнение регистронезависимое.
 * @param o объект для проверки
 * @param f строка фильтра
 * @returns true если совпадение найдено, иначе false
 */
function matchesLeaf(o,f){if(!f)return true;var fl=f.toLowerCase();return o.id.toLowerCase().indexOf(fl)!==-1||(o.name&&String(o.name).toLowerCase().indexOf(fl)!==-1);}
function computeAutoExpand(n,p,f,set){var any=false;for(var k in n.children){var c=n.children[k];var cp=p?p+'.'+k:k;var self=c.leaf&&matchesLeaf(c.leaf,f);var d=computeAutoExpand(c,cp,f,set);if(self||d){set.add(p);any=true;}}return any;}
function buildTreeHtml(n,p,depth,set,cur){var h='';var ks=Object.keys(n.children).sort();for(var i=0;i<ks.length;i++){var k=ks[i];var c=n.children[k];var cp=p?p+'.'+k:k;var br=Object.keys(c.children).length>0;
if(c.leaf&&!br){var sel=cur&&c.leaf.id===cur;h+='<div class="tn'+(sel?' sel':'')+'" style="padding-left:'+(depth*16+10)+'px" onclick="selectObject(\''+jsHtmlSafe(c.leaf.id)+'\')"><span>• '+esc(c.leaf.name||k)+'<span class="tm">'+nodeMeta(c.leaf)+'</span></span><span class="ti">'+esc(c.leaf.id)+'</span></div>';}
if(br){var ex=set.has(cp);var meta=c.leaf?nodeMeta(c.leaf):'';h+='<div class="tree-branch"><div class="tbh" style="padding-left:'+(depth*16+10)+'px" onclick="toggleBranchPath(\''+jsHtmlSafe(cp)+'\')"><span class="bt">'+(ex?'▼':'▶')+'</span><span class="bn">📁 '+esc(k)+'</span><span class="bc">('+countLeaves(c)+')</span>'+(meta?'<span class="tm">'+meta+'</span>':'')+'</div>'+(ex?'<div>'+buildTreeHtml(c,cp,depth+1,set,cur)+'</div>':'')+'</div>';}}return h;}
function getTreeCurrentId(){if(!objectTreeContext)return null;if(objectTreeContext.target==='main')return gv('deviceId').trim();var r=document.querySelectorAll('.extra-id-input');if(r[objectTreeContext.extraIndex])return r[objectTreeContext.extraIndex].value.trim();return null;}
function renderObjectTree(){if(!ioBrokerTree)return;var f=gv('treeSearch');var cur=getTreeCurrentId();var set;if(f&&f.trim()){set=new Set();computeAutoExpand(ioBrokerTree,'',f,set);}else set=expandedPaths;var c=$('objectTree');c.innerHTML=buildTreeHtml(ioBrokerTree,'',0,set,cur)||'<div class="tl">Нет</div>';if(cur){var el=c.querySelector('.sel');if(el)setTimeout(function(){el.scrollIntoView({block:'center'});},50);}}
function toggleBranchPath(p){if(expandedPaths.has(p))expandedPaths.delete(p);else expandedPaths.add(p);renderObjectTree();}
function collectAllPaths(n,p,set){for(var k in n.children){var c=n.children[k];var cp=p?p+'.'+k:k;if(Object.keys(c.children).length>0){set.add(cp);collectAllPaths(c,cp,set);}}}
function expandAllBranches(){if(ioBrokerTree){collectAllPaths(ioBrokerTree,'',expandedPaths);renderObjectTree();}}
function collapseAllBranches(){expandedPaths.clear();renderObjectTree();}
function expandPathTo(id){var p=id.split('.');var a='';for(var i=0;i<p.length-1;i++){a=a?a+'.'+p[i]:p[i];expandedPaths.add(a);}}
function openObjectTree(t,i){objectTreeContext={target:t,extraIndex:i};allIoBrokerObjects=null;ioBrokerTree=null;$('treeModal').classList.add('active');sv('treeSearch','');var cur=getTreeCurrentId();if(cur)expandPathTo(cur);else expandedPaths.clear();loadIoBrokerObjects();}
function closeTreeModal(){$('treeModal').classList.remove('active');objectTreeContext=null;}
function loadIoBrokerObjects(){var calls=[socketCall('getObjectView','system','state',{startkey:'',endkey:'\uFFFF'})];['device','channel'].forEach(function(t){calls.push(socketCall('getObjectView','system',t,{startkey:'',endkey:'\uFFFF'}).catch(function(){return{rows:[]};}));});Promise.all(calls).then(function(results){var all=[];results.forEach(function(d){var rows=d.rows||[];rows.forEach(function(r){var o=r.value||{};o.id=o.id||r.id||o._id||'';o.name=o.name||(o.common&&o.common.name)||'';all.push(o);});});allIoBrokerObjects=all;socketCall('getObjectView','system','enum',{startkey:'',endkey:'\uFFFF'}).then(function(ed){var erows=ed.rows||[];var rooms={},funcs={};erows.forEach(function(re){var e=re.value||{};var eid=e._id||e.id||re.id||'';if(eid.indexOf('enum.rooms.')===0)rooms[eid]=e;else if(eid.indexOf('enum.functions.')===0)funcs[eid]=e;});allIoBrokerObjects.forEach(function(o){o.room=enumMatch(rooms,o.id);o.func=enumMatch(funcs,o.id);});ioBrokerTree=buildIoBrokerTree(allIoBrokerObjects);renderObjectTree();}).catch(function(){ioBrokerTree=buildIoBrokerTree(allIoBrokerObjects);renderObjectTree();});}).catch(function(){$('objectTree').innerHTML='<div class="tl">Ошибка</div>';});}
/**
 * Ищет перечисления, в которых id является участником или дочерним объектом участника.
 * Перебирает значения объекта list, пропускает записи без common.members.
 * Считает совпадением точное равенство id === member или принадлежность к ветви member + '.'.
 * Возвращает имена совпавших перечислений через ', '.
 * @param list объект перечислений с common.members и, возможно, common.name
 * @param id идентификатор объекта ioBroker
 * @returns строка с именами совпавших перечислений либо пустая строка
 */
function enumMatch(list,id){if(!list)return'';var names=[];for(var k in list){var e=list[k];if(!e||!e.common||!e.common.members)continue;if(e.common.members.some(function(x){return id===x||id.indexOf(x+'.')===0;}))names.push(typeof e.common.name==='object'?(e.common.name.ru||e.common.name.en||e.common.name.de||k):(e.common.name||k));}return names.join(', ');}
function filterTree(){renderObjectTree();}
function selectObject(id){if(!objectTreeContext)return;if(objectTreeContext.target==='main')sv('deviceId',id);else setExtraIdValue(objectTreeContext.extraIndex,id);closeTreeModal();}
window.addFloor=addFloor;window.removeFloor=removeFloor;window.selectFloor=selectFloor;window.selectLayer=selectLayer;window.addLayer=addLayer;window.removeLayer=removeLayer;window.renameLayer=renameLayer;window.moveFloor=moveFloor;window.moveLayer=moveLayer;window.openPreview=openPreview;
window.openFloorIconModal=openFloorIconModal;window.openLayerIconModal=openLayerIconModal;window.closeIconPicker=closeIconPicker;window.switchPickerTab=switchPickerTab;window.clearPickerIcon=clearPickerIcon;window.pickPickerEmoji=pickPickerEmoji;window.pickPickerMfd=pickPickerMfd;window.filterPickerMfd=filterPickerMfd;
window.openFloorEditModal=openFloorEditModal;window.closeFloorEditModal=closeFloorEditModal;window.saveFloorEdit=saveFloorEdit;window.handleFloorEditImage=handleFloorEditImage;window.openFloorIconFromEditor=openFloorIconFromEditor;window.openLayerEditModal=openLayerEditModal;window.closeLayerEditModal=closeLayerEditModal;window.saveLayerEdit=saveLayerEdit;window.openLayerIconFromEditor=openLayerIconFromEditor;
window.openSettingsModal=openSettingsModal;window.closeSettingsModal=closeSettingsModal;window.fillBarFields=fillBarFields;window.saveSettingsModal=saveSettingsModal;window.openBarDisk=openBarDisk;window.openBarMfd=openBarMfd;window.clearBarIcon=clearBarIcon;
window.openAddDeviceModal=openAddDeviceModal;window.openEditDeviceModal=openEditDeviceModal;window.saveDevice=saveDevice;window.cancelDevice=cancelDevice;window.deleteDevice=deleteDevice;window.onObjTypeChange=onObjTypeChange;window.addExtraIdRow=addExtraIdRow;window.openObjectTreeForExtra=openObjectTreeForExtra;
window.saveTemplate=saveTemplate;window.applyTemplate=applyTemplate;
window.openObjectTree=openObjectTree;window.closeTreeModal=closeTreeModal;window.selectObject=selectObject;window.filterTree=filterTree;window.expandAllBranches=expandAllBranches;window.collapseAllBranches=collapseAllBranches;
window.openEmojiForSlot=openEmojiForSlot;window.selectEmoji=selectEmoji;window.closeEmojiModal=closeEmojiModal;window.openMfdForSlot=openMfdForSlot;window.selectMfd=selectMfd;window.closeMfdModal=closeMfdModal;window.filterMfdPalette=filterMfdPalette;window.openDiskForSlot=openDiskForSlot;
window.handleMarkerClick=handleMarkerClick;window.clearSelection=clearSelection;window.alignLeft=alignLeft;window.alignRight=alignRight;window.alignCenterH=alignCenterH;window.alignTop=alignTop;window.alignBottom=alignBottom;window.alignCenterV=alignCenterV;window.distributeH=distributeH;window.distributeV=distributeV;window.handlePlanClick=handlePlanClick;
window.deleteAllGuides=deleteAllGuides;window.handlePlanContextMenu=handlePlanContextMenu;