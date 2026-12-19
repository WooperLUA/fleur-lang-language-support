import {
    createConnection,
    ProposedFeatures,
    TextDocuments,
    TextDocumentSyncKind,
    CompletionItemKind as LspCompletionItemKind,
    InsertTextFormat,
    type CompletionItem as LspCompletionItem,
    type Diagnostic as LspDiagnostic,
    type DocumentSymbol as LspDocumentSymbol,
    type Hover as LspHover,
    type Location as LspLocation,
    type SignatureHelp as LspSignatureHelp,
    type SymbolKind as LspSymbolKind,
    type TextEdit as LspTextEdit
} from 'vscode-languageserver/node';
import { TextDocument as LspTextDocument } from 'vscode-languageserver-textdocument';
import * as vscode from './vscode';
import { clearDocumentModel } from './analysis/document';
import { FleurCompletionProvider } from './providers/completion';
import { FleurDefinitionProvider } from './providers/definition';
import { computeDiagnostics } from './providers/diagnostics';
import { formatFleurDocument } from './providers/formatting';
import { FleurHoverProvider } from './providers/hover';
import { FleurSignatureHelpProvider } from './providers/signature';
import { FleurDocumentSymbolProvider } from './providers/symbols';

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(LspTextDocument);

let diagnosticsEnabled = true;

interface DiagnosticsSettings {
    fleur?: { diagnostics?: { enabled?: boolean } };
    diagnostics?: { enabled?: boolean };
}

function readDiagnosticsSetting(settings: unknown): boolean | undefined {
    if (!settings || typeof settings !== 'object') {
        return undefined;
    }

    const value = settings as DiagnosticsSettings;
    const candidates = [value.fleur?.diagnostics?.enabled, value.diagnostics?.enabled];
    return candidates.find((candidate): candidate is boolean => typeof candidate === 'boolean');
}

const completionProvider = new FleurCompletionProvider();
const hoverProvider = new FleurHoverProvider();
const signatureProvider = new FleurSignatureHelpProvider();
const definitionProvider = new FleurDefinitionProvider();
const symbolProvider = new FleurDocumentSymbolProvider();

connection.onInitialize((params) => {
    const enabled = readDiagnosticsSetting(params.initializationOptions);
    if (enabled !== undefined) {
        diagnosticsEnabled = enabled;
    }

    return {
        capabilities: {
            textDocumentSync: TextDocumentSyncKind.Incremental,
            completionProvider: {
                triggerCharacters: ['.', ':'],
                resolveProvider: false
            },
            hoverProvider: true,
            signatureHelpProvider: {
                triggerCharacters: ['(', ',']
            },
            definitionProvider: true,
            documentSymbolProvider: true,
            documentFormattingProvider: true
        },
        serverInfo: {
            name: 'fleur-language-server',
            version: '0.2.0'
        }
    };
});

function toShimDocument(document: LspTextDocument): vscode.TextDocument {
    return new vscode.TextDocument(
        vscode.Uri.parse(document.uri),
        document.getText(),
        document.version
    );
}

function toShimPosition(position: { line: number; character: number }): vscode.Position {
    return new vscode.Position(position.line, position.character);
}

function toLspRange(range: vscode.Range): { start: { line: number; character: number }; end: { line: number; character: number } } {
    return {
        start: { line: range.start.line, character: range.start.character },
        end: { line: range.end.line, character: range.end.character }
    };
}

function toLspLocation(location: vscode.Location): LspLocation {
    return {
        uri: location.uri.toString(),
        range: toLspRange(location.range)
    };
}

connection.onCompletion((params): LspCompletionItem[] | undefined => {
    const document = documents.get(params.textDocument.uri);
    if (!document) {
        return undefined;
    }

    const items = completionProvider.provideCompletionItems(
        toShimDocument(document),
        toShimPosition(params.position)
    );

    return items?.map((item) => {
        const completion: LspCompletionItem = {
            label: typeof item.label === 'string' ? item.label : item.label.label,
            kind: (item.kind ?? vscode.CompletionItemKind.Text) as LspCompletionItemKind
        };

        if (item.detail !== undefined) {
            completion.detail = item.detail;
        }
        if (item.documentation !== undefined) {
            completion.documentation = {
                kind: 'markdown',
                value: typeof item.documentation === 'string'
                    ? item.documentation
                    : item.documentation.value
            };
        }
        if (item.sortText !== undefined) {
            completion.sortText = item.sortText;
        }
        if (item.insertText !== undefined) {
            if (item.insertText instanceof vscode.SnippetString) {
                completion.insertText = item.insertText.value;
                completion.insertTextFormat = InsertTextFormat.Snippet;
            } else {
                completion.insertText = item.insertText;
            }
        }

        return completion;
    });
});

connection.onHover((params): LspHover | undefined => {
    const document = documents.get(params.textDocument.uri);
    if (!document) {
        return undefined;
    }

    const hover = hoverProvider.provideHover(
        toShimDocument(document),
        toShimPosition(params.position)
    );
    if (!hover) {
        return undefined;
    }

    const markdown = Array.isArray(hover.contents)
        ? hover.contents.map((entry: vscode.MarkdownString) => entry.value).join('\n\n---\n\n')
        : hover.contents.value;

    return {
        contents: { kind: 'markdown', value: markdown },
        ...(hover.range ? { range: toLspRange(hover.range) } : {})
    };
});

connection.onSignatureHelp((params): LspSignatureHelp | undefined => {
    const document = documents.get(params.textDocument.uri);
    if (!document) {
        return undefined;
    }

    const help = signatureProvider.provideSignatureHelp(
        toShimDocument(document),
        toShimPosition(params.position)
    );
    if (!help) {
        return undefined;
    }

    return {
        signatures: help.signatures.map((signature) => ({
            label: signature.label,
            documentation: signature.documentation
                ? { kind: 'markdown', value: signature.documentation }
                : undefined,
            parameters: signature.parameters.map((parameter) => ({
                label: parameter.label
            }))
        })),
        activeSignature: help.activeSignature,
        activeParameter: help.activeParameter
    };
});

connection.onDefinition(async (params): Promise<LspLocation | LspLocation[] | undefined> => {
    const document = documents.get(params.textDocument.uri);
    if (!document) {
        return undefined;
    }

    const result = await definitionProvider.provideDefinition(
        toShimDocument(document),
        toShimPosition(params.position)
    );
    if (!result) {
        return undefined;
    }

    return Array.isArray(result) ? result.map(toLspLocation) : toLspLocation(result);
});

connection.onDocumentSymbol((params): LspDocumentSymbol[] | undefined => {
    const document = documents.get(params.textDocument.uri);
    if (!document) {
        return undefined;
    }

    return symbolProvider.provideDocumentSymbols(toShimDocument(document)).map(toLspSymbol);
});

connection.onDocumentFormatting((params): LspTextEdit[] | undefined => {
    const document = documents.get(params.textDocument.uri);
    if (!document) {
        return undefined;
    }

    const original = document.getText();
    const formatted = formatFleurDocument(original, {
        tabSize: params.options.tabSize,
        insertSpaces: params.options.insertSpaces
    });
    if (formatted === original) {
        return [];
    }

    const end = document.positionAt(original.length);
    return [{
        range: {
            start: { line: 0, character: 0 },
            end: { line: end.line, character: end.character }
        },
        newText: formatted
    }];
});

function toLspSymbol(symbol: vscode.DocumentSymbol): LspDocumentSymbol {
    return {
        name: symbol.name,
        detail: symbol.detail,
        kind: symbol.kind as LspSymbolKind,
        range: toLspRange(symbol.range),
        selectionRange: toLspRange(symbol.selectionRange),
        children: symbol.children.map(toLspSymbol)
    };
}

function publishDiagnostics(uri: string): void {
    const document = documents.get(uri);
    if (!document || !diagnosticsEnabled) {
        connection.sendDiagnostics({ uri, diagnostics: [] });
        return;
    }

    const diagnostics: LspDiagnostic[] = computeDiagnostics(toShimDocument(document)).map((entry) => ({
        range: toLspRange(entry.range),
        message: entry.message,
        severity: entry.severity,
        source: entry.source
    }));

    connection.sendDiagnostics({ uri, diagnostics });
}

documents.onDidOpen((event) => publishDiagnostics(event.document.uri));
documents.onDidChangeContent((event) => publishDiagnostics(event.document.uri));
documents.onDidClose((event) => {
    clearDocumentModel(vscode.Uri.parse(event.document.uri));
    connection.sendDiagnostics({ uri: event.document.uri, diagnostics: [] });
});

connection.onDidChangeConfiguration((change) => {
    const enabled = readDiagnosticsSetting(change.settings);
    if (enabled === undefined || enabled === diagnosticsEnabled) {
        return;
    }

    diagnosticsEnabled = enabled;
    for (const document of documents.all()) {
        publishDiagnostics(document.uri);
    }
});

documents.listen(connection);
connection.listen();
