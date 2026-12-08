const assert = require('node:assert/strict');
const { test } = require('node:test');
const extension = require('../package.json');
const { DISASSEMBLY_URI } = require('../disassembly-provider');

test('globals use built-in debugger scopes instead of a custom view', () => {
    assert.equal(extension.contributes.views, undefined);
    assert.equal(extension.activationEvents.includes('onView:evilGlobals'), false);
    assert.equal(extension.contributes.debuggers.some(debuggerContribution => debuggerContribution.type === 'evil'), true);
});

test('disassembly language, grammar, and open command are contributed', () => {
    assert.ok(extension.contributes.languages.some(language => language.id === 'evdasm'));
    assert.ok(extension.contributes.grammars.some(grammar =>
        grammar.language === 'evdasm'
        && grammar.path === './syntaxes/disassembly.tmLanguage.json'
    ));
    assert.ok(extension.contributes.commands.some(command => command.command === 'evil.openDisassembly'));
    assert.ok(extension.activationEvents.includes('onCommand:evil.openDisassembly'));
});

test('virtual disassembly document uses the contributed .evdasm extension', () => {
    const language = extension.contributes.languages.find(candidate => candidate.id === 'evdasm');

    assert.ok(language.extensions.includes('.evdasm'));
    assert.ok(DISASSEMBLY_URI.endsWith('.evdasm'));
    assert.ok(DISASSEMBLY_URI.endsWith('/EVIL-Disassembly.evdasm'));
});

test('virtual disassembly document has a friendly editor title', () => {
    const formatter = extension.contributes.resourceLabelFormatters?.find(candidate =>
        candidate.scheme === 'evil-disassembly'
    );

    assert.equal(formatter?.formatting?.label, 'EVIL Disassembly');
});

test('the EVIL disassembly action replaces the native call-stack action', () => {
    const menuItems = extension.contributes.menus['debug/callstack/context'];

    assert.ok(menuItems.some(item =>
        item.command === 'evil.openDisassembly'
        && item.when.includes("debugType == 'evil'")
        && item.when.includes("debugState == 'stopped'")
    ));
});

test('instruction stepping commands extend the debugger toolbar as a separated icon group', () => {
    const menuItems = extension.contributes.menus['debug/toolBar'] ?? [];
    const editorTitleItems = extension.contributes.menus['editor/title'] ?? [];
    const stepOver = extension.contributes.commands.find(command => command.command === 'evil.disassemblyStepOver');
    const stepIn = extension.contributes.commands.find(command => command.command === 'evil.disassemblyStepIn');
    const stepOverMenuItem = menuItems.find(item => item.command === 'evil.disassemblyStepOver');
    const stepInMenuItem = menuItems.find(item => item.command === 'evil.disassemblyStepIn');

    assert.equal(stepOver?.icon, '$(debug-step-over)');
    assert.equal(stepIn?.icon, '$(debug-step-into)');
    assert.ok(stepOverMenuItem?.when.includes("debugType == 'evil'"));
    assert.ok(stepInMenuItem?.when.includes("debugType == 'evil'"));
    assert.equal(stepOverMenuItem?.group?.split('@')[0], 'evil-instruction-stepping');
    assert.equal(stepInMenuItem?.group?.split('@')[0], 'evil-instruction-stepping');
    assert.equal(editorTitleItems.some(item =>
        ['evil.disassemblyStepOver', 'evil.disassemblyStepIn'].includes(item.command)
    ), false);

    for (const command of ['evil.disassemblyStepOver', 'evil.disassemblyStepIn']) {
        assert.ok(extension.contributes.commands.some(contribution => contribution.command === command));
        assert.ok(extension.activationEvents.includes(`onCommand:${command}`));
    }
});