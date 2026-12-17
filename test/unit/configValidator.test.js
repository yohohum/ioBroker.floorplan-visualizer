'use strict';

const chai = require('chai');
const { validateConfig, sanitizeConfig, getDefaultConfig, ValidationResult, isValidCssColor } = require('../../lib/configValidator');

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

        it('should accept icon url with /floorplan-visualizer/ path', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'url', value: '/floorplan-visualizer/floor1.png' },
                layers: [],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept icon url with /floorplan-visualizer/ versioned filename', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'url', value: '/floorplan-visualizer/icon.v2-test.png' },
                layers: [],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept icon url with /floorplan-visualizer/ double-dot filename', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'url', value: '/floorplan-visualizer/icon..png' },
                layers: [],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept icon url with /uploads/ double-dot filename', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'url', value: '/uploads/image..backup.png' },
                layers: [],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should reject /floorplan-visualizer/. as file name', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'url', value: '/floorplan-visualizer/.' },
                layers: [],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.value') && e.message.includes('URL')));
        });

        it('should reject /floorplan-visualizer/.. as file name', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'url', value: '/floorplan-visualizer/..' },
                layers: [],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.value') && e.message.includes('URL')));
        });

        it('should reject /uploads/. as file name', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'url', value: '/uploads/.' },
                layers: [],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.value') && e.message.includes('URL')));
        });

        it('should reject /icons-mfd-png/.. as file name', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'url', value: '/icons-mfd-png/..' },
                layers: [],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.value') && e.message.includes('URL')));
        });

        it('should reject dangerous /floorplan-visualizer/ path traversal', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'url', value: '/floorplan-visualizer/../../etc/passwd' },
                layers: [],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.value') && e.message.includes('URL')));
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

        it('should reject CSS color with rgb injection', function () {
            const config = getDefaultConfig();
            config.screenBg = 'rgb(" onmouseover="alert(1)//';
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path === 'screenBg'));
        });

        it('should reject CSS color with rgba injection', function () {
            const config = getDefaultConfig();
            config.planBg = 'rgba(" onload="alert(1)//';
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path === 'planBg'));
        });

        it('should reject CSS color with hsl injection', function () {
            const config = getDefaultConfig();
            config.screenBg = 'hsl("><img src=x onerror=alert(1)>)';
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path === 'screenBg'));
        });

        it('should reject CSS color with hsla injection', function () {
            const config = getDefaultConfig();
            config.planBg = 'hsla(0, 50%, 50%, 0.5)"><script>alert(1)</script>';
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path === 'planBg'));
        });

        it('should reject CSS color with semicolon injection', function () {
            const config = getDefaultConfig();
            config.screenBg = '#fff; background-image: url(javascript:alert(1))';
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path === 'screenBg'));
        });

        it('should reject CSS color with quote and event handler', function () {
            const config = getDefaultConfig();
            config.planBg = 'red" onmouseover="alert(1)';
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path === 'planBg'));
        });

        it('should reject CSS color with backticks', function () {
            const config = getDefaultConfig();
            config.screenBg = '`alert(1)`';
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path === 'screenBg'));
        });

        it('should reject CSS color with newline', function () {
            const config = getDefaultConfig();
            config.planBg = 'red\nalert(1)';
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path === 'planBg'));
        });

        it('should reject CSS color with invalid RGB component > 255', function () {
            const config = getDefaultConfig();
            config.screenBg = 'rgb(300, 0, 0)';
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
        });

        it('should reject CSS color with invalid HSL hue > 360', function () {
            const config = getDefaultConfig();
            config.planBg = 'hsl(400, 50%, 50%)';
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
        });

        it('should accept valid HEX colors', function () {
            const config = getDefaultConfig();
            config.screenBg = '#fff';
            config.planBg = '#000000';
            config.backdropRadius = 16;
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept valid HEX alpha colors', function () {
            const config = getDefaultConfig();
            config.screenBg = '#ff000080';
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept valid RGB colors', function () {
            const config = getDefaultConfig();
            config.screenBg = 'rgb(255, 0, 0)';
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept valid RGBA colors', function () {
            const config = getDefaultConfig();
            config.planBg = 'rgba(0, 255, 0, 0.5)';
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept valid HSL colors', function () {
            const config = getDefaultConfig();
            config.screenBg = 'hsl(120, 100%, 50%)';
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept valid HSLA colors', function () {
            const config = getDefaultConfig();
            config.planBg = 'hsla(240, 100%, 50%, 0.75)';
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept valid named colors', function () {
            const config = getDefaultConfig();
            config.screenBg = 'red';
            config.planBg = 'transparent';
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should reject bar font color with injection', function () {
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
                active: { bg: '#0cbaba', border: '#0cbaba', font: { family: 'Roboto', weight: '500', size: '14px', color: 'javascript:alert(1)' } },
                inactive: { bg: '#2a2f36', border: '#3a4048', font: { family: 'Roboto', weight: '500', size: '14px', color: '#e8eaed' } }
            };
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('font') && e.path.includes('color')));
        });

        it('should accept valid bar font color', function () {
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

        it('should reject device icon slot with invalid kind', function () {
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
                            bg: { on: '#fff', off: '#fff' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'invalid', value: 'x' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('slots') && e.path.includes('kind')));
        });

        it('should reject device icon slot url with javascript scheme', function () {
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
                            bg: { on: '#fff', off: '#fff' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'url', value: 'javascript:alert(1)' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('slots') && e.path.includes('value')));
        });

        it('should preserve full device icon after sanitizeConfig cycle (all five slots)', function () {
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
                        x: 25,
                        y: 75,
                        icon: {
                            kind: 'mfd',
                            value: 'light',
                            size: 64,
                            opacity: 0.75,
                            bg: { on: '#ff0000', off: '#00ff00', min: '#ffff00', norm: '#0000ff', max: '#ff00ff' },
                            color: { on: '#ffffff', off: '#000000', min: '#000000', norm: '#ffffff', max: '#000000' },
                            border: { on: '#000000', off: '#ffffff', min: '#ffffff', norm: '#000000', max: '#ffffff' },
                            slots: {
                                on: { kind: 'emoji', value: '🔆' },
                                off: { kind: 'emoji', value: '🌑' },
                                min: { kind: 'emoji', value: '⚠️' },
                                norm: { kind: 'emoji', value: '🟢' },
                                max: { kind: 'emoji', value: '🔴' }
                            }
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
            assert.equal(device.icon.size, 64);
            assert.equal(device.icon.opacity, 0.75);
            assert.equal(device.x, 25);
            assert.equal(device.y, 75);
            assert.deepEqual(device.icon.bg, { on: '#ff0000', off: '#00ff00', min: '#ffff00', norm: '#0000ff', max: '#ff00ff' });
            assert.deepEqual(device.icon.color, { on: '#ffffff', off: '#000000', min: '#000000', norm: '#ffffff', max: '#000000' });
            assert.deepEqual(device.icon.border, { on: '#000000', off: '#ffffff', min: '#ffffff', norm: '#000000', max: '#ffffff' });
            assert.deepEqual(device.icon.slots, {
                on: { kind: 'emoji', value: '🔆' },
                off: { kind: 'emoji', value: '🌑' },
                min: { kind: 'emoji', value: '⚠️' },
                norm: { kind: 'emoji', value: '🟢' },
                max: { kind: 'emoji', value: '🔴' }
            });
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

        it('should accept device without stateIds', function () {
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
            assert.isTrue(result.isValid(), `Config with empty stateIds should pass validation: ${JSON.stringify(result.errors)}`);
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

        it('should preserve floor icon url with /floorplan-visualizer/ path after sanitizeConfig', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'url', value: '/floorplan-visualizer/floor1.png' },
                layers: [],
                guides: []
            });
            const result = sanitizeConfig(config);
            assert.equal(result.floors[0].icon.kind, 'url');
            assert.equal(result.floors[0].icon.value, '/floorplan-visualizer/floor1.png');
        });

        it('should preserve floor icon url with /floorplan-visualizer/icon..png after sanitizeConfig', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'url', value: '/floorplan-visualizer/icon..png' },
                layers: [],
                guides: []
            });
            const result = sanitizeConfig(config);
            assert.equal(result.floors[0].icon.kind, 'url');
            assert.equal(result.floors[0].icon.value, '/floorplan-visualizer/icon..png');
        });


        it('should sanitize floor icon url /./ to empty value', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'url', value: '/floorplan-visualizer/.' },
                layers: [],
                guides: []
            });
            const result = sanitizeConfig(config);
            assert.equal(result.floors[0].icon.kind, 'url');
            assert.equal(result.floors[0].icon.value, '');
        });

        it('should sanitize floor icon url /.. to empty value', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                icon: { kind: 'url', value: '/floorplan-visualizer/..' },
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

        it('should preserve device icon url with /floorplan-visualizer/ path after sanitizeConfig', function () {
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
                            value: '/floorplan-visualizer/custom.png',
                            size: 48,
                            opacity: 1,
                            bg: { on: '#fff', off: '#fff' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'url', value: '/floorplan-visualizer/on.png' }, off: { kind: 'url', value: '/floorplan-visualizer/off.png' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = sanitizeConfig(config);
            const device = result.floors[0].layers[0].devices[0];
            assert.equal(device.icon.kind, 'url');
            assert.equal(device.icon.value, '/floorplan-visualizer/custom.png');
            assert.equal(device.icon.size, 48);
            assert.equal(device.icon.opacity, 1);
            assert.deepEqual(device.icon.slots, { on: { kind: 'url', value: '/floorplan-visualizer/on.png' }, off: { kind: 'url', value: '/floorplan-visualizer/off.png' } });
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

        it('should preserve /floorplan-visualizer/ icon url through validate-sanitize-validate cycle', function () {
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
                            value: '/floorplan-visualizer/custom.png',
                            size: 48,
                            opacity: 1,
                            bg: { on: '#fff', off: '#fff' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'url', value: '/floorplan-visualizer/on.png' }, off: { kind: 'url', value: '/floorplan-visualizer/off.png' } }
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
            assert.equal(device.icon.kind, 'url');
            assert.equal(device.icon.value, '/floorplan-visualizer/custom.png');
            assert.deepEqual(device.icon.slots, { on: { kind: 'url', value: '/floorplan-visualizer/on.png' }, off: { kind: 'url', value: '/floorplan-visualizer/off.png' } });
        });
    });

    describe('CSS color validation - valid values', function () {
        it('should accept HEX 3-digit colors', function () {
            assert.isTrue(isValidCssColor('#fff'));
            assert.isTrue(isValidCssColor('#000'));
            assert.isTrue(isValidCssColor('#abc'));
        });

        it('should accept HEX 6-digit colors', function () {
            assert.isTrue(isValidCssColor('#ff0000'));
            assert.isTrue(isValidCssColor('#00ff00'));
            assert.isTrue(isValidCssColor('#0000ff'));
            assert.isTrue(isValidCssColor('#FFFFFF'));
        });

        it('should accept HEX 8-digit colors with alpha', function () {
            assert.isTrue(isValidCssColor('#ff000080'));
            assert.isTrue(isValidCssColor('#00ff00ff'));
        });

        it('should accept valid RGB colors', function () {
            assert.isTrue(isValidCssColor('rgb(255, 0, 0)'));
            assert.isTrue(isValidCssColor('rgb(0, 255, 0)'));
            assert.isTrue(isValidCssColor('rgb(0, 0, 255)'));
            assert.isTrue(isValidCssColor('rgb(  255  ,  0  ,  0  )'));
        });

        it('should accept valid RGBA colors', function () {
            assert.isTrue(isValidCssColor('rgba(255, 0, 0, 0.5)'));
            assert.isTrue(isValidCssColor('rgba(0, 255, 0, 1)'));
            assert.isTrue(isValidCssColor('rgba(0, 0, 255, 0)'));
        });

        it('should accept valid HSL colors', function () {
            assert.isTrue(isValidCssColor('hsl(0, 100%, 50%)'));
            assert.isTrue(isValidCssColor('hsl(120, 100%, 50%)'));
            assert.isTrue(isValidCssColor('hsl(240, 100%, 50%)'));
        });

        it('should accept valid HSLA colors', function () {
            assert.isTrue(isValidCssColor('hsla(0, 100%, 50%, 0.5)'));
            assert.isTrue(isValidCssColor('hsla(120, 100%, 50%, 1)'));
            assert.isTrue(isValidCssColor('hsla(240, 100%, 50%, 0)'));
        });

        it('should accept standard named CSS colors', function () {
            assert.isTrue(isValidCssColor('red'));
            assert.isTrue(isValidCssColor('blue'));
            assert.isTrue(isValidCssColor('green'));
            assert.isTrue(isValidCssColor('transparent'));
            assert.isTrue(isValidCssColor('currentColor'));
        });

        it('should accept screenBg and planBg colors in config', function () {
            const config = getDefaultConfig();
            config.screenBg = '#ff0000';
            config.planBg = 'rgb(0, 255, 0)';
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept bar font colors', function () {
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
    });

    describe('CSS color validation - invalid values', function () {
        it('should reject arbitrary letter-dash strings', function () {
            assert.isFalse(isValidCssColor('foobar'));
            assert.isFalse(isValidCssColor('not-a-color'));
            assert.isFalse(isValidCssColor('x-y-z'));
        });

        it('should reject RGB injection attacks', function () {
            assert.isFalse(isValidCssColor('rgb(" onmouseover="alert(1)//'));
            assert.isFalse(isValidCssColor('rgb(255, 0, 0) onmouseover=alert(1)'));
        });

        it('should reject RGBA injection attacks', function () {
            assert.isFalse(isValidCssColor('rgba(" onload="alert(1)//'));
        });

        it('should reject HSL injection attacks', function () {
            assert.isFalse(isValidCssColor('hsl("><img src=x onerror=alert(1)>)'));
        });

        it('should reject HSLA injection attacks', function () {
            assert.isFalse(isValidCssColor('hsla(0, 50%, 50%, 0.5)"><script>alert(1)</script>'));
        });

        it('should reject CSS semicolon injection', function () {
            assert.isFalse(isValidCssColor('#fff; background-image: url(javascript:alert(1))'));
            assert.isFalse(isValidCssColor('red; color: expression(alert(1))'));
        });

        it('should reject quote and event handler injection', function () {
            assert.isFalse(isValidCssColor('red" onmouseover="alert(1)'));
            assert.isFalse(isValidCssColor('red\' onclick=\'alert(1)\''));
        });

        it('should reject backticks and newlines', function () {
            assert.isFalse(isValidCssColor('`alert(1)`'));
            assert.isFalse(isValidCssColor('red\nalert(1)'));
            assert.isFalse(isValidCssColor('red\talert(1)'));
        });

        it('should reject invalid RGB components > 255', function () {
            assert.isFalse(isValidCssColor('rgb(256, 0, 0)'));
            assert.isFalse(isValidCssColor('rgb(0, 300, 0)'));
            assert.isFalse(isValidCssColor('rgb(0, 0, 999)'));
        });

        it('should reject invalid HSL values', function () {
            assert.isFalse(isValidCssColor('hsl(400, 50%, 50%)'));
            assert.isFalse(isValidCssColor('hsl(0, 150%, 50%)'));
            assert.isFalse(isValidCssColor('hsl(0, 50%, 150%)'));
        });

        it('should reject invalid alpha values', function () {
            assert.isFalse(isValidCssColor('rgba(255, 0, 0, 1.5)'));
            assert.isFalse(isValidCssColor('rgba(255, 0, 0, -0.1)'));
            assert.isFalse(isValidCssColor('hsla(0, 100%, 50%, 2)'));
        });

        it('should reject empty, null, and non-string values', function () {
            assert.isFalse(isValidCssColor(''));
            assert.isFalse(isValidCssColor(null));
            assert.isFalse(isValidCssColor(undefined));
            assert.isFalse(isValidCssColor(123));
            assert.isFalse(isValidCssColor(['red']));
            assert.isFalse(isValidCssColor({ color: 'red' }));
        });

        it('should reject screenBg with injection in config', function () {
            const config = getDefaultConfig();
            config.screenBg = 'rgb(" onmouseover="alert(1)//';
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path === 'screenBg'));
        });

        it('should reject planBg with injection in config', function () {
            const config = getDefaultConfig();
            config.planBg = '#fff; background-image: url(javascript:alert(1))';
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path === 'planBg'));
        });

        it('should reject bar font color with injection', function () {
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
                active: { bg: '#0cbaba', border: '#0cbaba', font: { family: 'Roboto', weight: '500', size: '14px', color: 'javascript:alert(1)' } },
                inactive: { bg: '#2a2f36', border: '#3a4048', font: { family: 'Roboto', weight: '500', size: '14px', color: '#e8eaed' } }
            };
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('font') && e.path.includes('color')));
        });
    });

    describe('Device icon structure validation', function () {
        it('should accept valid device icon with all five slots', function () {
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
                            bg: { on: '#fff', off: '#000', min: '#ffff00', norm: '#0000ff', max: '#ff00ff' },
                            color: { on: '#000', off: '#fff', min: '#000000', norm: '#ffffff', max: '#000000' },
                            border: { on: '#000', off: '#fff', min: '#ffffff', norm: '#000000', max: '#ffffff' },
                            slots: {
                                on: { kind: 'emoji', value: '🔆' },
                                off: { kind: 'emoji', value: '🌑' },
                                min: { kind: 'emoji', value: '⚠️' },
                                norm: { kind: 'emoji', value: '🟢' },
                                max: { kind: 'emoji', value: '🔴' }
                            }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should reject invalid slot key in device icon', function () {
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
                            bg: { on: '#fff', off: '#fff' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { invalid: { kind: 'emoji', value: 'x' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('slots') && e.path.includes('invalid')));
        });

        it('should reject invalid color map key in device icon', function () {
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
                            bg: { on: '#fff', invalid: '#000' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('bg') && e.path.includes('invalid')));
        });

        it('should reject bg/color/border as non-object', function () {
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
                            bg: '#ff0000',
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.bg')));
        });

        it('should reject bg/color/border as array', function () {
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
                            bg: ['#ff0000', '#00ff00'],
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.bg')));
        });

        it('should reject slot with invalid kind', function () {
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
                            bg: { on: '#fff', off: '#fff' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'invalid', value: 'x' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('slots') && e.path.includes('kind')));
        });

        it('should reject slot URL with javascript scheme', function () {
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
                            bg: { on: '#fff', off: '#fff' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'url', value: 'javascript:alert(1)' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('slots') && e.path.includes('value')));
        });

        it('should reject slot MFD with unsafe name', function () {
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
                            bg: { on: '#fff', off: '#fff' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'mfd', value: '../etc/passwd' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('slots') && e.path.includes('value')));
        });

        it('should accept device icon with /floorplan-visualizer/ url value', function () {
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
                            value: '/floorplan-visualizer/floor_0.png',
                            size: 48,
                            opacity: 1,
                            bg: { on: '#fff', off: '#000' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should reject device icon slot url with /floorplan-visualizer/ path traversal', function () {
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
                            bg: { on: '#fff', off: '#fff' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'url', value: '/floorplan-visualizer/../../etc/passwd' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('slots') && e.path.includes('value')));
        });
    });

    describe('Device icon sanitization round-trip', function () {
        it('should preserve all fields after validate→sanitize→validate cycle', function () {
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
                        x: 25,
                        y: 75,
                        icon: {
                            kind: 'mfd',
                            value: 'light',
                            size: 64,
                            opacity: 0.75,
                            bg: { on: '#ff0000', off: '#00ff00', min: '#ffff00', norm: '#0000ff', max: '#ff00ff' },
                            color: { on: '#ffffff', off: '#000000', min: '#000000', norm: '#ffffff', max: '#000000' },
                            border: { on: '#000000', off: '#ffffff', min: '#ffffff', norm: '#000000', max: '#ffffff' },
                            slots: {
                                on: { kind: 'emoji', value: '🔆' },
                                off: { kind: 'emoji', value: '🌑' },
                                min: { kind: 'emoji', value: '⚠️' },
                                norm: { kind: 'emoji', value: '🟢' },
                                max: { kind: 'emoji', value: '🔴' }
                            }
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
            assert.equal(device.icon.size, 64);
            assert.equal(device.icon.opacity, 0.75);
            assert.equal(device.x, 25);
            assert.equal(device.y, 75);
            assert.deepEqual(device.icon.bg, { on: '#ff0000', off: '#00ff00', min: '#ffff00', norm: '#0000ff', max: '#ff00ff' });
            assert.deepEqual(device.icon.color, { on: '#ffffff', off: '#000000', min: '#000000', norm: '#ffffff', max: '#000000' });
            assert.deepEqual(device.icon.border, { on: '#000000', off: '#ffffff', min: '#ffffff', norm: '#000000', max: '#ffffff' });
            assert.deepEqual(device.icon.slots, {
                on: { kind: 'emoji', value: '🔆' },
                off: { kind: 'emoji', value: '🌑' },
                min: { kind: 'emoji', value: '⚠️' },
                norm: { kind: 'emoji', value: '🟢' },
                max: { kind: 'emoji', value: '🔴' }
            });
        });

        it('should drop invalid keys from color maps during sanitization', function () {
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
                            bg: { on: '#fff', invalid: '#000', extra: '#ff0000' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' }, bogus: { kind: 'emoji', value: 'x' } }
                        }
                    }]
                }],
                guides: []
            });
            const sanitized = sanitizeConfig(config);
            const device = sanitized.floors[0].layers[0].devices[0];
            // Invalid keys should be dropped
            assert.notProperty(device.icon.bg, 'invalid');
            assert.notProperty(device.icon.bg, 'extra');
            assert.notProperty(device.icon.slots, 'bogus');
            // Valid keys should be preserved
            assert.equal(device.icon.bg.on, '#fff');
            assert.deepEqual(device.icon.slots, { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } });
        });

        it('should sanitize malicious color values in device icon', function () {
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
                            slots: { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } }
                        }
                    }]
                }],
                guides: []
            });
            const sanitized = sanitizeConfig(config);
            const device = sanitized.floors[0].layers[0].devices[0];
            // Malicious color should be dropped
            assert.notProperty(device.icon.bg, 'on');
            // Valid colors should be preserved
            assert.equal(device.icon.bg.off, '#fff');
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

    describe('sanitizeConfig - color validation (defense in depth)', function () {
        it('should sanitize screenBg with javascript injection to default', function () {
            const config = getDefaultConfig();
            config.screenBg = 'javascript:alert(1)';
            const result = sanitizeConfig(config);
            assert.equal(result.screenBg, '#f7f9fc');
        });

        it('should sanitize screenBg with data URI injection to default', function () {
            const config = getDefaultConfig();
            config.screenBg = 'data:text/html,<script>alert(1)</script>';
            const result = sanitizeConfig(config);
            assert.equal(result.screenBg, '#f7f9fc');
        });

        it('should sanitize screenBg with CSS injection to default', function () {
            const config = getDefaultConfig();
            config.screenBg = '#fff; background-image: url(javascript:alert(1))';
            const result = sanitizeConfig(config);
            assert.equal(result.screenBg, '#f7f9fc');
        });

        it('should sanitize screenBg with event handler to default', function () {
            const config = getDefaultConfig();
            config.screenBg = 'red" onmouseover="alert(1)';
            const result = sanitizeConfig(config);
            assert.equal(result.screenBg, '#f7f9fc');
        });

        it('should sanitize screenBg with backticks to default', function () {
            const config = getDefaultConfig();
            config.screenBg = '`alert(1)`';
            const result = sanitizeConfig(config);
            assert.equal(result.screenBg, '#f7f9fc');
        });

        it('should sanitize screenBg with empty string to default', function () {
            const config = getDefaultConfig();
            config.screenBg = '';
            const result = sanitizeConfig(config);
            assert.equal(result.screenBg, '#f7f9fc');
        });

        it('should sanitize screenBg with null to default', function () {
            const config = getDefaultConfig();
            config.screenBg = null;
            const result = sanitizeConfig(config);
            assert.equal(result.screenBg, '#f7f9fc');
        });

        it('should sanitize screenBg with undefined to default', function () {
            const config = getDefaultConfig();
            config.screenBg = undefined;
            const result = sanitizeConfig(config);
            assert.equal(result.screenBg, '#f7f9fc');
        });

        it('should preserve valid HEX screenBg', function () {
            const config = getDefaultConfig();
            config.screenBg = '#ff0000';
            const result = sanitizeConfig(config);
            assert.equal(result.screenBg, '#ff0000');
        });

        it('should preserve valid RGB screenBg', function () {
            const config = getDefaultConfig();
            config.screenBg = 'rgb(255, 0, 0)';
            const result = sanitizeConfig(config);
            assert.equal(result.screenBg, 'rgb(255, 0, 0)');
        });

        it('should preserve valid named screenBg', function () {
            const config = getDefaultConfig();
            config.screenBg = 'red';
            const result = sanitizeConfig(config);
            assert.equal(result.screenBg, 'red');
        });

        it('should sanitize planBg with javascript injection to default', function () {
            const config = getDefaultConfig();
            config.planBg = 'javascript:alert(1)';
            const result = sanitizeConfig(config);
            assert.equal(result.planBg, '#2a2f36');
        });

        it('should sanitize planBg with data URI injection to default', function () {
            const config = getDefaultConfig();
            config.planBg = 'data:text/html,<script>alert(1)</script>';
            const result = sanitizeConfig(config);
            assert.equal(result.planBg, '#2a2f36');
        });

        it('should sanitize planBg with CSS injection to default', function () {
            const config = getDefaultConfig();
            config.planBg = '#fff; background-image: url(javascript:alert(1))';
            const result = sanitizeConfig(config);
            assert.equal(result.planBg, '#2a2f36');
        });

        it('should sanitize planBg with event handler to default', function () {
            const config = getDefaultConfig();
            config.planBg = 'red" onmouseover="alert(1)';
            const result = sanitizeConfig(config);
            assert.equal(result.planBg, '#2a2f36');
        });

        it('should preserve valid HEX planBg', function () {
            const config = getDefaultConfig();
            config.planBg = '#00ff00';
            const result = sanitizeConfig(config);
            assert.equal(result.planBg, '#00ff00');
        });

        it('should preserve valid RGBA planBg', function () {
            const config = getDefaultConfig();
            config.planBg = 'rgba(0, 255, 0, 0.5)';
            const result = sanitizeConfig(config);
            assert.equal(result.planBg, 'rgba(0, 255, 0, 0.5)');
        });

        it('should preserve valid HSL planBg', function () {
            const config = getDefaultConfig();
            config.planBg = 'hsl(120, 100%, 50%)';
            const result = sanitizeConfig(config);
            assert.equal(result.planBg, 'hsl(120, 100%, 50%)');
        });

        it('should round-trip screenBg through validate→sanitize→validate', function () {
            const config = getDefaultConfig();
            config.screenBg = '#ff0000';
            config.planBg = '#00ff00';
            const validation = validateConfig(config);
            assert.isTrue(validation.isValid(), `Initial validation failed: ${JSON.stringify(validation.errors)}`);
            const sanitized = sanitizeConfig(config);
            assert.equal(sanitized.screenBg, '#ff0000');
            assert.equal(sanitized.planBg, '#00ff00');
            const revalidation = validateConfig(sanitized);
            assert.isTrue(revalidation.isValid(), `Re-validation failed: ${JSON.stringify(revalidation.errors)}`);
        });

        it('should round-trip malicious screenBg through validate→sanitize→validate', function () {
            const config = getDefaultConfig();
            config.screenBg = 'javascript:alert(1)';
            const validation = validateConfig(config);
            assert.isFalse(validation.isValid(), 'Invalid screenBg should fail validation');
            const sanitized = sanitizeConfig(config);
            assert.equal(sanitized.screenBg, '#f7f9fc', 'Invalid screenBg should be replaced with default');
            const revalidation = validateConfig(sanitized);
            assert.isTrue(revalidation.isValid(), `Re-validation failed: ${JSON.stringify(revalidation.errors)}`);
        });
    });

    describe('Device icon color map type validation', function () {
        it('should accept valid string color values in bg map', function () {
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
                            bg: { on: '#ff0000', off: '#00ff00' },
                            color: { on: '#ffffff', off: '#000000' },
                            border: { on: '#0000ff', off: '#ffff00' },
                            slots: { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should reject number value in bg map', function () {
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
                            bg: { on: 123, off: '#fff' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.bg.on') && e.message === 'Must be a string'));
        });

        it('should reject array value in bg map', function () {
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
                            bg: { on: ['#ff0000'], off: '#fff' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.bg.on') && e.message === 'Must be a string'));
        });

        it('should reject boolean value in color map', function () {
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
                            bg: { on: '#fff', off: '#fff' },
                            color: { on: true, off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.color.on') && e.message === 'Must be a string'));
        });

        it('should reject nested object value in border map', function () {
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
                            bg: { on: '#fff', off: '#fff' },
                            color: { on: '#000', off: '#000' },
                            border: { on: { nested: 'value' }, off: '#000' },
                            slots: { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isFalse(result.isValid());
            assert.isTrue(result.errors.some(e => e.path.includes('.border.on') && e.message === 'Must be a string'));
        });

        it('should accept null and undefined values in color maps (silently dropped)', function () {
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
                            bg: { on: '#ff0000', off: null },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should sanitize number value in bg map to dropped key', function () {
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
                            bg: { on: 123, off: '#fff' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } }
                        }
                    }]
                }],
                guides: []
            });
            const sanitized = sanitizeConfig(config);
            const device = sanitized.floors[0].layers[0].devices[0];
            assert.notProperty(device.icon.bg, 'on');
            assert.equal(device.icon.bg.off, '#fff');
        });
    });

    describe('CSS named colors validation', function () {
        it('should accept rebeccapurple as named color', function () {
            assert.isTrue(isValidCssColor('rebeccapurple'));
        });

        it('should accept aliceblue as named color', function () {
            assert.isTrue(isValidCssColor('aliceblue'));
        });

        it('should accept darkslategray as named color', function () {
            assert.isTrue(isValidCssColor('darkslategray'));
        });

        it('should accept gray and grey as named colors', function () {
            assert.isTrue(isValidCssColor('gray'));
            assert.isTrue(isValidCssColor('grey'));
        });

        it('should reject mint as named color', function () {
            assert.isFalse(isValidCssColor('mint'));
        });

        it('should reject cream as named color', function () {
            assert.isFalse(isValidCssColor('cream'));
        });

        it('should reject peach as named color', function () {
            assert.isFalse(isValidCssColor('peach'));
        });

        it('should reject lightturquoise as named color', function () {
            assert.isFalse(isValidCssColor('lightturquoise'));
        });

        it('should reject arbitrary string as named color', function () {
            assert.isFalse(isValidCssColor('foobar'));
            assert.isFalse(isValidCssColor('not-a-color'));
        });

        it('should reject dangerous strings as named colors', function () {
            assert.isFalse(isValidCssColor('<script>alert(1)</script>'));
            assert.isFalse(isValidCssColor('red" onmouseover="alert(1)'));
            assert.isFalse(isValidCssColor('url(javascript:alert(1))'));
            assert.isFalse(isValidCssColor('expression(alert(1))'));
        });

        it('should accept rebeccapurple in device icon color map', function () {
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
                            bg: { on: 'rebeccapurple', off: '#fff' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept navy as named color', function () {
            assert.isTrue(isValidCssColor('navy'));
        });

        it('should accept navy in device icon color map', function () {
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
                            bg: { on: 'navy', off: '#fff' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept all standard CSS named colors', function () {
            const standardColors = [
                'aliceblue','antiquewhite','aqua','aquamarine','azure','beige','bisque','black',
                'blanchedalmond','blue','blueviolet','brown','burlywood','cadetblue','chartreuse',
                'chocolate','coral','cornflowerblue','cornsilk','crimson','cyan','darkblue',
                'darkcyan','darkgoldenrod','darkgray','darkgreen','darkgrey','darkkhaki',
                'darkmagenta','darkolivegreen','darkorange','darkorchid','darkred','darksalmon',
                'darkseagreen','darkslateblue','darkslategray','darkslategrey','darkturquoise',
                'darkviolet','deeppink','deepskyblue','dimgray','dimgrey','dodgerblue','firebrick',
                'floralwhite','forestgreen','fuchsia','gainsboro','ghostwhite','gold','goldenrod',
                'gray','grey','green','greenyellow','honeydew','hotpink','indianred','indigo',
                'ivory','khaki','lavender','lavenderblush','lawngreen','lemonchiffon','lightblue',
                'lightcoral','lightcyan','lightgoldenrodyellow','lightgray','lightgrey','lightgreen',
                'lightpink','lightsalmon','lightseagreen','lightskyblue','lightslategray',
                'lightslategrey','lightsteelblue','lightyellow','lime','limegreen','linen',
                'magenta','maroon','mediumaquamarine','mediumblue','mediumorchid','mediumpurple',
                'mediumseagreen','mediumslateblue','mediumspringgreen','mediumturquoise',
                'mediumvioletred','midnightblue','mintcream','mistyrose','moccasin','navy',
                'navajowhite','oldlace','olive','olivedrab','orange','orangered','orchid',
                'palegoldenrod','palegreen','paleturquoise','palevioletred','papayawhip',
                'peachpuff','peru','pink','plum','powderblue','purple','rebeccapurple','red',
                'rosybrown','royalblue','saddlebrown','salmon','sandybrown','seagreen','seashell',
                'sienna','silver','skyblue','slateblue','slategray','slategrey','snow','springgreen',
                'steelblue','tan','teal','thistle','tomato','turquoise','violet','wheat','white',
                'whitesmoke','yellow','yellowgreen'
            ];
            standardColors.forEach(color => {
                assert.isTrue(isValidCssColor(color), `Should accept standard CSS color: ${color}`);
            });
        });

        it('should accept navy as named color', function () {
            assert.isTrue(isValidCssColor('navy'));
        });

        it('should accept navy in device icon color map', function () {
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
                        stateIds: ['test.state'],
                        x: 50,
                        y: 50,
                        icon: {
                            kind: 'emoji',
                            value: '💡',
                            bg: { on: 'navy', off: '#fff' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } }
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept device icon with missing value (emoji kind)', function () {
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
                        stateIds: ['test.state'],
                        x: 50,
                        y: 50,
                        icon: {
                            kind: 'emoji',
                            value: ''
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept device icon with missing value (mfd kind)', function () {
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
                        stateIds: ['test.state'],
                        x: 50,
                        y: 50,
                        icon: {
                            kind: 'mfd',
                            value: ''
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should accept device without stateIds', function () {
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
                        x: 50,
                        y: 50,
                        icon: {
                            kind: 'emoji',
                            value: '💡'
                        }
                    }]
                }],
                guides: []
            });
            const result = validateConfig(config);
            assert.isTrue(result.isValid(), `Validation errors: ${JSON.stringify(result.errors)}`);
        });

        it('should migrate config with missing icon.value', function () {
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
                        stateIds: ['test.state'],
                        x: 50,
                        y: 50,
                        icon: {
                            kind: 'emoji'
                        }
                    }]
                }],
                guides: []
            });

            // Step 1: validate - missing value is allowed
            const validation = validateConfig(config);
            assert.isTrue(validation.isValid(), `Config with missing icon.value should pass validation: ${JSON.stringify(validation.errors)}`);

            // Step 2: sanitize - should add empty value
            const sanitized = sanitizeConfig(config);
            const device = sanitized.floors[0].layers[0].devices[0];
            assert.equal(device.icon.value, '', 'Sanitized icon value should be empty string');

            // Step 3: re-validate - should pass
            const revalidation = validateConfig(sanitized);
            assert.isTrue(revalidation.isValid(), `Re-validation failed: ${JSON.stringify(revalidation.errors)}`);
        });

        it('should migrate config with missing stateIds', function () {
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
                        x: 50,
                        y: 50,
                        icon: {
                            kind: 'emoji',
                            value: '💡'
                        }
                    }]
                }],
                guides: []
            });

            // Step 1: validate - missing stateIds is allowed
            const validation = validateConfig(config);
            assert.isTrue(validation.isValid(), `Config with missing stateIds should pass validation: ${JSON.stringify(validation.errors)}`);

            // Step 2: sanitize - should add empty stateIds array
            const sanitized = sanitizeConfig(config);
            const device = sanitized.floors[0].layers[0].devices[0];
            assert.deepEqual(device.stateIds, [], 'Sanitized device should have empty stateIds array');

            // Step 3: re-validate - should pass
            const revalidation = validateConfig(sanitized);
            assert.isTrue(revalidation.isValid(), `Re-validation failed: ${JSON.stringify(revalidation.errors)}`);
        });

        it('should perform full migration cycle: invalid config → sanitize → validate', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test Floor',
                layers: [{
                    id: 'layer_1',
                    name: 'Test Layer',
                    devices: [{
                        id: 'dev_1',
                        name: 'Device Without State',
                        objType: 'switch',
                        x: 25,
                        y: 75,
                        icon: {
                            kind: 'emoji',
                            value: ''
                        }
                    }]
                }],
                guides: []
            });

            // Validate - missing icon.value and stateIds are allowed
            let validation = validateConfig(config);
            assert.isTrue(validation.isValid(), 'Config with missing icon.value and stateIds should pass validation');

            // Sanitize - should normalize values
            const sanitized = sanitizeConfig(config);
            const device = sanitized.floors[0].layers[0].devices[0];
            assert.equal(device.icon.value, '', 'Empty icon value should be preserved as empty string');
            assert.deepEqual(device.stateIds, [], 'Missing stateIds should become empty array');

            // Re-validate - should pass
            validation = validateConfig(sanitized);
            assert.isTrue(validation.isValid(), `Re-validation after sanitization should pass: ${JSON.stringify(validation.errors)}`);

            // Idempotency: sanitize again should not change anything
            const sanitizedAgain = sanitizeConfig(sanitized);
            assert.deepEqual(sanitizedAgain, sanitized, 'Sanitization should be idempotent');
        });
    });

    describe('Config migration lifecycle (validate → sanitize → validate)', function () {
        it('should migrate config with missing icon.value', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test Floor',
                layers: [{
                    id: 'layer_1',
                    name: 'Test Layer',
                    devices: [{
                        id: 'dev_1',
                        name: 'Test Device',
                        objType: 'switch',
                        stateIds: ['switch.0.living'],
                        x: 50,
                        y: 50,
                        icon: {
                            kind: 'emoji'
                        }
                    }]
                }],
                guides: []
            });

            // Step 1: validate - missing icon.value is now allowed
            const validation = validateConfig(config);
            assert.isTrue(validation.isValid(), `Config with missing icon.value should pass validation: ${JSON.stringify(validation.errors)}`);

            // Step 2: sanitize - should fill in missing value with empty string
            const sanitized = sanitizeConfig(config);
            const device = sanitized.floors[0].layers[0].devices[0];
            assert.equal(device.icon.value, '', 'Empty icon value should be preserved as empty string');
            assert.equal(device.icon.kind, 'emoji');

            // Step 3: re-validate - should pass
            const revalidation = validateConfig(sanitized);
            assert.isTrue(revalidation.isValid(), `Re-validation after sanitization should pass: ${JSON.stringify(revalidation.errors)}`);
        });

        it('should migrate config with missing stateIds', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test',
                layers: [{
                    id: 'layer_1',
                    name: 'Test Layer',
                    devices: [{
                        id: 'dev_1',
                        name: 'Test Device',
                        objType: 'switch',
                        x: 50,
                        y: 50,
                        icon: {
                            kind: 'emoji',
                            value: '💡'
                        }
                    }]
                }],
                guides: []
            });

            // Step 1: validate - missing stateIds should pass (optional)
            let validation = validateConfig(config);
            assert.isTrue(validation.isValid(), `Config with missing stateIds should pass validation: ${JSON.stringify(validation.errors)}`);

            // Step 2: sanitize - should add empty stateIds array
            const sanitized = sanitizeConfig(config);
            const device = sanitized.floors[0].layers[0].devices[0];
            assert.deepEqual(device.stateIds, [], 'Missing stateIds should become empty array');

            // Step 3: re-validate - should pass
            validation = validateConfig(sanitized);
            assert.isTrue(validation.isValid(), `Re-validation after sanitization should pass: ${JSON.stringify(validation.errors)}`);
        });

        it('should perform full migration cycle: invalid config → sanitize → validate', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test Floor',
                layers: [{
                    id: 'layer_1',
                    name: 'Test Layer',
                    devices: [{
                        id: 'dev_1',
                        name: 'Device Without State',
                        objType: 'switch',
                        x: 25,
                        y: 75,
                        icon: {
                            kind: 'emoji',
                            value: ''
                        }
                    }]
                }],
                guides: []
            });

            // Validate - missing icon.value and stateIds are allowed
            let validation = validateConfig(config);
            assert.isTrue(validation.isValid(), 'Config with missing icon.value and stateIds should pass validation');

            // Sanitize - should normalize values
            const sanitized = sanitizeConfig(config);
            const device = sanitized.floors[0].layers[0].devices[0];
            assert.equal(device.icon.value, '', 'Empty icon value should be preserved as empty string');
            assert.deepEqual(device.stateIds, [], 'Missing stateIds should become empty array');

            // Re-validate - should pass
            validation = validateConfig(sanitized);
            assert.isTrue(validation.isValid(), `Re-validation after sanitization should pass: ${JSON.stringify(validation.errors)}`);

            // Idempotency: sanitize again should not change anything
            const sanitizedAgain = sanitizeConfig(sanitized);
            assert.deepEqual(sanitizedAgain, sanitized, 'Sanitization should be idempotent');
        });

        it('should sanitize invalid color values in device icon color maps', function () {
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
                        stateIds: ['test.state'],
                        x: 50,
                        y: 50,
                        icon: {
                            kind: 'emoji',
                            value: '💡',
                            bg: { on: 'javascript:alert(1)', off: '#fff' },
                            color: { on: '#000', off: '#000' },
                            border: { on: '#000', off: '#000' },
                            slots: { on: { kind: 'emoji', value: '🔆' }, off: { kind: 'emoji', value: '🌑' } }
                        }
                    }]
                }],
                guides: []
            });

            // Validate - invalid color should fail
            let validation = validateConfig(config);
            assert.isFalse(validation.isValid(), 'Invalid color in icon.bg should fail validation');

            // Sanitize - should remove invalid color values
            const sanitized = sanitizeConfig(config);
            const device = sanitized.floors[0].layers[0].devices[0];
            assert.notProperty(device.icon.bg, 'on', 'Invalid color value should be removed from bg map');
            assert.equal(device.icon.bg.off, '#fff', 'Valid color values should be preserved');

            // Re-validate - should pass
            validation = validateConfig(sanitized);
            assert.isTrue(validation.isValid(), `Re-validation after sanitization should pass: ${JSON.stringify(validation.errors)}`);
        });

        it('should not rewrite config when no changes needed', function () {
            const config = getDefaultConfig();
            config.floors.push({
                id: 'floor_1',
                name: 'Test Floor',
                layers: [{
                    id: 'layer_1',
                    name: 'Test Layer',
                    devices: [{
                        id: 'dev_1',
                        name: 'Test Device',
                        objType: 'switch',
                        stateIds: ['switch.0.living'],
                        x: 50,
                        y: 50,
                        icon: {
                            kind: 'emoji',
                            value: '💡'
                        }
                    }]
                }],
                guides: []
            });

            // Validate - should pass as-is
            let validation = validateConfig(config);
            assert.isTrue(validation.isValid(), `Valid config should pass validation: ${JSON.stringify(validation.errors)}`);

            // Sanitize - should produce logically equivalent config
            const sanitized = sanitizeConfig(config);

            // Re-validate - should still pass
            validation = validateConfig(sanitized);
            assert.isTrue(validation.isValid(), `Re-validation after sanitization should pass: ${JSON.stringify(validation.errors)}`);
        });
    });
});