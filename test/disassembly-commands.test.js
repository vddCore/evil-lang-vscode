const assert = require('node:assert/strict');
const { test } = require('node:test');
const { DISASSEMBLY_URI } = require('../disassembly-provider');
const {
    createOpenDisassemblyCommand,
    stepInstruction
} = require('../disassembly-commands');

test('reuses one disassembly tab and serializes repeated open requests', async () => {
    const closedTabs = [];
    const openCalls = [];
    const displayCalls = [];
    const uri = { toString: () => DISASSEMBLY_URI };
    const tabs = [
        { input: { uri } },
        { input: { uri } }
    ];
    const groups = [
        { viewColumn: 1, tabs: [tabs[0]] },
        { viewColumn: 2, tabs: [tabs[1]] }
    ];
    const document = { uri };
    const editor = { document };
    let resolveDocument;
    const vscode = {
        Uri: { parse: () => uri },
        workspace: {
            openTextDocument() {
                openCalls.push(true);
                if (openCalls.length > 1) {
                    return Promise.resolve(document);
                }

                return new Promise(resolve => {
                    resolveDocument = resolve;
                });
            }
        },
        window: {
            visibleTextEditors: [],
            tabGroups: {
                get all() {
                    return groups;
                },
                close(tabsToClose) {
                    closedTabs.push(...tabsToClose);
                    for (const group of groups) {
                        group.tabs = group.tabs.filter(tab => !tabsToClose.includes(tab));
                    }
                }
            },
            async showTextDocument(shownDocument, options) {
                displayCalls.push([shownDocument, options]);
                const targetGroup = groups.find(group => group.viewColumn === options.viewColumn);
                if (!targetGroup.tabs.some(tab => tab.input?.uri?.toString() === uri.toString())) {
                    targetGroup.tabs.push({ input: { uri } });
                }
                return editor;
            }
        }
    };
    const stackItems = [];
    const locationUpdates = [];
    const provider = {
        setStackItem(stackItem) { stackItems.push(stackItem); },
        setEditor(value) { assert.equal(value, editor); },
        updateCurrentLocation() { locationUpdates.push(true); }
    };
    const openDisassembly = createOpenDisassemblyCommand(vscode, provider);

    const firstOpen = openDisassembly({ threadId: 7, frameId: 21 });
    const secondOpen = openDisassembly({ threadId: 7, frameId: 22 });
    await Promise.resolve();
    resolveDocument(document);
    const [firstEditor, secondEditor] = await Promise.all([firstOpen, secondOpen]);

    assert.equal(firstEditor, editor);
    assert.equal(secondEditor, editor);
    assert.deepEqual(stackItems, [
        { threadId: 7, frameId: 21 },
        { threadId: 7, frameId: 22 }
    ]);
    assert.equal(openCalls.length, 1);
    assert.equal(displayCalls.length, 1);
    assert.equal(displayCalls[0][0], document);
    assert.equal(displayCalls[0][1].viewColumn, 1);
    assert.equal(displayCalls[0][1].preview, false);
    assert.deepEqual(closedTabs, [tabs[1]]);
    assert.ok(locationUpdates.length >= 1);

    assert.equal(await openDisassembly({ threadId: 7, frameId: 23 }), editor);
    assert.equal(groups.reduce((count, group) => count + group.tabs.length, 0), 1);
    assert.equal(displayCalls.length, 2);
    assert.equal(displayCalls[1][1].viewColumn, 1);
});

for (const [request, label] of [['next', 'step over'], ['stepIn', 'step in']]) {
    test(`${label} requests one instruction and updates the active location`, async () => {
        const calls = [];
        const errors = [];
        const locationUpdates = [];
        let completeRequest;
        const vscode = {
            debug: {
                activeDebugSession: {
                    type: 'evil',
                    customRequest(command, arguments_) {
                        calls.push([command, arguments_]);
                        return new Promise(resolve => {
                            completeRequest = resolve;
                        });
                    }
                },
                activeStackItem: { threadId: 7, frameId: 21 }
            },
            window: {
                showErrorMessage(message) {
                    errors.push(message);
                }
            }
        };
        const provider = { updateCurrentLocation: () => locationUpdates.push(true) };

        const pendingStep = stepInstruction(vscode, provider, request);
        assert.deepEqual(calls, [[request, { threadId: 7, granularity: 'instruction' }]]);
        assert.deepEqual(locationUpdates, []);
        completeRequest();

        assert.equal(await pendingStep, true);
        assert.deepEqual(locationUpdates, [true]);
        assert.deepEqual(errors, []);
    });
}

test('updates the active location and reports a failed instruction request', async () => {
    const errors = [];
    const locationUpdates = [];
    const vscode = {
        debug: {
            activeDebugSession: {
                type: 'evil',
                async customRequest() {
                    throw new Error('debugger stopped');
                }
            },
            activeStackItem: { threadId: 7 }
        },
        window: {
            showErrorMessage(message) {
                errors.push(message);
            }
        }
    };

    assert.equal(await stepInstruction(vscode, {
        updateCurrentLocation: () => locationUpdates.push(true)
    }, 'next'), false);
    assert.deepEqual(errors, ['Unable to step over one instruction: debugger stopped']);
    assert.deepEqual(locationUpdates, [true]);
});

test('does not send a request without a focused thread and still updates location', async () => {
    const errors = [];
    const locationUpdates = [];
    let requestCount = 0;
    const vscode = {
        debug: {
            activeDebugSession: {
                type: 'evil',
                async customRequest() {
                    requestCount++;
                }
            },
            activeStackItem: undefined
        },
        window: {
            showErrorMessage(message) {
                errors.push(message);
            }
        }
    };

    assert.equal(await stepInstruction(vscode, {
        updateCurrentLocation: () => locationUpdates.push(true)
    }, 'stepIn'), false);
    assert.equal(requestCount, 0);
    assert.deepEqual(errors, ['Unable to step in one instruction: Select an active debug thread or stack frame.']);
    assert.deepEqual(locationUpdates, [true]);
});