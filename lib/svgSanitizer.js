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

    // Remove processing instructions from document level (prolog/epilog),
    // preserving the XML declaration (target === 'xml').
    const docChildren = Array.from(doc.childNodes);
    for (const child of docChildren) {
        if (child.nodeType === 7 && child.target !== 'xml') {
            doc.removeChild(child);
        }
    }

    // Remove comment nodes from document level (prolog/epilog),
    // including comments before or after the root SVG element.
    const docCommentChildren = Array.from(doc.childNodes);
    for (const child of docCommentChildren) {
        if (child.nodeType === 8) { // COMMENT_NODE
            doc.removeChild(child);
        }
    }

    // Strict allowlist of safe SVG elements - only static rendering primitives
    // No script, style, animation, external references, or font elements
    const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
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
    // No href, xlink:href, style, event handlers (style is rejected by the allowlist).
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
        'seed', 'stitchTiles', 'stdDeviation', 'type', 'values', 'keyTimes', 'keySplines', 'calcMode',
        'begin', 'end', 'dur', 'repeatCount', 'repeatDur', 'min', 'max', 'by', 'from', 'to'
    ]);

    // Strict limits for feTurbulence parameters to prevent resource exhaustion.
    // Each additional octave increases the number of noise layers that must be
    // computed and composited during rendering.  Practical feTurbulence usage
    // rarely exceeds 3-4 octaves; 32 provides ample headroom for legitimate
    // use while bounding computation cost against pathological inputs.
    const FE_TURBULENCE_LIMITS = {
        numOctaves: { min: 1, max: 32, integer: true },
        baseFrequency: { min: 0, max: 64, maxComponents: 2 }
    };

    // SVG number grammar (simplified subset sufficient for feTurbulence):
    //   sign? ( [0-9]+ .? [0-9]* | . [0-9]+ ) ( [eE] sign? [0-9]+ )?
    // The entire string must match; numeric prefixes with trailing junk are
    // rejected (e.g. "128abc", "1e2junk", "0.05foo").
    // SVG whitespace characters per SVG spec: space (U+0020), tab (U+0009),
    // CR (U+000D), LF (U+000A).  Other Unicode whitespace such as NBSP (U+00A0),
    // BOM (U+FEFF), vertical tab, form feed, etc. are NOT SVG whitespace.
    const SVG_WS_REGEX = /[ \t\r\n]/;

    // Trim only SVG whitespace characters from both ends of a string.
    function svgTrim(str) {
        let start = 0;
        let end = str.length;
        while (start < end && SVG_WS_REGEX.test(str[start])) start++;
        while (end > start && SVG_WS_REGEX.test(str[end - 1])) end--;
        return str.slice(start, end);
    }

    // Split a string on one-or-more SVG whitespace characters.
    function svgWsSplit(str) {
        return str.split(/[ \t\r\n]+/);
    }

    const SVG_NUMBER_REGEX = /^[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/;

    // Parse a strict SVG number string. Returns the Number or null if invalid.
    function parseSvgNumber(str) {
        const trimmed = str.trim();
        if (!SVG_NUMBER_REGEX.test(trimmed)) {
            return null;
        }
        const parsed = Number(trimmed);
        if (!Number.isFinite(parsed)) {
            return null;
        }
        return parsed;
    }

    // Validate feTurbulence-specific attributes. Invalid values cause the
    // attribute to be removed so the element remains but with safe defaults.
    function validateFeTurbulenceAttributes(node) {
        if (node.tagName !== 'feTurbulence') return;

        // numOctaves: single integer, 1..32
        // xmldom's NamedNodeMap may report length=0 while still exposing
        // attributes via indexed access. Iterate by index instead.
        let numOctavesRaw = null;
        for (let i = 0; ; i++) {
            const attr = node.attributes[i];
            if (!attr) break;
            if (attr.name === 'numOctaves') {
                numOctavesRaw = attr.value;
                break;
            }
        }
        if (numOctavesRaw !== null) {
            const parsed = parseSvgNumber(numOctavesRaw);
            if (parsed === null ||
                parsed !== Math.floor(parsed) ||
                parsed < FE_TURBULENCE_LIMITS.numOctaves.min ||
                parsed > FE_TURBULENCE_LIMITS.numOctaves.max) {
                node.removeAttribute('numOctaves');
            } else if (numOctavesRaw !== svgTrim(numOctavesRaw)) {
                // Update attribute to trimmed value
                node.setAttribute('numOctaves', String(parsed));
            }
        }

        // baseFrequency: one or two numbers (comma-wsp separated), each 0..64.
        // SVG comma-wsp permits: "0.05", "0.05 0.1", "0.05,0.1", "0.05 , 0.1".
        // Consecutive separators ("0.05,,0.1") are rejected.
        let baseFreqRaw = null;
        for (let i = 0; ; i++) {
            const attr = node.attributes[i];
            if (!attr) break;
            if (attr.name === 'baseFrequency') {
                baseFreqRaw = attr.value;
                break;
            }
        }
        if (baseFreqRaw !== null) {
            const trimmed = svgTrim(baseFreqRaw);
            if (trimmed.length === 0) {
                node.removeAttribute('baseFrequency');
            } else {
                // Split on commas first. Each comma-separated group may contain
                // whitespace-separated numbers. Empty groups indicate consecutive
                // commas and are rejected.
                const commaGroups = trimmed.split(',');
                const allNumbers = [];
                let invalid = false;

                for (const group of commaGroups) {
                    const groupTrimmed = svgTrim(group);
                    if (groupTrimmed.length === 0) {
                        invalid = true;
                        break;
                    }
                    const wsParts = svgWsSplit(groupTrimmed);
                    for (const wsPart of wsParts) {
                        const parsed = parseSvgNumber(wsPart);
                        if (parsed === null ||
                            parsed < FE_TURBULENCE_LIMITS.baseFrequency.min ||
                            parsed > FE_TURBULENCE_LIMITS.baseFrequency.max) {
                            invalid = true;
                            break;
                        }
                        allNumbers.push(parsed);
                    }
                    if (invalid) break;
                }

                if (invalid ||
                    allNumbers.length === 0 ||
                    allNumbers.length > FE_TURBULENCE_LIMITS.baseFrequency.maxComponents) {
                    console.error('DEBUG baseFreq: raw=', JSON.stringify(baseFreqRaw), 'trimmed=', JSON.stringify(trimmed), 'invalid=', invalid);
                    node.removeAttribute('baseFrequency');
                }
            }
        }
    }

    // Limit nesting depth to prevent resource exhaustion
    const MAX_NESTING_DEPTH = 100;
    let currentDepth = 0;

    // Check whether an attribute value contains a url() construct that
    // references an external resource.  Local fragment references such as
    // url(#gradient1), url("#id"), url('#id') are allowed.  Anything else
    // (http://, https://, //, data:, javascript:, file://, etc.) is rejected.
    //
    // CSS permits:
    //   - escaping individual characters with backslash + hex (\72 = 'r')
    //   - escaping with backslash + single char (\U = 'U')
    //   - comments /* ... */ between any tokens
    //   - CSS string literals delimited by ' or "
    //
    // The function name "url" may be obfuscated with escapes or comments:
    // u\72l(...), u/**/rl(...), url/**/(...), u/**/\72l(...), etc.
    // We scan character-by-character without fully decoding escapes.
    // CSS comments inside quoted strings are NOT treated as comments.
    // An unterminated comment or unclosed url( is treated as unsafe.
    function hasExternalUrlReference(value) {
        const len = value.length;
        let i = 0;

        // CSS whitespace per spec: space, tab, LF, CR, form feed
        const isWs = (ch) =>
            ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';

        // Skip whitespace and CSS comments, but NOT inside CSS string literals.
        // Returns new position, or -1 if an unterminated comment is encountered
        // (treated as unsafe).
        function skipWsAndComments(pos) {
            let inString = null; // null | "'" | '"'
            while (pos < len) {
                const ch = value[pos];
                if (inString) {
                    // Inside a CSS string: escaped char or closing quote ends it
                    if (ch === '\\' && pos + 1 < len) {
                        pos += 2;
                        continue;
                    }
                    if (ch === inString) {
                        inString = null;
                        pos++;
                        continue;
                    }
                    pos++;
                    continue;
                }
                // Outside string
                if (isWs(ch)) { pos++; continue; }
                if (ch === '\'' || ch === '\x22') {
                    inString = ch;
                    pos++;
                    continue;
                }
                if (ch === '/' && pos + 1 < len && value[pos + 1] === '*') {
                    const end = value.indexOf('*/', pos + 2);
                    if (end === -1) return -1; // unterminated comment -> unsafe
                    pos = end + 2;
                    continue;
                }
                break;
            }
            return pos;
        }

        // Match a single character at pos, either literally or via CSS escape.
        // Returns position after the match, or -1 if no match.
        function matchUrlChar(pos, expectedLower, expectedUpper) {
            if (pos >= len) return -1;
            const ch = value[pos];
            if (ch === '\\') {
                const hex = value.slice(pos + 1).match(/^[0-9a-fA-F]{1,6}/);
                if (hex) {
                    const code = parseInt(hex[0], 16);
                    const hexEnd = pos + 1 + hex[0].length;
                    const wsTerm = hexEnd < len && isWs(value[hexEnd]);
                    const advance = 1 + hex[0].length + (wsTerm ? 1 : 0);
                    if (code === expectedLower.charCodeAt(0) || code === expectedUpper.charCodeAt(0)) {
                        return pos + advance;
                    }
                    return -1;
                }
                // Single-char escape: \ followed by non-whitespace
                if (pos + 1 < len && !isWs(value[pos + 1])) {
                    const esc = value[pos + 1];
                    if (esc === expectedLower || esc === expectedUpper) return pos + 2;
                    return -1;
                }
                return -1;
            }
            if (ch === expectedLower || ch === expectedUpper) return pos + 1;
            return -1;
        }

        // Scan the content of url(...) starting right after '('.
        // Returns { safe: boolean, endPos: number }.
        // If safe is false, the attribute should be removed.
        //
        // Allowed constructs (strict CSS url() grammar for local fragments):
        //   url(#local)           - unquoted fragment identifier
        //   url("#local")         - double-quoted fragment identifier
        //   url('#local')         - single-quoted fragment identifier
        //
        // After a quoted string closes, only CSS whitespace and comments
        // are permitted before the closing ).  Any other character is junk.
        function scanUrlContent(startPos) {
            let pos = startPos;
            let inString = null;      // null | "'" | '"'
            let depth = 0;            // paren nesting depth outside strings
            let stringClosed = false; // whether a quoted string has been closed
            let stringStart = -1;     // index of the opening quote

            while (pos < len) {
                const ch = value[pos];
                if (inString) {
                    // Inside a CSS string: escaped char or closing quote ends it
                    if (ch === '\\' && pos + 1 < len) {
                        pos += 2;
                        continue;
                    }
                    if (ch === inString) {
                        // Validate quoted fragment content: # followed by non-whitespace only
                        const stringContent = value.slice(stringStart + 1, pos);
                        if (!/^#[^\s]*$/.test(stringContent)) {
                            return { safe: false, endPos: pos };
                        }
                        inString = null;
                        stringClosed = true;
                        pos++;
                        continue;
                    }
                    pos++;
                    continue;
                }
                // Outside string
                if (stringClosed) {
                    // After a quoted string: only whitespace and comments allowed
                    if (isWs(ch)) { pos++; continue; }
                    if (ch === '/' && pos + 1 < len && value[pos + 1] === '*') {
                        const end = value.indexOf('*/', pos + 2);
                        if (end === -1) return { safe: false, endPos: pos };
                        pos = end + 2;
                        continue;
                    }
                    if (ch === ')') {
                        return { safe: true, endPos: pos + 1 };
                    }
                    // Escaped closing paren: \) or \29[<ws>] ends url()
                    if (ch === '\\' && pos + 1 < len) {
                        const next = value[pos + 1];
                        if (next === ')') {
                            return { safe: true, endPos: pos + 2 };
                        }
                        const hex = value.slice(pos + 1).match(/^[0-9a-fA-F]{1,6}/);
                        if (hex) {
                            const code = parseInt(hex[0], 16);
                            if (code === 0x29) { // ')'
                                const hexEnd = pos + 1 + hex[0].length;
                                const wsTerm = hexEnd < len && isWs(value[hexEnd]);
                                return { safe: true, endPos: hexEnd + (wsTerm ? 1 : 0) };
                            }
                        }
                    }
                    // Any other character after a quoted string is junk
                    return { safe: false, endPos: pos };
                }
                if (ch === '(') {
                    // Nested paren in unquoted URL -> malformed
                    depth++;
                    pos++;
                    continue;
                }
                if (ch === ')') {
                    if (depth === 0) {
                        // Closing paren of url()
                        const inner = value.slice(startPos, pos).trim();
                        // Unquoted fragment: # followed by identifier chars only
                        if (/^#[A-Za-z0-9_-]+$/.test(inner)) {
                            return { safe: true, endPos: pos + 1 };
                        }
                        return { safe: false, endPos: pos + 1 };
                    }
                    depth--;
                    pos++;
                    continue;
                }
                if (ch === '\'' || ch === '\x22') {
                    inString = ch;
                    stringClosed = false;
                    stringStart = pos;
                    pos++;
                    continue;
                }
                if (ch === '\\' && pos + 1 < len) {
                    const next = value[pos + 1];
                    // Escaped closing paren: \) or \29[<ws>] ends url()
                    if (next === ')') {
                        if (depth === 0) {
                            const inner = value.slice(startPos, pos).trim();
                            if (/^#[A-Za-z0-9_-]+$/.test(inner)) {
                                return { safe: true, endPos: pos + 2 };
                            }
                            return { safe: false, endPos: pos + 2 };
                        }
                        pos += 2;
                        continue;
                    }
                    const hex = value.slice(pos + 1).match(/^[0-9a-fA-F]{1,6}/);
                    if (hex) {
                        const code = parseInt(hex[0], 16);
                        if (code === 0x29) { // ')'
                            const hexEnd = pos + 1 + hex[0].length;
                            const wsTerm = hexEnd < len && isWs(value[hexEnd]);
                            const endPos = hexEnd + (wsTerm ? 1 : 0);
                            if (depth === 0) {
                                const inner = value.slice(startPos, pos).trim();
                                if (/^#[A-Za-z0-9_-]+$/.test(inner)) {
                                    return { safe: true, endPos };
                                }
                                return { safe: false, endPos };
                            }
                            pos = endPos;
                            continue;
                        }
                    }
                    pos += 2;
                    continue;
                }
                // CSS comments outside strings are skipped
                if (ch === '/' && pos + 1 < len && value[pos + 1] === '*') {
                    const end = value.indexOf('*/', pos + 2);
                    if (end === -1) return { safe: false, endPos: pos };
                    pos = end + 2;
                    continue;
                }
                // Whitespace and other characters inside url() are skipped
                pos++;
            }
            // Reached end of value without closing ) -> unsafe
            return { safe: false, endPos: pos };
        }

        while (i < len) {
            i = skipWsAndComments(i);
            if (i === -1 || i >= len) return true; // unterminated comment -> unsafe

            // Match 'u'
            const afterU = matchUrlChar(i, 'u', 'U');
            if (afterU === -1) { i++; continue; }

            // Match 'r'
            let pos = skipWsAndComments(afterU);
            if (pos === -1 || pos >= len) return true;
            const afterR = matchUrlChar(pos, 'r', 'R');
            if (afterR === -1) { i = afterU; continue; }

            // Match 'l'
            pos = skipWsAndComments(afterR);
            if (pos === -1 || pos >= len) return true;
            const afterL = matchUrlChar(pos, 'l', 'L');
            if (afterL === -1) { i = afterR; continue; }

            // Match '(' (with CSS escape support: \(, \28, \28<ws>)
            pos = skipWsAndComments(afterL);
            const afterParen = matchUrlChar(pos, '(', '(');
            if (afterParen === -1) { i = afterL; continue; }

            // Scan url() content starting after '('
            const result = scanUrlContent(afterParen);
            if (!result.safe) return true;
            i = result.endPos;
        }

        return false;
    }

    // Recursively sanitize nodes
    const sanitizeNode = (node) => {
        // Remove processing instruction nodes (except XML declaration)
        if (node.nodeType === 7) { // PROCESSING_INSTRUCTION_NODE
            if (node.target !== 'xml') {
                node.parentNode?.removeChild(node);
            }
            return;
        }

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

            // Enforce SVG namespace for every element (XML namespaces are case-sensitive)
            if (node.namespaceURI !== SVG_NAMESPACE) {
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
                const attrValue = attr.value;

                // XML attribute names are case-sensitive. Match exact attribute
                // name only against the allowlist (preserves camelCase SVG
                // attributes such as viewBox, preserveAspectRatio, gradientUnits,
                // and rejects incorrectly capitalized variants like ID, VIEWBOX).
                if (!allowedAttributes.has(attr.name)) {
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

                // Check for external url() references (block external resources,
                // allow only local fragment references like url(#gradient1))
                if (hasExternalUrlReference(attrValue)) {
                    attrsToRemove.push(attr.name);
                    continue;
                }
            }

            // Remove disallowed attributes
            for (const attrName of attrsToRemove) {
                node.removeAttribute(attrName);
            }

            // Validate feTurbulence-specific parameters for resource safety
            validateFeTurbulenceAttributes(node);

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
