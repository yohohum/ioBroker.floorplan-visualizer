'use strict';

/**
 * Floor Plan Visualizer - ioBroker Adapter
 * @module floorplan-visualizer
 * @version 15.3.0
 */

const utils = require('@iobroker/adapter-core');
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const zlib = require('zlib');
const cookieParser = require('cookie-parser');
const session = require('express-session');
const { DOMParser } = require('xmldom');
const { XMLSerializer } = require('xmldom');
const { validateConfig, sanitizeConfig, getDefaultConfig } = require('./lib/configValidator');

/**
 * @typedef {Object} FloorConfig
 * @property {string} id
 * @property {string} name
 * @property {string} [slug]
 * @property {string} [image]
 * @property {Object} [icon]
 * @property {Array<LayerConfig>} [layers]
 * @property {Array<GuideConfig>} [guides]
 */

/**
 * @typedef {Object} LayerConfig
 * @property {string} id
 * @property {string} name
 * @property {Object} [icon]
 * @property {Array<DeviceConfig>} [devices]
 */

/**
 * @typedef {Object} DeviceConfig
 * @property {string} id
 * @property {string} name
 * @property {string} objType
 * @property {Array<string>} stateIds
 * @property {number} x
 * @property {number} y
 * @property {boolean} [locked]
 * @property {number} [lockedUntil]
 * @property {Object} [icon]
 * @property {Object} [valueFont]
 * @property {Object} [nameFont]
 * @property {boolean} [showValue]
 * @property {boolean} [showName]
 * @property {Array<string>} [prefixes]
 * @property {Array<string>} [postfixes]
 * @property {number} [warnBelow]
 * @property {number} [warnAbove]
 */

/**
 * @typedef {Object} GuideConfig
 * @property {string} id
 * @property {'h'|'v'} type
 * @property {number} position
 */

/**
 * @typedef {Object} BarConfig
 * @property {number} height
 * @property {number} width
 * @property {number} gap
 * @property {number} radius
 * @property {'h'|'v'} orient
 * @property {'top'|'bottom'|'left'|'right'} position
 * @property {'center'|'left'|'right'} align
 * @property {'left'|'center'|'right'} textAlign
 * @property {Object} [icon]
 * @property {'left'|'right'} iconPos
 * @property {Object} active
 * @property {Object} inactive
 */

class FloorplanVisualizer extends utils.Adapter {
    /**
     * @param {Partial<utils.AdapterOptions>} [options]
     */
    constructor(options = {}) {
        super({
            ...options,
            name: 'floorplan-visualizer'
        });

        /** @type {http.Server|null} */
        this.adminServer = null;
        /** @type {http.Server|null} */
        this.presentationServer = null;
        /** @type {string|null} */
        this.uploadDir = null;
        /** @type {string|null} */
        this.iconsDir = null;
        /** @type {string} */
        this.webHost = '127.0.0.1';
        /** @type {number} */
        this.webPort = 8082;
        /** @type {string|null} */
        this.adminApiToken = null;
        /** @type {string|null} */
        this.sessionSecret = null;
        /** @type {Set<string>} */
        this.allowedPresentationStateIds = new Set();
        /** @type {Map<string, string>} */
        this.allowedPresentationStateTypes = new Map();
        /** @type {Object|null} */
        this.currentConfig = null;
        /** @type {Object|null} */
        this.objectsCache = null;
        /** @type {Map<string, {count: number, resetTime: number}>} */
        this.loginAttempts = new Map();

        this.on('ready', this.onReady.bind(this));
        this.on('unload', this.onUnload.bind(this));
        this.on('objectChange', this.onObjectChange.bind(this));
        this.on('stateChange', this.onStateChange.bind(this));
    }

    /**
     * Adapter ready - initialize servers and configuration
     */
    async onReady() {
        this.log.info(`Starting ${this.namespace} v${this.version}`);

        try {
            // Ensure config state exists and is valid
            await this.ensureConfigState();

            // Initialize directories
            this.uploadDir = this.getUploadDir();
            this.iconsDir = this.findIconsDir();

            // Detect web adapter port
            await this.detectWebAdapter();

            // Generate or load admin API token
            await this.initAdminApiToken();

            // Generate or load session secret for admin authentication
            await this.initSessionSecret();

            // Load current config and build allowed state IDs for presentation
            await this.loadConfigAndBuildAllowlist();

            // Validate and normalize config
            this.validateAndNormalizeConfig();

            // Start HTTP servers with separate apps and rollback on failure
            try {
                await this.startServer(this.config.adminPort, 'admin');
                try {
                    await this.startServer(this.config.presentationPort, 'presentation');
                } catch (e) {
                    // Rollback: close admin server if presentation failed
                    this.log.error(`Presentation server failed to start, rolling back admin server: ${e.message}`);
                    await this.closeServer(this.adminServer, 'admin');
                    this.adminServer = null;
                    throw e;
                }
            } catch (e) {
                this.log.error(`Failed to start servers: ${e.message}`);
                throw e;
            }

            this.log.info('Adapter started successfully');
        } catch (e) {
            this.log.error(`Adapter startup failed: ${e.message}`);
            throw e;
        }
    }

    /**
     * Close a server gracefully
     * @param {http.Server|null} server
     * @param {string} kind
     */
    async closeServer(server, kind) {
        if (!server) return;
        try {
            await new Promise((resolve) => server.close(resolve));
            this.log.debug(`${kind} server closed`);
        } catch (e) {
            this.log.warn(`Error closing ${kind} server: ${e.message}`);
        }
    }

    /**
     * Validate and normalize adapter configuration
     */
    validateAndNormalizeConfig() {
        // Validate adminPort
        const adminPort = parseInt(this.config.adminPort, 10);
        if (isNaN(adminPort) || adminPort < 1 || adminPort > 65535) {
            this.log.warn(`Invalid adminPort: ${this.config.adminPort}, using default 8083`);
            this.config.adminPort = 8083;
        } else {
            this.config.adminPort = adminPort;
        }

        // Validate presentationPort
        const presentationPort = parseInt(this.config.presentationPort, 10);
        if (isNaN(presentationPort) || presentationPort < 1 || presentationPort > 65535) {
            this.log.warn(`Invalid presentationPort: ${this.config.presentationPort}, using default 8084`);
            this.config.presentationPort = 8084;
        } else {
            this.config.presentationPort = presentationPort;
        }

        // Check for port conflict
        if (this.config.adminPort === this.config.presentationPort) {
            this.log.warn('Admin and presentation ports are the same, changing presentation port');
            this.config.presentationPort = this.config.adminPort === 8083 ? 8084 : 8083;
        }

        // Validate bind address
        if (typeof this.config.bind !== 'string' || this.config.bind.trim() === '') {
            this.log.warn(`Invalid bind address: ${this.config.bind}, using default 0.0.0.0`);
            this.config.bind = '0.0.0.0';
        } else {
            this.config.bind = this.config.bind.trim();
        }
    }

    /**
     * Load config and build allowlist of state IDs that presentation can access
     * Throws on error to ensure caller can handle failures
     */
    async loadConfigAndBuildAllowlist() {
        const state = await this.getStateAsync('config');
        if (!state || !state.val) {
            // No config yet - start with empty allowlist
            this.currentConfig = getDefaultConfig();
            this.buildPresentationAllowlist(this.currentConfig);
            return;
        }

        let parsed;
        try {
            parsed = JSON.parse(state.val);
        } catch (e) {
            throw new Error(`Invalid config JSON: ${e.message}`);
        }

        // Sanitize first to fix invalid fields, then validate
        const sanitized = sanitizeConfig(parsed);
        const validation = validateConfig(sanitized);
        if (!validation.isValid()) {
            const errorMsg = validation.errors.map(e => `${e.path}: ${e.message}`).join('; ');
            throw new Error(`Config validation failed: ${errorMsg}`);
        }

        this.currentConfig = sanitized;
        this.buildPresentationAllowlist(this.currentConfig);
    }

    /**
     * Build set of allowed state IDs from config for presentation mode
     * Also tracks device type for each state ID
     * @param {Object} config
     */
    buildPresentationAllowlist(config) {
        this.allowedPresentationStateIds.clear();
        this.allowedPresentationStateTypes.clear();
        // Track conflicts for duplicate state IDs
        const stateIdConflicts = new Map();
        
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
                                // Track device type for each state ID
                                // Only 'switch' devices are controllable via Presentation
                                // Fail-closed: only explicitly 'switch' type is allowed for write access
                                const deviceType = (device.objType === 'switch') ? 'switch' : 'other';
                                this.allowedPresentationStateTypes.set(stateId, deviceType);
                                
                                // Track conflicts for duplicate state IDs
                                if (!stateIdConflicts.has(stateId)) {
                                    stateIdConflicts.set(stateId, new Set());
                                }
                                stateIdConflicts.get(stateId).add(deviceType);
                            }
                        }
                    }
                }
            }
        }
        
        // Resolve conflicts: if a stateId has multiple device types, deny write access (fail-closed)
        for (const [stateId, types] of stateIdConflicts) {
            if (types.size > 1 || (types.size === 1 && !types.has('switch'))) {
                this.allowedPresentationStateTypes.set(stateId, 'other');
            }
        }
        
        this.log.debug(`Presentation allowlist contains ${this.allowedPresentationStateIds.size} state IDs`);
    }

    /**
     * Build allowlist from a config object (without modifying current state)
     * @param {Object} config
     * @returns {Map<string, string>} Map of stateId -> deviceType
     */
    buildAllowlistFromConfig(config) {
        const allowlist = new Map();
        const stateIdConflicts = new Map();
        if (!config || !Array.isArray(config.floors)) return allowlist;

        for (const floor of config.floors) {
            if (!Array.isArray(floor.layers)) continue;
            for (const layer of floor.layers) {
                if (!Array.isArray(layer.devices)) continue;
                for (const device of layer.devices) {
                    if (Array.isArray(device.stateIds)) {
                        for (const stateId of device.stateIds) {
                            if (stateId && typeof stateId === 'string') {
                                // Fail-closed: only explicitly 'switch' type is allowed for write access
                                const deviceType = (device.objType === 'switch') ? 'switch' : 'other';
                                allowlist.set(stateId, deviceType);
                                
                                // Track conflicts for duplicate state IDs
                                if (!stateIdConflicts.has(stateId)) {
                                    stateIdConflicts.set(stateId, new Set());
                                }
                                stateIdConflicts.get(stateId).add(deviceType);
                            }
                        }
                    }
                }
            }
        }
        
        // Resolve conflicts: if a stateId has multiple device types, deny write access (fail-closed)
        for (const [stateId, types] of stateIdConflicts) {
            if (types.size > 1 || (types.size === 1 && !types.has('switch'))) {
                allowlist.set(stateId, 'other');
            }
        }
        
        return allowlist;
    }

    /**
     * Apply a new allowlist atomically
     * @param {Map<string, string>} newAllowlist
     */
    applyAllowlist(newAllowlist) {
        this.allowedPresentationStateIds.clear();
        this.allowedPresentationStateTypes.clear();
        for (const [stateId, deviceType] of newAllowlist) {
            this.allowedPresentationStateIds.add(stateId);
            this.allowedPresentationStateTypes.set(stateId, deviceType);
        }
        this.log.debug(`Presentation allowlist updated, contains ${this.allowedPresentationStateIds.size} state IDs`);
    }

    /**
     * Check if a state ID is allowed for presentation access
     * @param {string} stateId
     * @returns {boolean}
     */
    isStateAllowedForPresentation(stateId) {
        return this.allowedPresentationStateIds.has(stateId);
    }

    /**
     * Check if a state ID is allowed for WRITE access in presentation mode
     * Only 'switch' device types are controllable
     * @param {string} stateId
     * @returns {boolean}
     */
    isStateWritableInPresentation(stateId) {
        if (!this.allowedPresentationStateIds.has(stateId)) {
            return false;
        }
        const deviceType = this.allowedPresentationStateTypes.get(stateId);
        // Only 'switch' type devices are controllable in presentation mode
        // 'indicator' and 'value' are read-only
        return deviceType === 'switch';
    }

    /**
     * Middleware to verify admin API session
     * @param {express.Request} req
     * @param {express.Response} res
     * @param {Function} next
     */
    requireAdminAuth(req, res, next) {
        // Check session authentication
        if (req.session && req.session.authenticated) {
            return next();
        }

        // Also support Bearer token for API clients
        const authHeader = req.headers.authorization;
        const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;

        if (token && token === this.adminApiToken) {
            return next();
        }

        // Debug logging for token mismatch (no token material is ever written to logs)
        this.log.debug('Admin API authentication failed: invalid token');
        
        this.log.warn(`Unauthorized admin API access from ${req.ip}: ${req.method} ${req.path}`);
        return res.status(401).json({ error: 'Unauthorized' });
    }

    /**
     * Middleware to verify presentation access (read-only, allowlisted states only)
     * @param {express.Request} req
     * @param {express.Response} res
     * @param {Function} next
     */
    requirePresentationAuth(req, res, next) {
        // For presentation, we allow read access to config and version without auth
        // but state writes require the state to be in allowlist
        next();
    }

    /**
     * Validates and safely writes a state value
     * @param {string} stateId - The state ID to write
     * @param {*} val - The value to write
     * @param {boolean} checkAllowlist - Whether to check presentation allowlist
     * @returns {Promise<{success: boolean, error?: string}>}
     */
    async safeSetState(stateId, val, checkAllowlist = false) {
        // Check allowlist if required (for presentation mode)
        if (checkAllowlist) {
            if (!this.isStateAllowedForPresentation(stateId)) {
                return { success: false, error: 'State not controllable in presentation mode' };
            }
            // Only 'switch' device types are writable in presentation mode
            // 'indicator' and 'value' are read-only
            if (!this.isStateWritableInPresentation(stateId)) {
                return { success: false, error: 'State is read-only in presentation mode (only switch devices are controllable)' };
            }
        }

        try {
            // Get the state object to validate
            const stateObj = await this.getForeignObjectAsync(stateId);
            if (!stateObj) {
                return { success: false, error: 'State not found' };
            }

            if (stateObj.type !== 'state') {
                return { success: false, error: 'Object is not a state' };
            }

            if (!stateObj.common) {
                return { success: false, error: 'State has no common definition' };
            }

            if (stateObj.common.write !== true) {
                return { success: false, error: 'State is not writable' };
            }

            // Validate value type matches state type
            const expectedType = stateObj.common.type;
            if (expectedType === 'boolean' && typeof val !== 'boolean') {
                return { success: false, error: 'Value must be boolean' };
            }
            if (expectedType === 'number' && typeof val !== 'number') {
                return { success: false, error: 'Value must be a number' };
            }
            if (expectedType === 'string' && typeof val !== 'string') {
                return { success: false, error: 'Value must be a string' };
            }

            // Check numeric constraints
            if (expectedType === 'number' && typeof val === 'number') {
                if (!Number.isFinite(val)) {
                    return { success: false, error: 'Value must be a finite number' };
                }
                if (stateObj.common.min !== undefined && val < stateObj.common.min) {
                    return { success: false, error: `Value must be >= ${stateObj.common.min}` };
                }
                if (stateObj.common.max !== undefined && val > stateObj.common.max) {
                    return { success: false, error: `Value must be <= ${stateObj.common.max}` };
                }
            }

            // Write the state
            await this.setForeignStateAsync(stateId, val, false);
            return { success: true };
        } catch (e) {
            this.log.error(`Safe set state error for ${stateId}: ${e.message}`);
            return { success: false, error: 'Internal error' };
        }
    }

    /**
     * Ensure config state exists with default structure
     * Migrates invalid configs to valid ones via sanitization loop
     */
    async ensureConfigState() {
        const defaultConfig = getDefaultConfig();

        await this.setObjectNotExistsAsync('config', {
            type: 'state',
            common: {
                name: 'Floorplan Configuration',
                type: 'json',
                role: 'config',
                read: true,
                write: true,
                desc: 'Visualizer configuration (floors, layers, devices, settings)'
            },
            native: {}
        });

        const existing = await this.getStateAsync('config');
        if (!existing || !existing.val) {
            await this.setStateAsync('config', { val: JSON.stringify(defaultConfig), ack: true });
            this.log.debug('Created default configuration');
            return;
        }

        // Sanitize first to fix invalid fields, then validate once
        let parsed;
        try {
            parsed = JSON.parse(existing.val);
        } catch (e) {
            this.log.warn(`Could not parse existing config JSON, recreating default: ${e.message}`);
            await this.setStateAsync('config', { val: JSON.stringify(defaultConfig), ack: true });
            return;
        }

        const sanitized = sanitizeConfig(parsed);

        // Validate the sanitized config
        const validation = validateConfig(sanitized);
        if (!validation.isValid()) {
            const errorMsg = validation.errors.map(e => `${e.path}: ${e.message}`).join('; ');
            this.log.error(`Configuration migration failed: ${errorMsg}`);
            throw new Error(`Config migration failed: ${errorMsg}`);
        }

        // Check if sanitization changed anything
        const sanitizedJson = JSON.stringify(sanitized);
        const parsedJson = JSON.stringify(parsed);

        if (sanitizedJson !== parsedJson) {
            // Config was changed by sanitization - persist the migrated config
            await this.setStateAsync('config', { val: JSON.stringify(sanitized), ack: true });
            this.log.info('Configuration migrated and saved successfully');
        }

        this.currentConfig = sanitized;
        this.buildPresentationAllowlist(sanitized);
    }

    /**
     * Get upload directory for user files
     * @returns {string}
     */
    getUploadDir() {
        let baseDir;
        try {
            baseDir = utils.getAbsoluteDefaultDataDir();
        } catch (e) {
            baseDir = '/opt/iobroker/iobroker-data';
        }
        const dir = path.join(baseDir, 'floorplan-visualizer.0', 'uploads');
        try {
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
        } catch (e) {
            this.log.warn(`Could not create upload directory: ${e.message}`);
        }
        return dir;
    }

    /**
     * Find MFD icons directory
     * @returns {string|null}
     */
    findIconsDir() {
        const candidates = [
            '/opt/iobroker/iobroker-data/files/icons-mfd-png',
            path.join(process.cwd(), 'iobroker-data', 'files', 'icons-mfd-png'),
            path.join(__dirname, '..', '..', 'iobroker-data', 'files', 'icons-mfd-png'),
            path.join(__dirname, '..', 'iobroker.icons-mfd-png')
        ];

        for (const dir of candidates) {
            try {
                if (fs.existsSync(dir) && fs.readdirSync(dir).some(f => f.endsWith('.png'))) {
                    return dir;
                }
            } catch (e) {
                // ignore
            }
        }
        return null;
    }

    /**
     * Detect web adapter port for icon proxying
     */
    async detectWebAdapter() {
        try {
            const webAdapter = await this.getForeignObjectAsync('system.adapter.web.0');
            if (webAdapter && webAdapter.native && webAdapter.native.port) {
                this.webPort = webAdapter.native.port;
            }
        } catch (e) {
            this.log.debug('Web adapter not found, using default port');
        }
    }

    /**
     * Check if buffer contains SVG content (handles XML declaration and BOM)
     * @param {Buffer} data
     * @returns {boolean}
     */
    isSvgContent(data) {
        if (data.length < 5) return false;
        // Convert first 100 bytes to string to check for SVG
        const str = data.toString('utf8', 0, Math.min(100, data.length));
        // Remove BOM if present
        const cleaned = str.replace(/^\uFEFF/, '');
        // Check for optional XML declaration followed by <svg
        return /^(\s*<\?xml[^?]*\?>\s*)?\s*<svg/i.test(cleaned);
    }

    /**
     * Validate file content by checking magic bytes/signatures and structure
     * @param {Buffer} data - File data buffer
     * @param {string} filename - Original filename for extension check
     * @returns {{valid: boolean, mimeType: string, error?: string}}
     */
    validateFileContent(data, filename) {
        if (!data || data.length === 0) {
            return { valid: false, mimeType: '', error: 'Empty file' };
        }

        // Limit file size
        const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
        if (data.length > MAX_FILE_SIZE) {
            return { valid: false, mimeType: '', error: 'File too large (max 10MB)' };
        }

        // Check file signatures (magic bytes) and validate structure
        let mimeType = '';
        if (data.length >= 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47 &&
            data[4] === 0x0d && data[5] === 0x0a && data[6] === 0x1a && data[7] === 0x0a) {
            // Full PNG signature: 89 50 4E 47 0D 0A 1A 0A
            mimeType = 'image/png';
            // Validate PNG structure - check for IHDR chunk
            if (!this.validatePngStructure(data)) {
                return { valid: false, mimeType: '', error: 'Invalid PNG structure' };
            }
        } else if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
            // JPEG signature: FF D8 FF
            mimeType = 'image/jpeg';
            // Validate JPEG structure - check for proper markers
            if (!this.validateJpegStructure(data)) {
                return { valid: false, mimeType: '', error: 'Invalid JPEG structure' };
            }
        } else if (this.isSvgContent(data)) {
            mimeType = 'image/svg+xml';
        } else {
            return { valid: false, mimeType: '', error: 'Unsupported file type. Only PNG, JPEG, and SVG are allowed.' };
        }

        // Verify extension matches detected type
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

    /**
     * CRC32 implementation (table-based, ISO 3309) used by PNG chunks.
     * @param {Buffer} data - Input data
     * @returns {number} Unsigned 32-bit CRC value
     */
    static crc32(data) {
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

    /**
     * Validate PNG structure by checking full chunk structure, CRC, chunk order,
     * chunk type names, PLTE rules, IDAT continuity, zlib decompression, filter
     * bytes, and decompression bomb protection.
     *
     * This is a structural validator: it checks PNG container integrity and
     * performs zlib decompression of IDAT data to verify the image data stream.
     * It does NOT perform full PNG decoding (color conversion, interlace
     * reconstruction, etc.). Callers requiring full decode guarantees should
     * use an independent PNG decoder.
     * @param {Buffer} data - PNG file data
     * @returns {boolean}
     */
    validatePngStructure(data) {
        const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
        const MAX_DIMENSION = 16384;
        const MAX_PIXELS = 40000000;
        const MAX_CHUNK_LENGTH = 0x7FFFFFFF; // 2^31 - 1

        // 1. Check full PNG signature (8 bytes)
        if (data.length < 8 || !data.subarray(0, 8).equals(PNG_SIGNATURE)) {
            return false;
        }

        let offset = 8;
        let foundIhdr = false;
        let foundPlte = false;
        let foundIdat = false;
        let foundIend = false;
        let idatSequenceEnded = false; // Once non-IDAT seen after IDAT starts, no more IDAT
        const idatChunks = []; // Collect IDAT data for zlib validation
        let ihdrData = null;
        let firstChunk = true; // The first chunk after signature must be IHDR

        while (offset < data.length) {
            // 2. Read chunk length (4 bytes) with bounds check
            if (offset + 4 > data.length) {
                return false;
            }
            const chunkLength = data.readUInt32BE(offset);
            offset += 4;

            // Reject chunk length > 2^31 - 1
            if (chunkLength > MAX_CHUNK_LENGTH) {
                return false;
            }

            // 3. Read chunk type (4 bytes) with bounds check
            if (offset + 4 > data.length) {
                return false;
            }
            const chunkTypeBuf = data.subarray(offset, offset + 4);
            const chunkType = chunkTypeBuf.toString('ascii');
            offset += 4;

            // Validate chunk type name: all 4 bytes ASCII letters, 3rd byte uppercase
            if (!FloorplanVisualizer.isValidPngChunkType(chunkTypeBuf)) {
                return false;
            }

            // Reject unknown critical chunks
            if (FloorplanVisualizer.isPngChunkCritical(chunkTypeBuf) &&
                chunkType !== 'IHDR' && chunkType !== 'PLTE' &&
                chunkType !== 'IDAT' && chunkType !== 'IEND') {
                return false;
            }

            // First chunk after signature must be IHDR
            if (firstChunk && chunkType !== 'IHDR') {
                return false;
            }
            firstChunk = false;

            // 4. Read chunk data with bounds check
            if (offset + chunkLength > data.length) {
                return false;
            }
            const chunkData = data.subarray(offset, offset + chunkLength);
            offset += chunkLength;

            // 5. Read and verify CRC (4 bytes) with bounds check
            if (offset + 4 > data.length) {
                return false;
            }
            const expectedCrc = data.readUInt32BE(offset);
            offset += 4;

            // 6. Verify CRC covers type + data
            const crcInput = Buffer.concat([chunkTypeBuf, chunkData]);
            const actualCrc = FloorplanVisualizer.crc32(crcInput) >>> 0;
            if (actualCrc !== expectedCrc) {
                return false;
            }

            // 7. Track required chunks and validate order
            if (chunkType === 'IHDR') {
                // IHDR must be first chunk, exactly once, before everything else
                if (foundIhdr || foundPlte || foundIdat || foundIend) {
                    return false;
                }
                if (chunkLength !== 13) {
                    return false;
                }
                foundIhdr = true;
                ihdrData = chunkData;

                // Validate IHDR parameters
                const width = chunkData.readUInt32BE(0);
                const height = chunkData.readUInt32BE(4);
                const bitDepth = chunkData[8];
                const colorType = chunkData[9];
                const compressionMethod = chunkData[10];
                const filterMethod = chunkData[11];
                const interlaceMethod = chunkData[12];

                if (width === 0 || height === 0) {
                    return false;
                }
                if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
                    return false;
                }
                // Check pixel area safely
                if (width > 0 && height > 0 && Math.floor(width * height) > MAX_PIXELS) {
                    return false;
                }
                // Validate bit depth / color type combinations per PNG spec
                if (!this.isValidPngBitDepthColorType(bitDepth, colorType)) {
                    return false;
                }
                if (compressionMethod !== 0) {
                    return false;
                }
                if (filterMethod !== 0) {
                    return false;
                }
                if (interlaceMethod !== 0 && interlaceMethod !== 1) {
                    return false;
                }
            } else if (chunkType === 'PLTE') {
                // PLTE: at most once, after IHDR and before first IDAT
                if (foundPlte || foundIdat || foundIend) {
                    return false;
                }
                if (!foundIhdr) {
                    return false;
                }
                foundPlte = true;

                // Validate PLTE: length 3-768, multiple of 3
                if (chunkLength < 3 || chunkLength > 768) {
                    return false;
                }
                if (chunkLength % 3 !== 0) {
                    return false;
                }

                const colorType = ihdrData[9];
                const bitDepth = ihdrData[8];

                if (colorType === 0 || colorType === 4) {
                    // PLTE forbidden for grayscale and grayscale+alpha
                    return false;
                }
                if (colorType === 3) {
                    // PLTE required for indexed: entries <= 2^bitDepth
                    const numEntries = chunkLength / 3;
                    const maxEntries = 1 << bitDepth;
                    if (numEntries > maxEntries) {
                        return false;
                    }
                }
                // colorType 2 and 6: PLTE optional, no extra constraints
                if (colorType === 3 && !foundPlte) {
                    // PLTE required for indexed color type
                    return false;
                }
            } else if (chunkType === 'IDAT') {
                // IDAT: at least one, must come after IHDR
                if (!foundIhdr || foundIend) {
                    return false;
                }
                // Once IDAT sequence has ended (non-IDAT seen after IDAT), no more IDAT
                if (idatSequenceEnded) {
                    return false;
                }
                foundIdat = true;
                idatChunks.push(chunkData);
            } else if (chunkType === 'IEND') {
                // IEND: exactly once, after IDAT, length = 0
                if (!foundIdat || foundIend) {
                    return false;
                }
                if (chunkLength !== 0) {
                    return false;
                }
                foundIend = true;
                break;
            }
            // Unknown ancillary chunks are skipped

            // Track if IDAT sequence has ended
            if (foundIdat && !foundIend && chunkType !== 'IDAT') {
                idatSequenceEnded = true;
            }
        }

        if (!foundIhdr || !foundIdat || !foundIend) {
            return false;
        }

        // PLTE required for indexed color type (colorType 3)
        if (ihdrData[9] === 3 && !foundPlte) {
            return false;
        }

        // No data after IEND
        if (offset !== data.length) {
            return false;
        }

        // 8. Validate IDAT data (zlib decompression)
        const idatData = Buffer.concat(idatChunks);

        // Calculate expected decompressed size from IHDR parameters
        const width = ihdrData.readUInt32BE(0);
        const height = ihdrData.readUInt32BE(4);
        const bitDepth = ihdrData[8];
        const colorType = ihdrData[9];
        const interlaceMethod = ihdrData[12];

        const expectedRawSize = FloorplanVisualizer.calculatePngRawSize(
            width, height, bitDepth, colorType, interlaceMethod
        );
        if (expectedRawSize === null) {
            return false;
        }

        // Decompression bomb protection: limit decompressed output size
        // The limit is exactly the expected raw size; any byte beyond it means
        // the stream decompresses to more than the image can contain.
        // Note: maxOutputLength must be at least expectedRawSize + 1 because
        // Node.js zlib needs one extra byte for internal buffer allocation.
        const MAX_DECOMPRESSED = expectedRawSize;
        const MAX_DECOMPRESSED_PLUS = MAX_DECOMPRESSED + 1;

        // Single-pass zlib decompression with trailing byte detection.
        // zlib.inflateSync() decompresses IDAT data in one pass.
        // To detect trailing bytes after the zlib stream, we check whether
        // a shorter prefix of idatData produces the same decompressed output.
        // If it does, the trimmed bytes were trailing data, not part of the
        // stream. This requires at most one additional inflateSync() call.
        let decompressed;
        try {
            decompressed = zlib.inflateSync(idatData, { maxOutputLength: MAX_DECOMPRESSED_PLUS });
        } catch (e) {
            return false; // Corrupted, truncated, or oversized zlib/DEFLATE stream
        }

        // Detect trailing bytes after the zlib stream.
        // If removing the last byte still produces identical decompressed output,
        // that byte was trailing data, not part of the zlib stream.
        let trailingBytes = false;
        if (idatData.length > 0) {
            try {
                const prefixResult = zlib.inflateSync(idatData.subarray(0, idatData.length - 1), {
                    maxOutputLength: MAX_DECOMPRESSED_PLUS
                });
                if (prefixResult.length === decompressed.length && Buffer.compare(prefixResult, decompressed) === 0) {
                    trailingBytes = true;
                }
            } catch (_) {
                // Shorter prefix doesn't decompress to same output - no trailing bytes
            }
        }
        if (trailingBytes) {
            return false; // Trailing bytes after the zlib stream
        }

        // Validate decompressed size matches expected
        if (decompressed.length !== expectedRawSize) {
            return false;
        }
        if (interlaceMethod === 0) {
            // Validate filter bytes (None=0, Sub=1, Up=2, Average=3, Paeth=4)
            if (!FloorplanVisualizer.validatePngFilterBytes(
                decompressed, width, height, bitDepth, colorType
            )) {
                return false;
            }
        } else {
            // Adam7 interlace: validate size and filter bytes per pass
            if (!FloorplanVisualizer.validatePngAdam7(
                decompressed, width, height, bitDepth, colorType
            )) {
                return false;
            }
        }

        return true;
    }

    /**
     * Get number of channels for a PNG color type.
     * @param {number} colorType - PNG color type
     * @returns {number} Number of channels (0 if invalid)
     */
    static getPngChannels(colorType) {
        switch (colorType) {
        case 0: return 1; // grayscale
        case 2: return 3; // RGB
        case 3: return 1; // indexed (palette)
        case 4: return 2; // grayscale + alpha
        case 6: return 4; // RGBA
        default: return 0;
        }
    }

    /**
     * Validate PNG chunk type name per specification.
     * All 4 bytes must be ASCII letters (A-Z or a-z).
     * The 3rd byte (reserved bit) must be uppercase (A-Z).
     * @param {Buffer} typeBuf - 4-byte chunk type
     * @returns {boolean}
     */
    static isValidPngChunkType(typeBuf) {
        if (typeBuf.length !== 4) return false;
        for (let i = 0; i < 4; i++) {
            const c = typeBuf[i];
            if (!((c >= 0x41 && c <= 0x5A) || (c >= 0x61 && c <= 0x7A))) {
                return false;
            }
        }
        // 3rd byte (reserved bit) must be uppercase (A-Z)
        if (typeBuf[2] < 0x41 || typeBuf[2] > 0x5A) return false;
        return true;
    }

    /**
     * Check if a PNG chunk type is critical (first byte's bit 5 = 0).
     * @param {Buffer} typeBuf - 4-byte chunk type
     * @returns {boolean}
     */
    static isPngChunkCritical(typeBuf) {
        return (typeBuf[0] & 0x20) === 0;
    }

    /**
     * Calculate expected raw (decompressed) image data size for PNG.
     * @param {number} width - Image width
     * @param {number} height - Image height
     * @param {number} bitDepth - Bit depth per channel
     * @param {number} colorType - PNG color type
     * @param {number} interlaceMethod - 0 = none, 1 = Adam7
     * @returns {number|null} Expected raw size in bytes, or null if invalid
     */
    static calculatePngRawSize(width, height, bitDepth, colorType, interlaceMethod) {
        const channels = FloorplanVisualizer.getPngChannels(colorType);
        if (channels === 0) return null;
        const bitsPerPixel = bitDepth * channels;

        if (interlaceMethod === 0) {
            const bytesPerScanline = Math.ceil((width * bitsPerPixel) / 8);
            return height * (1 + bytesPerScanline); // 1 filter byte per scanline
        } else if (interlaceMethod === 1) {
            // Adam7 interlace: 7 passes (pass order per libpng/pypng)
            const passes = [
                { xStart: 0, yStart: 0, xStep: 8, yStep: 8 },
                { xStart: 4, yStart: 0, xStep: 8, yStep: 8 },
                { xStart: 0, yStart: 4, xStep: 4, yStep: 8 },
                { xStart: 2, yStart: 0, xStep: 4, yStep: 4 },
                { xStart: 0, yStart: 2, xStep: 2, yStep: 4 },
                { xStart: 1, yStart: 0, xStep: 2, yStep: 2 },
                { xStart: 0, yStart: 1, xStep: 1, yStep: 2 },
            ];
            let totalSize = 0;
            for (const pass of passes) {
                const passWidth = Math.max(0, Math.ceil((width - pass.xStart) / pass.xStep));
                const passHeight = Math.max(0, Math.ceil((height - pass.yStart) / pass.yStep));
                if (passWidth === 0 || passHeight === 0) continue;
                const passBytesPerScanline = Math.ceil((passWidth * bitsPerPixel) / 8);
                totalSize += passHeight * (1 + passBytesPerScanline);
            }
            return totalSize;
        }
        return null;
    }

    /**
     * Validate PNG filter bytes in decompressed image data (non-interlaced).
     * Each scanline starts with a filter byte (0=None, 1=Sub, 2=Up, 3=Average, 4=Paeth).
     * @param {Buffer} data - Decompressed image data
     * @param {number} width - Image width
     * @param {number} height - Image height
     * @param {number} bitDepth - Bit depth per channel
     * @param {number} colorType - PNG color type
     * @returns {boolean}
     */
    static validatePngFilterBytes(data, width, height, bitDepth, colorType) {
        const channels = FloorplanVisualizer.getPngChannels(colorType);
        const bitsPerPixel = bitDepth * channels;
        const bytesPerScanline = Math.ceil((width * bitsPerPixel) / 8);
        const scanlineSize = 1 + bytesPerScanline;

        let pos = 0;
        for (let y = 0; y < height; y++) {
            if (pos >= data.length) return false;
            const filterType = data[pos];
            if (filterType > 4) return false;
            pos += scanlineSize;
        }
        return pos === data.length;
    }

    /**
     * Validate PNG Adam7 interlaced decompressed data.
     * Validates filter bytes for each of the 7 passes.
     * @param {Buffer} data - Decompressed image data
     * @param {number} width - Image width
     * @param {number} height - Image height
     * @param {number} bitDepth - Bit depth per channel
     * @param {number} colorType - PNG color type
     * @returns {boolean}
     */
    static validatePngAdam7(data, width, height, bitDepth, colorType) {
        const channels = FloorplanVisualizer.getPngChannels(colorType);
        const bitsPerPixel = bitDepth * channels;

        const passes = [
            { xStart: 0, yStart: 0, xStep: 8, yStep: 8 },
            { xStart: 4, yStart: 0, xStep: 8, yStep: 8 },
            { xStart: 0, yStart: 4, xStep: 4, yStep: 8 },
            { xStart: 2, yStart: 0, xStep: 4, yStep: 4 },
            { xStart: 0, yStart: 2, xStep: 2, yStep: 4 },
            { xStart: 1, yStart: 0, xStep: 2, yStep: 2 },
            { xStart: 0, yStart: 1, xStep: 1, yStep: 2 },
        ];

        let pos = 0;
        for (const pass of passes) {
            const passWidth = Math.max(0, Math.ceil((width - pass.xStart) / pass.xStep));
            const passHeight = Math.max(0, Math.ceil((height - pass.yStart) / pass.yStep));
            if (passWidth === 0 || passHeight === 0) continue;
            const passBytesPerScanline = Math.ceil((passWidth * bitsPerPixel) / 8);
            const passScanlineSize = 1 + passBytesPerScanline;

            for (let y = 0; y < passHeight; y++) {
                if (pos + passScanlineSize > data.length) return false;
                const filterType = data[pos];
                if (filterType > 4) return false;
                pos += passScanlineSize;
            }
        }
        return pos === data.length;
    }

    /**
     * Validate PNG bit depth / color type combination per PNG specification.
     * @param {number} bitDepth
     * @param {number} colorType
     * @returns {boolean}
     */
    isValidPngBitDepthColorType(bitDepth, colorType) {
        // Valid combinations per PNG spec:
        // Color type 0 (grayscale): 1, 2, 4, 8, 16
        // Color type 2 (RGB): 8, 16
        // Color type 3 (indexed): 1, 2, 4, 8
        // Color type 4 (grayscale + alpha): 8, 16
        // Color type 6 (RGBA): 8, 16
        if (colorType === 0) {
            return [1, 2, 4, 8, 16].includes(bitDepth);
        }
        if (colorType === 2) {
            return [8, 16].includes(bitDepth);
        }
        if (colorType === 3) {
            return [1, 2, 4, 8].includes(bitDepth);
        }
        if (colorType === 4) {
            return [8, 16].includes(bitDepth);
        }
        if (colorType === 6) {
            return [8, 16].includes(bitDepth);
        }
        return false;
    }

    /**
     * Validate JPEG structure by checking proper markers.
     * Handles byte stuffing (FF 00), restart markers (FFD0-FFD7),
     * and entropy-coded data after SOS.
     *
     * This is a structural validator: it checks marker ordering, segment
     * lengths, SOS scan parameters (Ss/Se/Ah/Al), and progressive scan
     * progression rules. It does NOT perform full entropy (Huffman/arithmetic)
     * decoding, so it cannot guarantee that the entropy-coded data is fully
     * decodable. DQT/DHT presence is not strictly enforced because some valid
     * JPEG variants may embed tables differently; callers requiring full decode
     * guarantees should use an independent JPEG decoder.
     * @param {Buffer} data - JPEG file data
     * @returns {boolean}
    */
    validateJpegStructure(data) {
        const MAX_DIMENSION = 16384;
        const MAX_PIXELS = 40000000;
        const MAX_MARKERS = 1000;

        // Explicitly supported SOF marker types.
        // SOF0 (0xC0) — baseline sequential DCT.
        // SOF1 (0xC1) — extended sequential DCT.
        // SOF2 (0xC2) — progressive DCT.
        // All other SOF variants (SOF3 lossless, SOF5 differential, SOF6/SOF10/SOF14
        // arithmetic-coded differential, SOF9 extended arithmetic, SOF13 etc.) are
        // rejected because this validator does not implement them.
        const SUPPORTED_SEQUENTIAL_SOF = new Set([0xc0, 0xc1]); // SOF0, SOF1
        const SUPPORTED_PROGRESSIVE_SOF = new Set([0xc2]); // SOF2 only

        // 1. Check SOI marker (FF D8)
        if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) {
            return false;
        }

        let offset = 2;
        let foundSof = false;
        let foundSos = false;
        let inEntropyData = false;
        let isProgressive = false;
        let firstSosSeen = false;
        const sofComponentIds = new Set();
        let numSofComponents = 0;
        let markerCount = 0;
        // Progressive per-coefficient state:
        // key = "${componentId}:${coeffIndex}" (coeffIndex 0..63)
        // value = { initialized: boolean, lastAl: number }
        const coeffState = new Map();

        while (offset < data.length - 1) {
            // Find next marker: byte stuffing means FF 00 is not a marker
            if (data[offset] !== 0xff) {
                // Inside entropy-coded data (after SOS), skip byte
                if (inEntropyData) {
                    offset++;
                    continue;
                }
                // Non-marker byte outside entropy data is invalid
                return false;
            }

            const marker = data[offset + 1];

            // Skip byte-stuffed FF 00 (only valid inside entropy-coded data).
            // FF 00 is not a real marker - do not count it.
            if (marker === 0x00) {
                if (!inEntropyData) {
                    return false;
                }
                offset += 2;
                continue;
            }

            // It's a real marker - count it
            markerCount++;
            if (markerCount > MAX_MARKERS) {
                return false;
            }

            // SOI must only appear at the very start of the file.
            // The initial SOI was already consumed; any SOI inside the loop is invalid.
            if (marker === 0xd8) {
                return false;
            }
            if (marker === 0xd9) { // EOI
                // EOI should be the last marker
                if (offset + 2 !== data.length) {
                    return false;
                }
                return foundSof && foundSos;
            }
            if (marker >= 0xd0 && marker <= 0xd7) { // RST0-RST7
                // RST markers are only valid inside entropy-coded scan data
                if (!inEntropyData) {
                    return false;
                }
                offset += 2;
                continue;
            }
            if (marker === 0x01) { // TEM
                offset += 2;
                continue;
            }

            // Markers with length field
            if (offset + 4 > data.length) {
                return false;
            }
            const length = data.readUInt16BE(offset + 2);
            if (length < 2) {
                return false;
            }
            if (offset + 2 + length > data.length) {
                return false;
            }

            // Check for SOF markers (Start of Frame)
            // Explicitly supported types only; all other SOF variants are rejected.
            const isSOFMarker =
                (marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) ||
                (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf);
            if (isSOFMarker && !SUPPORTED_SEQUENTIAL_SOF.has(marker) && !SUPPORTED_PROGRESSIVE_SOF.has(marker)) {
                // Unsupported SOF variant (lossless, arithmetic-coded, etc.)
                return false;
            }
            if (isSOFMarker) {
                // SOF must come before SOS and cannot repeat
                if (foundSof || foundSos) {
                    return false;
                }
                foundSof = true;
                isProgressive = SUPPORTED_PROGRESSIVE_SOF.has(marker);
                // SOF has at least 8 bytes of data (length >= 8)
                if (length < 8) {
                    return false;
                }
                const precision = data[offset + 4];
                if (precision !== 8) {
                    return false;
                }
                const height = data.readUInt16BE(offset + 5);
                const width = data.readUInt16BE(offset + 7);
                numSofComponents = data[offset + 9];

                if (width === 0 || height === 0) {
                    return false;
                }
                if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
                    return false;
                }
                // Check pixel area safely
                if (width > 0 && height > 0 && Math.floor(width * height) > MAX_PIXELS) {
                    return false;
                }
                if (numSofComponents < 1 || numSofComponents > 255) {
                    return false;
                }
                // SOF data length must be exactly 2 (length field) + 6 (header) + 3 * numComponents
                const expectedLength = 8 + 3 * numSofComponents;
                if (length !== expectedLength) {
                    return false;
                }
                // Validate component IDs (must be unique, 1-255)
                const seenIds = new Set();
                for (let i = 0; i < numSofComponents; i++) {
                    const compId = data[offset + 10 + 3 * i];
                    if (compId === 0 || compId > 255 || seenIds.has(compId)) {
                        return false;
                    }
                    seenIds.add(compId);
                    sofComponentIds.add(compId);
                    // Validate sampling factors (Hi/Vi packed in byte 11+3i)
                    const hv = data[offset + 11 + 3 * i];
                    const hi = hv >> 4;
                    const vi = hv & 0x0f;
                    if (hi === 0 || hi > 4 || vi === 0 || vi > 4) {
                        return false;
                    }
                    // Quantization table selector (Tq) must be 0-3
                    const tq = data[offset + 12 + 3 * i];
                    if (tq > 3) {
                        return false;
                    }
                }
                offset += 2 + length;
                inEntropyData = false;
                continue;
            }

            if (marker === 0xda) { // SOS
                // SOS must come after SOF
                if (!foundSof) {
                    return false;
                }
                foundSos = true;
                // SOS data: Ls (2) + Ns (1) + per component: Cc (1) + Dc/Da (1) + Ss (1) + Se (1) + Ah/Al (1)
                if (length < 6) {
                    return false;
                }
                const numScanComponents = data[offset + 4];
                if (numScanComponents < 1 || numScanComponents > 255) {
                    return false;
                }
                // Ns must not exceed the number of components in SOF
                if (numScanComponents > numSofComponents) {
                    return false;
                }
                // Expected length: 6 bytes header + 2 bytes per component
                const expectedSosLength = 6 + 2 * numScanComponents;
                if (length !== expectedSosLength) {
                    return false;
                }
                // Validate component selectors (Cc) and table selectors (Dc/Da)
                const scanComponentIds = new Set();
                for (let i = 0; i < numScanComponents; i++) {
                    const compId = data[offset + 5 + 2 * i];
                    const dcAcTable = data[offset + 5 + 2 * i + 1];
                    if (compId === 0 || compId > 255 || scanComponentIds.has(compId)) {
                        return false;
                    }
                    if (!sofComponentIds.has(compId)) {
                        return false;
                    }
                    // DC and AC selectors must each be in range 0-3
                    const dcSel = dcAcTable >> 4;
                    const acSel = dcAcTable & 0x0f;
                    if (dcSel > 3 || acSel > 3) {
                        return false;
                    }
                    scanComponentIds.add(compId);
                }
                // Check Ss, Se, Ah, Al parameters
                const ss = data[offset + 5 + 2 * numScanComponents];
                const se = data[offset + 5 + 2 * numScanComponents + 1];
                const ahByte = data[offset + 5 + 2 * numScanComponents + 2];
                const ah = ahByte >> 4;
                const al = ahByte & 0x0f;

                if (!isProgressive) {
                    // Baseline/sequential JPEG: Ss=0, Se=63, Ah=0, Al=0
                    if (ss !== 0 || se !== 63 || ah !== 0 || al !== 0) {
                        return false;
                    }
                } else {
                    // Progressive JPEG scan validation
                    // Ah and Al must be in range 0-13 (values 14 and 15 are invalid per JPEG spec)
                    if (ah > 13 || al > 13) {
                        return false;
                    }
                    // The very first SOS in a progressive JPEG is the initial scan: Ah must be 0
                    if (!firstSosSeen && ah !== 0) {
                        return false;
                    }
                    firstSosSeen = true;

                    if (se === 0) {
                        // DC scan: Ss must be 0, Se must be 0
                        if (ss !== 0) {
                            return false;
                        }
                    } else {
                        // AC scan: Ss must be > 0, Se >= Ss, Se <= 63, single component scan
                        if (ss === 0 || ss > se || se > 63 || numScanComponents !== 1) {
                            return false;
                        }
                    }

                    // Track progressive coefficient state per coefficient (0..63)
                    // for each component independently.
                    // value = { initialized: boolean, lastAh: number, lastAl: number }
                    for (let i = 0; i < numScanComponents; i++) {
                        const compId = data[offset + 5 + 2 * i];
                        for (let coeff = ss; coeff <= se; coeff++) {
                            const key = `${compId}:${coeff}`;
                            const prev = coeffState.get(key);
                            if (!prev) {
                                // Initial scan for this coefficient: Ah must be 0
                                if (ah !== 0) {
                                    return false;
                                }
                                coeffState.set(key, { initialized: true, lastAh: ah, lastAl: al });
                            } else {
                                // Refinement scan: coefficient must already be initialized
                                if (!prev.initialized) {
                                    return false;
                                }
                                // Ah must equal the previous Al
                                if (ah !== prev.lastAl) {
                                    return false;
                                }
                                // Al must equal Ah - 1 (successive approximation steps down by 1)
                                if (al !== ah - 1) {
                                    return false;
                                }
                                coeffState.set(key, { initialized: true, lastAh: ah, lastAl: al });
                            }
                        }
                    }
                }

                // Skip past SOS segment into entropy-coded data.
                // Segment size = 2 marker bytes + length field (includes its own 2 bytes).
                offset = offset + 2 + length;
                inEntropyData = true;
                continue;
            }

            // Skip to next marker for other segment types (DHT, DQT, APP, etc.)
            // Segment size = 2 marker bytes + 2 length bytes + (length - 2) data bytes = 2 + length
            offset += 2 + length;
            // After processing a non-SOS marker between scans, we're no longer
            // inside entropy-coded data
            inEntropyData = false;
        }

        return false;
    }

    /**
     * Sanitize SVG content to prevent XSS using XML parser
     * @param {string} svgContent - Raw SVG content
     * @returns {{valid: boolean, content?: string, error?: string}}
     */
    sanitizeSvgContent(svgContent) {
        if (typeof svgContent !== 'string') {
            return { valid: false, error: 'SVG content must be a string' };
        }

        // Check for empty content
        if (!svgContent.trim()) {
            return { valid: false, error: 'SVG content is empty' };
        }

        // Limit SVG size to prevent resource exhaustion
        const MAX_SVG_SIZE = 1024 * 1024; // 1MB
        if (Buffer.byteLength(svgContent, 'utf8') > MAX_SVG_SIZE) {
            return { valid: false, error: 'SVG content exceeds maximum size' };
        }

        // XXE protection: reject DOCTYPE declarations and external entity references
        // Check before parsing to prevent any entity expansion
        const doctypePattern = /<!DOCTYPE\s+/i;
        const entityPattern = /<!ENTITY\s+/i;
        if (doctypePattern.test(svgContent) || entityPattern.test(svgContent)) {
            return { valid: false, error: 'SVG contains DOCTYPE or entity declarations which are not allowed' };
        }

        let doc;
        let parseError = null;
        try {
            // Create parser with error collection
            const parser = new DOMParser({
                errorHandler: {
                    warning: (msg) => { parseError = msg; },
                    error: (msg) => { parseError = msg; },
                    fatalError: (msg) => { parseError = msg; }
                },
                locator: {}
            });
            doc = parser.parseFromString(svgContent, 'image/svg+xml');
        } catch (e) {
            return { valid: false, error: 'Invalid SVG XML' };
        }

        // Check for parser errors collected during parsing
        if (parseError) {
            return { valid: false, error: 'Invalid SVG XML: parse error' };
        }

        // Check for parsererror element (indicates malformed XML)
        const parserErrors = doc.getElementsByTagName('parsererror');
        if (parserErrors.length > 0) {
            return { valid: false, error: 'Invalid SVG XML' };
        }

        // Check for SVG root element
        const svgRoot = doc.documentElement;
        if (!svgRoot || svgRoot.tagName !== 'svg') {
            return { valid: false, error: 'SVG root element not found' };
        }

        // Check namespace
        if (svgRoot.namespaceURI !== 'http://www.w3.org/2000/svg') {
            return { valid: false, error: 'Invalid SVG namespace' };
        }

        // Strict allowlist of safe SVG elements - only static rendering primitives
        // No script, style, animation, external references, or font elements
        const allowedElements = new Set([
            'svg', 'g', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
            'path', 'text', 'tspan', 'defs', 'symbol',
            'marker', 'pattern', 'linearGradient', 'radialGradient', 'stop',
            'clipPath', 'mask', 'filter', 'feGaussianBlur', 'feOffset', 'feBlend',
            'feComposite', 'feFlood', 'feColorMatrix', 'feComponentTransfer',
            'feFuncR', 'feFuncG', 'feFuncB', 'feFuncA', 'feMorphology', 'feTile',
            'feTurbulence', 'feDisplacementMap', 'feConvolveMatrix',
            'metadata', 'title', 'desc'
        ]);

        // Strict allowlist of safe attributes
        // No href, xlink:href, style (handled separately), event handlers
        const allowedAttributes = new Set([
            'id', 'class', 'transform', 'display', 'visibility', 'opacity',
            'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry',
            'width', 'height', 'd', 'points', 'pathLength', 'textLength',
            'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor',
            'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin',
            'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity', 'fill-opacity',
            'fill-rule', 'clip-rule', 'marker-start', 'marker-mid', 'marker-end',
            'gradientUnits', 'gradientTransform', 'spreadMethod', 'offset', 'stop-color', 'stop-opacity',
            'preserveAspectRatio', 'viewBox', 'version', 'baseProfile', 'xmlns',
            'xml:space', 'xml:lang', 'lang', 'in', 'in2', 'result', 'operator', 'k1', 'k2', 'k3', 'k4',
            'radius', 'dx', 'dy', 'rotate', 'lengthAdjust', 'filterUnits', 'primitiveUnits',
            'kernelMatrix', 'kernelUnitLength', 'order', 'exponent', 'baseFrequency', 'numOctaves',
            'seed', 'stitchTiles', 'type', 'values', 'keyTimes', 'keySplines', 'calcMode',
            'begin', 'end', 'dur', 'repeatCount', 'repeatDur', 'min', 'max', 'by', 'from', 'to'
        ]);

        // Limit nesting depth to prevent resource exhaustion
        const MAX_NESTING_DEPTH = 100;
        let currentDepth = 0;

        // Recursively sanitize nodes
        const sanitizeNode = (node) => {
            // Remove comment nodes
            if (node.nodeType === 8) { // COMMENT_NODE
                node.parentNode?.removeChild(node);
                return;
            }

            // Process element nodes
            if (node.nodeType === 1) { // ELEMENT_NODE
                // Check nesting depth
                currentDepth++;
                if (currentDepth > MAX_NESTING_DEPTH) {
                    currentDepth--;
                    // Replace with text content or remove
                    const textContent = node.textContent || '';
                    if (textContent.trim()) {
                        const textNode = node.ownerDocument.createTextNode(textContent);
                        node.parentNode?.replaceChild(textNode, node);
                    } else {
                        node.parentNode?.removeChild(node);
                    }
                    return;
                }

                const tagName = node.tagName;

                // Check if element is allowed
                if (!allowedElements.has(tagName)) {
                    // Replace with safe text content or remove
                    const textContent = node.textContent || '';
                    if (textContent.trim()) {
                        const textNode = node.ownerDocument.createTextNode(textContent);
                        node.parentNode?.replaceChild(textNode, node);
                    } else {
                        node.parentNode?.removeChild(node);
                    }
                    currentDepth--;
                    return;
                }

                // Remove disallowed attributes
                const attrsToRemove = [];
                for (let i = 0; i < node.attributes.length; i++) {
                    const attr = node.attributes[i];
                    const attrName = attr.name.toLowerCase();
                    const attrValue = attr.value;

                    // Check if attribute is allowed
                    if (!allowedAttributes.has(attrName)) {
                        attrsToRemove.push(attr.name);
                        continue;
                    }

                    // Check for dangerous attribute values
                    if (attrValue.includes('javascript:') || 
                        attrValue.includes('data:') ||
                        attrValue.includes('vbscript:') ||
                        attrValue.includes('expression(')) {
                        attrsToRemove.push(attr.name);
                        continue;
                    }

                    // Check style attribute for dangerous CSS
                    if (attrName === 'style' && attrValue) {
                        const dangerousCssPatterns = [
                            /expression\s*\(/gi,
                            /behavior\s*:/gi,
                            /-moz-binding/gi,
                            /url\s*\(\s*['"]?\s*javascript:/gi,
                            /@import/gi,
                        ];
                        for (const pattern of dangerousCssPatterns) {
                            if (pattern.test(attrValue)) {
                                attrsToRemove.push(attr.name);
                                break;
                            }
                        }
                    }
                }

                // Remove disallowed attributes
                for (const attrName of attrsToRemove) {
                    node.removeAttribute(attrName);
                }

                // Process child nodes
                const children = Array.from(node.childNodes);
                for (const child of children) {
                    sanitizeNode(child);
                }

                currentDepth--;
            }
        };

        // Process the document
        sanitizeNode(doc.documentElement);

        // Serialize back to string
        const serializer = new XMLSerializer();
        return { valid: true, content: serializer.serializeToString(doc) };
    }

    /**
     * Safely write file atomically with symlink protection
     * @param {string} filePath - Destination file path
     * @param {Buffer|string} content - File content
     * @returns {Promise<void>}
     */
    async writeFileAtomic(filePath, content) {
        const dir = path.dirname(filePath);
        const baseName = path.basename(filePath);
        // Create unique temp filename in same directory
        const tempName = `.${baseName}.tmp.${crypto.randomBytes(16).toString('hex')}`;
        const tempPath = path.join(dir, tempName);

        // Resolve paths to ensure they're within upload directory
        const resolvedUploadDir = path.resolve(this.uploadDir);
        const resolvedDir = path.resolve(dir);
        const resolvedFilePath = path.resolve(filePath);
        const resolvedTempPath = path.resolve(tempPath);

        // Verify all paths are within upload directory
        if (!resolvedDir.startsWith(resolvedUploadDir + path.sep) && resolvedDir !== resolvedUploadDir) {
            throw new Error('Invalid directory path');
        }
        if (!resolvedFilePath.startsWith(resolvedUploadDir + path.sep) && resolvedFilePath !== resolvedUploadDir) {
            throw new Error('Invalid file path');
        }
        if (!resolvedTempPath.startsWith(resolvedUploadDir + path.sep) && resolvedTempPath !== resolvedUploadDir) {
            throw new Error('Invalid temp file path');
        }

        // Ensure directory exists
        if (!fs.existsSync(resolvedDir)) {
            fs.mkdirSync(resolvedDir, { recursive: true });
        }

        // Use O_EXCL flag to prevent overwrite and follow symlinks
        // Write to temp file first
        let fd;
        try {
            fd = fs.openSync(tempPath, 'wx'); // 'wx' = write, exclusive create, fail if exists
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
            // Cleanup temp file on error
            if (fd !== null) {
                try { fs.closeSync(fd); } catch (_) { /* ignore */ }
            }
            try { fs.unlinkSync(tempPath); } catch (_) { /* ignore */ }
            throw e;
        }
    }

    /**
     * Check if path is a symlink or contains symlinks in its components
     * @param {string} filePath - Path to check
     * @returns {boolean} true if safe (no symlinks)
     */
    isPathSafeFromSymlinks(filePath) {
        try {
            const resolvedUploadDir = path.resolve(this.uploadDir);
            const resolvedFilePath = path.resolve(filePath);

            // Check each component of the path for symlinks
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
                    // If we can't stat, it might not exist yet - that's ok for new files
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
    async initAdminApiToken() {
        // Check if token exists in native config
        if (this.config.adminApiToken && typeof this.config.adminApiToken === 'string' && this.config.adminApiToken.length >= 32) {
            this.adminApiToken = this.config.adminApiToken;
            this.log.debug('Using existing admin API token');
            return;
        }

        // Fall back: check config state for adminApiToken
        try {
            const configState = await this.getStateAsync('config');
            if (configState && configState.val) {
                const parsedConfig = JSON.parse(configState.val);
                if (parsedConfig.adminApiToken && typeof parsedConfig.adminApiToken === 'string' && parsedConfig.adminApiToken.length >= 32) {
                    this.adminApiToken = parsedConfig.adminApiToken;
                    this.config.adminApiToken = this.adminApiToken;
                    this.log.debug('Using admin API token from config state');
                    return;
                }
            }
        } catch (e) {
            this.log.debug(`Could not read admin API token from config state: ${e.message}`);
        }

        // Generate new secure token
        this.adminApiToken = crypto.randomBytes(32).toString('hex');
        // Update native config with the new token - preserve all existing object fields including type
        const adapterObj = await this.getForeignObjectAsync(`system.adapter.${this.namespace}`);
        const newConfig = { ...this.config, adminApiToken: this.adminApiToken };
        if (adapterObj) {
            await this.setForeignObjectAsync(`system.adapter.${this.namespace}`, {
                ...adapterObj,
                native: newConfig
            });
        } else {
            await this.setForeignObjectAsync(`system.adapter.${this.namespace}`, {
                type: 'adapter',
                common: {
                    name: this.name,
                    version: this.version,
                    title: 'Floor Plan Visualizer'
                },
                native: newConfig
            });
        }
        this.config = newConfig;
        this.log.info('Generated new admin API token');
    }

    /**
     * Generate or load session secret for admin authentication
     */
    async initSessionSecret() {
        // Check if session secret exists in native config
        if (this.config.sessionSecret && typeof this.config.sessionSecret === 'string' && this.config.sessionSecret.length >= 32) {
            this.sessionSecret = this.config.sessionSecret;
            this.log.debug('Using existing session secret');
        } else {
            // Generate new secure session secret
            this.sessionSecret = crypto.randomBytes(32).toString('hex');
            // Update native config with the new secret - preserve all existing object fields including type
            const adapterObj = await this.getForeignObjectAsync(`system.adapter.${this.namespace}`);
            const newConfig = { ...this.config, sessionSecret: this.sessionSecret };
            if (adapterObj) {
                await this.setForeignObjectAsync(`system.adapter.${this.namespace}`, {
                    ...adapterObj,
                    native: newConfig
                });
            } else {
                await this.setForeignObjectAsync(`system.adapter.${this.namespace}`, {
                    type: 'adapter',
                    common: {
                        name: this.name,
                        version: this.version,
                        title: 'Floor Plan Visualizer'
                    },
                    native: newConfig
                });
            }
            this.config = newConfig;
            this.log.info('Generated new session secret');
        }
    }

    /**
     * Clean up expired login attempt records
     */
    cleanupLoginAttempts() {
        const now = Date.now();
        for (const [ip, data] of this.loginAttempts.entries()) {
            if (data.resetTime < now) {
                this.loginAttempts.delete(ip);
            }
        }
    }

    /**
     * Check if IP is rate limited for login
     * @param {string} ip
     * @returns {boolean}
     */
    isLoginRateLimited(ip) {
        this.cleanupLoginAttempts();
        const data = this.loginAttempts.get(ip);
        if (!data) return false;
        // Allow max 5 attempts per 15 minutes
        return data.count >= 5 && data.resetTime > Date.now();
    }

    /**
     * Record a login attempt
     * @param {string} ip
     * @param {boolean} success
     */
    recordLoginAttempt(ip, success) {
        if (success) {
            this.loginAttempts.delete(ip);
            return;
        }
        const now = Date.now();
        const data = this.loginAttempts.get(ip) || { count: 0, resetTime: now + 15 * 60 * 1000 }; // 15 minutes
        data.count++;
        this.loginAttempts.set(ip, data);
    }

    /**
     * Start HTTP server
     * @param {number} port
     * @param {'admin'|'presentation'} kind
     * @returns {Promise<http.Server>}
     */
    startServer(port, kind) {
        return new Promise((resolve, reject) => {
            // Validate port
            const portNum = parseInt(port, 10);
            if (isNaN(portNum) || portNum < 1 || portNum > 65535) {
                return reject(new Error(`Invalid ${kind} port: ${port}. Must be 1-65535.`));
            }

            // Validate bind address
            const bindAddress = this.config.bind || '0.0.0.0';
            if (typeof bindAddress !== 'string' || bindAddress.trim() === '') {
                return reject(new Error(`Invalid bind address: ${bindAddress}`));
            }

            // Check for port conflict with already STARTED servers
            if (this.adminServer && kind === 'presentation' && this.getServerPort(this.adminServer) === portNum) {
                return reject(new Error(`Admin and presentation ports cannot be the same: ${portNum}`));
            }
            if (this.presentationServer && kind === 'admin' && this.getServerPort(this.presentationServer) === portNum) {
                return reject(new Error(`Admin and presentation ports cannot be the same: ${portNum}`));
            }

            const app = kind === 'admin' ? this.buildAdminApp() : this.buildPresentationApp();
            const server = http.createServer(app);

            server.listen(portNum, bindAddress, () => {
                this.log.info(`${kind} server listening on ${bindAddress}:${portNum}`);
                // Only assign server reference AFTER successful listen
                if (kind === 'admin') {
                    this.adminServer = server;
                } else {
                    this.presentationServer = server;
                }
                resolve(server);
            });

            server.on('error', (err) => {
                if (err.code === 'EADDRINUSE') {
                    this.log.error(`${kind} server error: Port ${portNum} is already in use`);
                } else if (err.code === 'EACCES') {
                    this.log.error(`${kind} server error: Permission denied to bind to ${bindAddress}:${portNum}`);
                } else {
                    this.log.error(`${kind} server error: ${err.message}`);
                }
                reject(err);
            });
        });
    }

    /**
     * Get server port from server instance
     * @param {http.Server} server
     * @returns {number|null}
     */
    getServerPort(server) {
        try {
            return server.address()?.port || null;
        } catch {
            return null;
        }
    }

    /**
     * Build Express application for admin interface (full access with auth)
     * @returns {express.Application}
     */
    buildAdminApp() {
        const app = express();
        const self = this;

        // CORS middleware - restrict to same origin in production
        app.use((req, res, next) => {
            const origin = req.headers.origin;
            // Allow localhost and configured origins based on config ports
            const adminPort = this.config.adminPort || 8083;
            const presentationPort = this.config.presentationPort || 8084;
            const allowedOrigins = [
                `http://localhost:${adminPort}`,
                `http://localhost:${presentationPort}`,
                `http://127.0.0.1:${adminPort}`,
                `http://127.0.0.1:${presentationPort}`
            ];
            if (origin && allowedOrigins.includes(origin)) {
                res.header('Access-Control-Allow-Origin', origin);
            }
            res.header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
            res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
            res.header('Access-Control-Allow-Credentials', 'true');
            if (req.method === 'OPTIONS') return res.sendStatus(200);
            next();
        });

        // Session middleware for admin authentication
        app.use(cookieParser());
        // Determine if we're in production (HTTPS) - check for X-Forwarded-Proto header or direct HTTPS
        const isProduction = this.config.secure === true || process.env.NODE_ENV === 'production';
        app.use(session({
            secret: this.sessionSecret,
            resave: false,
            saveUninitialized: false,
            cookie: {
                httpOnly: true,
                secure: isProduction, // Secure cookies only in production (HTTPS)
                sameSite: 'strict', // Strict CSRF protection
                maxAge: 24 * 60 * 60 * 1000 // 24 hours
            }
        }));

        // Origin validation middleware for unsafe methods (CSRF protection)
        app.use((req, res, next) => {
            // Only validate Origin for unsafe methods
            if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) {
                const origin = req.headers.origin;
                const adminPort = this.config.adminPort || 8083;
                const presentationPort = this.config.presentationPort || 8084;
                const allowedOrigins = [
                    `http://localhost:${adminPort}`,
                    `http://localhost:${presentationPort}`,
                    `http://127.0.0.1:${adminPort}`,
                    `http://127.0.0.1:${presentationPort}`
                ];
                
                // In production with HTTPS, also allow https origins
                if (isProduction) {
                    allowedOrigins.push(
                        `https://localhost:${adminPort}`,
                        `https://localhost:${presentationPort}`,
                        `https://127.0.0.1:${adminPort}`,
                        `https://127.0.0.1:${presentationPort}`
                    );
                }
                
                // If Origin header is present, it must be in allowed list
                // If Origin is missing, we allow it (for direct API calls) but SameSite=strict cookie will protect
                if (origin && !allowedOrigins.includes(origin)) {
                    this.log.warn(`Invalid Origin header from ${req.ip}: ${origin} for ${req.method} ${req.path}`);
                    return res.status(403).json({ error: 'Invalid Origin' });
                }
            }
            next();
        });

        // Version endpoint (public)
        app.get('/api/version', (req, res) => {
            res.json({ version: this.version });
        });

        // Login endpoint with rate limiting
        app.post('/api/login', express.json(), (req, res) => {
            const ip = req.ip;
            
            // Check rate limiting
            if (self.isLoginRateLimited(ip)) {
                return res.status(429).json({ error: 'Too many login attempts. Please try again later.' });
            }
            
            const { token } = req.body;
            const success = token && token === this.adminApiToken;
            
            // Record attempt (will be cleaned up on success)
            self.recordLoginAttempt(ip, success);
            
            if (!success) {
                // Return same error for invalid token to prevent token enumeration
                return res.status(401).json({ error: 'Invalid token' });
            }
            
            // Regenerate session to prevent session fixation
            req.session.regenerate((err) => {
                if (err) {
                    this.log.error(`Session regeneration failed: ${err.message}`);
                    return res.status(500).json({ error: 'Login failed' });
                }
                req.session.authenticated = true;
                // Don't store admin token in session - use session authentication flag only
                req.session.authenticated = true;
                res.json({ success: true });
            });
        });

        // Logout endpoint
        app.post('/api/logout', (req, res) => {
            req.session.destroy((err) => {
                if (err) {
                    return res.status(500).json({ error: 'Logout failed' });
                }
                res.clearCookie('connect.sid');
                res.json({ success: true });
            });
        });

        // Session check endpoint
        app.get('/api/session', (req, res) => {
            if (req.session.authenticated) {
                res.json({ authenticated: true });
            } else {
                res.status(401).json({ authenticated: false });
            }
        });

        // Admin auth required for all other endpoints
        app.use('/api', self.requireAdminAuth.bind(self));

        // Upload endpoint (admin only) — separate JSON body parser with increased limit.
        // Base64 encoding increases binary size by ~33%, so a 10 MiB file needs ~14 MB JSON body.
        // Use a dedicated parser with higher limit only for /api/upload; other JSON API routes keep 10 MB.
        const UPLOAD_JSON_BODY_LIMIT = '15mb';
        app.post('/api/upload', express.json({ limit: UPLOAD_JSON_BODY_LIMIT }), express.urlencoded({ extended: true, limit: UPLOAD_JSON_BODY_LIMIT }), async (req, res) => {
            try {
                const { filename, base64Data } = req.body;
                if (!filename || !base64Data) {
                    return res.status(400).json({ error: 'Missing filename or base64Data' });
                }
                // Sanitize filename - prevent path traversal
                const safeName = String(filename).replace(/[^a-zA-Z0-9._-]/g, '');
                if (safeName !== filename) {
                    return res.status(400).json({ error: 'Invalid filename' });
                }
                // Validate base64 data
                const base64Part = String(base64Data).split(';base64,').pop();
                if (!/^[A-Za-z0-9+/=]+$/.test(base64Part)) {
                    return res.status(400).json({ error: 'Invalid base64 data' });
                }
                const data = Buffer.from(base64Part, 'base64');
                // Limit file size to 10 MiB
                if (data.length > 10 * 1024 * 1024) {
                    return res.status(400).json({ error: 'File too large (max 10MB)' });
                }

                // Validate file content (MIME type and signature)
                const mimeValidation = self.validateFileContent(data, safeName);
                if (!mimeValidation.valid) {
                    return res.status(400).json({ error: mimeValidation.error });
                }

                const filePath = path.join(self.uploadDir, safeName);

                // Check for SVG content and sanitize if needed
                let contentToWrite;
                if (mimeValidation.mimeType === 'image/svg+xml') {
                    const sanitizedSvg = self.sanitizeSvgContent(data.toString('utf8'));
                    if (!sanitizedSvg.valid) {
                        return res.status(400).json({ error: sanitizedSvg.error });
                    }
                    contentToWrite = sanitizedSvg.content;
                } else {
                    // For binary files (PNG, JPEG), use validated data
                    contentToWrite = data;
                }

                // Check symlink safety before writing
                if (!self.isPathSafeFromSymlinks(filePath)) {
                    return res.status(400).json({ error: 'Invalid file path (symlink detected)' });
                }

                // Atomic write with overwrite protection
                try {
                    await self.writeFileAtomic(filePath, contentToWrite);
                } catch (e) {
                    if (e.message === 'File already exists') {
                        return res.status(409).json({ error: 'File already exists' });
                    }
                    throw e;
                }

                res.json({ success: true, url: '/uploads/' + safeName });
            } catch (e) {
                self.log.error(`Upload error: ${e.message}`);
                res.status(500).json({ error: 'Upload failed' });
            }
        });

        // Body parsers with size limits for all other JSON API routes (10 MB)
        app.use(express.json({ limit: '10mb' }));
        app.use(express.urlencoded({ extended: true, limit: '10mb' }));

        // Icon proxy endpoint
        const iconHandler = (req, res) => {
            let name = path.basename(req.params.name);
            if (!/\.(png|svg)$/i.test(name)) name += '.png';

            res.setHeader('Cache-Control', 'no-cache');

            if (self.iconsDir) {
                const filePath = path.join(self.iconsDir, name);
                if (fs.existsSync(filePath)) {
                    res.setHeader('Content-Type', name.endsWith('.svg') ? 'image/svg+xml' : 'image/png');
                    fs.createReadStream(filePath).pipe(res);
                } else {
                    res.status(404).send('Not found');
                }
            } else {
                http.get(`http://${self.webHost}:${self.webPort}/icons-mfd-png/${name}`, (r) => {
                    res.setHeader('Content-Type', r.headers['content-type'] || 'image/png');
                    res.status(r.statusCode);
                    r.pipe(res);
                }).on('error', () => res.status(500).send('Proxy error'));
            }
        };
        app.get('/icons-mfd-png/:name', iconHandler);

        // Static file serving - authenticated access only
        app.use('/uploads', self.requireAdminAuth.bind(self), express.static(this.uploadDir, { maxAge: 0 }));
        app.use(express.static(path.join(__dirname, 'www'), { maxAge: 0, fallthrough: true }));

        // Favicon
        app.get('/favicon.ico', (req, res) => res.status(204).end());

        // Config GET (admin only)
        app.get('/api/config', async (req, res) => {
            try {
                const state = await this.getStateAsync('config');
                res.json(state && state.val ? JSON.parse(state.val) : { floors: [] });
            } catch (e) {
                self.log.error(`Config GET error: ${e.message}`);
                res.status(500).json({ floors: [] });
            }
        });

        // Config POST (admin only)
        app.post('/api/config', async (req, res) => {
            try {
                // Validate and sanitize config before saving
                const validation = validateConfig(req.body);
                if (!validation.isValid()) {
                    return res.status(400).json({ 
                        error: 'Invalid configuration', 
                        details: validation.errors 
                    });
                }
                const sanitized = sanitizeConfig(req.body);

                // Build allowlist from new config BEFORE saving
                // This ensures we can rollback if allowlist building fails
                const newAllowlist = self.buildAllowlistFromConfig(sanitized);

                // Save config
                await this.setStateAsync('config', { val: JSON.stringify(sanitized), ack: true });

                // Apply new allowlist atomically (only after successful save)
                self.applyAllowlist(newAllowlist);

                // Update currentConfig reference
                self.currentConfig = sanitized;

                res.json({ success: true });
            } catch (e) {
                self.log.error(`Config POST error: ${e.message}`);
                res.status(500).json({ error: 'Save failed' });
            }
        });

        // State GET (admin only - can read any state)
        app.get('/api/state/:id(*)', async (req, res) => {
            try {
                const state = await this.getForeignStateAsync(req.params.id);
                res.json({ val: state ? state.val : null });
            } catch (e) {
                res.status(500).json({ error: e.message });
            }
        });

        // State POST (admin only - can write any state with validation)
        app.post('/api/state/:id(*)', async (req, res) => {
            try {
                const { val } = req.body;
                const result = await this.safeSetState(req.params.id, val, false);
                if (!result.success) {
                    return res.status(400).json({ error: result.error });
                }
                res.json({ success: true });
            } catch (e) {
                res.status(500).json({ error: e.message });
            }
        });

        // Get all ioBroker objects (admin only)
        app.get('/api/iobroker/objects', async (req, res) => {
            try {
                // Parse query parameters for filtering and pagination
                const query = req.query.q || '';
                const role = req.query.role || '';
                const type = req.query.type || '';
                const limit = Math.min(parseInt(req.query.limit, 10) || 1000, 5000);
                const offset = parseInt(req.query.offset, 10) || 0;

                // Check cache first
                const now = Date.now();
                if (self.objectsCache && self.objectsCache.timestamp && (now - self.objectsCache.timestamp) < 30000) {
                    // Cache valid for 30 seconds
                    let cachedResults = self.objectsCache.data;
                    
                    // Apply filters to cached data
                    if (query) {
                        const q = query.toLowerCase();
                        cachedResults = cachedResults.filter(obj => 
                            obj.id.toLowerCase().includes(q) || 
                            obj.name.toLowerCase().includes(q)
                        );
                    }
                    if (role) {
                        cachedResults = cachedResults.filter(obj => obj.role === role);
                    }
                    if (type) {
                        cachedResults = cachedResults.filter(obj => obj.type === type);
                    }
                    
                    const total = cachedResults.length;
                    const paginated = cachedResults.slice(offset, offset + limit);
                    
                    return res.json({
                        results: paginated,
                        total,
                        limit,
                        offset,
                        cached: true
                    });
                }

                // Build cache
                const [states, enums] = await Promise.all([
                    this.getForeignObjectsAsync('*', 'state'),
                    this.getForeignObjectsAsync('enum.*', 'enum').catch(() => ({}))
                ]);

                const rooms = [];
                const functions = [];

                for (const id in enums) {
                    const e = enums[id];
                    if (!e || !e.common) continue;
                    const name = typeof e.common.name === 'object'
                        ? (e.common.name.ru || e.common.name.en || e.common.name.de || id)
                        : (e.common.name || id);
                    const members = e.common.members || [];
                    if (id.startsWith('enum.rooms.')) rooms.push({ members, name });
                    else if (id.startsWith('enum.functions.')) functions.push({ members, name });
                }

                const match = (list, objId) =>
                    list.filter(g => g.members.some(m => objId === m || objId.startsWith(m + '.')))
                        .map(g => g.name)
                        .join(', ');

                const result = [];
                for (const id in states) {
                    const obj = states[id];
                    if (obj && obj.common) {
                        const name = typeof obj.common.name === 'object'
                            ? (obj.common.name.ru || obj.common.name.en || obj.common.name.de || id)
                            : (obj.common.name || id);
                        result.push({
                            id,
                            name,
                            role: obj.common.role || '',
                            type: obj.common.type || '',
                            room: match(rooms, id),
                            func: match(functions, id)
                        });
                    }
                }

                result.sort((a, b) => a.id.localeCompare(b.id));
                
                // Cache the full result
                self.objectsCache = {
                    data: result,
                    timestamp: now
                };

                // Apply filters
                let filteredResults = result;
                if (query) {
                    const q = query.toLowerCase();
                    filteredResults = filteredResults.filter(obj => 
                        obj.id.toLowerCase().includes(q) || 
                        obj.name.toLowerCase().includes(q)
                    );
                }
                if (role) {
                    filteredResults = filteredResults.filter(obj => obj.role === role);
                }
                if (type) {
                    filteredResults = filteredResults.filter(obj => obj.type === type);
                }

                const total = filteredResults.length;
                const paginated = filteredResults.slice(offset, offset + limit);

                res.json({
                    results: paginated,
                    total,
                    limit,
                    offset,
                    cached: false
                });
            } catch (e) {
                self.log.error(`Objects API error: ${e.message}`);
                res.status(500).json({ error: e.message });
            }
        });

        // Get MFD icons list (admin only)
        app.get('/api/iobroker/icons', async (req, res) => {
            try {
                let icons = [];
                if (self.iconsDir) {
                    icons = fs.readdirSync(self.iconsDir)
                        .filter(f => f.endsWith('.png'))
                        .map(f => f.replace(/\.png$/, ''))
                        .sort();
                }
                res.json({ icons, count: icons.length, baseUrl: '/icons-mfd-png/' });
            } catch (e) {
                res.status(500).json({ icons: [], count: 0, baseUrl: '/icons-mfd-png/' });
            }
        });

        // 404 handler
        app.use((req, res) => res.status(404).json({ error: 'Not found' }));

        // Error handler - don't leak stack traces
        app.use((err, req, res, _next) => {
            // Body-parser entity.too.large errors must return 413 Payload Too Large
            if (err.type === 'entity.too.large') {
                res.status(413).json({ error: 'Request entity too large' });
                return;
            }
            self.log.error(`Admin API error: ${err.message}`);
            res.status(500).json({ error: 'Internal server error' });
        });

        return app;
    }

    /**
     * Build Express application for presentation interface (restricted access)
     * @returns {express.Application}
     */
    /**
     * Build public presentation config - returns only fields needed for presentation mode
     * Minimizes exposure of internal/sensitive configuration data
     * @param {Object} config - Full configuration object
     * @returns {Object} Sanitized config for public presentation
     */
    buildPublicPresentationConfig(config) {
        if (!config || typeof config !== 'object') {
            return { floors: [] };
        }

        const publicConfig = {
            // Only include fields actually used by presentation frontend
            screenBg: typeof config.screenBg === 'string' ? config.screenBg : '#f7f9fc',
            planBg: typeof config.planBg === 'string' ? config.planBg : '#2a2f36',
            backdropRadius: Number.isInteger(config.backdropRadius) && config.backdropRadius >= 0 && config.backdropRadius <= 100 ? config.backdropRadius : 16,
            scaleMode: ['height', 'width', 'none'].includes(config.scaleMode) ? config.scaleMode : 'height',
            floorBar: config.floorBar && typeof config.floorBar === 'object' ? {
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
                active: config.floorBar.active && typeof config.floorBar.active === 'object' ? {
                    bg: typeof config.floorBar.active.bg === 'string' ? config.floorBar.active.bg : '#0cbaba',
                    border: typeof config.floorBar.active.border === 'string' ? config.floorBar.active.border : '#0cbaba',
                    font: config.floorBar.active.font && typeof config.floorBar.active.font === 'object' ? {
                        family: typeof config.floorBar.active.font.family === 'string' ? config.floorBar.active.font.family : 'Roboto',
                        weight: typeof config.floorBar.active.font.weight === 'string' ? config.floorBar.active.font.weight : '500',
                        size: typeof config.floorBar.active.font.size === 'string' ? config.floorBar.active.font.size : '14px',
                        color: typeof config.floorBar.active.font.color === 'string' ? config.floorBar.active.font.color : '#ffffff'
                    } : { family: 'Roboto', weight: '500', size: '14px', color: '#ffffff' }
                } : { bg: '#0cbaba', border: '#0cbaba', font: { family: 'Roboto', weight: '500', size: '14px', color: '#ffffff' } },
                inactive: config.floorBar.inactive && typeof config.floorBar.inactive === 'object' ? {
                    bg: typeof config.floorBar.inactive.bg === 'string' ? config.floorBar.inactive.bg : '#2a2f36',
                    border: typeof config.floorBar.inactive.border === 'string' ? config.floorBar.inactive.border : '#3a4048',
                    font: config.floorBar.inactive.font && typeof config.floorBar.inactive.font === 'object' ? {
                        family: typeof config.floorBar.inactive.font.family === 'string' ? config.floorBar.inactive.font.family : 'Roboto',
                        weight: typeof config.floorBar.inactive.font.weight === 'string' ? config.floorBar.inactive.font.weight : '500',
                        size: typeof config.floorBar.inactive.font.size === 'string' ? config.floorBar.inactive.font.size : '14px',
                        color: typeof config.floorBar.inactive.font.color === 'string' ? config.floorBar.inactive.font.color : '#e8eaed'
                    } : { family: 'Roboto', weight: '500', size: '14px', color: '#e8eaed' }
                } : { bg: '#2a2f36', border: '#3a4048', font: { family: 'Roboto', weight: '500', size: '14px', color: '#e8eaed' } }
            } : null,
            layerBar: config.layerBar && typeof config.layerBar === 'object' ? {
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
                active: config.layerBar.active && typeof config.layerBar.active === 'object' ? {
                    bg: typeof config.layerBar.active.bg === 'string' ? config.layerBar.active.bg : '#0cbaba',
                    border: typeof config.layerBar.active.border === 'string' ? config.layerBar.active.border : '#0cbaba',
                    font: config.layerBar.active.font && typeof config.layerBar.active.font === 'object' ? {
                        family: typeof config.layerBar.active.font.family === 'string' ? config.layerBar.active.font.family : 'Roboto',
                        weight: typeof config.layerBar.active.font.weight === 'string' ? config.layerBar.active.font.weight : '500',
                        size: typeof config.layerBar.active.font.size === 'string' ? config.layerBar.active.font.size : '14px',
                        color: typeof config.layerBar.active.font.color === 'string' ? config.layerBar.active.font.color : '#ffffff'
                    } : { family: 'Roboto', weight: '500', size: '14px', color: '#ffffff' }
                } : { bg: '#0cbaba', border: '#0cbaba', font: { family: 'Roboto', weight: '500', size: '14px', color: '#ffffff' } },
                inactive: config.layerBar.inactive && typeof config.layerBar.inactive === 'object' ? {
                    bg: typeof config.layerBar.inactive.bg === 'string' ? config.layerBar.inactive.bg : '#2a2f36',
                    border: typeof config.layerBar.inactive.border === 'string' ? config.layerBar.inactive.border : '#3a4048',
                    font: config.layerBar.inactive.font && typeof config.layerBar.inactive.font === 'object' ? {
                        family: typeof config.layerBar.inactive.font.family === 'string' ? config.layerBar.inactive.font.family : 'Roboto',
                        weight: typeof config.layerBar.inactive.font.weight === 'string' ? config.layerBar.inactive.font.weight : '500',
                        size: typeof config.layerBar.inactive.font.size === 'string' ? config.layerBar.inactive.font.size : '14px',
                        color: typeof config.layerBar.inactive.font.color === 'string' ? config.layerBar.inactive.font.color : '#e8eaed'
                    } : { family: 'Roboto', weight: '500', size: '14px', color: '#e8eaed' }
                } : { bg: '#2a2f36', border: '#3a4048', font: { family: 'Roboto', weight: '500', size: '14px', color: '#e8eaed' } }
            } : null,
            floors: []
        };

        // Process floors - only include presentation-relevant data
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

                // Process layers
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

                        // Process devices - include only presentation-relevant fields
                        if (Array.isArray(layer.devices)) {
                            for (const device of layer.devices) {
                                if (!device || typeof device !== 'object') continue;

                                // Only allow known device types; unknown types default to 'indicator' (read-only)
                                const validObjTypes = ['switch', 'indicator', 'value'];
                                const objType = validObjTypes.includes(device.objType) ? device.objType : 'indicator';

                                const publicDevice = {
                                    id: typeof device.id === 'string' ? device.id : '',
                                    name: typeof device.name === 'string' ? device.name : '',
                                    objType: objType,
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
                                };

                                publicLayer.devices.push(publicDevice);
                            }
                        }

                        publicFloor.layers.push(publicLayer);
                    }
                }

                // Process guides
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

    buildPresentationApp() {
        const app = express();
        const self = this;

        // CORS middleware - restrict to same origin
        app.use((req, res, next) => {
            const origin = req.headers.origin;
            const adminPort = this.config.adminPort || 8083;
            const presentationPort = this.config.presentationPort || 8084;
            const allowedOrigins = [
                `http://localhost:${adminPort}`,
                `http://localhost:${presentationPort}`,
                `http://127.0.0.1:${adminPort}`,
                `http://127.0.0.1:${presentationPort}`
            ];
            if (origin && allowedOrigins.includes(origin)) {
                res.header('Access-Control-Allow-Origin', origin);
            }
            res.header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
            res.header('Access-Control-Allow-Headers', 'Content-Type');
            if (req.method === 'OPTIONS') return res.sendStatus(200);
            next();
        });

        // Body parser with size limit
        app.use(express.json({ limit: '1mb' }));

        // Version endpoint (public)
        app.get('/api/version', (req, res) => {
            res.json({ version: this.version });
        });

        // Presentation auth for all other endpoints
        app.use('/api', self.requirePresentationAuth.bind(self));

        // Icon proxy endpoint (public for presentation)
        const iconHandler = (req, res) => {
            let name = path.basename(req.params.name);
            if (!/\.(png|svg)$/i.test(name)) name += '.png';

            res.setHeader('Cache-Control', 'no-cache');

            if (self.iconsDir) {
                const filePath = path.join(self.iconsDir, name);
                if (fs.existsSync(filePath)) {
                    res.setHeader('Content-Type', name.endsWith('.svg') ? 'image/svg+xml' : 'image/png');
                    fs.createReadStream(filePath).pipe(res);
                } else {
                    res.status(404).send('Not found');
                }
            } else {
                http.get(`http://${self.webHost}:${self.webPort}/icons-mfd-png/${name}`, (r) => {
                    res.setHeader('Content-Type', r.headers['content-type'] || 'image/png');
                    res.status(r.statusCode);
                    r.pipe(res);
                }).on('error', () => res.status(500).send('Proxy error'));
            }
        };
        app.get('/icons-mfd-png/:name', iconHandler);

        // Static file serving for presentation
        // Uploaded plans and user icons are served from the same upload directory as the admin app.
        // express.static resolves requests within the upload directory only (path traversal safe),
        // but follows symlinks, so we additionally reject any symlinked path to prevent escaping
        // the upload directory. No arbitrary filesystem access is exposed.
        app.use('/uploads', (req, res, next) => {
            const relative = req.path.slice('/uploads'.length).replace(/^\/+/, '').replace(/\\/g, '/');
            const target = path.resolve(self.uploadDir, relative === '' ? '.' : relative);
            const uploadRoot = path.resolve(self.uploadDir);
            if (target !== uploadRoot && !target.startsWith(uploadRoot + path.sep)) {
                return res.status(404).send('Not found');
            }
            try {
                let cursor = uploadRoot;
                const parts = path.relative(uploadRoot, target).split(path.sep);
                for (const part of parts) {
                    if (!part) continue;
                    cursor = path.join(cursor, part);
                    const stat = fs.lstatSync(cursor);
                    if (stat.isSymbolicLink()) {
                        return res.status(404).send('Not found');
                    }
                }
            } catch (e) {
                if (e.code !== 'ENOENT') return res.status(404).send('Not found');
            }
            next();
        }, express.static(self.uploadDir, { maxAge: 0 }));
        app.use(express.static(path.join(__dirname, 'www'), { maxAge: 0, fallthrough: true }));

        // Favicon
        app.get('/favicon.ico', (req, res) => res.status(204).end());

        // Config GET (read-only, no auth required for presentation)
        app.get('/api/config', async (req, res) => {
            try {
                const state = await this.getStateAsync('config');
                const rawConfig = state && state.val ? JSON.parse(state.val) : { floors: [] };
                // Re-validate and sanitize config from ioBroker state to prevent
                // serving dangerous values if state was modified outside Admin API
                const sanitized = sanitizeConfig(rawConfig);
                // Return minimized public config for presentation
                const publicConfig = self.buildPublicPresentationConfig(sanitized);
                res.json(publicConfig);
            } catch (e) {
                self.log.error(`Presentation Config GET error: ${e.message}`);
                res.status(500).json({ floors: [] });
            }
        });

        // State GET (presentation - only allowlisted states)
        app.get('/api/state/:id(*)', async (req, res) => {
            try {
                const stateId = req.params.id;
                // Check if state is in allowlist
                if (!self.isStateAllowedForPresentation(stateId)) {
                    return res.status(403).json({ error: 'State not accessible in presentation mode' });
                }
                const state = await this.getForeignStateAsync(stateId);
                res.json({ val: state ? state.val : null });
            } catch (e) {
                res.status(500).json({ error: e.message });
            }
        });

        // State POST (presentation - only allowlisted states, only for controllable devices)
        app.post('/api/state/:id(*)', async (req, res) => {
            try {
                const stateId = req.params.id;
                const { val } = req.body;
                const result = await self.safeSetState(stateId, val, true);
                if (!result.success) {
                    return res.status(403).json({ error: result.error });
                }
                res.json({ success: true });
            } catch (e) {
                res.status(500).json({ error: e.message });
            }
        });

        // 404 handler
        app.use((req, res) => res.status(404).json({ error: 'Not found' }));

        // Error handler
        app.use((err, req, res, _next) => {
            self.log.error(`Presentation API error: ${err.message}`);
            res.status(500).json({ error: 'Internal server error' });
        });

        return app;
    }

    /**
     * Handle object changes (e.g., config updates)
     * @param {string} id
     * @param {ioBroker.Object|null} obj
     */
    onObjectChange(id, obj) {
        if (obj && id === `${this.namespace}.config`) {
            this.log.debug('Config object changed');
        }
    }

    /**
     * Handle state changes
     * @param {string} id
     * @param {ioBroker.State|null} state
     */
    onStateChange(id, state) {
        if (state && id === `${this.namespace}.config`) {
            this.log.debug('Config state changed');
            this.loadConfigAndBuildAllowlist().catch(e => {
                this.log.error(`Failed to reload config and build allowlist: ${e.message}`);
            });
        }
    }

    /**
     * Cleanup on unload - idempotent
     * @param {Function} callback
     */
    async onUnload(callback) {
        try {
            // Close servers in reverse order
            await this.closeServer(this.presentationServer, 'presentation');
            this.presentationServer = null;

            await this.closeServer(this.adminServer, 'admin');
            this.adminServer = null;

            this.log.info('Adapter stopped');
            callback();
        } catch (e) {
            this.log.error(`Unload error: ${e.message}`);
            // Ensure callback is always called
            callback();
        }
    }
}

// Start adapter if run directly
if (require.main === module) {
    new FloorplanVisualizer();
}

module.exports = (options) => new FloorplanVisualizer(options);