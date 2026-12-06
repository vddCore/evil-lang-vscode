const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const oniguruma = require('vscode-oniguruma');
const textmate = require('vscode-textmate');
const extension = require('../package.json');

const grammarPath = path.join(__dirname, '..', 'syntaxes', 'evil.tmLanguage.json');
const grammarDefinition = JSON.parse(fs.readFileSync(grammarPath, 'utf8'));

async function createGrammar() {
    const wasm = fs.readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'));
    await oniguruma.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength));

    const registry = new textmate.Registry({
        onigLib: Promise.resolve({
            createOnigScanner: patterns => new oniguruma.OnigScanner(patterns),
            createOnigString: value => new oniguruma.OnigString(value)
        }),
        loadGrammar: async scopeName => scopeName === grammarDefinition.scopeName ? grammarDefinition : null
    });

    return registry.loadGrammar(grammarDefinition.scopeName);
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