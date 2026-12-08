const vscode = require('vscode');
const { LanguageClient } = require('vscode-languageclient/node');
const {
    findEvaluatableExpression,
    isKeywordExpression
} = require('./interpolation-expression');

const {
    DISASSEMBLY_SCHEME,
    DisassemblyDocumentProvider
} = require('./disassembly-provider');

const {
    createOpenDisassemblyCommand,
    stepInstruction
} = require('./disassembly-commands');

let languageClient;

function activate(context) {
    const disassemblyProvider = new DisassemblyDocumentProvider(
        vscode
    );
    
    const openDisassembly = createOpenDisassemblyCommand(
        vscode,
        disassemblyProvider
    );
    
    context.subscriptions.push(
        vscode.workspace.registerTextDocumentContentProvider(
            DISASSEMBLY_SCHEME,
            disassemblyProvider
        ),
        disassemblyProvider,
        vscode.debug.onDidChangeActiveDebugSession(() => {
            disassemblyProvider.clearStackItem();
            disassemblyProvider.refresh();
        }),
        vscode.debug.onDidChangeActiveStackItem(stackItem => {
            if (stackItem) {
                disassemblyProvider.setStackItem(stackItem);
            } else {
                disassemblyProvider.clearStackItem();
            }
            void disassemblyProvider.updateCurrentLocation();
        }),
        vscode.window.onDidChangeActiveTextEditor(
            editor => disassemblyProvider.setEditor(editor)
        ),
        vscode.commands.registerCommand(
            'evil.openDisassembly',
             openDisassembly
        ),
        vscode.commands.registerCommand(
            'evil.disassemblyStepOver',
            () => stepInstruction(
                vscode,
                disassemblyProvider,
                'next'
            )
        ),
        vscode.commands.registerCommand(
            'evil.disassemblyStepIn', 
            () => stepInstruction(
                vscode,
                disassemblyProvider,
                'stepIn'
            )
        )
    );

    context.subscriptions.push(
        vscode.languages.registerEvaluatableExpressionProvider(
            'evil', {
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
                        
                        return new vscode.EvaluatableExpression(
                            range,
                            expression.expression
                        );
                    }

                    const wordRange = document.getWordRangeAtPosition(position);
                    if (!wordRange || isKeywordExpression(document.getText(wordRange))) {
                        return undefined;
                    }
    
                    return new vscode.EvaluatableExpression(wordRange);
                }
            }
        )
    );

    const factory = {
        createDebugAdapterDescriptor(session) {
            const executable = vscode.workspace
                .getConfiguration(
                    'evil',
                     session.workspaceFolder?.uri
                 )
                .get(
                    'debuggerPath',
                     'evil'
                 ) || 'evil';

            return new vscode.DebugAdapterExecutable(
                executable, 
                ['--dap']
            );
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
        .get(
            'languageServerPath',
            'evil'
        ) || 'evil';

    const serverOptions = {
        command: languageServerPath,
        args: []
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
