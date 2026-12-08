const assert = require('node:assert/strict');
const { test } = require('node:test');
const { formatDisassembly, formatDisassemblyDocument } = require('../disassembly-format');

test('matches EVDB -abm rows and interleaves each source line once', () => {
    const formatted = formatDisassembly([
        {
            address: '0x00000010',
            instructionBytes: 'AA BB CC DD EE FF',
            instruction: 'LOAD 5  ; resolved annotation',
            line: 7,
            sourceLine: 'val result = 5;'
        },
        {
            address: '0x00000020',
            instructionBytes: 'B2',
            instruction: 'RETURN',
            line: 7,
            sourceLine: 'val result = 5;'
        },
        {
            address: '0x00000030',
            instructionBytes: 'CC',
            instruction: 'JUMP 0x40',
            symbol: 'L_0030',
            line: 8,
            sourceLine: 'goto label;'
        }
    ]);

    assert.deepEqual(formatted.split('\n'), [
        '   ; line 7: val result = 5;',
        '    0x00000010: AA BB CC DD EE + LOAD           5 ; resolved annotation',
        '    0x00000020: B2               RETURN',
        '   ; line 8: goto label;',
        'L_0030:',
        '    0x00000030: CC               JUMP           0x40'
    ]);
    assert.ok(!formatted.includes('[symbol:'));
    assert.ok(!formatted.includes('[source:'));
});

test('uses the native source-line fallback and empty byte column when metadata is absent', () => {
    assert.equal(formatDisassembly([
        {
            address: '0x10',
            instruction: 'RET',
            line: 3
        }
    ]), '   ; line 3:\n    0x00000010:                  RET');
});

test('returns source and instruction row mappings for live decorations', () => {
    const formatted = formatDisassemblyDocument([
        {
            address: '0x0010',
            instruction: 'LOAD 1',
            location: { path: '/main.vil' },
            line: 4,
            sourceLine: 'val result = 1;'
        },
        {
            address: '0x0020',
            instruction: 'RETURN',
            location: { path: '/main.vil' },
            line: 4,
            sourceLine: 'val result = 1;'
        }
    ]);

    assert.deepEqual(formatted.instructionRows, [
        { address: '00000010', line: 1, sourcePath: '/main.vil', sourceLine: 4 },
        { address: '00000020', line: 2, sourcePath: '/main.vil', sourceLine: 4 }
    ]);
    assert.deepEqual(formatted.sourceLineRows, [
        { line: 0, sourcePath: '/main.vil', sourceLine: 4 }
    ]);
});

test('separates subchunk output with EVDB-style named headers', () => {
    assert.equal(formatDisassembly([
        {
            address: '0x0000000100000000',
            instruction: 'RETURN',
            chunkName: 'worker'
        }
    ]), "\nSubchunk 'worker':\n    0x00000000:                  RETURN");
});

test('returns an empty document for no instructions and rejects invalid input', () => {
    assert.equal(formatDisassembly([]), '');
    assert.throws(() => formatDisassembly(null), TypeError);
});