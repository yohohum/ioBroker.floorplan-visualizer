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

function makeAdapter(configOverrides = {}, webOverrides = {}) {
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
    adapter.webSecure = false;
    adapter.webSecurePort = null;
    adapter.uploadDir = '/tmp/test-uploads';
    adapter.iconsDir = null;
    adapter.currentConfig = { floors: [] };
    adapter.allowedPresentationStateIds = new Set();
    adapter.allowedPresentationStateTypes = new Map();
    adapter.objectsCache = null;
    adapter.version = '16.0.0';
    // Apply web-specific overrides (simulates detectWebAdapter results)
    Object.assign(adapter, webOverrides);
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

    it('getAllowedOrigins() includes real LAN IP address of Web Adapter', function () {
        const adapter = makeAdapter({}, {
            webHost: '192.168.1.200',
            webPort: 8082,
            webSecure: false
        });
        const origins = adapter.getAllowedOrigins();
        assert.include(origins, 'http://192.168.1.200:8082',
            'Should include real LAN IP origin for Web Adapter');
        assert.include(origins, 'http://192.168.1.200:8084',
            'Should include real LAN IP origin for presentation server');
    });

    it('getAllowedOrigins() uses https scheme and securePort when Web Adapter is secure', function () {
        const adapter = makeAdapter({}, {
            webHost: '192.168.1.200',
            webPort: 8082,
            webSecure: true,
            webSecurePort: 8443
        });
        const origins = adapter.getAllowedOrigins();
        assert.include(origins, 'https://192.168.1.200:8443',
            'Should use https scheme with securePort for secure Web Adapter');
        assert.include(origins, 'https://localhost:8443',
            'Should use https scheme with securePort for localhost');
        // Presentation server is always HTTP
        assert.include(origins, 'http://192.168.1.200:8084',
            'Presentation server origin should use http scheme');
        assert.notInclude(origins, 'https://192.168.1.200:8082',
            'Should not include https on HTTP port when securePort is configured');
        assert.notInclude(origins, 'http://192.168.1.200:8082',
            'Should not include http origin when Web Adapter is secure');
    });

    it('getAllowedOrigins() does not advertise HTTPS origins when secure is enabled but no securePort', function () {
        const adapter = makeAdapter({}, {
            webHost: '192.168.1.200',
            webPort: 8082,
            webSecure: true,
            webSecurePort: null
        });
        const origins = adapter.getAllowedOrigins();
        // No HTTPS origins should be advertised when securePort is unknown
        const httpsOrigins = origins.filter(o => o.startsWith('https://'));
        assert.equal(httpsOrigins.length, 0,
            'Should not advertise HTTPS origins when securePort is not configured');
        // HTTP origin should still NOT be present because scheme is https
        assert.notInclude(origins, 'http://192.168.1.200:8082',
            'Should not include http origin when Web Adapter is secure');
        // Presentation server origins should still be present
        assert.include(origins, 'http://192.168.1.200:8084',
            'Presentation server origins should still be present');
    });

    it('getAllowedOrigins() uses HTTP port 8082 when Web Adapter is not secure even if securePort is set', function () {
        const adapter = makeAdapter({}, {
            webHost: '192.168.1.200',
            webPort: 8082,
            webSecure: false,
            webSecurePort: 8443
        });
        const origins = adapter.getAllowedOrigins();
        assert.include(origins, 'http://192.168.1.200:8082',
            'Should use HTTP port 8082 when Web Adapter is not secure');
        assert.notInclude(origins, 'https://192.168.1.200:8443',
            'Should not include HTTPS origin when Web Adapter is not secure');
    });

    it('getAllowedOrigins() does not treat HTTPS origin on HTTP port as allowed when securePort differs', function () {
        const adapter = makeAdapter({}, {
            webHost: '192.168.1.200',
            webPort: 8082,
            webSecure: true,
            webSecurePort: 8443
        });
        const origins = adapter.getAllowedOrigins();
        // HTTPS on port 8082 (the HTTP port) should NOT be in origins
        assert.notInclude(origins, 'https://192.168.1.200:8082',
            'HTTPS origin on HTTP port should not be allowed when securePort is 8443');
        // Only HTTPS on securePort 8443 should be allowed
        assert.include(origins, 'https://192.168.1.200:8443',
            'HTTPS origin should use securePort 8443');
    });

    it('GET /api/version with HTTPS LAN IP Origin on securePort returns CORS-Allow-Origin header', async function () {
        const adapter = makeAdapter({}, {
            webHost: '192.168.1.200',
            webPort: 8082,
            webSecure: true,
            webSecurePort: 8443
        });
        const { server, port } = await startApp(adapter);
        try {
            const res = await request(port, {
                path: '/api/version',
                headers: { Origin: 'https://192.168.1.200:8443' }
            });
            assert.equal(res.status, 200, 'HTTPS LAN IP Origin request should return 200');
            assert.equal(res.headers['access-control-allow-origin'], 'https://192.168.1.200:8443',
                'Should echo HTTPS LAN IP Origin on securePort in Access-Control-Allow-Origin');
        } finally {
            server.close();
        }
    });

    it('GET /api/version with HTTPS Origin on wrong port (8082) does not get CORS-Allow-Origin header', async function () {
        const adapter = makeAdapter({}, {
            webHost: '192.168.1.200',
            webPort: 8082,
            webSecure: true,
            webSecurePort: 8443
        });
        const { server, port } = await startApp(adapter);
        try {
            const res = await request(port, {
                path: '/api/version',
                headers: { Origin: 'https://192.168.1.200:8082' }
            });
            assert.equal(res.status, 200, 'HTTPS Origin on wrong port request should return 200');
            assert.isUndefined(res.headers['access-control-allow-origin'],
                'HTTPS Origin on HTTP port should not get Access-Control-Allow-Origin header');
        } finally {
            server.close();
        }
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

    it('GET /api/version with LAN IP Origin returns CORS-Allow-Origin header', async function () {
        const adapter = makeAdapter({}, {
            webHost: '192.168.1.200',
            webPort: 8082,
            webSecure: false
        });
        const { server, port } = await startApp(adapter);
        try {
            const res = await request(port, {
                path: '/api/version',
                headers: { Origin: 'http://192.168.1.200:8082' }
            });
            assert.equal(res.status, 200, 'LAN IP Origin request should return 200');
            assert.equal(res.headers['access-control-allow-origin'], 'http://192.168.1.200:8082',
                'Should echo LAN IP Origin in Access-Control-Allow-Origin');
        } finally {
            server.close();
        }
    });

    it('GET /api/version with https LAN IP Origin on securePort returns CORS-Allow-Origin header', async function () {
        const adapter = makeAdapter({}, {
            webHost: '192.168.1.200',
            webPort: 8082,
            webSecure: true,
            webSecurePort: 8443
        });
        const { server, port } = await startApp(adapter);
        try {
            const res = await request(port, {
                path: '/api/version',
                headers: { Origin: 'https://192.168.1.200:8443' }
            });
            assert.equal(res.status, 200, 'HTTPS LAN IP Origin request should return 200');
            assert.equal(res.headers['access-control-allow-origin'], 'https://192.168.1.200:8443',
                'Should echo HTTPS LAN IP Origin on securePort in Access-Control-Allow-Origin');
        } finally {
            server.close();
        }
    });

    it('GET /api/version with presentation server Origin returns CORS-Allow-Origin header', async function () {
        const adapter = makeAdapter();
        const { server, port } = await startApp(adapter);
        try {
            const res = await request(port, {
                path: '/api/version',
                headers: { Origin: 'http://127.0.0.1:8084' }
            });
            assert.equal(res.status, 200, 'Presentation server Origin request should return 200');
            assert.equal(res.headers['access-control-allow-origin'], 'http://127.0.0.1:8084',
                'Should echo presentation server Origin in Access-Control-Allow-Origin');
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

    it('GET /api/version with different-port Origin does not get CORS-Allow-Origin header', async function () {
        const adapter = makeAdapter({}, {
            webHost: '192.168.1.200',
            webPort: 8082,
            webSecure: false
        });
        const { server, port } = await startApp(adapter);
        try {
            const res = await request(port, {
                path: '/api/version',
                headers: { Origin: 'http://192.168.1.200:9999' }
            });
            assert.equal(res.status, 200, 'Different-port Origin request should return 200');
            assert.isUndefined(res.headers['access-control-allow-origin'],
                'Different-port Origin should not get Access-Control-Allow-Origin header');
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

    it('OPTIONS preflight with LAN IP allowed Origin returns CORS headers', async function () {
        const adapter = makeAdapter({}, {
            webHost: '192.168.1.200',
            webPort: 8082,
            webSecure: false
        });
        const { server, port } = await startApp(adapter);
        try {
            const res = await request(port, {
                path: '/api/version',
                method: 'OPTIONS',
                headers: { Origin: 'http://192.168.1.200:8082', 'Access-Control-Request-Method': 'GET' }
            });
            assert.equal(res.status, 200, 'OPTIONS with LAN IP Origin should return 200');
            assert.equal(res.headers['access-control-allow-origin'], 'http://192.168.1.200:8082',
                'Should echo LAN IP Origin for preflight');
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

    it('Unknown Web Adapter configuration does not crash adapter', function () {
        const adapter = new FloorplanVisualizer({ name: 'floorplan-visualizer', config: {} });
        adapter.webHost = '127.0.0.1';
        adapter.webPort = 8082;
        adapter.webSecure = false;
        adapter.webSecurePort = null;
        adapter.config = { presentationPort: 8084 };
        adapter.uploadDir = '/tmp/test-uploads';
        adapter.iconsDir = null;
        adapter.currentConfig = { floors: [] };
        adapter.allowedPresentationStateIds = new Set();
        adapter.allowedPresentationStateTypes = new Map();
        adapter.objectsCache = null;
        adapter.version = '16.0.0';
        adapter.getStateAsync = async () => null;
        adapter.buildPublicPresentationConfig = (c) => ({ floors: c.floors || [] });
        adapter.requirePresentationAuth = (req, res, next) => next();
        adapter.isStateAllowedForPresentation = () => false;
        adapter.isStateWritableInPresentation = () => false;

        // Should not throw
        const origins = adapter.getAllowedOrigins();
        assert.isArray(origins, 'getAllowedOrigins should return an array even with minimal config');
        assert.include(origins, 'http://127.0.0.1:8082', 'Should include default Web Adapter origin');
        assert.include(origins, 'http://127.0.0.1:8084', 'Should include default presentation origin');
    });
});
