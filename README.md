# EVIL for Visual Studio Code
The EVIL extension provides language support and debugging for [EVIL](https://github.com/vddCore/EVIL) programs. It includes syntax highlighting, live diagnostics, a DAP debugger, and a colorized disassembly editor with instruction-level stepping.

## Install and requirements
Install **EVIL** from the Visual Studio Code Marketplace, or install a packaged `.vsix` through **Extensions: Install from VSIX...**.

The extension launches EVIL executables for the language server and debugger. The defaults are `evil` and `evil-lsp` respectively. Make the appropriate executable available on `PATH` or configure its absolute path in the settings below. The language server requires the .NET 9 runtime to function.

## EVIL language support
EVIL source files use the `.vil` file extension. This Visual Studio Code extension provides TextMate syntax highlighting in EVIL files and `evil` fenced code blocks in Markdown. 

The language server starts for EVIL documents and analyzes the current in-memory text, including unsaved edits. It reports lexer, parser, compiler, and default analyzer diagnostics as you edit; analyzer diagnostics are produced when parsing succeeds. Diagnostics are cleared when a document closes.

Language-server completions, language hovers, and code actions are not currently provided. Debugger expression hovers are available while a program is paused. See [Debugger features](#debugger-features) for details.

## Settings
Add these properties to your user or workspace `settings.json` when the default executable cannot be found or is not the one used by your installation:

| Setting | Default | Purpose |
| --- | --- | --- |
| `evil.debuggerPath` | `evil` | Executable started with `--dap` to run the Debug Adapter Protocol server. |
| `evil.languageServerPath` | `evil` | Executable started as the EVIL language server. |

For example, configure both paths as follows:

```json
{
  "evil.debuggerPath": "/absolute/path/to/evil",
  "evil.languageServerPath": "/absolute/path/to/evil-lsp"
}
```

The settings are independent; change only the path that differs in your installation.

## Debugging
Open an EVIL `.vil` file and press `F5`. The extension contributes a **Debug current EVIL file** launch configuration that runs the active file. Set breakpoints in the editor gutter; source breakpoints support conditions and hit conditions. Use VS Code's standard debugger toolbar to continue, pause, and step through source code.

To configure the launch manually, create `.vscode/launch.json` in your workspace:

```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "name": "Debug current EVIL file",
      "type": "evil",
      "request": "launch",
      "program": "${file}",
      "stopOnEntry": false
    }
  ]
}
```

`program` is required and identifies the script to launch. Set `stopOnEntry` to `false` to start execution immediately; it defaults to `false` when omitted. The example uses `true` so execution pauses as the program starts.

### Debugger features
- **Expression evaluation**   
    While paused, hover over a local or expression in an EVIL source file to evaluate it in the current frame. Add expressions to Watch view as needed.

- **Value inspection**  
    The Variables view shows Locals, Arguments, Upvalues - when present - and runtime Globals. Arrays and tables can be expanded, including nested collections. The adapter also supports updating variables from the debugger.

- **Exception inspection**   
    Unhandled exceptions pause execution and expose the EVIL message and source call stack. Exception details include nested EVIL `cause` values and underlying native exception details.

## EVIL disassembly view
While the EVIL debug session is paused, right-click a frame or empty space in Call Stack view and choose `EVIL: Open Disassembly`. The extension opens a read-only `EVIL Disassembly` view (`.evdasm`) for the entire compiled program, including its chunks, subchunks and source-line information. Its instruction rows follow the mixed EVDB `-abm` layout and use a dedicated TextMate grammar for all the relevant syntax components.

EVIL-specific debugger toolbar actions are also present. The current action set includes `Step Over Instruction` and `EVIL: Step In Instruction` actions for advancing one VM instruction at a time. These are separate from VS Code's regular source-level step actions. EVIL sessions use this extension-owned view instead of VS Code's native disassembly entry points. Why? [This is why](https://github.com/microsoft/vscode/issues/284771).

## Development and packaging
Immediately after cloning run `npm install`. Then run the extension tests with:
```sh
npm test
```

With `@vscode/vsce` installed, package the extension as a `.vsix` using:
```sh
npx --yes @vscode/vsce pack
```