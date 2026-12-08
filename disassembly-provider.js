const {
    formatDisassemblyDocument,
    normalizeAddress
} = require('./disassembly-format');

const DISASSEMBLY_SCHEME = 'evil-disassembly';
const DISASSEMBLY_URI = `${DISASSEMBLY_SCHEME}:/EVIL-Disassembly.evdasm`;

async function addSourceLines(vscode, instructions) {
    const documents = new Map();
    return Promise.all(instructions.map(async instruction => {
        const filePath = instruction.location?.path;
        
        if (!filePath || !Number.isInteger(instruction.line) || instruction.line < 1
            || filePath.startsWith('builtin::')
            || typeof vscode.workspace?.openTextDocument !== 'function'
            || typeof vscode.Uri?.file !== 'function') {
            return instruction;
        }

        try {
            if (!documents.has(filePath)) {
                documents.set(
                    filePath,
                    Promise.resolve().then(
                        () => vscode.workspace
                                    .openTextDocument(vscode.Uri.file(filePath))
                    )
                );
            }

            const document = await documents.get(filePath);
            
            return {
                ...instruction,
                sourceLine: document.lineAt(instruction.line - 1).text
            };
        } catch {
            return instruction;
        }
    }));
}

function normalizeSourcePath(sourcePath) {
    const normalized = String(sourcePath ?? '')
        .replace(/\\/g, '/')
        .replace(/\/+/g, '/');
        
    return process.platform === 'win32' 
         ? normalized.toLowerCase()
         : normalized;
}

function sourceLineKey(sourcePath, line) {
    return `${normalizeSourcePath(sourcePath)}\0${line}`;
}

function sameLines(left, right) {
    return left?.length === right.length 
        && left.every((line, index) => line === right[index]);
}

class DisassemblyDocumentProvider {
    constructor(vscode) {
        this.vscode = vscode;
        this.changeEmitter = new vscode.EventEmitter();
        this.onDidChange = this.changeEmitter.event;
        this.documentUri = undefined;
        this.programSession = undefined;
        this.content = undefined;
        this.loading = undefined;
        this.instructionRows = [];
        this.sourceLineRows = [];
        this.instructionLineByAddress = new Map();
        this.sourceLineByKey = new Map();
        this.currentAddress = undefined;
        this.currentSource = undefined;
        this.revealedAddress = undefined;
        this.editor = undefined;
        this.appliedDecorations = new WeakMap();
        this.generation = 0;
        this.locationGeneration = 0;
        this.stackItem = undefined;
        
        this.sourceLineDecoration = vscode.window.createTextEditorDecorationType({
            backgroundColor: new vscode.ThemeColor('editor.findMatchHighlightBackground'),
            isWholeLine: true
        });
        
        this.currentInstructionDecoration = vscode.window.createTextEditorDecorationType({
            backgroundColor: new vscode.ThemeColor('editor.stackFrameHighlightBackground'),
            border: '2px solid var(--vscode-editor-stackFrameHighlightBorder)',
            isWholeLine: true
        });
    }

    async provideTextDocumentContent(uri) {
        this.documentUri = uri;
        const session = this.vscode.debug.activeDebugSession;
        
        if (!session || session.type !== 'evil') {
            this.clearProgram();
            this.programSession = undefined;
            this.clearCurrentLocation();
            return 'No active EVIL debug session.';
        }

        if (this.programSession !== session) {
            this.clearProgram();
            this.clearCurrentLocation();
            this.programSession = session;
            this.generation++;
        }

        if (this.content != null) {
            return this.content;
        }

        if (this.loading?.generation === this.generation) {
            return this.loading.promise;
        }

        const generation = this.generation;
        const promise = this.loadContent(session, generation).finally(() => {
            if (this.loading?.promise === promise) {
                this.loading = undefined;
            }
        });
        
        this.loading = { 
            generation,
            promise
        };
        
        return promise;
    }

    refresh() {
        this.generation++;
        
        this.clearProgram();
        this.clearCurrentLocation();
        
        if (this.documentUri) {
            this.changeEmitter.fire(this.documentUri);
        }
    }

    setStackItem(stackItem) {
        const threadId = Number.isInteger(stackItem) ? stackItem : stackItem?.threadId;
        const frameId = stackItem?.frameId ?? stackItem?.id;
        
        this.stackItem = Number.isInteger(threadId)
        ? {
            threadId,
            frameId: Number.isInteger(frameId) 
                     ? frameId 
                     : undefined
        }
        : undefined;
    }

    clearStackItem() {
        this.stackItem = undefined;
    }

    setEditor(editor) {
        this.editor = editor?.document?.uri?.scheme === DISASSEMBLY_SCHEME
                    ? editor
                    : undefined;
                    
        this.applyDecorations();
    }

    async updateCurrentLocation() {
        const generation = ++this.locationGeneration;
        const session = this.vscode.debug.activeDebugSession;
        
        if (!session || session.type !== 'evil' || session !== this.programSession) {
            this.clearCurrentLocation();
            return false;
        }

        const activeStackItem = this.stackItem ?? this.vscode.debug.activeStackItem;
        const threadId = activeStackItem?.threadId;
        
        if (!Number.isInteger(threadId)) {
            return false;
        }

        try {
            const response = await session.customRequest('stackTrace', { threadId });
            
            if (generation !== this.locationGeneration || session !== this.vscode.debug.activeDebugSession) {
                return false;
            }

            const frames = Array.isArray(response?.stackFrames) 
                         ? response.stackFrames 
                         : [];
                         
            const frame = activeStackItem.frameId == null
                ? frames[0]
                : frames.find(
                    candidate => candidate.id === activeStackItem.frameId
                );
                
            if (!frame) {
                return false;
            }

            if (frame.instructionPointerReference == null) {
                return false;
            }

            this.currentAddress = frame.instructionPointerReference;
            this.currentSource = { path: frame.source?.path, line: frame.line };
            
            this.applyDecorations(true);
            
            return true;
        } catch {
            return false;
        }
    }

    dispose() {
        this.changeEmitter.dispose();
        this.sourceLineDecoration.dispose();
        this.currentInstructionDecoration.dispose();
    }

    async loadContent(session, generation) {
        try {
            const response = await session.customRequest('evil/disassembleProgram', {});
            
            if (generation !== this.generation) {
                return 'Disassembly is refreshing for the active program.';
            }

            const instructions = Array.isArray(response?.instructions) ? response.instructions : [];
            
            if (instructions.length === 0) {
                this.content = 'No instructions were returned for the debugged program.';
                return this.content;
            }

            const instructionsWithSource = await addSourceLines(
                this.vscode,
                 instructions
             );
            
            if (generation !== this.generation) {
                return 'Disassembly is refreshing for the active program.';
            }

            const formatted = formatDisassemblyDocument(
                instructionsWithSource);
            
            this.content = formatted.text;
            this.instructionRows = formatted.instructionRows;
            this.sourceLineRows = formatted.sourceLineRows;
            
            this.instructionLineByAddress = new Map(
                this.instructionRows.map(row => [row.address, row.line])
            );
            
            this.sourceLineByKey = new Map();
            
            for (const row of this.sourceLineRows) {
                const key = sourceLineKey(
                    row.sourcePath, 
                    row.sourceLine
                );
                
                const lines = this.sourceLineByKey.get(key) ?? [];
                
                lines.push(row.line);
                this.sourceLineByKey.set(key, lines);
            }
            
            for (const row of this.instructionRows) {
                if (!row.sourcePath || row.sourceLine == null) {
                    continue;
                }

                const key = sourceLineKey(
                    row.sourcePath,
                    row.sourceLine
                );
                
                const lines = this.sourceLineByKey.get(
                    key
                ) ?? [];
                
                lines.push(row.line);
                
                this.sourceLineByKey.set(
                    key,
                    lines
                );
            }
            
            this.applyDecorations();
            
            return this.content;
        } catch (error) {
            if (generation !== this.generation) {
                return 'Disassembly is refreshing for the active program.';
            }

            const message = error instanceof Error
                          ? error.message 
                          : String(error);
                          
            return this.content = `Unable to load EVIL disassembly: ${message}`;
        }
    }

    clearProgram() {
        this.content = undefined;
        this.loading = undefined;
        
        this.instructionRows = [];
        this.sourceLineRows = [];
        
        this.instructionLineByAddress.clear();
        this.sourceLineByKey.clear();
    }

    clearCurrentLocation() {
        this.currentAddress = undefined;
        this.currentSource = undefined;
        this.revealedAddress = undefined;
        this.applyDecorations();
    }

    applyDecorations(revealCurrent = false) {
        const sourceLines = this.currentSource?.path && Number.isInteger(this.currentSource.line)
                          ? this.sourceLineByKey.get(
                                sourceLineKey(
                                    this.currentSource.path, 
                                    this.currentSource.line)
                                ) ?? []
                          : [];
            
        const sourceRanges = [...new Set(sourceLines)].map(line =>
            new this.vscode.Range(line, 0, line, 0)
        );
        
        const activeAddress = this.currentAddress == null 
                            ? undefined
                            : normalizeAddress(this.currentAddress);
        
        const activeLine = activeAddress == null
            ? undefined
            : this.instructionLineByAddress.get(activeAddress);
            
        const instructionRanges = activeLine == null
            ? []
            : [new this.vscode.Range(activeLine, 0, activeLine, 0)];

        const visibleEditors = this.vscode.window.visibleTextEditors;
        
        const editors = Array.isArray(visibleEditors)
                      ? visibleEditors.filter(editor => editor.document?.uri?.scheme === DISASSEMBLY_SCHEME)
                      : this.editor 
                            ? [this.editor] 
                            : [];
            
        for (const editor of editors) {
            const previous = this.appliedDecorations.get(editor);
            
            if (!previous || !sameLines(previous.sourceLines, sourceLines)) {
                editor.setDecorations(this.sourceLineDecoration, sourceRanges);
            }
            
            if (!previous || !sameLines(previous.instructionLines, instructionRanges.map(range => range.start.line))) {
                editor.setDecorations(this.currentInstructionDecoration, instructionRanges);
            }
            
            this.appliedDecorations.set(editor, {
                sourceLines: [...sourceLines],
                instructionLines: instructionRanges.map(range => range.start.line)
            });

            if (revealCurrent && activeLine != null 
                && activeAddress !== this.revealedAddress
                && this.vscode.window.activeTextEditor === editor) {
                
                const range = new this.vscode.Range(activeLine, 0, activeLine, 0);
                
                editor.revealRange(
                    range,
                    this.vscode.TextEditorRevealType.InCenterIfOutsideViewport
                );
                
                this.revealedAddress = activeAddress;
            }
        }

        if (revealCurrent 
            && activeLine != null 
            && activeAddress !== this.revealedAddress
            && this.editor 
            && this.vscode.window.activeTextEditor === this.editor
            && !editors.includes(this.editor)) {
            const range = new this.vscode.Range(
                activeLine,
                0,
                activeLine,
                0
            );
            
            this.editor.revealRange(
                range,
                this.vscode.TextEditorRevealType.InCenterIfOutsideViewport
            );
            
            this.revealedAddress = activeAddress;
        }
    }
}

module.exports = {
    DISASSEMBLY_SCHEME,
    DISASSEMBLY_URI,
    DisassemblyDocumentProvider
};