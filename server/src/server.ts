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
import {
    resolveCheckerOptions,
    startCheck,
    type CheckerError,
    type ResolvedCheckerOptions,
    type RunningCheck
} from './checker';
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
let checkerOptions: ResolvedCheckerOptions = resolveCheckerOptions(undefined);
let checkerUnavailable = false;

const checkerResults = new Map<string, LspDiagnostic[]>();
const checkerTimers = new Map<string, ReturnType<typeof setTimeout>>();
const checkerRuns = new Map<string, RunningCheck>();
const checkerGenerations = new Map<string, number>();
const loggedCheckerIssues = new Set<string>();

interface DiagnosticsSettings {
    fleur?: { diagnostics?: { enabled?: boolean }; checker?: unknown };
    diagnostics?: { enabled?: boolean };
    checker?: unknown;
}

function readDiagnosticsSetting(settings: unknown): boolean | undefined {
    if (!settings || typeof settings !== 'object') {
        return undefined;
    }

    const value = settings as DiagnosticsSettings;
    const candidates = [value.fleur?.diagnostics?.enabled, value.diagnostics?.enabled];
    return candidates.find((candidate): candidate is boolean => typeof candidate === 'boolean');
}

function readCheckerSetting(settings: unknown): { present: boolean; value: unknown } {
    if (!settings || typeof settings !== 'object') {
        return { present: false, value: undefined };
    }

    const value = settings as DiagnosticsSettings;
    if (value.fleur && typeof value.fleur === 'object' && 'checker' in value.fleur) {
        return { present: true, value: value.fleur.checker };
    }
    if ('checker' in value) {
        return { present: true, value: value.checker };
    }
    return { present: false, value: undefined };
}

function sameCheckerOptions(left: ResolvedCheckerOptions, right: ResolvedCheckerOptions): boolean {
    return left.enabled === right.enabled &&
        left.command === right.command &&
        left.timeoutMs === right.timeoutMs &&
        left.debounceMs === right.debounceMs &&
        left.args.length === right.args.length &&
        left.args.every((arg, index) => arg === right.args[index]);
}

function logCheckerIssue(key: string, message: string): void {
    if (loggedCheckerIssues.has(key)) {
        return;
    }
    loggedCheckerIssues.add(key);
    connection.console.info(`[fleur] ${message}`);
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
    const checker = readCheckerSetting(params.initializationOptions);
    if (checker.present) {
        checkerOptions = resolveCheckerOptions(checker.value);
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

function toLspDiagnostic(entry: vscode.Diagnostic): LspDiagnostic {
    return {
        range: toLspRange(entry.range),
        message: entry.message,
        severity: entry.severity,
        source: entry.source
    };
}

function rangesOverlap(left: LspDiagnostic['range'], right: LspDiagnostic['range']): boolean {
    if (left.end.line < right.start.line || right.end.line < left.start.line) {
        return false;
    }
    if (left.start.line === left.end.line && right.start.line === right.end.line) {
        return left.start.character <= right.end.character && right.start.character <= left.end.character;
    }
    return true;
}

function checkerErrorToDiagnostics(document: LspTextDocument, error: CheckerError): LspDiagnostic[] {
    const lines = document.getText().split(/\r\n|\r|\n/);
    const lineIndex = error.line !== null && error.line > 0
        ? Math.min(error.line - 1, Math.max(0, lines.length - 1))
        : 0;
    const lineText = lines[lineIndex] ?? '';
    const requestedCharacter = error.column !== null && error.column > 0 ? error.column - 1 : 0;
    const startCharacter = Math.min(Math.max(0, requestedCharacter), lineText.length);
    const token = /^[A-Za-z_][A-Za-z0-9_]*|^\d+(?:\.\d+)?|^\S/.exec(lineText.slice(startCharacter));
    const endCharacter = token ? Math.min(lineText.length, startCharacter + token[0].length) : startCharacter;

    let message = error.message.replace(/\s+at line \d+, column \d+\.?$/, '').trim() || error.message.trim();
    if (error.metadata) {
        message = `${message} (${error.metadata})`;
    }

    return [{
        range: {
            start: { line: lineIndex, character: startCharacter },
            end: { line: lineIndex, character: endCharacter }
        },
        message,
        severity: 1,
        source: 'fleur',
        code: error.type
    }];
}

function documentFilePath(uri: string): string | undefined {
    try {
        const parsed = vscode.Uri.parse(uri);
        return parsed.scheme === 'file' ? parsed.fsPath : undefined;
    } catch {
        return undefined;
    }
}

function publishDiagnostics(uri: string): void {
    const document = documents.get(uri);
    if (!document || !diagnosticsEnabled) {
        connection.sendDiagnostics({ uri, diagnostics: [] });
        return;
    }

    const builtIn = computeDiagnostics(toShimDocument(document)).map(toLspDiagnostic);
    const external = checkerResults.get(uri) ?? [];
    const diagnostics = external.length === 0
        ? builtIn
        : [
            ...external,
            ...builtIn.filter((entry) => !external.some((checked) => rangesOverlap(checked.range, entry.range)))
        ];

    connection.sendDiagnostics({ uri, diagnostics });
}

function invalidateChecker(uri: string): number {
    const timer = checkerTimers.get(uri);
    if (timer) {
        clearTimeout(timer);
        checkerTimers.delete(uri);
    }
    const run = checkerRuns.get(uri);
    if (run) {
        run.cancel();
        checkerRuns.delete(uri);
    }
    const generation = (checkerGenerations.get(uri) ?? 0) + 1;
    checkerGenerations.set(uri, generation);
    return generation;
}

function clearCheckerState(uri: string): void {
    invalidateChecker(uri);
    checkerResults.delete(uri);
}

function scheduleChecker(document: LspTextDocument): void {
    const uri = document.uri;
    const generation = invalidateChecker(uri);
    checkerResults.delete(uri);

    if (!checkerOptions.enabled || checkerUnavailable || !diagnosticsEnabled) {
        return;
    }

    const filePath = documentFilePath(uri);
    if (!filePath) {
        return;
    }

    const version = document.version;
    const timer = setTimeout(() => {
        checkerTimers.delete(uri);
        const current = documents.get(uri);
        if (!current || current.version !== version || checkerGenerations.get(uri) !== generation) {
            return;
        }
        if (!checkerOptions.enabled || checkerUnavailable || !diagnosticsEnabled) {
            return;
        }

        const run = startCheck(checkerOptions, filePath, current.getText());
        checkerRuns.set(uri, run);
        void run.promise.then((result) => {
            if (checkerRuns.get(uri) === run) {
                checkerRuns.delete(uri);
            }
            if (checkerGenerations.get(uri) !== generation) {
                return;
            }
            const latest = documents.get(uri);
            if (!latest || latest.version !== version) {
                return;
            }

            switch (result.kind) {
                case 'ok':
                    checkerResults.delete(uri);
                    publishDiagnostics(uri);
                    break;
                case 'error':
                    checkerResults.set(uri, checkerErrorToDiagnostics(latest, result.error));
                    publishDiagnostics(uri);
                    break;
                case 'unavailable':
                    checkerUnavailable = true;
                    checkerResults.delete(uri);
                    logCheckerIssue(
                        'unavailable',
                        `External checker command '${checkerOptions.command}' was not found; using built-in diagnostics. Configure fleur.checker in the LSP settings to enable Fleur parser diagnostics.`
                    );
                    publishDiagnostics(uri);
                    break;
                case 'timeout':
                    checkerResults.delete(uri);
                    logCheckerIssue('timeout', `External checker timed out after ${checkerOptions.timeoutMs} ms.`);
                    publishDiagnostics(uri);
                    break;
                case 'invalid-output':
                    checkerResults.delete(uri);
                    logCheckerIssue(
                        `invalid:${result.detail}`,
                        `External checker produced unreadable output: ${result.detail}`
                    );
                    publishDiagnostics(uri);
                    break;
                case 'cancelled':
                    break;
            }
        });
    }, checkerOptions.debounceMs);

    checkerTimers.set(uri, timer);
}

documents.onDidOpen((event) => {
    scheduleChecker(event.document);
    publishDiagnostics(event.document.uri);
});
documents.onDidChangeContent((event) => {
    scheduleChecker(event.document);
    publishDiagnostics(event.document.uri);
});
documents.onDidClose((event) => {
    clearCheckerState(event.document.uri);
    clearDocumentModel(vscode.Uri.parse(event.document.uri));
    connection.sendDiagnostics({ uri: event.document.uri, diagnostics: [] });
});

connection.onDidChangeConfiguration((change) => {
    let changed = false;
    const enabled = readDiagnosticsSetting(change.settings);
    if (enabled !== undefined && enabled !== diagnosticsEnabled) {
        diagnosticsEnabled = enabled;
        changed = true;
    }

    const checker = readCheckerSetting(change.settings);
    if (checker.present) {
        const nextChecker = resolveCheckerOptions(checker.value);
        if (!sameCheckerOptions(checkerOptions, nextChecker)) {
            checkerOptions = nextChecker;
            checkerUnavailable = false;
            loggedCheckerIssues.clear();
            changed = true;
            for (const document of documents.all()) {
                invalidateChecker(document.uri);
                checkerResults.delete(document.uri);
            }
        }
    }

    if (!changed) {
        return;
    }

    for (const document of documents.all()) {
        if (diagnosticsEnabled) {
            scheduleChecker(document);
        } else {
            clearCheckerState(document.uri);
        }
        publishDiagnostics(document.uri);
    }
});

documents.listen(connection);
connection.listen();
