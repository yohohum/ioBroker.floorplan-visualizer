'use strict';

const chai = require('chai');
const { validateConfig, sanitizeConfig, getDefaultConfig, ValidationResult } = require('../../lib/configValidator');

const assert = chai.assert;

describe('ConfigValidator', function () {
    describe('getDefaultConfig', function () {
        it('should return a valid default config', function () {
            const config = getDefaultConfig();
            assert.isObject(config);
            assert.isArray(config.floors);
            assert.isArray(config.templates);
            assert.equal(config.screenBg, '#f7f9fc');
            assert.equal(config.planBg, '#2a2f36');
            assert.equal(config.backdropRadius, 16);
            assert.equal(config.scaleMode, 'height');
            assert.isNull(config.floorBar);
            assert.isNull(config.layerBar);
        });
    });

    describe('validateConfig - valid configs', function () {
        it('should accept empty valid config', function () {
            const config = getDefaultConfig();
            const result = validateConfig(config);
            assert.isTrue(result.isValid());
        });

        it('should accept config with valid floor', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Ground Floor',
                slug: 'ground',
                image: '/uploads/floor1.png',
                icon: { kind: 'emoji', value: '🏠' },
                layers: [{
                    id: 'layer_1',
                    name: 'Lights',
                    icon: { kind: 'mfd', value: 'light' },
                    devices: [{
                        id: 'dev_1',
                        name: 'Living Room Light',
                        objType: 'switch',
                        stateIds: ['switch.0.living'],
                        x: 50,
                        y: 50,
                        locked: false,
                        icon: { kind: 'emoji', value: '💡' },
                        valueFont: { family: 'Arial', weight: '400', size: '12px', color: '#fff', bgColor: 'transparent', position: 'overlay' },
                        nameFont: { family: 'Arial', weight: '400', size: '12px', color: '#fff', bgColor: 'transparent', position: 'bottom' },
                        showValue: true,
                        showName: true,
                        prefixes: [],
                        postfixes: []
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept config with value device type', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Ground Floor',
                layers: [{
                    id: 'layer_1',
                    name: 'Sensors',
                    devices: [{
                        id: 'dev_1',
                        name: 'Temperature',
                        objType: 'value',
                        stateIds: ['sensor.0.temp'],
                        x: 50,
                        y: 50,
                        icon: { kind: 'emoji', value: '🌡️' },
                        valueFont: { family: 'Arial', weight: '400', size: '12px', color: '#fff', bgColor: 'transparent', position: 'overlay' },
                        nameFont: { family: 'Arial', weight: '400', size: '12px', color: '#fff', bgColor: 'transparent', position: 'bottom' },
                        showValue: true,
                        showName: true,
                        prefixes: [],
                        postfixes: ['°C'],
                        warnBelow: 10,
                        warnAbove: 30
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept config with guide', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Ground Floor',
                layers: [],
                guides: [{
                    id: 'guide_1',
                    type: 'h',
                    position: 50
                }]
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept config with template', function () {
            const config = getDefaultConfig();
            config.templates.push({
                name: 'My Template',
                data: {
                    objType: 'switch',
                    icon: { kind: 'emoji', value: '💡' }
                }
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept config with bar config', function () {
            const config = getDefaultConfig();
            config.floorBar = {
                height: 40,
                width: 120,
                gap: 8,
                radius: 100,
                orient: 'h',
                position: 'top',
                align: 'center',
                textAlign: 'left',
                icon: { kind: 'emoji', value: '🏠' },
                iconPos: 'left',
                active: { bg: '#0cbaba', border: '#0cbaba', font: { family: 'Roboto', weight: '500', size: '14px', color: '#ffffff' } },
                inactive: { bg: '#2a2f36', border: '#3a4048', font: { family: 'Roboto', weight: '500', size: '14px', color: '#e8eaed' } }
            };
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });
    });

    describe('validateConfig - invalid configs', function () {
        it('should reject non-object config', function () {
            const result = validateConfig(null);
            assert.isFalse(result.isValid());
            assert.isAbove(result.errors.length, 0);
        });

        it('should reject invalid scaleMode', function () {
            const config = getDefaultConfig();
            config.scaleMode = 'invalid';
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path === 'scaleMode'));
        });

        it('should reject invalid backdropRadius', function () {
            const config = getDefaultConfig();
            config.backdropRadius = -1;
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path === 'backdropRadius'));
        });

        it('should accept backdropRadius 0', function () {
            const config = getDefaultConfig();
            config.backdropRadius = 0;
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept backdropRadius 100', function () {
            const config = getDefaultConfig();
            config.backdropRadius = 100;
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should reject backdropRadius 101', function () {
            const config = getDefaultConfig();
            config.backdropRadius = 101;
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path === 'backdropRadius'));
        });

        it('should reject backdropRadius 200', function () {
            const config = getDefaultConfig();
            config.backdropRadius = 200;
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path === 'backdropRadius'));
        });

        it('should accept device coordinates x=0 and y=0', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                layers: [{
                    id: 'layer_1',
                    name: 'Test',
                    devices: [{
                        id: 'dev_1',
                        name: 'Test',
                        objType: 'switch',
                        stateIds: ['test'],
                        x: 0,
                        y: 0
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept device coordinates x=100 and y=100', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                layers: [{
                    id: 'layer_1',
                    name: 'Test',
                    devices: [{
                        id: 'dev_1',
                        name: 'Test',
                        objType: 'switch',
                        stateIds: ['test'],
                        x: 100,
                        y: 100
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should reject device coordinates outside 0-100', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                layers: [{
                    id: 'layer_1',
                    name: 'Test',
                    devices: [{
                        id: 'dev_1',
                        name: 'Test',
                        objType: 'switch',
                        stateIds: ['test'],
                        x: -1,
                        y: 50
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.x')));
        });

        it('should reject icon url with javascript scheme', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'url', value: 'javascript:alert(1)' },
                layers: [],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.value') && e.message.includes('URL')));
        });

        it('should reject icon url with data:text/html scheme', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'url', value: 'data:text/html,<script>alert(1)</script>' },
                layers: [],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.value') && e.message.includes('URL')));
        });

        it('should accept icon url with /uploads/ path', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'url', value: '/uploads/floor1.png' },
                layers: [],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should reject MFD icon name with quotes and JavaScript', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'mfd', value: 'light";alert(1);' },
                layers: [],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.value') && e.message.includes('MFD')));
        });

        it('should accept safe MFD icon name', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'mfd', value: 'light' },
                layers: [],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should reject invalid floor id', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: '',
                name: 'Test',
                layers: [],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.id')));
        });

        it('should reject invalid device objType', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                layers: [{
                    id: 'layer_1',
                    name: 'Test',
                    devices: [{
                        id: 'dev_1',
                        name: 'Test',
                        objType: 'invalid_type',
                        stateIds: ['test'],
                        x: 50,
                        y: 50
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.objType')));
        });

        it('should reject empty stateIds', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                layers: [{
                    id: 'layer_1',
                    name: 'Test',
                    devices: [{
                        id: 'dev_1',
                        name: 'Test',
                        objType: 'switch',
                        stateIds: [],
                        x: 50,
                        y: 50
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.stateIds')));
        });

        it('should reject invalid guide type', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                layers: [],
                guides: [{
                    id: 'guide_1',
                    type: 'invalid',
                    position: 50
                }]
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.type')));
        });

        it('should reject invalid guide position', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                layers: [],
                guides: [{
                    id: 'guide_1',
                    type: 'h',
                    position: 150
                }]
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.position')));
        });

        it('should reject invalid bar orient', function () {
            const config = getDefaultConfig();
            config.floorBar = {
                height: 40,
                width: 120,
                gap: 8,
                radius: 100,
                orient: 'invalid',
                position: 'top',
                align: 'center',
                textAlign: 'left',
                iconPos: 'left',
                active: { bg: '#0cbaba', border: '#0cbaba', font: { family: 'Roboto', weight: '500', size: '14px', color: '#ffffff' } },
                inactive: { bg: '#2a2f36', border: '#3a4048', font: { family: 'Roboto', weight: '500', size: '14px', color: '#e8eaed' } }
            };
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.orient')));
        });

        it('should reject invalid bar bg color', function () {
            const config = getDefaultConfig();
            config.floorBar = {
                height: 40,
                width: 120,
                gap: 8,
                radius: 100,
                orient: 'h',
                position: 'top',
                align: 'center',
                textAlign: 'left',
                iconPos: 'left',
                active: { bg: 'javascript:alert(1)', border: '#0cbaba', font: { family: 'Roboto', weight: '500', size: '14px', color: '#ffffff' } },
                inactive: { bg: '#2a2f36', border: '#3a4048', font: { family: 'Roboto', weight: '500', size: '14px', color: '#e8eaed' } }
            };
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.bg') && e.message.includes('color')));
        });

        it('should reject invalid bar border color', function () {
            const config = getDefaultConfig();
            config.floorBar = {
                height: 40,
                width: 120,
                gap: 8,
                radius: 100,
                orient: 'h',
                position: 'top',
                align: 'center',
                textAlign: 'left',
                iconPos: 'left',
                active: { bg: '#0cbaba', border: 'onerror=alert(1)', font: { family: 'Roboto', weight: '500', size: '14px', color: '#ffffff' } },
                inactive: { bg: '#2a2f36', border: '#3a4048', font: { family: 'Roboto', weight: '500', size: '14px', color: '#e8eaed' } }
            };
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.border') && e.message.includes('color')));
        });

        it('should accept valid hex colors in bar style', function () {
            const config = getDefaultConfig();
            config.floorBar = {
                height: 40,
                width: 120,
                gap: 8,
                radius: 100,
                orient: 'h',
                position: 'top',
                align: 'center',
                textAlign: 'left',
                iconPos: 'left',
                active: { bg: '#0cbaba', border: '#0cbaba', font: { family: 'Roboto', weight: '500', size: '14px', color: '#ffffff' } },
                inactive: { bg: '#2a2f36', border: '#3a4048', font: { family: 'Roboto', weight: '500', size: '14px', color: '#e8eaed' } }
            };
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should reject invalid font color', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                layers: [{
                    id: 'layer_1',
                    name: 'Test',
                    devices: [{
                        id: 'dev_1',
                        name: 'Test',
                        objType: 'switch',
                        stateIds: ['test'],
                        x: 50,
                        y: 50,
                        valueFont: { family: 'Arial', weight: '400', size: '12px', color: '<script>alert(1)</script>', bgColor: 'transparent', position: 'overlay' },
                        nameFont: { family: 'Arial', weight: '400', size: '12px', color: '#fff', bgColor: 'transparent', position: 'bottom' },
                        showValue: true,
                        showName: true,
                        prefixes: [],
                        postfixes: []
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.color') && e.message.includes('color')));
        });
    });

    describe('sanitizeConfig', function () {
        it('should return default config for null input', function () {
            const result = sanitizeConfig(null);
            assert.isObject(result);
            assert.isArray(result.floors);
            assert.equal(result.scaleMode, 'height');
        });

        it('should sanitize invalid scaleMode', function () {
            const config = getDefaultConfig();
            config.scaleMode = 'invalid';
            const result = sanitizeConfig(config);
            assert.equal(result.scaleMode, 'height');
        });

        it('should sanitize invalid backdropRadius', function () {
            const config = getDefaultConfig();
            config.backdropRadius = -1;
            const result = sanitizeConfig(config);
            assert.equal(result.backdropRadius, 16);
        });

        it('should sanitize backdropRadius 200 to 16', function () {
            const config = getDefaultConfig();
            config.backdropRadius = 200;
            const result = sanitizeConfig(config);
            assert.equal(result.backdropRadius, 16);
        });

        it('should sanitize backdropRadius 101 to 16', function () {
            const config = getDefaultConfig();
            config.backdropRadius = 101;
            const result = sanitizeConfig(config);
            assert.equal(result.backdropRadius, 16);
        });

        it('should sanitize backdropRadius null to 16', function () {
            const config = getDefaultConfig();
            config.backdropRadius = null;
            const result = sanitizeConfig(config);
            assert.equal(result.backdropRadius, 16);
        });

        it('should sanitize backdropRadius undefined to 16', function () {
            const config = getDefaultConfig();
            config.backdropRadius = undefined;
            const result = sanitizeConfig(config);
            assert.equal(result.backdropRadius, 16);
        });

        it('should sanitize backdropRadius string to 16', function () {
            const config = getDefaultConfig();
            config.backdropRadius = 'not-a-number';
            const result = sanitizeConfig(config);
            assert.equal(result.backdropRadius, 16);
        });

        it('should sanitize icon url with javascript scheme to empty value', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'url', value: 'javascript:alert(1)' },
                layers: [],
                guides: []
            });
            const result = sanitizeConfig(config);
            assert.equal(result.floors[0].icon.kind, 'url');
            assert.equal(result.floors[0].icon.value, '');
        });

        it('should sanitize icon url with data:text/html scheme to empty value', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'url', value: 'data:text/html,<script>alert(1)</script>' },
                layers: [],
                guides: []
            });
            const result = sanitizeConfig(config);
            assert.equal(result.floors[0].icon.kind, 'url');
            assert.equal(result.floors[0].icon.value, '');
        });

        it('should sanitize MFD icon with unsafe name to empty value', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'mfd', value: 'light";alert(1);' },
                layers: [],
                guides: []
            });
            const result = sanitizeConfig(config);
            assert.equal(result.floors[0].icon.kind, 'mfd');
            assert.equal(result.floors[0].icon.value, '');
        });

        it('should sanitize floor with missing fields', function () {
            const config = getDefaultConfig();
            config.floors.push({
                name: 'Test Floor'
            });
            const result = sanitizeConfig(config);
            assert.isArray(result.floors);
            assert.isAbove(result.floors.length, 0);
            assert.isString(result.floors[0].id);
            assert.isString(result.floors[0].name);
        });

        it('should sanitize device with missing fields', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                layers: [{
                    id: 'layer_1',
                    name: 'Test',
                    devices: [{
                        name: 'Test Device'
                    }]
                }],
                guides: []
            });
            const result = sanitizeConfig(config);
            const device = result.floors[0].layers[0].devices[0];
            assert.isString(device.id);
            assert.equal(device.objType, 'switch');
            assert.isArray(device.stateIds);
            assert.equal(device.x, 50);
            assert.equal(device.y, 50);
        });

        it('should sanitize guide with invalid position', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                layers: [],
                guides: [{
                    id: 'guide_1',
                    type: 'h',
                    position: 150
                }]
            });
            const result = sanitizeConfig(config);
            assert.equal(result.floors[0].guides[0].position, 50);
        });

        it('should preserve full device icon after sanitizeConfig cycle (emoji)', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                layers: [{
                    id: 'layer_1',
                    name: 'Test',
                    devices: [{
                        id: 'dev_1',
                        name: 'Test Device',
                        objType: 'switch',
                        stateIds: ['test'],
                        x: 50,
                        y: 50,
                        icon: {
                            kind: 'emoji',
                            value: '💡',
                            size: 64,
                            opacity: 0.8,
                            bg: { on: '#ff0000', off: '#00ff00' },
                            color: { on: '#ffffff', off: '#000000' },
                            border: { on: '#0000ff', off: '#ffff00' },
                            slots: { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = sanitizeConfig(config);
            const device = result.floors[0].layers[0].devices[0];
            assert.equal(device.icon.kind, 'emoji');
            assert.equal(device.icon.value, '💡');
            assert.equal(device.icon.size, 64);
            assert.equal(device.icon.opacity, 0.8);
            assert.deepEqual(device.icon.bg, { on: '#ff0000', off: '#00ff00' });
            assert.deepEqual(device.icon.color, { on: '#ffffff', off: '#000000' });
            assert.deepEqual(device.icon.border, { on: '#0000ff', off: '#ffff00' });
            assert.deepEqual(device.icon.slots, { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } });
        });

        it('should preserve full device icon after sanitizeConfig cycle (mfd)', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                layers: [{
                    id: 'layer_1',
                    name: 'Test',
                    devices: [{
                        id: 'dev_1',
                        name: 'Test Device',
                        objType: 'switch',
                        stateIds: ['test'],
                        x: 50,
                        y: 50,
                        icon: {
                            kind: 'mfd',
                            value: 'light',
                            size: 32,
                            opacity: 1,
                            bg: { on: '#fff', off: '#fff' },
                            color: { on: '#0cbaba', off: '#7f8c8d' },
                            border: { on: '#0cbaba', off: '#7f8c8d' },
                            slots: { on: { kind: 'mfd', value: 'bulb' }, off: { kind: 'mfd', value: 'bulb-off' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = sanitizeConfig(config);
            const device = result.floors[0].layers[0].devices[0];
            assert.equal(device.icon.kind, 'mfd');
            assert.equal(device.icon.value, 'light');
            assert.equal(device.icon.size, 32);
            assert.equal(device.icon.opacity, 1);
            assert.deepEqual(device.icon.slots, { on: { kind: 'mfd', value: 'bulb' }, off: { kind: 'mfd', value: 'bulb-off' } });
        });

        it('should preserve full device icon after sanitizeConfig cycle (url)', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                layers: [{
                    id: 'layer_1',
                    name: 'Test',
                    devices: [{
                        id: 'dev_1',
                        name: 'Test Device',
                        objType: 'switch',
                        stateIds: ['test'],
                        x: 50,
                        y: 50,
                        icon: {
                            kind: 'url',
                            value: '/uploads/custom.png',
                            size: 48,
                            opacity: 1,
                            bg: { on: '#fff', off: '#fff' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'url', value: '/uploads/on.png' }, off: { kind: 'url', value: '/uploads/off.png' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = sanitizeConfig(config);
            const device = result.floors[0].layers[0].devices[0];
            assert.equal(device.icon.kind, 'url');
            assert.equal(device.icon.value, '/uploads/custom.png');
            assert.equal(device.icon.size, 48);
            assert.equal(device.icon.opacity, 1);
            assert.deepEqual(device.icon.slots, { on: { kind: 'url', value: '/uploads/on.png' }, off: { kind: 'url', value: '/uploads/off.png' } });
        });

        it('should sanitize malicious device icon slots to empty values', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                layers: [{
                    id: 'layer_1',
                    name: 'Test',
                    devices: [{
                        id: 'dev_1',
                        name: 'Test Device',
                        objType: 'switch',
                        stateIds: ['test'],
                        x: 50,
                        y: 50,
                        icon: {
                            kind: 'emoji',
                            value: '💡',
                            size: 48,
                            opacity: 1,
                            bg: { on: 'javascript:alert(1)', off: '#fff' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'url', value: 'data:text/html,<script>alert(1)</script>' }, off: { kind: 'emoji', value: '🌑' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = sanitizeConfig(config);
            const device = result.floors[0].layers[0].devices[0];
            assert.equal(device.icon.bg.on, undefined);
            assert.equal(device.icon.slots.on.value, '');
        });

        it('should validate then sanitize then validate full cycle with complex device icon', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                layers: [{
                    id: 'layer_1',
                    name: 'Test',
                    devices: [{
                        id: 'dev_1',
                        name: 'Test Device',
                        objType: 'switch',
                        stateIds: ['test'],
                        x: 50,
                        y: 50,
                        icon: {
                            kind: 'mfd',
                            value: 'light',
                            size: 48,
                            opacity: 0.5,
                            bg: { on: '#ff0000', off: '#00ff00', min: '#ffff00', norm: '#0000ff', max: '#ff00ff' },
                            color: { on: '#ffffff', off: '#000000', min: '#000000', norm: '#ffffff', max: '#000000' },
                            border: { on: '#000000', off: '#ffffff', min: '#ffffff', norm: '#000000', max: '#ffffff' },
                            slots: { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } }
                        }
                    }]
                }],
                guides: []
            });
            // Step 1: validate
            const validation = validateConfig(config);
            assert.isTrue(validation.isValid(), `Initial validation failed: ${JSON.stringify(validation.errors)}`);
            // Step 2: sanitize
            const sanitized = sanitizeConfig(config);
            // Step 3: validate again
            const revalidation = validateConfig(sanitized);
            assert.isTrue(revalidation.isValid(), `Re-validation after sanitize failed: ${JSON.stringify(revalidation.errors)}`);
            // Step 4: verify all fields preserved
            const device = sanitized.floors[0].layers[0].devices[0];
            assert.equal(device.icon.kind, 'mfd');
            assert.equal(device.icon.value, 'light');
            assert.equal(device.icon.size, 48);
            assert.equal(device.icon.opacity, 0.5);
            assert.deepEqual(device.icon.bg, { on: '#ff0000', off: '#00ff00', min: '#ffff00', norm: '#0000ff', max: '#ff00ff' });
            assert.deepEqual(device.icon.color, { on: '#ffffff', off: '#000000', min: '#000000', norm: '#ffffff', max: '#000000' });
            assert.deepEqual(device.icon.border, { on: '#000000', off: '#ffffff', min: '#ffffff', norm: '#000000', max: '#ffffff' });
            assert.deepEqual(device.icon.slots, { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } });
        });
    });

    describe('ValidationResult', function () {
        it('should track errors and warnings', function () {
            const result = new ValidationResult();
            result.addError('test.path', 'Test error');
            result.addWarning('test.path', 'Test warning');
            assert.isFalse(result.isValid());
            assert.equal(result.errors.length, 1);
            assert.equal(result.warnings.length, 1);
        });

        it('should throw on throwIfInvalid when errors exist', function () {
            const result = new ValidationResult();
            result.addError('test', 'error');
            assert.throws(() => result.throwIfInvalid(), /Configuration validation failed/);
        });

        it('should not throw on throwIfInvalid when valid', function () {
            const result = new ValidationResult();
            assert.doesNotThrow(() => result.throwIfInvalid());
        });
    });
});