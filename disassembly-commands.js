const { DISASSEMBLY_URI } = require('./disassembly-provider');

function uriString(uri) {
    return typeof uri?.toString === 'function' 
         ? uri.toString() 
         : String(uri ?? '');
}

async function showDisassembly(vscode, provider) {
    const uri = vscode.Uri.parse(DISASSEMBLY_URI);
    const targetUri = uriString(uri);
    
    const existingTabs = (vscode.window.tabGroups?.all ?? []).flatMap(group =>
        (group.tabs ?? [])
            .filter(tab => uriString(tab.input?.uri) === targetUri)
            .map(tab => ({ tab, viewColumn: group.viewColumn }))
    );
    
    const existingEditor = (vscode.window.visibleTextEditors ?? []).find(editor =>
        uriString(editor.document?.uri) === targetUri
    );
    
    const viewColumn = existingTabs[0]?.viewColumn ?? existingEditor?.viewColumn;

    if (existingTabs.length > 1 && typeof vscode.window.tabGroups?.close === 'function') {
        await vscode.window.tabGroups.close(existingTabs.slice(1).map(entry => entry.tab), true);
    }

    const document = await vscode.workspace.openTextDocument(uri);
    
    const editor = await vscode.window.showTextDocument(document, {
        ...(viewColumn == null ? {} : { viewColumn }),
        preview: false
    });
    
    provider.setEditor(editor);
    await provider.updateCurrentLocation();
    
    return editor;
}

function createOpenDisassemblyCommand(vscode, provider) {
    let opening;
    
    return async stackItem => {
        provider.setStackItem(stackItem);
        if (opening) {
            const editor = await opening;
            await provider.updateCurrentLocation();
            return editor;
        }

        opening = showDisassembly(vscode, provider).finally(() => {
            opening = undefined;
        });
        
        return opening;
    };
}

async function stepInstruction(vscode, provider, request) {
    const action = request === 'next'
                 ? 'step over' 
                 : 'step in';
                 
    const session = vscode.debug.activeDebugSession;
    const threadId = vscode.debug.activeStackItem?.threadId;

    try {
        if (!session || session.type !== 'evil') {
            throw new Error('An active EVIL debug session is required.');
        }
        
        if (!Number.isInteger(threadId)) {
            throw new Error('Select an active debug thread or stack frame.');
        }

        await session.customRequest(request, {
            threadId,
            granularity: 'instruction'
        });
        
        return true;
    } catch (error) {
        const message = error instanceof Error 
                      ? error.message
                      : String(error);
        
        vscode.window.showErrorMessage(
            `Unable to ${action} one instruction: ${message}`
        );
        
        return false;
    } finally {
        await provider.updateCurrentLocation();
    }
}

module.exports = {
    createOpenDisassemblyCommand,
    stepInstruction
};