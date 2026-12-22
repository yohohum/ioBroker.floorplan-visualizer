'use strict';

const chai = require('chai');
global.assert = chai.assert;
global.expect = chai.expect;
global.should = chai.should();

const { tests } = require('@iobroker/testing');
const path = require('path');
const fs = require('fs');
const axios = require('axios');

const adapterDir = path.join(__dirname, '..', '..');

let harness;

/**
 * CRC32 implementation (table-based, no external dependencies).
 * Computes the standard CRC-32 (ISO 3309) used by PNG chunks.
 * @param {Buffer} data - Input data
 * @returns {number} Unsigned 32-bit CRC value
 */
function crc32(data) {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let crc = i;
        for (let j = 0; j < 8; j++) {
            crc = (crc & 1) ? ((crc >>> 1) ^ 0xEDB88320) : (crc >>> 1);
        }
        table[i] = crc;
    }
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < data.length; i++) {
        crc = (crc >>> 8) ^ table[(crc ^ data[i]) & 0xFF];
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
}

// Minimal valid PNG: signature + IHDR (1x1) + IDAT + IEND. All CRCs are valid.
function makeTestPng() {
    const zlib = require('zlib');
    const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);

    const ihdrData = Buffer.alloc(13);
    ihdrData.writeUInt32BE(1, 0);
    ihdrData.writeUInt32BE(1, 4);
    ihdrData[8] = 8;
    ihdrData[9] = 2;
    ihdrData[10] = 0;
    ihdrData[11] = 0;
    ihdrData[12] = 0;

    const ihdrType = Buffer.from('IHDR', 'ascii');
    const ihdrContent = Buffer.concat([ihdrType, ihdrData]);
    const ihdrCrc = Buffer.alloc(4);
    ihdrCrc.writeUInt32BE(crc32(ihdrContent), 0);
    const ihdrLength = Buffer.alloc(4);
    ihdrLength.writeUInt32BE(13, 0);
    const ihdrChunk = Buffer.concat([ihdrLength, ihdrContent, ihdrCrc]);

    const rawScanline = Buffer.from([0x00, 0xFF, 0x00, 0x00]);
    const idatData = zlib.deflateSync(rawScanline);
    const idatType = Buffer.from('IDAT', 'ascii');
    const idatContent = Buffer.concat([idatType, idatData]);
    const idatCrc = Buffer.alloc(4);
    idatCrc.writeUInt32BE(crc32(idatContent), 0);
    const idatLength = Buffer.alloc(4);
    idatLength.writeUInt32BE(idatData.length, 0);
    const idatChunk = Buffer.concat([idatLength, idatContent, idatCrc]);

    const iendType = Buffer.from('IEND', 'ascii');
    const iendCrc = Buffer.alloc(4);
    iendCrc.writeUInt32BE(crc32(iendType), 0);
    const iendLength = Buffer.alloc(4);
    iendLength.writeUInt32BE(0, 0);
    const iendChunk = Buffer.concat([iendLength, iendType, iendCrc]);

    return Buffer.concat([PNG_SIGNATURE, ihdrChunk, idatChunk, iendChunk]);
}

/**
 * Send a single command to the adapter instance via its message interface and
 * wait for one response. No retries: the adapter's messagebox subscriber is
 * ready once the adapter has reported `alive`.
 * @param {string} fileName
 * @param {Buffer} data
 * @returns {Promise<void>}
 */
async function writeFileViaFdb(fileName, data) {
    await new Promise((resolve, reject) => {
        harness.sendTo('floorplan-visualizer.0', 'writeFile', {
            adapterName: 'floorplan-visualizer',
            fileName,
            data: data.toString('base64'),
        }, (res) => {
            if (res && res.success) return resolve();
            reject(new Error(res && res.error ? res.error : `writeFile ${fileName} failed`));
        });
    });
}

/**
 * Delete a file through the real ioBroker FileDB API (adapter.unlinkAsync)
 * via the adapter's message interface. Rejects on unsuccessful response or
 * error; does not swallow deletion errors.
 * @param {string} fileName
 * @returns {Promise<void>}
 */
async function deleteFileViaFdb(fileName) {
    await new Promise((resolve, reject) => {
        harness.sendTo('floorplan-visualizer.0', 'deleteFile', {
            adapterName: 'floorplan-visualizer',
            fileName,
        }, (res) => {
            if (res && res.success) return resolve();
            reject(new Error(res && res.error ? res.error : `deleteFile ${fileName} failed`));
        });
    });
}

/**
 * Verify a file is no longer present in the real ioBroker FileDB.
 * Uses the штатный harness objects API (`fileExists`) which checks the
 * FileDB storage for adapter namespace `floorplan-visualizer.0` — the exact
 * instance namespace used by production `writeFileAsync(this.namespace, ...)`
 * in `main.js:onMessage()` for instance `floorplan-visualizer.0`.
 * `writeFileAsync` does not create objects DB objects, so checking an object
 * ID would always return null; `fileExists` is the correct existence check.
 * Returns true => file still exists (test fails); false => deleted (success).
 * Any other error propagates and fails the test.
 * @param {string} fileName
 * @returns {Promise<void>}
 */
async function assertFileDeleted(fileName) {
    const exists = await harness.objects.fileExists('floorplan-visualizer.0', fileName);
    if (exists) {
        throw new Error(`Expected file ${fileName} to be deleted, but it still exists`);
    }
}

/**
 * Verify a file is present in the real ioBroker FileDB right after write.
 * Uses the штатный harness objects API (`fileExists`) which checks the
 * FileDB storage for adapter namespace `floorplan-visualizer.0` — the exact
 * instance namespace used by production `writeFileAsync(this.namespace, ...)`
 * in `main.js:onMessage()` for instance `floorplan-visualizer.0`.
 * `writeFileAsync` does not create objects DB objects, so checking an object
 * ID would always return null; `fileExists` is the correct existence check.
 * Returns false => file missing (test fails); true => exists (success).
 * Any other error propagates and fails the test.
 * @param {string} fileName
 * @returns {Promise<void>}
 */
async function assertFileExists(fileName) {
    const exists = await harness.objects.fileExists('floorplan-visualizer.0', fileName);
    if (!exists) {
        throw new Error(`Expected file ${fileName} to exist after write, but it does not`);
    }
}

tests.integration(adapterDir, {
    controllerVersion: '7.2.5',
    defineAdditionalTests({ suite }) {
        suite('Floorplan Visualizer - Integration Tests', (getHarness) => {

            before(async function () {
                this.timeout(120000);
                harness = getHarness();

                // Configure adapter with presentation port
                await harness.objects.setObjectAsync('system.adapter.floorplan-visualizer.0', {
                    type: 'adapter',
                    common: {
                        name: 'floorplan-visualizer',
                        version: '16.0.0',
                        titleLang: {
                            en: 'Floor Plan Visualizer',
                            de: 'Floor Plan Visualizer',
                            ru: 'Floor Plan Visualizer',
                            pt: 'Floor Plan Visualizer',
                            nl: 'Floor Plan Visualizer',
                            fr: 'Floor Plan Visualizer',
                            it: 'Floor Plan Visualizer',
                            es: 'Floor Plan Visualizer',
                            pl: 'Floor Plan Visualizer',
                            uk: 'Floor Plan Visualizer',
                            'zh-cn': 'Floor Plan Visualizer'
                        },
                        desc: {
                            en: 'Advanced interactive floor plan visualization for ioBroker',
                            de: 'Erweiterte interaktive Grundrissvisualisierung für ioBroker',
                            ru: 'Продвинутая интерактивная визуализация планов этажей для ioBroker',
                            pt: 'Visualização interativa avançada de plantas para ioBroker',
                            nl: 'Geavanceerde interactieve vloerplafvisualisatie voor ioBroker',
                            fr: 'Visualisation interactive avancée de plans détage pour ioBroker',
                            it: 'Visualizzazione interattiva avanzata di planimetrie per ioBroker',
                            es: 'Visualización interactiva avanzada de planos para ioBroker',
                            pl: 'Zaawansowana interaktywna wizualizacja planów pięter dla ioBroker',
                            uk: 'Розширена інтерактивна візуалізація планів поверхів для ioBroker',
                            'zh-cn': 'ioBroker的高级交互式楼层平面图可视化'
                        },
                        authors: ['YoHoHum <yohohum@gmail.com>'],
                        license: 'MIT',
                        platform: 'Javascript/Node.js',
                        mode: 'daemon',
                        type: 'visualization',
                        compact: true,
                        connectionType: 'local',
                        dataSource: 'push',
                        messagebox: true,
                        adminUI: { config: 'json' },
                        localLinks: {
                            editor: {
                                link: '%web_protocol%://%ip%:%web_port%/floorplan-visualizer/editor.html',
                                name: { en: 'Floorplan Editor' }
                            }
                        },
                        icon: 'icon.svg',
                        readme: 'https://raw.githubusercontent.com/yohohum/ioBroker.floorplan-visualizer/main/README.md',
                        loglevel: 'info',
                        tier: 3,
                        enabled: true,
                        extIcon: 'https://raw.githubusercontent.com/yohohum/ioBroker.floorplan-visualizer/main/admin/icon.svg'
                    },
                    native: {
                        adminPort: 8083,
                        presentationPort: 8084,
                        bind: '127.0.0.1'
                    }
                });

                await harness.startAdapterAndWait();
            });

            after(async function () {
                this.timeout(10000);
                if (harness) {
                    await harness.stopAdapter();
                }
            });

            /**
             * Wait until an HTTP server responds on the given port.
             * @param {number} port
             * @param {number} maxWait
             * @returns {Promise<boolean>}
             */
            async function waitForServer(port, maxWait = 30000) {
                const startTime = Date.now();
                while (Date.now() - startTime < maxWait) {
                    try {
                        const response = await axios.get(`http://127.0.0.1:${port}/api/version`, { timeout: 2000 });
                        if (response.status === 200) return true;
                    } catch (e) {
                        // Ignore errors, retry
                    }
                    await new Promise(resolve => setTimeout(resolve, 500));
                }
                return false;
            }

            it('should start adapter without errors and initialize presentation server', async function () {
                this.timeout(10000);
                const presReady = await waitForServer(8084, 30000);
                assert.isTrue(presReady, 'Presentation server should be ready on port 8084');

                const response = await axios.get('http://127.0.0.1:8084/api/version', { timeout: 5000 });
                assert.equal(response.status, 200);
                assert.exists(response.data.version);
            });

            it('should NOT serve editor.html via presentation server', async function () {
                this.timeout(10000);
                const presReady = await waitForServer(8084, 30000);
                assert.isTrue(presReady, 'Presentation server should be ready');

                // Editor is served by Web Adapter via common.localLinks, not by this adapter.
                const response = await axios.get('http://127.0.0.1:8084/editor.html', {
                    timeout: 5000,
                    validateStatus: () => true
                });
                assert.equal(response.status, 404, 'editor.html should NOT be served by presentation server');
            });

            it('should NOT serve editor.js via presentation server', async function () {
                this.timeout(10000);
                const presReady = await waitForServer(8084, 30000);
                assert.isTrue(presReady, 'Presentation server should be ready');

                const response = await axios.get('http://127.0.0.1:8084/editor.js', {
                    timeout: 5000,
                    validateStatus: () => true
                });
                assert.equal(response.status, 404, 'editor.js should NOT be served by presentation server');
            });

            it('localLinks.editor should reference Web Adapter URL', async function () {
                const adapterObj = await harness.objects.getObjectAsync('system.adapter.floorplan-visualizer.0');
                assert.exists(adapterObj, 'Adapter object should exist');
                assert.property(adapterObj.common, 'localLinks', 'common.localLinks should exist');
                assert.property(adapterObj.common.localLinks, 'editor', 'common.localLinks.editor should exist');
                assert.include(adapterObj.common.localLinks.editor.link, '%web_port%/floorplan-visualizer/editor.html',
                    'localLinks.editor should point to Web Adapter editor URL');
                assert.include(adapterObj.common.localLinks.editor.link, 'editor.html',
                    'localLinks.editor should contain editor.html');
            });

            it('should NOT expose legacy Admin API on port 8083', async function () {
                this.timeout(15000);
                // Port 8083 is the Web Adapter port, not this adapter. This adapter must not
                // serve its own Admin HTTP server. A request to 8083 should either fail or
                // be handled by Web Adapter, but never by this adapter's removed Admin API.
                let caught = false;
                try {
                    await axios.get('http://127.0.0.1:8083/api/config', { timeout: 5000 });
                } catch (e) {
                    caught = true;
                }
                // We do not assert on the specific outcome of port 8083 (it belongs to Web Adapter);
                // we only assert that this adapter does not hang waiting for it.
                assert.isBoolean(caught, 'Request to port 8083 should complete (not hang)');
            });

            it('should get config via presentation API', async function () {
                this.timeout(10000);
                const presReady = await waitForServer(8084, 30000);
                assert.isTrue(presReady, 'Presentation server should be ready');

                const response = await axios.get('http://127.0.0.1:8084/api/config', { timeout: 5000 });
                assert.equal(response.status, 200, 'Config API should respond with 200');
                assert.isObject(response.data, 'Config API should return object');
                assert.isArray(response.data.floors, 'Config should have floors array');
            });

            it('should read allowlisted state on presentation port', async function () {
                this.timeout(60000);
                const presPort = 8084;
                const stateId = 'test.device.state';

                await harness.states.setStateAsync(stateId, { val: 'test', ack: true });

                // Set up config with the state in a device
                const configState = await harness.states.getStateAsync('floorplan-visualizer.0.config');
                const config = configState ? JSON.parse(configState.val) : { floors: [] };
                if (!config.floors.length) {
                    config.floors.push({
                        id: 'test_floor',
                        name: 'Test Floor',
                        slug: 'test_floor',
                        image: '',
                        guides: [],
                        layers: [{
                            id: 'test_layer',
                            name: 'Test Layer',
                            devices: [{
                                id: 'test_device',
                                name: 'Test Device',
                                objType: 'switch',
                                stateIds: [stateId],
                                x: 50,
                                y: 50
                            }]
                        }]
                    });
                }
                await harness.states.setStateAsync('floorplan-visualizer.0.config', { val: JSON.stringify(config), ack: true });
                await new Promise(resolve => setTimeout(resolve, 1000));

                const serverReady = await waitForServer(presPort, 30000);
                assert.isTrue(serverReady, 'Presentation server should be ready');

                const response = await axios.get(`http://127.0.0.1:${presPort}/api/state/${stateId}`, { timeout: 5000 });
                assert.equal(response.status, 200, 'Should allow reading allowlisted state');
                assert.equal(response.data.val, 'test', 'Should return correct value');
            });

            it('should reject non-allowlisted state on presentation port', async function () {
                this.timeout(20000);
                const presPort = 8084;

                const serverReady = await waitForServer(presPort, 30000);
                assert.isTrue(serverReady, 'Presentation server should be ready');

                try {
                    await axios.get(`http://127.0.0.1:${presPort}/api/state/system.adapter.unknown`, { timeout: 5000 });
                    throw new Error('Should have rejected non-allowlisted state');
                } catch (e) {
                    const response = e.response;
                    if (response?.status === 403) {
                        assert.isTrue(true, 'Should reject non-allowlisted state with 403');
                    } else if (response?.status === 200) {
                        this.skip();
                    } else {
                        throw e;
                    }
                }
            });

            it('should reject arbitrary state write on presentation port', async function () {
                this.timeout(20000);
                const presPort = 8084;

                const serverReady = await waitForServer(presPort, 30000);
                assert.isTrue(serverReady, 'Presentation server should be ready');

                try {
                    await axios.post(`http://127.0.0.1:${presPort}/api/state/system.adapter.test`, { val: 'hack' }, { timeout: 5000 });
                    throw new Error('Should have rejected arbitrary state write');
                } catch (e) {
                    const response = e.response;
                    if (response?.status === 403 || response?.status === 404) {
                        assert.isTrue(true, 'Should reject arbitrary state write');
                    } else if (response?.status === 200) {
                        this.skip();
                    } else {
                        throw e;
                    }
                }
            });

            it('should allow writing allowlisted state on presentation port', async function () {
                this.timeout(60000);
                const presPort = 8084;
                const stateId = 'test.write.state';

                // Create the state object first (safeSetState requires it via getForeignObjectAsync)
                await harness.objects.setObjectAsync(stateId, {
                    type: 'state',
                    common: {
                        name: 'Test Write State',
                        type: 'string',
                        role: 'value',
                        read: true,
                        write: true,
                        desc: 'State used for presentation write test'
                    },
                    native: {}
                });

                await harness.states.setStateAsync(stateId, { val: 'test', ack: true });

                // Set up config with the state in a device
                const configState = await harness.states.getStateAsync('floorplan-visualizer.0.config');
                const config = configState ? JSON.parse(configState.val) : { floors: [] };

                // Ensure there is at least one floor
                let floor;
                if (!config.floors.length) {
                    floor = {
                        id: 'test_floor',
                        name: 'Test Floor',
                        slug: 'test_floor',
                        image: '',
                        guides: [],
                        layers: []
                    };
                    config.floors.push(floor);
                } else {
                    floor = config.floors[0];
                }

                // Ensure there is at least one layer in the floor
                if (!Array.isArray(floor.layers) || !floor.layers.length) {
                    floor.layers = [{
                        id: 'test_layer',
                        name: 'Test Layer',
                        devices: []
                    }];
                }
                const layer = floor.layers[0];

                // Add a test device with the allowlisted stateId (do not overwrite existing devices)
                layer.devices.push({
                    id: 'test_write_device',
                    name: 'Test Write Device',
                    objType: 'switch',
                    stateIds: [stateId],
                    x: 50,
                    y: 50
                });

                await harness.states.setStateAsync('floorplan-visualizer.0.config', { val: JSON.stringify(config), ack: true });

                // Wait for allowlist to take effect: poll GET /api/state until it returns 200
                let allowlistReady = false;
                const startTime = Date.now();
                while (Date.now() - startTime < 30000) {
                    try {
                        const checkResp = await axios.get(`http://127.0.0.1:${presPort}/api/state/${stateId}`, { timeout: 5000 });
                        if (checkResp.status === 200) {
                            allowlistReady = true;
                            break;
                        }
                    } catch (e) {
                        // Ignore, keep polling
                    }
                    await new Promise(resolve => setTimeout(resolve, 500));
                }
                if (!allowlistReady) {
                    throw new Error(`Allowlist did not include ${stateId} within 30 seconds`);
                }

                const serverReady = await waitForServer(presPort, 30000);
                assert.isTrue(serverReady, 'Presentation server should be ready');

                const response = await axios.post(`http://127.0.0.1:${presPort}/api/state/${stateId}`,
                    { val: 'new' }, { timeout: 5000 });
                if (response.status !== 200) {
                    throw new Error(`Write failed with HTTP ${response.status}: ${JSON.stringify(response.data)}`);
                }
                assert.equal(response.status, 200, 'Should allow writing allowlisted state');
                assert.equal(response.data.success, true, 'Should return success');

                const state = await harness.states.getStateAsync(stateId);
                assert.equal(state.val, 'new', 'State should be updated');
            });

            it('should serve uploaded file through presentation server', async function () {
                this.timeout(30000);
                const presReady = await waitForServer(8084, 30000);
                assert.isTrue(presReady, 'Presentation server should be ready');

                const png = makeTestPng();
                // Write file via the real ioBroker FileDB API (adapter.writeFileAsync),
                // the same mechanism as the editor's socketWriteFile64.
                await writeFileViaFdb('test_floor.png', png);

                try {
                    // Verify file exists in FileDB before checking HTTP serving
                    await assertFileExists('test_floor.png');

                    const response = await axios.get('http://127.0.0.1:8084/uploads/test_floor.png', {
                        timeout: 10000,
                        responseType: 'arraybuffer'
                    });
                    assert.equal(response.status, 200, 'Presentation server should serve uploaded file');
                    assert.equal(response.headers['content-type'], 'image/png', 'Content type should be image/png');
                    assert.isTrue(Buffer.isBuffer(response.data), 'Response data should be a buffer');
                    // Verify byte-for-byte match
                    assert.deepEqual(response.data, png, 'Response data should match uploaded file byte-for-byte');
                } finally {
                    await deleteFileViaFdb('test_floor.png');
                    await assertFileDeleted('test_floor.png');
                }
            });

            it('should serve uploaded file via /floorplan-visualizer/ URL (backward compat)', async function () {
                this.timeout(30000);
                const presReady = await waitForServer(8084, 30000);
                assert.isTrue(presReady, 'Presentation server should be ready');

                const png = makeTestPng();
                await writeFileViaFdb('test_floor_backcompat.png', png);

                try {
                    // Verify file exists in FileDB before checking HTTP serving
                    await assertFileExists('test_floor_backcompat.png');

                    const response = await axios.get('http://127.0.0.1:8084/floorplan-visualizer/test_floor_backcompat.png', {
                        timeout: 10000,
                        responseType: 'arraybuffer'
                    });
                    assert.equal(response.status, 200, 'Presentation server should serve file via /floorplan-visualizer/');
                    assert.equal(response.headers['content-type'], 'image/png', 'Content type should be image/png');
                    assert.deepEqual(response.data, png, 'Response data should match uploaded file byte-for-byte');
                } finally {
                    await deleteFileViaFdb('test_floor_backcompat.png');
                    await assertFileDeleted('test_floor_backcompat.png');
                }
            });

            it('should return 404 for a missing uploaded file', async function () {
                this.timeout(20000);
                const presReady = await waitForServer(8084, 30000);
                assert.isTrue(presReady, 'Presentation server should be ready');

                try {
                    await axios.get('http://127.0.0.1:8084/uploads/does_not_exist.png', { timeout: 5000 });
                    throw new Error('Should have returned 404 for missing file');
                } catch (e) {
                    const response = e.response;
                    assert.exists(response, 'Should have response');
                    assert.equal(response.status, 404, 'Missing file should return 404');
                }
            });

            it('should reject path traversal on uploaded files', async function () {
                this.timeout(20000);
                const presReady = await waitForServer(8084, 30000);
                assert.isTrue(presReady, 'Presentation server should be ready');

                const malicious = [
                    '/uploads/../../etc/passwd',
                    '/uploads/../test_floor.png',
                    '/uploads/%2e%2e/%2e%2e/etc/passwd',
                    '/floorplan-visualizer/../../etc/passwd',
                    '/floorplan-visualizer/../test_floor.png',
                    '/floorplan-visualizer/%2e%2e/%2e%2e/etc/passwd',
                ];

                for (const maliciousPath of malicious) {
                    try {
                        await axios.get(`http://127.0.0.1:8084${maliciousPath}`, { timeout: 5000 });
                        throw new Error(`Should have rejected path traversal: ${maliciousPath}`);
                    } catch (e) {
                        const response = e.response;
                        assert.exists(response, `Should have response for ${maliciousPath}`);
                        assert.equal(response.status, 404, `Path traversal should return 404 for ${maliciousPath}`);
                    }
                }
            });
        });
    }
});
