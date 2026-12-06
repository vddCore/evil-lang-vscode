const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
    findEvaluatableExpression,
    findInterpolatedExpression,
    isKeywordExpression
} = require('../interpolation-expression');

test('identifies EVIL keywords that should not be evaluated as standalone hover expressions', () => {
    for (const keyword of ['rw', 'val', 'loc', 'if', 'fn', 'in', 'nameof']) {
        assert.equal(isKeywordExpression(keyword), true);
    }
});

test('does not classify constants or identifiers as keywords', () => {
    for (const expression of ['nil', 'false', 'true', 'localValue', 'value']) {
        assert.equal(isKeywordExpression(expression), false);
    }
});

test('selects the base table-access segment in a braced interpolation', () => {
    const source = 'val label = "value: ${record.values[index + 1]}";';
    const expectedExpression = 'record';
    const start = source.indexOf('record.values[index + 1]');
    const result = findInterpolatedExpression(source, start + 5);

    assert.deepEqual(result, {
        start,
        end: start + expectedExpression.length,
        expression: expectedExpression
    });
});

test('evaluates a hovered arithmetic term alone and the whole expression on its operator', () => {
    const source = 'val elapsed = "${time.stamp.ms-start}ms";';
    const expressionStart = source.indexOf('time.stamp.ms-start');
    const leftTerm = 'time.stamp.ms';
    const hoveredLeftSegment = 'time.stamp';
    const rightTerm = 'start';
    const left = findInterpolatedExpression(source, expressionStart + 7);
    const rightStart = source.indexOf(rightTerm, expressionStart);
    const right = findInterpolatedExpression(source, rightStart + 2);
    const operator = findInterpolatedExpression(source, source.indexOf('-', expressionStart));

    assert.deepEqual(left, {
        start: expressionStart,
        end: expressionStart + hoveredLeftSegment.length,
        expression: hoveredLeftSegment
    });
    assert.deepEqual(right, {
        start: rightStart,
        end: rightStart + rightTerm.length,
        expression: rightTerm
    });
    assert.deepEqual(operator, {
        start: expressionStart,
        end: expressionStart + leftTerm.length + 1 + rightTerm.length,
        expression: `${leftTerm}-${rightTerm}`
    });
});

test('evaluates the hovered table-access segment in an interpolation', () => {
    const source = 'val label = "${time.stamp.ms}";';
    const expressionStart = source.indexOf('time.stamp.ms');
    const base = findInterpolatedExpression(source, expressionStart + 2);
    const middle = findInterpolatedExpression(source, source.indexOf('stamp') + 2);
    const final = findInterpolatedExpression(source, source.indexOf('ms}') + 1);

    assert.deepEqual(base, {
        start: expressionStart,
        end: expressionStart + 'time'.length,
        expression: 'time'
    });
    assert.deepEqual(middle, {
        start: expressionStart,
        end: expressionStart + 'time.stamp'.length,
        expression: 'time.stamp'
    });
    assert.deepEqual(final, {
        start: expressionStart,
        end: expressionStart + 'time.stamp.ms'.length,
        expression: 'time.stamp.ms'
    });
});

test('selects the hovered table-access segment in ordinary EVIL source', () => {
    const source = 'val start = time.stamp.ms;';
    const expressionStart = source.indexOf('time.stamp.ms');
    const base = findEvaluatableExpression(source, expressionStart + 2);
    const middle = findEvaluatableExpression(source, source.indexOf('stamp') + 2);
    const final = findEvaluatableExpression(source, source.indexOf('ms') + 1);

    assert.deepEqual(base, {
        start: expressionStart,
        end: expressionStart + 'time'.length,
        expression: 'time'
    });
    assert.deepEqual(middle, {
        start: expressionStart,
        end: expressionStart + 'time.stamp'.length,
        expression: 'time.stamp'
    });
    assert.deepEqual(final, {
        start: expressionStart,
        end: expressionStart + 'time.stamp.ms'.length,
        expression: 'time.stamp.ms'
    });
});

test('does not select property-looking text inside strings or comments', () => {
    const stringSource = 'val text = "time.stamp.ms";';
    const commentSource = '// time.stamp.ms';

    assert.equal(
        findEvaluatableExpression(stringSource, stringSource.indexOf('stamp') + 2),
        undefined
    );
    assert.equal(
        findEvaluatableExpression(commentSource, commentSource.indexOf('stamp') + 2),
        undefined
    );
});

test('handles nested braces and closing braces in comments and strings', () => {
    const expectedExpression = "choose({ value: local /* } */ , label: 'close }' })";
    const source = 'val label = "${' + expectedExpression + '}";';
    const start = source.indexOf(expectedExpression);
    const result = findInterpolatedExpression(source, start + expectedExpression.indexOf('local'));

    assert.deepEqual(result, {
        start,
        end: start + expectedExpression.length,
        expression: expectedExpression
    });
});

test('recognizes shorthand interpolation as its EVIL identifier', () => {
    const source = 'val label = "value: $local";';
    const start = source.indexOf('$local');
    const result = findInterpolatedExpression(source, start + 2);

    assert.deepEqual(result, {
        start,
        end: start + '$local'.length,
        expression: 'local'
    });
});

test('prefers a nested interpolation expression over its containing expression', () => {
    const source = 'val label = "${format("inner ${local}")}";';
    const innerStart = source.lastIndexOf('local');
    const inner = findInterpolatedExpression(source, innerStart + 2);

    assert.deepEqual(inner, {
        start: innerStart,
        end: innerStart + 'local'.length,
        expression: 'local'
    });

    const outerStart = source.indexOf('format(');
    const outerExpression = 'format("inner ${local}")';
    const outer = findInterpolatedExpression(source, outerStart + 2);

    assert.deepEqual(outer, {
        start: outerStart,
        end: outerStart + outerExpression.length,
        expression: outerExpression
    });
});

test('does not treat escaped interpolation markers, comments, or ordinary code as expressions', () => {
    const source = '// "${comment}"\nval text = "escaped \\${literal}";\nval result = ordinary;';

    assert.equal(findInterpolatedExpression(source, source.indexOf('comment') + 2), undefined);
    assert.equal(findInterpolatedExpression(source, source.indexOf('literal') + 2), undefined);
    assert.equal(findInterpolatedExpression(source, source.indexOf('ordinary') + 2), undefined);
});