'use strict';

/**
 * SVG content sanitizer.
 *
 * Shared implementation used by both the production upload path in main.js
 * and the unit tests.  This guarantees that tests exercise the exact same
 * code path as production uploads – no divergent copies.
 *
 * @param {string} svgContent - Raw SVG document string
 * @returns {{valid: true, content: string} | {valid: false, error: string}}
 */
const { DOMParser } = require('xmldom');
const { XMLSerializer } = require('xmldom');

function sanitizeSvgContent(svgContent) {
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

module.exports = { sanitizeSvgContent };
