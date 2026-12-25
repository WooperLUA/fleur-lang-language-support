import * as vscode from 'vscode';
import type { DocumentModel } from '../analysis/model';
import type { ParameterSpec } from '../data';

export interface MemberContext {
    receiver: string;
    operator: '.' | '::';
    word: string;
    wordRange?: vscode.Range;
}

export interface CallContext {
    receiver?: string;
    name: string;
    operator?: '.' | '::';
    openParen: number;
}

export function isCodePosition(model: DocumentModel, offset: number): boolean {
    if (offset <= 0) {
        return true;
    }
    return model.mask.code[offset - 1] ?? true;
}

export function getMemberContext(
    document: vscode.TextDocument,
    position: vscode.Position,
    model: DocumentModel
): MemberContext | undefined {
    const wordRange = document.getWordRangeAtPosition(position, /[A-Za-z_][A-Za-z0-9_]*/);

    if (wordRange) {
        const before = document.getText(new vscode.Range(new vscode.Position(0, 0), wordRange.start));
        const match = /([A-Za-z_][A-Za-z0-9_]*(?:\s*(?:\.|::)[ \t]*[A-Za-z_][A-Za-z0-9_]*)*)\s*(\.|::)[ \t]*$/.exec(before);
        if (match) {
            return {
                receiver: match[1]!,
                operator: match[2] as '.' | '::',
                word: document.getText(wordRange),
                wordRange
            };
        }
    } else {
        const linePrefix = document.lineAt(position).text.slice(0, position.character);
        const match = /([A-Za-z_][A-Za-z0-9_]*(?:\s*(?:\.|::)\s*[A-Za-z_][A-Za-z0-9_]*)*)\s*(\.|::)\s*$/.exec(linePrefix);
        if (match) {
            return {
                receiver: match[1]!,
                operator: match[2] as '.' | '::',
                word: ''
            };
        }
    }

    return undefined;
}

export function getCallContext(
    document: vscode.TextDocument,
    position: vscode.Position,
    model: DocumentModel
): CallContext | undefined {
    const offset = document.offsetAt(position);
    const masked = model.mask.masked;
    let depth = 0;
    let open = -1;

    for (let index = offset - 1; index >= 0; index--) {
        const char = masked[index];
        if (char === ')') {
            depth++;
        } else if (char === '(') {
            if (depth === 0) {
                open = index;
                break;
            }
            depth--;
        }
    }

    if (open < 0) {
        return undefined;
    }

    const before = masked.slice(0, open);
    const method = /([A-Za-z_][A-Za-z0-9_]*(?:\s*(?:\.|::)\s*[A-Za-z_][A-Za-z0-9_]*)*)\s*::\s*([A-Za-z_][A-Za-z0-9_]*)\s*$/.exec(before);
    if (method) {
        return {
            receiver: method[1]!,
            name: method[2]!,
            operator: '::',
            openParen: open
        };
    }

    const simple = /([A-Za-z_][A-Za-z0-9_]*)\s*$/.exec(before);
    if (simple) {
        return { name: simple[1]!, openParen: open };
    }

    return undefined;
}

export function countActiveParameter(masked: string, openParen: number, offset: number): number {
    let depth = 0;
    let count = 0;

    for (let index = openParen + 1; index < offset; index++) {
        const char = masked[index];
        if (char === '(' || char === '[' || char === '{') {
            depth++;
        } else if (char === ')' || char === ']' || char === '}') {
            depth = Math.max(0, depth - 1);
        } else if (char === ',' && depth === 0) {
            count++;
        }
    }

    return count;
}

export function memberInsertText(name: string, parameters: ParameterSpec[]): vscode.SnippetString | string {
    if (parameters.length === 0) {
        return `${name}()`;
    }

    let index = 1;
    const placeholders = parameters.map((parameter) => `\${${index++}:${parameter.name}}`);
    return new vscode.SnippetString(`${name}(${placeholders.join(', ')})$0`);
}

export function rangeFromSpan(document: vscode.TextDocument, start: number, end: number): vscode.Range {
    return new vscode.Range(document.positionAt(start), document.positionAt(end));
}

export function locationFromSpan(document: vscode.TextDocument, start: number, end: number): vscode.Location {
    return new vscode.Location(document.uri, rangeFromSpan(document, start, end));
}
