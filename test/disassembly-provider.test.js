const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
    DISASSEMBLY_URI,
    DisassemblyDocumentProvider
} = require('../disassembly-provider');

class EventEmitter {
    constructor() {
        this.listeners = [];
        this.event = listener => {
            this.listeners.push(listener);
            return { dispose() {} };
        };
    }

    fire(value) {
        for (const listener of this.listeners) {
            listener(value);
        }
    }

    dispose() {}
}

function createVscode(session, activeStackItem, sourceFiles = {}) {
    class Range {
        constructor(startLine, startCharacter, endLine, endCharacter) {
            this.start = { line: startLine, character: startCharacter };
            this.end = { line: endLine, character: endCharacter };
        }
    }

    class ThemeColor {
        constructor(id) {
            this.id = id;
        }
    }

    return {
        EventEmitter,
        Range,
        TextEditorRevealType: { InCenterIfOutsideViewport: 'centerIfOutsideViewport' },
        ThemeColor,
        debug: {
            activeDebugSession: session,
            activeStackItem
        },
        window: {
            activeTextEditor: undefined,
            createTextEditorDecorationType(options) {
                return { options, dispose() {} };
            }
        },
        Uri: {
            file: filePath => ({ filePath })
        },
        workspace: {
            async openTextDocument(uri) {
                const lines = sourceFiles[uri.filePath];
                if (!lines) {
                    throw new Error(`Missing source file ${uri.filePath}`);
                }

                return { lineAt: line => ({ text: lines[line] }) };
            }
        }
    };
}

test('loads the full program and decorates its current source line and instruction', async () => {
    const calls = [];
    const session = {
        type: 'evil',
        async customRequest(command, arguments_) {
            calls.push([command, arguments_]);
            if (command === 'stackTrace') {
                return {
                    stackFrames: [{
                        id: 22,
                        instructionPointerReference: '0x0020',
                        source: { path: '/main.vil' },
                        line: 1
                    }]
                };
            }

            return {
                instructions: [
                    {
                        address: '0x0010',
                        instructionBytes: 'AA',
                        instruction: 'LOAD 1',
                        location: { path: '/main.vil' },
                        line: 1
                    },
                    {
                        address: '0x0020',
                        instructionBytes: 'BB',
                        instruction: 'RETURN',
                        location: { path: '/main.vil' },
                        line: 1
                    }
                ]
            };
        }
    };
    const vscode = createVscode(session, {
        threadId: 7,
        frameId: 21
    }, { '/main.vil': ['val value = 1;'] });
    const provider = new DisassemblyDocumentProvider(vscode);
    provider.setStackItem({ threadId: 7, frameId: 22 });

    const content = await provider.provideTextDocumentContent(DISASSEMBLY_URI);
    const decorationCalls = [];
    const editor = {
        document: { uri: { scheme: 'evil-disassembly' } },
        setDecorations(decorationType, ranges) {
            decorationCalls.push({ decorationType, ranges });
        },
        revealRange(range) {
            this.revealedRange = range;
        }
    };
    vscode.window.activeTextEditor = editor;
    provider.setEditor(editor);
    const changes = [];
    provider.onDidChange(uri => changes.push(uri));
    await provider.updateCurrentLocation();

    assert.deepEqual(calls, [
        ['evil/disassembleProgram', {}],
        ['stackTrace', { threadId: 7 }]
    ]);
    assert.match(content, /   ; line 1: val value = 1;/);
    assert.match(content, /    0x00000020:/);
    assert.ok(!content.includes('[source:'));
    const sourceLineDecoration = decorationCalls.findLast(call =>
        call.decorationType.options.backgroundColor.id === 'editor.findMatchHighlightBackground'
            && !call.decorationType.options.border
    );
    const instructionDecoration = decorationCalls.findLast(call =>
        call.decorationType.options.backgroundColor.id === 'editor.stackFrameHighlightBackground'
            && call.decorationType.options.border
    );
    assert.deepEqual(sourceLineDecoration.ranges.map(range => range.start.line), [0, 1, 2]);
    assert.deepEqual(instructionDecoration.ranges.map(range => range.start.line), [2]);
    assert.equal(
        instructionDecoration.decorationType.options.backgroundColor.id,
        'editor.stackFrameHighlightBackground'
    );
    assert.equal(
        instructionDecoration.decorationType.options.border,
        '2px solid var(--vscode-editor-stackFrameHighlightBorder)'
    );
    assert.deepEqual(editor.revealedRange.start, { line: 2, character: 0 });
    assert.deepEqual(changes, []);
    provider.dispose();
});

test('uses the top frame when the active stack item is a thread', async () => {
    const session = {
        type: 'evil',
        async customRequest(command) {
            return command === 'stackTrace'
                ? { stackFrames: [{ id: 21, instructionPointerReference: '0x0010' }] }
                : { instructions: [{ address: '0x0010', instruction: 'RETURN' }] };
        }
    };
    const provider = new DisassemblyDocumentProvider(createVscode(session, { threadId: 7 }));

    const content = await provider.provideTextDocumentContent(DISASSEMBLY_URI);

    assert.match(content, /^    0x00000010:/);
    provider.dispose();
});

test('updates each visible disassembly editor when a different editor is focused', async () => {
    const session = {
        type: 'evil',
        async customRequest(command) {
            return command === 'stackTrace'
                ? { stackFrames: [{ id: 21, instructionPointerReference: '0x0010' }] }
                : { instructions: [{ address: '0x0010', instruction: 'RETURN' }] };
        }
    };
    const vscode = createVscode(session, { threadId: 7 });
    const provider = new DisassemblyDocumentProvider(vscode);
    await provider.provideTextDocumentContent(DISASSEMBLY_URI);

    const editors = [0, 1].map(() => {
        const decorationCalls = [];
        return {
            document: { uri: { scheme: 'evil-disassembly' } },
            decorationCalls,
            setDecorations(decorationType, ranges) {
                decorationCalls.push({ decorationType, ranges });
            },
            revealRange() {}
        };
    });
    vscode.window.visibleTextEditors = editors;
    vscode.window.activeTextEditor = { document: { uri: { scheme: 'file' } } };
    provider.setEditor(editors[0]);

    await provider.updateCurrentLocation();

    for (const editor of editors) {
        assert.ok(editor.decorationCalls.some(call =>
            call.decorationType.options.border && call.ranges.map(range => range.start.line).includes(0)
        ));
    }
    provider.dispose();
});

test('preserves the last valid marker through transient missing frames and avoids redundant decoration updates', async () => {
    let activeStackItem = { threadId: 7 };
    let failStackTrace = false;
    const session = {
        type: 'evil',
        async customRequest(command) {
            if (command === 'stackTrace') {
                if (failStackTrace) {
                    throw new Error('debugger is stepping');
                }

                return { stackFrames: [{ id: 21, instructionPointerReference: '0x0010' }] };
            }

            return { instructions: [{ address: '0x0010', instruction: 'RETURN' }] };
        }
    };
    const vscode = createVscode(session, activeStackItem);
    const provider = new DisassemblyDocumentProvider(vscode);
    await provider.provideTextDocumentContent(DISASSEMBLY_URI);
    const decorationCalls = [];
    const editor = {
        document: { uri: { scheme: 'evil-disassembly' } },
        setDecorations(decorationType, ranges) {
            decorationCalls.push({ decorationType, ranges });
        },
        revealRange() {}
    };
    vscode.window.activeTextEditor = editor;
    provider.setEditor(editor);

    await provider.updateCurrentLocation();
    const instructionDecoration = decorationCalls.findLast(call => call.decorationType.options.border);
    assert.deepEqual(instructionDecoration.ranges.map(range => range.start.line), [0]);
    const callsAfterInitialLocation = decorationCalls.length;

    await provider.updateCurrentLocation();
    assert.equal(decorationCalls.length, callsAfterInitialLocation);

    activeStackItem = undefined;
    vscode.debug.activeStackItem = activeStackItem;
    provider.clearStackItem();
    await provider.updateCurrentLocation();
    assert.ok(!decorationCalls.slice(callsAfterInitialLocation).some(call =>
        call.decorationType.options.border && call.ranges.length === 0
    ));

    activeStackItem = { threadId: 7 };
    vscode.debug.activeStackItem = activeStackItem;
    failStackTrace = true;
    const callsBeforeFailedTrace = decorationCalls.length;
    await provider.updateCurrentLocation();
    assert.ok(!decorationCalls.slice(callsBeforeFailedTrace).some(call =>
        call.decorationType.options.border && call.ranges.length === 0
    ));
    provider.dispose();
});

test('handles unavailable sessions, empty program output, and request failures', async t => {
    const cases = [
        {
            name: 'missing session',
            session: undefined,
            stackItem: undefined,
            expected: 'No active EVIL debug session.'
        },
        {
            name: 'no selected stack item',
            session: {
                type: 'evil',
                async customRequest() {
                    return { instructions: [{ address: '0x10', instruction: 'RET' }] };
                }
            },
            stackItem: undefined,
            expected: '    0x00000010:                  RET'
        },
        {
            name: 'empty program output',
            session: { type: 'evil', async customRequest() { return { instructions: [] }; } },
            stackItem: { threadId: 7, frameId: 21 },
            expected: 'No instructions were returned for the debugged program.'
        },
        {
            name: 'failed request',
            session: { type: 'evil', async customRequest() { throw new Error('DAP unavailable'); } },
            stackItem: { threadId: 7 },
            expected: 'Unable to load EVIL disassembly: DAP unavailable'
        }
    ];

    for (const testCase of cases) {
        await t.test(testCase.name, async () => {
            const provider = new DisassemblyDocumentProvider(createVscode(testCase.session, testCase.stackItem));
            const content = await provider.provideTextDocumentContent(DISASSEMBLY_URI);

            assert.equal(content, testCase.expected);
            provider.dispose();
        });
    }
});

test('refresh emits a document change and prevents an in-flight response becoming current', async () => {
    let resolveProgram;
    const session = {
        type: 'evil',
        customRequest() {
            return new Promise(resolve => {
                resolveProgram = resolve;
            });
        }
    };
    const provider = new DisassemblyDocumentProvider(createVscode(session, { threadId: 7 }));
    const changedUris = [];
    provider.onDidChange(uri => changedUris.push(uri));

    const pendingContent = provider.provideTextDocumentContent(DISASSEMBLY_URI);
    provider.refresh();
    resolveProgram({ instructions: [] });

    assert.equal(await pendingContent, 'Disassembly is refreshing for the active program.');
    assert.deepEqual(changedUris, [DISASSEMBLY_URI]);
    provider.dispose();
});