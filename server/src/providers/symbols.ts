import * as vscode from 'vscode';
import { getDocumentModel } from '../analysis/document';
import type { DocumentModel } from '../analysis/model';
import { rangeFromSpan } from './context';

export class FleurDocumentSymbolProvider implements vscode.DocumentSymbolProvider {
    provideDocumentSymbols(document: vscode.TextDocument): vscode.DocumentSymbol[] {
        const model = getDocumentModel(document);
        const symbols: vscode.DocumentSymbol[] = [];

        for (const struct of model.structs.values()) {
            if (!struct.declared) {
                continue;
            }

            const symbol = new vscode.DocumentSymbol(
                struct.name,
                `struct with ${struct.fields.length} field${struct.fields.length === 1 ? '' : 's'}`,
                vscode.SymbolKind.Struct,
                rangeFromSpan(document, struct.start, struct.end),
                rangeFromSpan(document, struct.nameStart, struct.nameEnd)
            );

            for (const field of struct.fields) {
                const child = new vscode.DocumentSymbol(
                    field.name,
                    field.type ?? 'Any',
                    vscode.SymbolKind.Field,
                    rangeFromSpan(document, field.start, field.end),
                    rangeFromSpan(document, field.start, field.end)
                );
                symbol.children.push(child);
            }

            symbols.push(symbol);
        }

        for (const alias of model.typeAliases.values()) {
            symbols.push(
                new vscode.DocumentSymbol(
                    alias.name,
                    alias.types.join(' or '),
                    vscode.SymbolKind.Interface,
                    rangeFromSpan(document, alias.start, alias.end),
                    rangeFromSpan(document, alias.nameStart, alias.nameEnd)
                )
            );
        }

        for (const method of model.methods) {
            const label = `${method.structName}::${method.name}`;
            const detail = `${method.name}(${method.parameters.map(formatParameter).join(', ')})${
                method.returnType ? `: ${method.returnType}` : ''
            }`;
            const symbol = new vscode.DocumentSymbol(
                label,
                detail,
                vscode.SymbolKind.Method,
                rangeFromSpan(document, method.start, method.end),
                rangeFromSpan(document, method.nameStart, method.nameEnd)
            );
            symbols.push(symbol);
        }

        for (const func of model.functions) {
            if (func.name.startsWith('__lambda_')) {
                continue;
            }

            const detail = `${func.name}(${func.parameters.map(formatParameter).join(', ')})${
                func.returnType ? `: ${func.returnType}` : ''
            }`;
            const symbol = new vscode.DocumentSymbol(
                func.name,
                detail,
                func.kind === 'func' ? vscode.SymbolKind.Function : vscode.SymbolKind.Method,
                rangeFromSpan(document, func.start, func.end),
                rangeFromSpan(document, func.nameStart, func.nameEnd)
            );
            symbols.push(symbol);
        }

        for (const variable of model.variables) {
            if (variable.kind !== 'var' && variable.kind !== 'const') {
                continue;
            }
            if (isInsideCallable(model, variable.start)) {
                continue;
            }

            const detail = `${variable.kind}${variable.type ? `: ${variable.type}` : ''}`;
            symbols.push(
                new vscode.DocumentSymbol(
                    variable.name,
                    detail,
                    variable.kind === 'const' ? vscode.SymbolKind.Constant : vscode.SymbolKind.Variable,
                    rangeFromSpan(document, variable.start, variable.end),
                    rangeFromSpan(document, variable.nameStart, variable.nameEnd)
                )
            );
        }

        for (const imported of model.imports) {
            const label = imported.source.split(/[\\/]/).pop() ?? imported.source;
            symbols.push(
                new vscode.DocumentSymbol(
                    label,
                    `import [${imported.specifiers.join(', ')}]`,
                    vscode.SymbolKind.Namespace,
                    rangeFromSpan(document, imported.start, imported.end),
                    rangeFromSpan(document, imported.start, imported.start + 'import'.length)
                )
            );
        }

        return symbols;
    }
}

function isInsideCallable(model: DocumentModel, position: number): boolean {
    return (
        model.methods.some((entry) => position >= entry.bodyStart && position <= entry.bodyEnd) ||
        model.functions.some((entry) => position >= entry.bodyStart && position <= entry.bodyEnd)
    );
}

function formatParameter(parameter: { name: string; type?: string; optional: boolean; variadic: boolean }): string {
    return `${parameter.variadic ? '...' : ''}${parameter.name}${parameter.optional ? '?' : ''}${
        parameter.type ? `: ${parameter.type}` : ''
    }`;
}
