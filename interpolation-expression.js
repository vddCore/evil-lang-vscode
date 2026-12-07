const KEYWORDS = new Set([
    'break', 'by', 'catch', 'do', 'each', 'elif', 'else', 'for', 'if', 'ret',
    'retry', 'skip', 'throw', 'try', 'while', 'fn', 'array', 'error', 'self',
    'typeof', 'nameof', 'with', 'yield', 'in', 'is', 'loc', 'rw', 'val', 'use',
    'as'
]);

function findInterpolatedExpression(text, offset) {
    if (offset < 0 || offset > text.length) {
        return undefined;
    }

    const expression = scanCode(text, 0, offset);
    return expression ? selectExpressionAtOffset(text, expression, offset) : undefined;
}

function findEvaluatableExpression(text, offset) {
    return findInterpolatedExpression(text, offset) ?? findCodeTableAccessSegment(text, offset);
}

function isKeywordExpression(expression) {
    return KEYWORDS.has(expression);
}

function findCodeTableAccessSegment(text, offset) {
    if (offset < 0 || offset > text.length || !isCodePosition(text, offset)) {
        return undefined;
    }

    let identifierStart = offset;
    if (!isIdentifierPart(text[identifierStart])) {
        identifierStart--;
    }

    while (identifierStart >= 0 && isIdentifierPart(text[identifierStart])) {
        identifierStart--;
    }
    identifierStart++;

    if (!isIdentifierStart(text[identifierStart])) {
        return undefined;
    }

    let identifierEnd = identifierStart + 1;
    while (isIdentifierPart(text[identifierEnd])) {
        identifierEnd++;
    }

    let expressionStart = identifierStart;
    let hasPreviousAccessor = false;
    while (expressionStart >= 2 && text[expressionStart - 1] === '.'
        && isIdentifierPart(text[expressionStart - 2])) {
        let previousStart = expressionStart - 2;
        while (previousStart >= 0 && isIdentifierPart(text[previousStart])) {
            previousStart--;
        }
        previousStart++;

        if (!isIdentifierStart(text[previousStart])) {
            break;
        }

        expressionStart = previousStart;
        hasPreviousAccessor = true;
    }

    const hasNextAccessor = text[identifierEnd] === '.' && isIdentifierStart(text[identifierEnd + 1]);
    if (!hasPreviousAccessor && !hasNextAccessor) {
        return undefined;
    }

    return {
        start: expressionStart,
        end: identifierEnd,
        expression: text.slice(expressionStart, identifierEnd)
    };
}

function isCodePosition(text, offset) {
    for (let index = 0; index < offset;) {
        if (text[index] === '/' && text[index + 1] === '/') {
            const end = skipLineComment(text, index + 2);
            if (offset < end) {
                return false;
            }
            index = end;
            continue;
        }

        if (text[index] === '/' && text[index + 1] === '*') {
            const end = skipBlockComment(text, index + 2);
            if (offset < end) {
                return false;
            }
            index = end;
            continue;
        }

        if (text[index] === '"' || text[index] === "'") {
            const end = skipQuotedString(text, index);
            if (offset < end) {
                return false;
            }
            index = end;
            continue;
        }

        index++;
    }

    return true;
}

function selectExpressionAtOffset(text, expression, offset) {
    const rawExpression = text.slice(expression.start, expression.end);
    const expressionStart = expression.start + rawExpression.length - rawExpression.trimStart().length;
    const operators = findTopLevelArithmeticOperators(expression.expression);
    const relativeOffset = offset - expressionStart;

    if (operators.some(operator => relativeOffset >= operator.start && relativeOffset < operator.end)) {
        return expression;
    }

    let selectedExpression = expression;
    let selectedExpressionStart = expressionStart;
    if (operators.length > 0) {
        const precedingOperator = operators.filter(operator => operator.end <= relativeOffset).at(-1);
        const followingOperator = operators.find(operator => operator.start > relativeOffset);
        const start = precedingOperator ? precedingOperator.end : 0;
        const end = followingOperator ? followingOperator.start : expression.expression.length;
        const term = expression.expression.slice(start, end);
        const trimmedTerm = term.trim();

        if (trimmedTerm.length === 0) {
            return expression;
        }

        const leadingWhitespace = term.length - term.trimStart().length;
        const termStart = expressionStart + start + leadingWhitespace;
        selectedExpressionStart = termStart;
        selectedExpression = {
            start: termStart,
            end: termStart + trimmedTerm.length,
            expression: trimmedTerm
        };
    }

    return selectTableAccessSegment(selectedExpression, offset, selectedExpressionStart);
}

function selectTableAccessSegment(expression, offset, expressionStart) {
    const accessors = findTopLevelTableAccessors(expression.expression);
    if (accessors.length === 0) {
        return expression;
    }

    const relativeOffset = offset - expressionStart;
    const hoveredAccessor = accessors.find(accessor =>
        relativeOffset >= accessor.start && relativeOffset < accessor.end);
    const end = hoveredAccessor
        ? hoveredAccessor.end
        : relativeOffset < accessors[0].start
            ? accessors[0].start
            : expression.expression.length;
    const selectedText = expression.expression.slice(0, end).trimEnd();

    return {
        start: expressionStart,
        end: expressionStart + selectedText.length,
        expression: selectedText
    };
}

function findTopLevelTableAccessors(expression) {
    const accessors = [];
    let braceDepth = 0;
    let bracketDepth = 0;
    let parenthesisDepth = 0;

    for (let index = 0; index < expression.length;) {
        if (expression[index] === '/' && expression[index + 1] === '/') {
            index = skipLineComment(expression, index + 2);
            continue;
        }

        if (expression[index] === '/' && expression[index + 1] === '*') {
            index = skipBlockComment(expression, index + 2);
            continue;
        }

        if (expression[index] === '"' || expression[index] === "'") {
            index = skipQuotedString(expression, index);
            continue;
        }

        const isTopLevel = braceDepth === 0 && bracketDepth === 0 && parenthesisDepth === 0;
        if (isTopLevel && expression[index] === '.'
            && expression[index - 1] !== '.' && expression[index + 1] !== '.'
            && isIdentifierStart(expression[index + 1])) {
            let end = index + 2;
            while (isIdentifierPart(expression[end])) {
                end++;
            }

            accessors.push({ start: index, end });
            index = end;
            continue;
        }

        switch (expression[index]) {
            case '{':
                braceDepth++;
                break;
            case '}':
                braceDepth--;
                break;
            case '[':
                bracketDepth++;
                break;
            case ']':
                bracketDepth--;
                break;
            case '(':
                parenthesisDepth++;
                break;
            case ')':
                parenthesisDepth--;
                break;
        }

        index++;
    }

    return accessors;
}

function findTopLevelArithmeticOperators(expression) {
    const operators = [];
    let braceDepth = 0;
    let bracketDepth = 0;
    let parenthesisDepth = 0;

    for (let index = 0; index < expression.length;) {
        if (expression[index] === '/' && expression[index + 1] === '/') {
            index = skipLineComment(expression, index + 2);
            continue;
        }

        if (expression[index] === '/' && expression[index + 1] === '*') {
            index = skipBlockComment(expression, index + 2);
            continue;
        }

        if (expression[index] === '"' || expression[index] === "'") {
            index = skipQuotedString(expression, index);
            continue;
        }

        switch (expression[index]) {
            case '{':
                braceDepth++;
                break;
            case '}':
                braceDepth--;
                break;
            case '[':
                bracketDepth++;
                break;
            case ']':
                bracketDepth--;
                break;
            case '(':
                parenthesisDepth++;
                break;
            case ')':
                parenthesisDepth--;
                break;
            default:
                if (braceDepth === 0 && bracketDepth === 0 && parenthesisDepth === 0
                    && isBinaryArithmeticOperator(expression, index)) {
                    operators.push({ start: index, end: index + 1 });
                }
                break;
        }

        index++;
    }

    return operators;
}

function isBinaryArithmeticOperator(expression, index) {
    const character = expression[index];
    if (!'+-*/%'.includes(character)) {
        return false;
    }

    const previous = expression[index - 1];
    const next = expression[index + 1];
    if (previous === character || next === character || next === '=' || (character === '-' && next === '>')) {
        return false;
    }

    let previousIndex = index - 1;
    while (previousIndex >= 0 && /\s/.test(expression[previousIndex])) {
        previousIndex--;
    }

    const previousNonWhitespace = expression[previousIndex];
    return previousNonWhitespace !== undefined
        && (isIdentifierPart(previousNonWhitespace) || /[0-9)\]}"']/.test(previousNonWhitespace));
}

function skipQuotedString(text, start) {
    const quote = text[start];
    let index = start + 1;

    while (index < text.length) {
        if (text[index] === '\\') {
            index += Math.min(2, text.length - index);
            continue;
        }

        if (text[index] === quote) {
            return index + 1;
        }

        index++;
    }

    return text.length;
}

function scanCode(text, start, offset) {
    for (let index = start; index < text.length;) {
        if (text[index] === '/' && text[index + 1] === '/') {
            index = skipLineComment(text, index + 2);
            continue;
        }

        if (text[index] === '/' && text[index + 1] === '*') {
            index = skipBlockComment(text, index + 2);
            continue;
        }

        if (text[index] === '"' || text[index] === "'") {
            const string = scanString(text, index, offset);
            if (string.expression) {
                return string.expression;
            }

            index = string.end;
            continue;
        }

        index++;
    }

    return undefined;
}

function scanString(text, start, offset) {
    const quote = text[start];
    let expression;

    for (let index = start + 1; index < text.length;) {
        if (text[index] === '\\') {
            index += Math.min(2, text.length - index);
            continue;
        }

        if (text[index] === quote) {
            return { end: index + 1, expression };
        }

        if (quote === '"' && text[index] === '$') {
            if (text[index + 1] === '{') {
                const expressionStart = index + 2;
                const parsed = scanInterpolation(text, expressionStart, offset);
                if (parsed.expression) {
                    expression ??= parsed.expression;
                } else {
                    const expressionEnd = parsed.closeFound ? parsed.end : text.length;
                    if (offset >= expressionStart && offset < expressionEnd) {
                        const expressionText = text.slice(expressionStart, expressionEnd).trim();
                        if (expressionText.length > 0) {
                            expression = {
                                start: expressionStart,
                                end: expressionEnd,
                                expression: expressionText
                            };
                        }
                    }
                }

                index = parsed.closeFound ? parsed.end + 1 : text.length;
                continue;
            }

            if (isIdentifierStart(text[index + 1])) {
                let identifierEnd = index + 2;
                while (isIdentifierPart(text[identifierEnd])) {
                    identifierEnd++;
                }

                if (offset >= index && offset < identifierEnd) {
                    expression ??= {
                        start: index,
                        end: identifierEnd,
                        expression: text.slice(index + 1, identifierEnd)
                    };
                }

                index = identifierEnd;
                continue;
            }
        }

        index++;
    }

    return { end: text.length, expression };
}

function scanInterpolation(text, start, offset) {
    let braceDepth = 0;
    let nestedExpression;

    for (let index = start; index < text.length;) {
        if (text[index] === '/' && text[index + 1] === '/') {
            index = skipLineComment(text, index + 2);
            continue;
        }

        if (text[index] === '/' && text[index + 1] === '*') {
            index = skipBlockComment(text, index + 2);
            continue;
        }

        if (text[index] === '"' || text[index] === "'") {
            const string = scanString(text, index, offset);
            nestedExpression ??= string.expression;
            index = string.end;
            continue;
        }

        if (text[index] === '{') {
            braceDepth++;
        } else if (text[index] === '}') {
            if (braceDepth === 0) {
                return {
                    end: index,
                    closeFound: true,
                    expression: nestedExpression
                };
            }

            braceDepth--;
        }

        index++;
    }

    return {
        end: text.length,
        closeFound: false,
        expression: nestedExpression
    };
}

function skipLineComment(text, start) {
    let index = start;
    while (index < text.length && text[index] !== '\n') {
        index++;
    }

    return index;
}

function skipBlockComment(text, start) {
    let index = start;
    while (index + 1 < text.length && !(text[index] === '*' && text[index + 1] === '/')) {
        index++;
    }

    return index + 2;
}

function isIdentifierStart(character) {
    return character !== undefined && /[A-Za-z_]/.test(character);
}

function isIdentifierPart(character) {
    return character !== undefined && /[A-Za-z0-9_]/.test(character);
}

module.exports = {
    findEvaluatableExpression,
    findInterpolatedExpression,
    isKeywordExpression
};