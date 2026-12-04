const vscode = require('vscode');
const { LanguageClient } = require('vscode-languageclient/node');
const {
    findEvaluatableExpression,
    isKeywordExpression
} = require('./interpolation-expression');

let languageClient;

function activate(context) {
    context.subscriptions.push(
        vscode.languages.registerEvaluatableExpressionProvider('evil', {
            provideEvaluatableExpression(document, position) {
                const expression = findEvaluatableExpression(
                    document.getText(),
                    document.offsetAt(position)
                );

                if (expression) {
                    if (isKeywordExpression(expression.expression)) {
                        return undefined;
                    }

                    const range = new vscode.Range(
                        document.positionAt(expression.start),
                        document.positionAt(expression.end)
                    );
                    return new vscode.EvaluatableExpression(range, expression.expression);
                }

                const wordRange = document.getWordRangeAtPosition(position);
                if (!wordRange || isKeywordExpression(document.getText(wordRange))) {
                    return undefined;
                }

                return new vscode.EvaluatableExpression(wordRange);
            }
        })
    );

    const factory = {
        createDebugAdapterDescriptor(session) {
            const executable = vscode.workspace
                .getConfiguration('evil', session.workspaceFolder?.uri)
                .get('debuggerPath', 'evil') || 'evil';

            return new vscode.DebugAdapterExecutable(executable, ['--dap']);
        }
    };

    context.subscriptions.push(
        vscode.debug.registerDebugAdapterDescriptorFactory(
            'evil',
            factory
        )
    );

    const languageServerPath = vscode
        .workspace
        .getConfiguration('evil')
        .get('languageServerPath', 'evil') || 'evil';

    const serverOptions = {
        command: languageServerPath,
        args: ['--lsp']
    };

    const clientOptions = {
        documentSelector: [{ language: 'evil' }]
    };

    languageClient = new LanguageClient(
        'evilLanguageServer',
        'EVIL Language Server',
        serverOptions,
        clientOptions
    );

    context.subscriptions.push(
        languageClient
    );

    return languageClient.start();
}

async function deactivate() {
    if (languageClient) {
        await languageClient.stop();
        languageClient = undefined;
    }
}

module.exports = {
    activate,
    deactivate
};
