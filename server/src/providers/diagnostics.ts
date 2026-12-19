import * as vscode from 'vscode';
import { MODULES } from '../data';
import { getDocumentModel } from '../analysis/document';
import type { DocumentModel } from '../analysis/model';
import { resolveReceiver } from '../analysis/resolve';

export function computeDiagnostics(document: vscode.TextDocument): vscode.Diagnostic[] {
    const model = getDocumentModel(document);
    const diagnostics: vscode.Diagnostic[] = [];

    if (model.mask.unterminatedString) {
        const span = model.mask.unterminatedString;
        diagnostics.push(
            diagnostic(
                document,
                span.start,
                span.end,
                'Unterminated string literal. Add a closing double quote.',
                vscode.DiagnosticSeverity.Error
            )
        );
    }

    checkDelimiters(document, model, diagnostics);
    checkExclamationMarks(document, model, diagnostics);
    checkStructStaticCalls(document, model, diagnostics);
    checkModuleMethods(document, model, diagnostics);

    return diagnostics;
}

function checkDelimiters(
    document: vscode.TextDocument,
    model: DocumentModel,
    diagnostics: vscode.Diagnostic[]
): void {
    const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
    const stack: Array<{ char: string; index: number }> = [];

    for (let index = 0; index < model.mask.masked.length; index++) {
        if (!model.mask.code[index]) {
            continue;
        }

        const char = model.mask.masked[index]!;

        if (char === '(' || char === '[' || char === '{') {
            stack.push({ char, index });
            continue;
        }

        const expected = pairs[char];
        if (!expected) {
            continue;
        }

        const top = stack[stack.length - 1];
        if (!top || top.char !== expected) {
            diagnostics.push(
                diagnostic(
                    document,
                    index,
                    index + 1,
                    `Unexpected '${char}'.`,
                    vscode.DiagnosticSeverity.Error
                )
            );
            continue;
        }

        stack.pop();
    }

    for (const entry of stack) {
        const closing = entry.char === '(' ? ')' : entry.char === '[' ? ']' : '}';
        diagnostics.push(
            diagnostic(
                document,
                entry.index,
                entry.index + 1,
                `Unclosed '${entry.char}'. Expected '${closing}'.`,
                vscode.DiagnosticSeverity.Error
            )
        );
    }
}

function checkExclamationMarks(
    document: vscode.TextDocument,
    model: DocumentModel,
    diagnostics: vscode.Diagnostic[]
): void {
    for (let index = 0; index < model.mask.masked.length; index++) {
        if (!model.mask.code[index] || model.mask.masked[index] !== '!') {
            continue;
        }

        if (model.mask.masked[index + 1] === '=') {
            index++;
            continue;
        }

        diagnostics.push(
            diagnostic(
                document,
                index,
                index + 1,
                "Unexpected '!'. Use 'not' for logical negation, or '!=' for inequality.",
                vscode.DiagnosticSeverity.Error
            )
        );
    }
}

function checkStructStaticCalls(
    document: vscode.TextDocument,
    model: DocumentModel,
    diagnostics: vscode.Diagnostic[]
): void {
    const regex = /\b([A-Z][A-Za-z0-9_]*)\s*::\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(model.mask.masked)) !== null) {
        const structName = match[1]!;
        const methodName = match[2]!;

        if (methodName === 'new' || !model.structs.has(structName)) {
            continue;
        }

        const matchIndex = match.index;
        const isDeclaration = model.methods.some(
            (method) => matchIndex >= method.start && matchIndex < method.bodyStart
        );
        if (isDeclaration) {
            continue;
        }

        const nameIndex = match.index + match[0].indexOf(methodName);
        diagnostics.push(
            diagnostic(
                document,
                nameIndex,
                nameIndex + methodName.length,
                `Only '::new' can be called on the struct type '${structName}'. Call other methods on an instance with '::'.`,
                vscode.DiagnosticSeverity.Error
            )
        );
    }
}

function checkModuleMethods(
    document: vscode.TextDocument,
    model: DocumentModel,
    diagnostics: vscode.Diagnostic[]
): void {
    const regex = /\b([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)\s*::\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(model.mask.masked)) !== null) {
        const receiver = resolveReceiver(model, match[1]!, match.index);
        if (receiver.kind !== 'module') {
            continue;
        }

        const spec = MODULES[receiver.path];
        if (!spec || spec.methods.length === 0) {
            continue;
        }

        const methodName = match[2]!;
        if (spec.methods.some((entry) => entry.name === methodName)) {
            continue;
        }

        const nameIndex = match.index + match[0].indexOf(methodName);
        diagnostics.push(
            diagnostic(
                document,
                nameIndex,
                nameIndex + methodName.length,
                `Unknown method '${methodName}' on module '${receiver.path}'.`,
                vscode.DiagnosticSeverity.Warning
            )
        );
    }
}

function diagnostic(
    document: vscode.TextDocument,
    start: number,
    end: number,
    message: string,
    severity: vscode.DiagnosticSeverity
): vscode.Diagnostic {
    const result = new vscode.Diagnostic(
        new vscode.Range(document.positionAt(start), document.positionAt(end)),
        message,
        severity
    );
    result.source = 'fleur';
    return result;
}
