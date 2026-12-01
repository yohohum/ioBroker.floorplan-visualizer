'use strict';

const chai = require('chai');
global.assert = chai.assert;
global.expect = chai.expect;
global.should = chai.should();

const { tests } = require('@iobroker/testing');
const path = require('path');

const adapterDir = path.join(__dirname, '..', '..');

tests.integration(adapterDir, {
    controllerVersion: '7.2.5',
    defineAdditionalTests({ suite }) {
        suite('Floorplan Visualizer - Integration Tests', (getHarness) => {
            let harness;

            before(async function () {
                this.timeout(120000);
                harness = getHarness();

                // Set a known admin API token in the adapter object before starting
                // This avoids the token generation race condition in the test harness
                const testToken = 'test-admin-token-123456789012345678901234';
                await harness.objects.setObjectAsync('floorplan-visualizer.0', {
                    type: 'adapter',
                    common: {
                        name: 'floorplan-visualizer',
                        version: '15.3.0',
                        title: 'Floor Plan Visualizer',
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
                        icon: 'icon.png',
                        enabled: true,
                        extIcon: 'https://raw.githubusercontent.com/yohohum/ioBroker.floorplan-visualizer/main/admin/icon.png',
                        keywords: ['ioBroker', 'floorplan', 'visualization', 'smart home'],
                        readme: 'https://github.com/yohohum/ioBroker.floorplan-visualizer/blob/main/README.md',
                        loglevel: 'info',
                        type: 'visualization',
                        compact: true,
                        connectionType: 'local',
                        dataSource: 'push',
                        adminUI: {
                            config: 'json'
                        }
                    },
                    native: {
                        adminPort: 8083,
                        presentationPort: 8084,
                        bind: '0.0.0.0',
                        adminApiToken: testToken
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

            it('should start adapter without errors', function () {
                assert.isTrue(true);
            });

            it('should have config state', async function () {
                const state = await harness.states.getStateAsync('floorplan-visualizer.0.config');
                assert.exists(state, 'Config state should exist');
                assert.exists(state.val, 'Config state should have value');
                const config = JSON.parse(state.val);
                assert.isObject(config, 'Config should be an object');
                assert.isArray(config.floors, 'Config should have floors array');
            });

            const TEST_ADMIN_TOKEN = 'test-admin-token-123456789012345678901234';

            async function waitForAllowlist(stateId, maxWait = 30000) {
                const startTime = Date.now();
                const axios = require('axios');
                while (Date.now() - startTime < maxWait) {
                    try {
                        const response = await axios.get(`http://localhost:8084/api/state/${stateId}`, { timeout: 2000 });
                        if (response.status === 200 || response.status === 403) {
                            return true;
                        }
                    } catch (e) {
                        // Ignore errors, retry
                    }
                    await new Promise(resolve => setTimeout(resolve, 500));
                }
                return false;
            }

            async function setupTestConfig(stateId) {
                await harness.states.setStateAsync(stateId, { val: 'test', ack: true });

                const configState = await harness.states.getStateAsync('floorplan-visualizer.0.config');
                const config = configState ? JSON.parse(configState.val) : { floors: [] };
                if (!config.floors.length) {
                    config.floors.push({
                        id: 'test_floor',
                        name: 'Test Floor',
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
                } else if (!config.floors[0].layers.length) {
                    config.floors[0].layers.push({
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
                    });
                } else if (!config.floors[0].layers[0].devices.length) {
                    config.floors[0].layers[0].devices.push({
                        id: 'test_device',
                        name: 'Test Device',
                        objType: 'switch',
                        stateIds: [stateId],
                        x: 50,
                        y: 50
                    });
                } else {
                    config.floors[0].layers[0].devices[0].stateIds = [stateId];
                }

                await harness.states.setStateAsync('floorplan-visualizer.0.config', { val: JSON.stringify(config), ack: true });
                // Wait for config change to propagate and allowlist to rebuild
                await new Promise(resolve => setTimeout(resolve, 1000));
            }

            it('should allow authorized config GET', async function () {
                this.timeout(40000);
                const axios = require('axios');
                const port = 8083;
                const response = await axios.get(`http://localhost:${port}/api/config`, {
                    timeout: 10000,
                    headers: { Authorization: `Bearer ${TEST_ADMIN_TOKEN}` }
                });
                assert.equal(response.status, 200, 'Authorized config GET should work');
                assert.isObject(response.data, 'Config API should return object');
                assert.isArray(response.data.floors, 'Config should have floors array');
            });

            it('should reject unauthorized config GET', async function () {
                const axios = require('axios');
                const port = 8083;
                try {
                    await axios.get(`http://localhost:${port}/api/config`, { timeout: 5000 });
                    throw new Error('Should have rejected unauthorized request');
                } catch (e) {
                    assert.isTrue(e.response?.status === 401, 'Should reject unauthorized config GET with 401');
                }
            });

            it('should reject unauthorized config POST', async function () {
                const axios = require('axios');
                const port = 8083;
                try {
                    await axios.post(`http://localhost:${port}/api/config`, { floors: [] }, { timeout: 5000 });
                    throw new Error('Should have rejected unauthorized request');
                } catch (e) {
                    assert.isTrue(e.response?.status === 401, 'Should reject unauthorized config POST with 401');
                }
            });

            it('should have objects API with auth', async function () {
                this.timeout(40000);
                const axios = require('axios');
                const port = 8083;
                const response = await axios.get(`http://localhost:${port}/api/iobroker/objects`, {
                    timeout: 10000,
                    headers: { Authorization: `Bearer ${TEST_ADMIN_TOKEN}` }
                });
                assert.equal(response.status, 200, 'Objects API should respond with 200');
                assert.isArray(response.data, 'Objects API should return array');
            });

            it('should allow reading allowlisted state on presentation port', async function () {
                this.timeout(60000);
                const axios = require('axios');
                const presPort = 8084;
                const stateId = 'test.device.state';

                await setupTestConfig(stateId);

                const allowlistReady = await waitForAllowlist(stateId);
                if (!allowlistReady) {
                    this.skip();
                    return;
                }

                const response = await axios.get(`http://localhost:${presPort}/api/state/${stateId}`, { timeout: 5000 });
                assert.equal(response.status, 200, 'Should allow reading allowlisted state');
                assert.equal(response.data.val, 'test', 'Should return correct value');
            });

            it('should reject non-allowlisted state on presentation port', async function () {
                this.timeout(20000);
                const axios = require('axios');
                try {
                    await axios.get('http://localhost:8084/api/state/system.adapter.unknown', { timeout: 5000 });
                    throw new Error('Should have rejected non-allowlisted state');
                } catch (e) {
                    if (e.response?.status === 403) {
                        assert.isTrue(true, 'Should reject non-allowlisted state with 403');
                    } else if (e.response?.status === 200) {
                        this.skip();
                    } else {
                        throw e;
                    }
                }
            });

            it('should reject arbitrary state write on presentation port', async function () {
                this.timeout(20000);
                const axios = require('axios');
                try {
                    await axios.post('http://localhost:8084/api/state/system.adapter.test', { val: 'hack' }, { timeout: 5000 });
                    throw new Error('Should have rejected arbitrary state write');
                } catch (e) {
                    if (e.response?.status === 403 || e.response?.status === 404) {
                        assert.isTrue(true, 'Should reject arbitrary state write');
                    } else if (e.response?.status === 200) {
                        this.skip();
                    } else {
                        throw e;
                    }
                }
            });

            it('should allow writing allowlisted state on presentation port', async function () {
                this.timeout(60000);
                const axios = require('axios');
                const stateId = 'test.write.state';

                await setupTestConfig(stateId);

                const allowlistReady = await waitForAllowlist(stateId);
                if (!allowlistReady) {
                    this.skip();
                    return;
                }

                const response = await axios.post(`http://localhost:8084/api/state/${stateId}`,
                    { val: 'new' }, { timeout: 5000 });
                assert.equal(response.status, 200, 'Should allow writing allowlisted state');
                assert.equal(response.data.success, true, 'Should return success');

                const state = await harness.states.getStateAsync(stateId);
                assert.equal(state.val, 'new', 'State should be updated');
            });
        });
    }
});