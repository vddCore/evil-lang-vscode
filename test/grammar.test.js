const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const oniguruma = require('vscode-oniguruma');
const textmate = require('vscode-textmate');
const extension = require('../package.json');

const grammarPath = path.join(__dirname, '..', 'syntaxes', 'evil.tmLanguage.json');
const grammarDefinition = JSON.parse(fs.readFileSync(grammarPath, 'utf8'));
const disassemblyGrammarPath = path.join(__dirname, '..', 'syntaxes', 'disassembly.tmLanguage.json');
const disassemblyGrammarDefinition = JSON.parse(fs.readFileSync(disassemblyGrammarPath, 'utf8'));

async function createGrammar(definition = grammarDefinition) {
    const wasm = fs.readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'));
    await oniguruma.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));

    const registry = new textmate.Registry({
        onigLib: Promise.resolve({
            createOnigScanner: patterns => new oniguruma.OnigScanner(patterns),
            createOnigString: value => new oniguruma.OnigString(value)
        }),
        loadGrammar: async scopeName => scopeName === definition.scopeName ? definition : null
    });

    return registry.loadGrammar(definition.scopeName);
}

test('extension type tokens are highlighted in checks and typeof descriptors', async () => {
    const grammar = await createGrammar();
    const source = 'value is Extension; value is Extension<HostOrderIdV1>; value !is Extension<Other2>; typeof(Extension<HostOrderIdV1>);';
    const tokens = grammar.tokenizeLine(source).tokens;
    const scopesAt = (text, startIndex = 0) => {
        const index = source.indexOf(text, startIndex);
        assert.notEqual(index, -1, `Could not find ${text} in the test source`);
        return tokens.find(token => token.startIndex <= index && token.endIndex > index)?.scopes ?? [];
    };

    const genericExtensionIndex = source.indexOf('Extension');
    const namedExtensionIndex = source.indexOf('Extension', genericExtensionIndex + 1);
    assert.ok(scopesAt('Extension', genericExtensionIndex).includes('entity.name.type.evil'));
    assert.ok(scopesAt('Extension', namedExtensionIndex).includes('entity.name.type.evil'));
    assert.ok(scopesAt('HostOrderIdV1').includes('entity.name.type.extension.evil'));
    assert.ok(scopesAt('!is').includes('keyword.operator.word.evil'));
    assert.ok(scopesAt('Other2').includes('entity.name.type.extension.evil'));
    assert.ok(scopesAt('typeof').includes('keyword.other.evil'));
    assert.ok(scopesAt('<', namedExtensionIndex).includes('punctuation.definition.generic.begin.evil'));
});

test('nameof is highlighted as a keyword and its suppression bang as an operator', async () => {
    const grammar = await createGrammar();
    const source = 'nameof(symbol); nameof!(missing.member);';
    const tokens = grammar.tokenizeLine(source).tokens;
    const scopesAt = index => tokens.find(token => token.startIndex <= index && token.endIndex > index)?.scopes ?? [];

    const firstNameOfIndex = source.indexOf('nameof');
    const suppressedNameOfIndex = source.indexOf('nameof', firstNameOfIndex + 1);
    const bangIndex = source.indexOf('!', suppressedNameOfIndex);

    assert.ok(scopesAt(firstNameOfIndex).includes('keyword.other.evil'));
    assert.ok(scopesAt(suppressedNameOfIndex).includes('keyword.other.evil'));
    assert.ok(scopesAt(bangIndex).includes('keyword.operator.evil'));
});

test('digits in identifiers are not highlighted as numeric literals', async () => {
    const grammar = await createGrammar();
    const source = 'val value1 = 42; val item_42 = 0x2A; process2(); val fraction1 = 1.5e2;';
    const tokens = grammar.tokenizeLine(source).tokens;
    const scopesAt = (text, startIndex = 0) => {
        const index = source.indexOf(text, startIndex);
        assert.notEqual(index, -1, `Could not find ${text} in the test source`);
        return tokens.find(token => token.startIndex <= index && token.endIndex > index)?.scopes ?? [];
    };

    for (const [identifier, digit] of [['value1', '1'], ['item_42', '4'], ['process2', '2'], ['fraction1', '1']]) {
        const scopes = scopesAt(digit, source.indexOf(identifier));
        assert.ok(!scopes.includes('constant.numeric.evil'), `${identifier} should not contain a numeric literal`);
    }
    assert.ok(scopesAt('42;').includes('constant.numeric.evil'));
    assert.ok(scopesAt('0x2A').includes('constant.numeric.hex.evil'));
    assert.ok(scopesAt('1.5e2').includes('constant.numeric.evil'));
});

test('labeled loops and transfers highlight labels without changing targeted function syntax', async () => {
    const grammar = await createGrammar();
    const source = 'do::do_loop {} while (true); while (true)::while_loop {} for (rw val i = 0; true; i = i)::for_loop {} each (rw val key : source)::each_loop {} break do_loop; skip each_loop; break; skip; obj::action(); self::fn(x);';
    const tokens = grammar.tokenizeLine(source).tokens;
    const scopesAt = (text, startIndex = 0) => {
        const index = source.indexOf(text, startIndex);
        assert.notEqual(index, -1, `Could not find ${text} in the test source`);
        return tokens.find(token => token.startIndex <= index && token.endIndex > index)?.scopes ?? [];
    };

    for (const label of ['do_loop', 'while_loop', 'for_loop', 'each_loop']) {
        assert.ok(scopesAt(label).includes('entity.name.label.evil'), `${label} should have the loop-label scope`);
    }
    assert.ok(scopesAt('do::').includes('keyword.control.evil'));
    assert.ok(scopesAt('::do_loop').includes('punctuation.separator.label.evil'));
    assert.ok(scopesAt('do_loop;').includes('entity.name.label.evil'));
    assert.ok(scopesAt('skip each_loop').includes('keyword.control.evil'));
    assert.ok(scopesAt('break;').includes('keyword.control.evil'));
    assert.ok(scopesAt('skip;').includes('keyword.control.evil'));

    const targetedFunctionIndex = source.indexOf('obj::action');
    assert.ok(scopesAt('::', targetedFunctionIndex).includes('keyword.operator.evil'));
    assert.ok(!scopesAt('action', targetedFunctionIndex).includes('entity.name.label.evil'));
    assert.ok(!scopesAt('fn', source.indexOf('self::fn')).includes('entity.name.label.evil'));
});

test('interpolations use EVIL code scopes with distinct delimiters', async () => {
    const grammar = await createGrammar();
    const source = 'val rendered = "${if (ready == true) { format({ label: "inner ${name}" }) } + 0x2A}";';
    const tokens = grammar.tokenizeLine(source).tokens;
    const tokenAt = text => {
        const index = source.indexOf(text);
        assert.notEqual(index, -1, `Could not find ${text} in the test source`);
        return tokens.find(token => token.startIndex <= index && token.endIndex > index)?.scopes ?? [];
    };

    assert.ok(tokenAt('${').includes('punctuation.definition.template-expression.begin.evil'));
    assert.ok(tokenAt('if').includes('keyword.control.evil'));
    assert.ok(tokenAt('if').includes('meta.embedded.inline.evil'));
    assert.ok(tokenAt('==').includes('keyword.operator.evil'));
    assert.ok(tokenAt('true').includes('constant.language.evil'));
    assert.ok(tokenAt('format').includes('entity.name.function.evil'));
    assert.ok(tokenAt('0x2A').includes('constant.numeric.hex.evil'));
    assert.ok(tokenAt('name').includes('meta.embedded.inline.evil'));

    const interpolationEnd = source.indexOf('}";');
    const endScopes = tokens.find(token => token.startIndex <= interpolationEnd && token.endIndex > interpolationEnd)?.scopes ?? [];
    assert.ok(endScopes.includes('punctuation.definition.template-expression.end.evil'));
    const nestedInterpolationStart = source.lastIndexOf('${');
    const nestedBeginScopes = tokens.find(token => token.startIndex <= nestedInterpolationStart && token.endIndex > nestedInterpolationStart)?.scopes ?? [];
    assert.ok(nestedBeginScopes.includes('punctuation.definition.template-expression.begin.evil'));
    assert.equal(extension.contributes.grammars[0].embeddedLanguages['meta.embedded.inline.evil'], 'evil');
});

test('interpolation identifiers and delimiters receive normal code color scopes', async () => {
    const grammar = await createGrammar();
    const source = 'io.println("${time.stamp.ms-start}ms");';
    const tokens = grammar.tokenizeLine(source).tokens;
    const scopesAt = text => {
        const index = source.indexOf(text);
        assert.notEqual(index, -1, `Could not find ${text} in the test source`);
        return tokens.find(token => token.startIndex <= index && token.endIndex > index)?.scopes ?? [];
    };

    for (const identifier of ['time', 'stamp', 'ms', 'start']) {
        const scopes = scopesAt(identifier);
        assert.ok(scopes.includes('meta.embedded.inline.evil'));
        assert.ok(!scopes.includes('string.quoted.double.evil'), `${identifier} should not inherit the EVIL string color scope`);
    }
    const beginScopes = scopesAt('${');
    const endScopes = scopesAt('}ms');
    assert.ok(beginScopes.includes('punctuation.definition.template-expression.begin.evil'));
    assert.ok(!beginScopes.includes('string.quoted.double.evil'));
    assert.ok(endScopes.includes('punctuation.definition.template-expression.end.evil'));
    assert.ok(!endScopes.includes('string.quoted.double.evil'));

    const literalStart = source.indexOf('}ms') + 1;
    const literalScopes = tokens.find(token => token.startIndex <= literalStart && token.endIndex > literalStart)?.scopes ?? [];
    assert.ok(literalScopes.includes('string.quoted.double.evil'));
});

test('use imports highlight keywords, specifiers, and aliases', async () => {
    const grammar = await createGrammar();
    const examples = [
        {
            source: 'use "module.name" as module; val ordinary = "ordinary";',
            specifier: 'module.name',
            alias: 'module',
            stringScope: 'string.quoted.double.evil'
        },
        {
            source: "use './relative/path.vil' as library; val ordinary = 'ordinary';",
            specifier: './relative/path.vil',
            alias: 'library',
            stringScope: 'string.quoted.single.evil'
        }
    ];

    for (const example of examples) {
        const tokens = grammar.tokenizeLine(example.source).tokens;
        const scopesAt = (text, startIndex = 0) => {
            const index = example.source.indexOf(text, startIndex);
            assert.notEqual(index, -1, `Could not find ${text} in the test source`);
            return tokens.find(token => token.startIndex <= index && token.endIndex > index)?.scopes ?? [];
        };

        assert.ok(scopesAt('use').includes('keyword.control.evil'));
        assert.ok(scopesAt('as').includes('keyword.control.evil'));
        assert.ok(scopesAt(example.specifier).includes(example.stringScope));
        assert.ok(scopesAt(example.alias, example.source.indexOf('as') + 2).includes('variable.other.readwrite.evil'));
        assert.ok(!scopesAt('ordinary').includes('variable.other.readwrite.evil'));
        assert.ok(scopesAt('ordinary', example.source.indexOf('=') + 1).includes(example.stringScope));
    }
});

test('EVDB -abm rows highlight the marker, address, bytes, opcode, operands, and comments', async () => {
    const grammar = await createGrammar(disassemblyGrammarDefinition);
    const source = '=>  0x00000010: AA BB CC DD EE + LOAD          $value, 42 ; resolved annotation';
    const tokens = grammar.tokenizeLine(source).tokens;
    const scopesAt = text => {
        const index = source.indexOf(text);
        assert.notEqual(index, -1, `Could not find ${text} in the test source`);
        return tokens.find(token => token.startIndex <= index && token.endIndex > index)?.scopes ?? [];
    };

    assert.ok(scopesAt('=>').includes('keyword.control.current-instruction.disassembly'));
    assert.ok(scopesAt('0x00000010').includes('constant.numeric.address.disassembly'));
    assert.ok(scopesAt('AA').includes('constant.numeric.byte.disassembly'));
    assert.ok(scopesAt('+').includes('punctuation.separator.truncation.disassembly'));
    assert.ok(scopesAt('LOAD').includes('entity.name.function.opcode.disassembly'));
    assert.ok(scopesAt('$value').includes('variable.parameter.operand.disassembly'));
    assert.ok(scopesAt('; resolved annotation').includes('comment.line.annotation.disassembly'));

    const labelTokens = grammar.tokenizeLine('L_0030:').tokens;
    assert.ok(labelTokens[0].scopes.includes('entity.name.label.disassembly'));
});

test('interleaved EVDB source context is highlighted as a disassembly comment', async () => {
    const grammar = await createGrammar(disassemblyGrammarDefinition);
    const source = '   ; line 7: val result = 5;';
    const tokens = grammar.tokenizeLine(source).tokens;
    const sourceIndex = source.indexOf('; line');

    assert.ok(tokens.find(token => token.startIndex <= sourceIndex && token.endIndex > sourceIndex)
        ?.scopes.includes('comment.line.source.disassembly'));
});

test('named subchunk headers receive distinct disassembly scopes', async () => {
    const grammar = await createGrammar(disassemblyGrammarDefinition);
    const source = "Subchunk 'worker':";
    const tokens = grammar.tokenizeLine(source).tokens;
    const scopesAt = text => {
        const index = source.indexOf(text);
        return tokens.find(token => token.startIndex <= index && token.endIndex > index)?.scopes ?? [];
    };

    assert.ok(scopesAt('Subchunk').includes('keyword.control.section.disassembly'));
    assert.ok(scopesAt("'worker'").includes('entity.name.function.disassembly'));
    assert.ok(scopesAt(':').includes('punctuation.separator.disassembly'));
});