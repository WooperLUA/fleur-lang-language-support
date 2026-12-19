import * as vscode from 'vscode';
import { getDocumentModel } from '../analysis/document';
import { parseDocument, type DocumentModel } from '../analysis/model';
import { findFunction, lookupVariable, resolveReceiver } from '../analysis/resolve';
import { getMemberContext, isCodePosition, locationFromSpan } from './context';

export class FleurDefinitionProvider implements vscode.DefinitionProvider {
    async provideDefinition(
        document: vscode.TextDocument,
        position: vscode.Position
    ): Promise<vscode.Location | vscode.Location[] | undefined> {
        const model = getDocumentModel(document);
        const offset = document.offsetAt(position);

        const importLocation = await definitionFromImportSource(document, model, offset);
        if (importLocation) {
            return importLocation;
        }

        if (!isCodePosition(model, offset)) {
            return undefined;
        }

        const member = getMemberContext(document, position, model);
        if (member) {
            const target = definitionForMember(model, offset, member.receiver, member.operator, member.word);
            if (target) {
                return locationFromSpan(document, target.start, target.end);
            }
        }

        const wordRange = document.getWordRangeAtPosition(position, /[A-Za-z_][A-Za-z0-9_]*/);
        if (!wordRange) {
            return undefined;
        }

        const word = document.getText(wordRange);

        const variable = lookupVariable(model, word, offset);
        if (variable) {
            return locationFromSpan(document, variable.nameStart, variable.nameEnd);
        }

        const func = findFunction(model, word);
        if (func) {
            return locationFromSpan(document, func.nameStart, func.nameEnd);
        }

        const struct = model.structs.get(word);
        if (struct?.declared) {
            return locationFromSpan(document, struct.nameStart, struct.nameEnd);
        }

        const alias = model.typeAliases.get(word);
        if (alias) {
            return locationFromSpan(document, alias.nameStart, alias.nameEnd);
        }

        for (const imported of model.imports) {
            if (!imported.specifiers.includes(word)) {
                continue;
            }

            const location = await findImportedSymbol(document, imported.source, word);
            if (location) {
                return location;
            }
        }

        return undefined;
    }
}

function definitionForMember(
    model: DocumentModel,
    position: number,
    receiverText: string,
    operator: '.' | '::',
    name: string
): { start: number; end: number } | undefined {
    const receiver = resolveReceiver(model, receiverText, position);

    if (receiver.kind === 'struct') {
        if (operator === '::') {
            const method = model.methods.find(
                (entry) =>
                    entry.structName === receiver.name &&
                    entry.name === name &&
                    entry.isStatic === receiver.isTypeName
            );
            return method ? { start: method.nameStart, end: method.nameEnd } : undefined;
        }

        const field = model.structs.get(receiver.name)?.fields.find((entry) => entry.name === name);
        return field ? { start: field.start, end: field.end } : undefined;
    }

    return undefined;
}

async function definitionFromImportSource(
    document: vscode.TextDocument,
    model: DocumentModel,
    offset: number
): Promise<vscode.Location | undefined> {
    for (const imported of model.imports) {
        if (offset < imported.sourceStart || offset > imported.sourceEnd) {
            continue;
        }

        const uri = resolveImportUri(document, imported.source);
        if (!uri) {
            return undefined;
        }

        return new vscode.Location(uri, new vscode.Position(0, 0));
    }

    return undefined;
}

async function findImportedSymbol(
    document: vscode.TextDocument,
    source: string,
    name: string
): Promise<vscode.Location | undefined> {
    const uri = resolveImportUri(document, source);
    if (!uri) {
        return undefined;
    }

    let text: string;
    try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        text = new TextDecoder('utf-8').decode(bytes);
    } catch {
        return undefined;
    }

    const model = parseDocument(text);
    const struct = model.structs.get(name);
    if (struct?.declared && isPublic(text, struct.start)) {
        return locationInUri(uri, text, struct.nameStart, struct.nameEnd);
    }

    const alias = model.typeAliases.get(name);
    if (alias && isPublic(text, alias.start)) {
        return locationInUri(uri, text, alias.nameStart, alias.nameEnd);
    }

    const func = model.functions.find((entry) => entry.name === name && isPublic(text, entry.start));
    if (func) {
        return locationInUri(uri, text, func.nameStart, func.nameEnd);
    }

    const variable = model.variables.find(
        (entry) => entry.name === name && (entry.kind === 'var' || entry.kind === 'const') && isPublic(text, entry.start)
    );
    if (variable) {
        return locationInUri(uri, text, variable.nameStart, variable.nameEnd);
    }

    return undefined;
}

function resolveImportUri(document: vscode.TextDocument, source: string): vscode.Uri | undefined {
    if (document.uri.scheme !== 'file' || source.startsWith('@')) {
        return undefined;
    }

    if (/^[A-Za-z]:[\\/]/.test(source)) {
        return vscode.Uri.file(source);
    }

    return vscode.Uri.joinPath(document.uri, '..', source);
}

function locationInUri(uri: vscode.Uri, text: string, start: number, end: number): vscode.Location {
    return new vscode.Location(uri, rangeInText(text, start, end));
}

function rangeInText(text: string, start: number, end: number): vscode.Range {
    const prefix = text.slice(0, start);
    const lines = prefix.split(/\r\n|\r|\n/);
    const startLine = lines.length - 1;
    const startCharacter = lines[lines.length - 1]!.length;
    const selected = text.slice(start, end);
    const selectedLines = selected.split(/\r\n|\r|\n/);

    let endLine = startLine;
    let endCharacter = startCharacter;
    if (selectedLines.length === 1) {
        endCharacter = startCharacter + selected.length;
    } else {
        endLine = startLine + selectedLines.length - 1;
        endCharacter = selectedLines[selectedLines.length - 1]!.length;
    }

    return new vscode.Range(startLine, startCharacter, endLine, endCharacter);
}

function isPublic(text: string, offset: number): boolean {
    const lineStart = Math.max(text.lastIndexOf('\n', offset - 1) + 1, 0);
    return /\bpub\s*$/.test(text.slice(lineStart, offset));
}
