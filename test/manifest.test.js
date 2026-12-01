const assert = require('node:assert/strict');
const { test } = require('node:test');
const extension = require('../package.json');

test('globals use built-in debugger scopes instead of a custom view', () => {
    assert.equal(extension.contributes.views, undefined);
    assert.equal(extension.activationEvents.includes('onView:evilGlobals'), false);
    assert.equal(extension.contributes.debuggers.some(debuggerContribution => debuggerContribution.type === 'evil'), true);
});