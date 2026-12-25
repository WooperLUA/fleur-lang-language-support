# Fleur for Zed

A [Zed](https://zed.dev) extension for the [Fleur](https://github.com/WooperLUA/fleur-lang) programming language (`.flr` files).

It combines a tree-sitter grammar (syntax highlighting, brackets, indentation, outline, text objects) with a TypeScript language server (completion, hover, signature help, go to definition, document symbols, formatting and diagnostics).

## Features

- Syntax highlighting for Fleur keywords, operators, types, strings, comments and standard-library modules (`io::print`, `math::sqrt`, ...).
- Syntax highlighting for the `@` clone operator, `when`-local declarations and indexed `for` loops (`for item, index in collection`).
- Rainbow brackets, auto-indent and structural selection (outline, text objects).
- Snippets for common declarations and control-flow statements.
- Completions for keywords, variables, functions, structs, modules, built-in types and struct members.
- Member completions for modules (`math::`), struct methods (`point::`) and struct fields (`point.`).
- Hover information for declarations, module members, struct members and standard-library APIs.
- Signature help for functions, methods and constructors.
- Go to definition for local symbols, struct members, imported files and `fleur.json` path aliases.
- Document symbols and outline support for structs, fields, type aliases, methods, functions, variables and imports.
- Conservative document formatting: normalizes indentation, operator/comma spacing, trailing whitespace and blank lines while preserving your line breaks, strings and comments.
- Diagnostics for unterminated strings, unbalanced delimiters, stray `!` characters, invalid struct static calls and unknown module methods.

## Installation

The extension is not in the Zed extension registry yet, so install it as a dev extension:

1. Open the command palette and run `zed: install dev extension`.
2. Select this directory.
3. Open any `.flr` file.

Zed builds the extension from source, so the `wasm32-wasip2` Rust target must be installed:

```sh
rustup target add wasm32-wasip2
```

The language server is Node.js code embedded in the extension. Zed's bundled Node binary is used when available, otherwise `node` from `PATH` is required.

## Configuration

The formatter is provided by the embedded language server. Enable it in Zed's settings (optionally formatting on save) and set `tab_size` as desired:

```json
{
  "languages": {
    "Fleur": {
      "formatter": "language_server",
      "format_on_save": "on",
      "tab_size": 4
    }
  }
}
```

The formatter is deliberately conservative: it normalizes indentation, spaces around operators/commas and inside blocks, trailing whitespace and blank lines, but keeps your line breaks and comments intact. Indentation uses `tab_size` and follows Zed's `hard_tabs` setting through the LSP formatting options.

Diagnostics can be disabled through the language server settings:

```json
{
  "lsp": {
    "fleur-lsp": {
      "settings": {
        "fleur": { "diagnostics": { "enabled": false } }
      }
    }
  }
}
```

Real Fleur parser errors are reported by running the Fleur CLI against the current buffer. By default the server invokes `fleur check --json --stdin <file>` on open/change (debounced, with the unsaved buffer on stdin). `check` only lexes and parses the file, so it does not execute your program or trigger side effects. The built-in diagnostics remain available as a fallback when the CLI is not found.

```json
{
  "lsp": {
    "fleur-lsp": {
      "settings": {
        "fleur": {
          "diagnostics": { "enabled": true },
          "checker": {
            "enabled": true,
            "command": "fleur",
            "args": ["check", "--json", "--stdin"],
            "timeoutMs": 5000,
            "debounceMs": 300
          }
        }
      }
    }
  }
}
```

If you run Fleur from a source checkout instead of an installed `fleur` binary, point the checker at Bun:

```json
{
  "lsp": {
    "fleur-lsp": {
      "settings": {
        "fleur": {
          "checker": {
            "command": "bun",
            "args": [
              "run",
              "C:/path/to/fleur-lang/index.ts",
              "check",
              "--json",
              "--stdin"
            ]
          }
        }
      }
    }
  }
}
```

## Development

```sh
npm install
npm run build          # bundle the language server into server/out/server.js
npm test               # build, then run the language server tests
```

The language server can be exercised outside Zed:

```sh
node server/out/server.js --stdio
```

Grammar changes require the Tree-sitter CLI:

```sh
cd grammars/tree-sitter-fleur
tree-sitter generate
tree-sitter parse ../../../fleur-lang/exemples/fp.flr
```

After changing the grammar, refresh the manifest's grammar revision:

```sh
npm run prepare-grammar
```

`prepare-grammar` points `[grammars.fleur]` at the published repository when this project has a git remote and the grammar is committed. Otherwise it creates a local `.grammar-repo` clone and uses a `file://` URL, which only works on the machine that generated it.

To point at a published grammar explicitly:

```sh
FLEUR_GRAMMAR_REPOSITORY=https://github.com/you/tree-sitter-fleur \
FLEUR_GRAMMAR_REV=<commit> \
npm run prepare-grammar
```

Build the extension itself with:

```sh
cargo build --release --target wasm32-wasip2
```

### Windows: `linker link.exe not found`

Zed compiles dev extensions with your default Rust toolchain. Without Visual Studio Build Tools, the MSVC toolchain cannot link its build scripts. Switch this checkout to the GNU toolchain instead:

```sh
rustup toolchain install stable-x86_64-pc-windows-gnu
rustup target add wasm32-wasip2 --toolchain stable-x86_64-pc-windows-gnu
rustup override set stable-x86_64-pc-windows-gnu
```

Then retry `zed: install dev extension`.

## License

MIT - see [LICENSE](LICENSE).
