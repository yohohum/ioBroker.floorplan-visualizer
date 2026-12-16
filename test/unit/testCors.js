'use strict';

const http = require('http');
const path = require('path');
const chai = require('chai');

const assert = chai.assert;

// Mock @iobroker/adapter-core before requiring main.js so the Adapter
// class can be instantiated outside of js-controller.
const acPath = require.resolve('@iobroker/adapter-core');
require.cache[acPath] = {
    id: acPath,
    filename: acPath,
    loaded: true,
    exports: {
        Adapter: class MockAdapter {
            constructor(options = {}) {
                this.options = options;
                this.namespace = options.name || 'test';
                this.config = options.config || {};
                this.log = {
                    info: () => {},
                    warn: () => {},
                    error: () => {},
                    debug: () => {}
                };
                this.on = () => {};
            }
            on() {}
        }
    },
    children: [],
    parent: null
};

const createAdapter = require('../../main.js');

// Get the FloorplanVisualizer class from a factory-produced instance
const dummyInstance = createAdapter({ name: '__dummy__' });
const FloorplanVisualizer = dummyInstance.constructor;

function makeAdapter(configOverrides = {}) {
    const config = {
        adminPort: 8083,
        presentationPort: 8084,
        bind: '127.0.0.1',
        ...configOverrides
    };
    const adapter = new FloorplanVisualizer({ name: 'floorplan-visualizer', config });
    // Set properties needed by buildPresentationApp
    adapter.webHost = '127.0.0.1';
    adapter.webPort = 8082;
    adapter.uploadDir = '/tmp/test-uploads';
    adapter.iconsDir = null;
    adapter.currentConfig = { floors: [] };
    adapter.allowedPresentationStateIds = new Set();
    adapter.allowedPresentationStateTypes = new Map();
    adapter.objectsCache = null;
    adapter.version = '16.0.0';
    // Mock methods used by buildPresentationApp routes
    adapter.getStateAsync = async () => null;
    adapter.getForeignStateAsync = async () => null;
    adapter.getForeignObjectAsync = async () => null;
    adapter.safeSetState = async () => ({ success: false, error: 'State not controllable' });
    adapter.buildPublicPresentationConfig = (c) => ({ floors: c.floors || [] });
    adapter.requirePresentationAuth = (req, res, next) => next();
    adapter.isStateAllowedForPresentation = () => false;
    adapter.isStateWritableInPresentation = () => false;
    return adapter;
}

function startApp(adapter) {
    const app = adapter.buildPresentationApp();
    return new Promise((resolve) => {
        const server = app.listen(0, () => {
            const port = server.address().port;
            resolve({ server, port });
        });
    });
}

function request(port, opts = {}) {
    return new Promise((resolve, reject) => {
        const options = {
            hostname: '127.0.0.1',
            port,
            path: opts.path || '/',
            method: opts.method || 'GET',
            headers: opts.headers || {}
        };
        const req = http.request(options, (res) => {
            let data = '';
            res.on('data', (chunk) => { data += chunk; });
            res.on('end', () => {
                resolve({ status: res.statusCode, headers: res.headers, body: data });
            });
        });
        req.on('error', reject);
        req.setTimeout(5000, () => { req.destroy(new Error('Request timeout')); });
        if (opts.body) req.write(JSON.stringify(opts.body));
        req.end();
    });
}

describe('Presentation server CORS', function () {
    this.timeout(10000);

    it('getAllowedOrigins() returns allowed origins including Web Adapter and presentation ports', function () {
        const adapter = makeAdapter();
        const origins = adapter.getAllowedOrigins();
        assert.isArray(origins, 'getAllowedOrigins should return an array');
        assert.include(origins, 'http://127.0.0.1:8082', 'Should include Web Adapter origin');
        assert.include(origins, 'http://localhost:8082', 'Should include localhost Web Adapter origin');
        assert.include(origins, 'http://127.0.0.1:8084', 'Should include presentation server origin');
        assert.include(origins, 'http://localhost:8084', 'Should include localhost presentation origin');
    });

    it('GET /api/version without Origin returns 200', async function () {
        const adapter = makeAdapter();
        const { server, port } = await startApp(adapter);
        try {
            const res = await request(port, { path: '/api/version' });
            assert.equal(res.status, 200, '/api/version should return 200 without Origin');
            const body = JSON.parse(res.body);
            assert.equal(body.version, '16.0.0', 'Should return adapter version');
        } finally {
            server.close();
        }
    });

    it('GET /api/config without Origin returns correct response', async function () {
        const adapter = makeAdapter();
        const { server, port } = await startApp(adapter);
        try {
            const res = await request(port, { path: '/api/config' });
            assert.equal(res.status, 200, '/api/config should return 200 without Origin');
            const body = JSON.parse(res.body);
            assert.isArray(body.floors, 'Config should have floors array');
        } finally {
            server.close();
        }
    });

    it('GET /api/version with allowed Origin returns CORS-Allow-Origin header', async function () {
        const adapter = makeAdapter();
        const { server, port } = await startApp(adapter);
        try {
            const res = await request(port, {
                path: '/api/version',
                headers: { Origin: 'http://127.0.0.1:8082' }
            });
            assert.equal(res.status, 200, '/api/version should return 200 with allowed Origin');
            assert.equal(res.headers['access-control-allow-origin'], 'http://127.0.0.1:8082',
                'Should echo allowed Origin in Access-Control-Allow-Origin');
        } finally {
            server.close();
        }
    });

    it('GET /api/version with localhost allowed Origin returns CORS-Allow-Origin header', async function () {
        const adapter = makeAdapter();
        const { server, port } = await startApp(adapter);
        try {
            const res = await request(port, {
                path: '/api/version',
                headers: { Origin: 'http://localhost:8084' }
            });
            assert.equal(res.status, 200, '/api/version should return 200 with localhost Origin');
            assert.equal(res.headers['access-control-allow-origin'], 'http://localhost:8084',
                'Should echo allowed localhost Origin in Access-Control-Allow-Origin');
        } finally {
            server.close();
        }
    });

    it('GET /api/version with foreign Origin does not get CORS-Allow-Origin header', async function () {
        const adapter = makeAdapter();
        const { server, port } = await startApp(adapter);
        try {
            const res = await request(port, {
                path: '/api/version',
                headers: { Origin: 'http://evil.example.com:9999' }
            });
            assert.equal(res.status, 200, 'Foreign Origin request should still return 200');
            assert.isUndefined(res.headers['access-control-allow-origin'],
                'Foreign Origin should not get Access-Control-Allow-Origin header');
        } finally {
            server.close();
        }
    });

    it('OPTIONS preflight without Origin returns 200 without exception', async function () {
        const adapter = makeAdapter();
        const { server, port } = await startApp(adapter);
        try {
            const res = await request(port, {
                path: '/api/version',
                method: 'OPTIONS',
                headers: {}
            });
            assert.equal(res.status, 200, 'OPTIONS preflight should return 200');
            assert.include(res.headers['access-control-allow-methods'], 'OPTIONS',
                'Should include OPTIONS in Allow-Methods');
        } finally {
            server.close();
        }
    });

    it('OPTIONS preflight with allowed Origin returns CORS headers', async function () {
        const adapter = makeAdapter();
        const { server, port } = await startApp(adapter);
        try {
            const res = await request(port, {
                path: '/api/version',
                method: 'OPTIONS',
                headers: { Origin: 'http://127.0.0.1:8082', 'Access-Control-Request-Method': 'GET' }
            });
            assert.equal(res.status, 200, 'OPTIONS with allowed Origin should return 200');
            assert.equal(res.headers['access-control-allow-origin'], 'http://127.0.0.1:8082',
                'Should echo allowed Origin for preflight');
        } finally {
            server.close();
        }
    });

    it('CORS middleware does not hang or loop on repeated requests', async function () {
        const adapter = makeAdapter();
        const { server, port } = await startApp(adapter);
        try {
            // Multiple sequential requests to ensure no connection leaks or hangs
            for (let i = 0; i < 10; i++) {
                const res = await request(port, { path: '/api/version' });
                assert.equal(res.status, 200, `Request ${i + 1} should return 200`);
            }
        } finally {
            server.close();
        }
    });
});
