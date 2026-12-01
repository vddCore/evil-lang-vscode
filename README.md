# EVIL Language Support

This extension provides syntax highlighting for the [EVIL scripting language](https://github.com/vddCore/EVIL), including EVIL fenced code blocks in Markdown, on-the-fly diagnostics, and debugging through EVIL's Debug Adapter Protocol (DAP) server.

## Install

Install the EVIL extension from the Visual Studio Code Marketplace, or install a packaged `.vsix` file with **Extensions: Install from VSIX...**.

The EVIL frontend executable must be installed to use diagnostics or debugging. The language server and debugger share the `evil` frontend, but use separate executable settings and protocol modes.

## Diagnostics

The language server starts automatically for EVIL documents and analyzes their current in-memory contents, including edits that have not been saved. It reports lexer, parser, compiler, and default analyzer diagnostics as you type, and clears them when a document closes. Default analyzers run only when parsing succeeds. Completions, hover, and code actions are not currently provided.

The language server runs as `evil --lsp` and requires the .NET 9 runtime. Make `evil` available on `PATH`, or set `evil.languageServerPath` to the absolute path of the EVIL frontend executable in your VS Code settings:

```json
{
  "evil.languageServerPath": "/absolute/path/to/evil"
}
```

The default value is `evil`. This setting is independent from `evil.debuggerPath`.

## Debugging

The DAP adapter runs as `evil --dap`. Make `evil` available on `PATH`, or set `evil.debuggerPath` to its absolute path in your VS Code settings:

```json
{
  "evil.debuggerPath": "/absolute/path/to/evil"
}
```

The default value is `evil`. The executable must support `evil --dap` and communicate using DAP over standard input/output.

Open an EVIL `.vil` file, set breakpoints in the editor gutter, and start the **Debug current EVIL file** configuration with `F5`. The contributed configuration launches the active file (`${file}`) and pauses at entry. Use the VS Code debug toolbar to continue or step through the program.

While execution is paused, hover over a local or expression in the editor to evaluate it with VS Code's built-in debugger hover. Arrays and tables return expandable values; use the built-in **VARIABLES** pane or add an expression to **WATCH** to expand array indices and table keys, including nested collections.

The DAP adapter exposes runtime globals as a **Globals** scope in VS Code's built-in **VARIABLES** pane, alongside locals and arguments. Expand array and table globals there to inspect their children.

Unhandled exceptions pause execution and provide the EVIL source call stack and message. VS Code's exception details include expandable nested EVIL `cause` values and any underlying native exception chain.

To configure the launch manually, add this configuration to `.vscode/launch.json`:

```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "name": "Debug EVIL file",
      "type": "evil",
      "request": "launch",
      "program": "${file}",
      "stopOnEntry": true
    }
  ]
}
```

Set `stopOnEntry` to `false` to start running immediately. To use a non-default EVIL installation, set `evil.debuggerPath` to that executable in user or workspace settings.

## Package from source

From this directory, run `vsce pack` to create the `.vsix` package. Install it in VS Code using **Extensions: Install from VSIX...**.

