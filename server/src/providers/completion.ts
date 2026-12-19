import * as vscode from 'vscode';
import {
    BUILTIN_TYPES,
    BUILTIN_TYPE_NAMES,
    CONSTANTS,
    KEYWORDS,
    KEYWORD_DOCS,
    MODULES,
    MODULE_NAMES,
    TYPE_DOCS,
    type MemberSpec,
    type PropertySpec
} from '../data';
import { type DocumentModel } from '../analysis/model';
import { getDocumentModel } from '../analysis/document';
import { enclosingMethod, resolveReceiver, type Receiver } from '../analysis/resolve';
import {
    getMemberContext,
    isCodePosition,
    memberInsertText,
    type MemberContext
} from './context';

export class FleurCompletionProvider implements vscode.CompletionItemProvider {
    provideCompletionItems(
        document: vscode.TextDocument,
        position: vscode.Position
    ): vscode.CompletionItem[] | undefined {
        const model = getDocumentModel(document);
        const offset = document.offsetAt(position);

        if (!isCodePosition(model, offset)) {
            return undefined;
        }

        const member = getMemberContext(document, position, model);
        if (member) {
            return this.provideMemberItems(model, offset, member);
        }

        const linePrefix = document.lineAt(position).text.slice(0, position.character);

        // After a type annotation colon only types make sense, so avoid
        // offering variables and keywords there.
        if (isTypePosition(model, offset, linePrefix)) {
            return this.typeItems(model);
        }

        // Trigger characters also fire for the first ':' of '::' and for a
        // trailing '.', where a member completion is expected instead.
        if (/(?:\.|:)$/.test(linePrefix)) {
            return undefined;
        }

        return this.provideGeneralItems(model, offset);
    }

    private typeItems(model: DocumentModel): vscode.CompletionItem[] {
        const items: vscode.CompletionItem[] = [];

        for (const typeName of BUILTIN_TYPE_NAMES) {
            const item = new vscode.CompletionItem(typeName, vscode.CompletionItemKind.Class);
            item.detail = 'Built-in type';
            item.documentation = new vscode.MarkdownString(TYPE_DOCS[typeName] ?? '');
            item.sortText = `0_${typeName}`;
            items.push(item);
        }

        for (const struct of model.structs.values()) {
            if (!struct.declared) {
                continue;
            }
            const item = new vscode.CompletionItem(struct.name, vscode.CompletionItemKind.Struct);
            item.detail = 'Struct declared in this file';
            item.documentation = new vscode.MarkdownString(
                struct.fields.length > 0
                    ? `Fields: ${struct.fields.map((field) => `\`${field.name}\``).join(', ')}`
                    : 'Struct declared in this file.'
            );
            item.sortText = `1_${struct.name}`;
            items.push(item);
        }

        for (const alias of model.typeAliases.values()) {
            const item = new vscode.CompletionItem(alias.name, vscode.CompletionItemKind.Interface);
            item.detail = `type ${alias.name} = ${alias.types.join(' or ')}`;
            item.documentation = new vscode.MarkdownString('Type alias declared in this file.');
            item.sortText = `1_${alias.name}`;
            items.push(item);
        }

        return items;
    }

    private provideGeneralItems(model: DocumentModel, offset: number): vscode.CompletionItem[] {
        const items: vscode.CompletionItem[] = [];
        const seen = new Set<string>();

        const add = (item: vscode.CompletionItem, sortText: string): void => {
            const label = typeof item.label === 'string' ? item.label : item.label.label;
            if (seen.has(label)) {
                return;
            }
            seen.add(label);
            item.sortText = sortText;
            items.push(item);
        };

        const variables = model.variables
            .filter((variable) => offset >= variable.scopeStart && offset <= variable.scopeEnd)
            .sort((a, b) => (a.scopeEnd - a.scopeStart) - (b.scopeEnd - b.scopeStart));

        for (const variable of variables) {
            const item = new vscode.CompletionItem(variable.name, vscode.CompletionItemKind.Variable);
            item.detail = variable.inferredType
                ? `${variable.kind === 'param' ? 'param' : variable.kind}: ${variable.inferredType}`
                : variable.kind;
            if (variable.initializer) {
                item.documentation = new vscode.MarkdownString(`Initialized with \`${variable.initializer}\``);
            }
            add(item, '6');
        }

        for (const func of model.functions) {
            const item = new vscode.CompletionItem(func.name, vscode.CompletionItemKind.Function);
            item.detail = `${func.kind} ${func.name}(${func.parameters.map(formatParameter).join(', ')})${func.returnType ? `: ${func.returnType}` : ''}`;
            item.insertText = memberInsertText(func.name, func.parameters);
            item.documentation = new vscode.MarkdownString(`Declared in this file.`);
            add(item, '5');
        }

        for (const struct of model.structs.values()) {
            if (!struct.declared) {
                continue;
            }
            const item = new vscode.CompletionItem(struct.name, vscode.CompletionItemKind.Struct);
            item.detail = `struct ${struct.name}`;
            item.documentation = new vscode.MarkdownString(
                struct.fields.length > 0
                    ? `Fields: ${struct.fields.map((field) => `\`${field.name}\``).join(', ')}`
                    : 'Struct declared in this file.'
            );
            add(item, '4');
        }

        for (const alias of model.typeAliases.values()) {
            const item = new vscode.CompletionItem(alias.name, vscode.CompletionItemKind.Interface);
            item.detail = `type ${alias.name} = ${alias.types.join(' or ')}`;
            item.documentation = new vscode.MarkdownString('Type alias declared in this file.');
            add(item, '4');
        }

        for (const moduleName of MODULE_NAMES) {
            const item = new vscode.CompletionItem(moduleName, vscode.CompletionItemKind.Module);
            item.detail = 'Standard library module';
            item.documentation = new vscode.MarkdownString(MODULES[moduleName]?.description ?? '');
            add(item, '3');
        }

        for (const typeName of BUILTIN_TYPE_NAMES) {
            const item = new vscode.CompletionItem(typeName, vscode.CompletionItemKind.Class);
            item.detail = 'Built-in type';
            item.documentation = new vscode.MarkdownString(TYPE_DOCS[typeName] ?? '');
            add(item, '2');
        }

        for (const keyword of KEYWORDS) {
            const item = new vscode.CompletionItem(keyword, vscode.CompletionItemKind.Keyword);
            item.documentation = new vscode.MarkdownString(KEYWORD_DOCS[keyword] ?? '');
            add(item, '1');
        }

        for (const constant of CONSTANTS) {
            const item = new vscode.CompletionItem(constant, vscode.CompletionItemKind.Constant);
            item.documentation = new vscode.MarkdownString(KEYWORD_DOCS[constant] ?? '');
            add(item, '7');
        }

        for (const imported of model.imports) {
            for (const specifier of imported.specifiers) {
                const item = new vscode.CompletionItem(specifier, vscode.CompletionItemKind.Reference);
                item.detail = `imported from "${imported.source}"`;
                add(item, '8');
            }
        }

        if (enclosingMethod(model, offset)) {
            const item = new vscode.CompletionItem('this', vscode.CompletionItemKind.Variable);
            item.detail = 'Current struct instance';
            add(item, '0');
        }

        return items;
    }

    private provideMemberItems(
        model: DocumentModel,
        offset: number,
        member: MemberContext
    ): vscode.CompletionItem[] | undefined {
        const receiver = resolveReceiver(model, member.receiver, offset);
        if (receiver.kind === 'unknown') {
            return undefined;
        }

        if (member.operator === '::') {
            return this.methodItems(model, receiver);
        }

        return this.propertyItems(model, receiver);
    }

    private methodItems(model: DocumentModel, receiver: Receiver): vscode.CompletionItem[] | undefined {
        const items: vscode.CompletionItem[] = [];
        const seen = new Set<string>();

        const addMethod = (spec: MemberSpec, owner: string): void => {
            if (seen.has(spec.name)) {
                return;
            }
            seen.add(spec.name);

            const item = new vscode.CompletionItem(spec.name, vscode.CompletionItemKind.Method);
            item.detail = `${owner}::${spec.signature}`;
            item.insertText = memberInsertText(spec.name, spec.parameters);
            item.documentation = methodDocumentation(owner, spec);
            item.sortText = spec.isStatic ? `0_${spec.name}` : `1_${spec.name}`;
            items.push(item);
        };

        switch (receiver.kind) {
            case 'module':
                for (const spec of MODULES[receiver.path]?.methods ?? []) {
                    addMethod(spec, receiver.path);
                }
                break;

            case 'struct': {
                const struct = model.structs.get(receiver.name);
                const methods = model.methods.filter((entry) => entry.structName === receiver.name);
                if (receiver.isTypeName) {
                    for (const method of methods.filter((entry) => entry.isStatic)) {
                        addMethod(
                            {
                                name: method.name,
                                signature: `${method.name}(${method.parameters.map(formatParameter).join(', ')})${method.returnType ? `: ${method.returnType}` : ''}`,
                                returnType: method.returnType ?? receiver.name,
                                description: 'Constructor declared in this file.',
                                isStatic: true,
                                parameters: method.parameters.map((parameter) => ({
                                    name: parameter.name,
                                    type: parameter.type,
                                    optional: parameter.optional,
                                    variadic: parameter.variadic
                                }))
                            },
                            receiver.name
                        );
                    }
                } else {
                    for (const method of methods.filter((entry) => !entry.isStatic)) {
                        addMethod(
                            {
                                name: method.name,
                                signature: `${method.name}(${method.parameters.map(formatParameter).join(', ')})${method.returnType ? `: ${method.returnType}` : ''}`,
                                returnType: method.returnType ?? 'Any',
                                description: `Instance method of ${receiver.name}.`,
                                isStatic: false,
                                parameters: method.parameters.map((parameter) => ({
                                    name: parameter.name,
                                    type: parameter.type,
                                    optional: parameter.optional,
                                    variadic: parameter.variadic
                                }))
                            },
                            receiver.name
                        );
                    }
                }
                if (struct && methods.length === 0) {
                    return undefined;
                }
                break;
            }

            case 'builtin': {
                const spec = BUILTIN_TYPES[receiver.name];
                const methods = receiver.isTypeName ? spec?.staticMethods : spec?.instanceMethods;
                for (const method of methods ?? []) {
                    addMethod(method, receiver.name);
                }
                break;
            }

            case 'map':
                for (const method of BUILTIN_TYPES.Map?.instanceMethods ?? []) {
                    addMethod(method, 'Map');
                }
                break;
        }

        return items.length > 0 ? items : undefined;
    }

    private propertyItems(model: DocumentModel, receiver: Receiver): vscode.CompletionItem[] | undefined {
        const items: vscode.CompletionItem[] = [];
        const seen = new Set<string>();

        const addProperty = (spec: PropertySpec, owner: string, kind: vscode.CompletionItemKind): void => {
            if (seen.has(spec.name)) {
                return;
            }
            seen.add(spec.name);

            const item = new vscode.CompletionItem(spec.name, kind);
            item.detail = `${owner}.${spec.name}: ${spec.type}`;
            item.documentation = propertyDocumentation(owner, spec);
            item.sortText = `0_${spec.name}`;
            items.push(item);
        };

        switch (receiver.kind) {
            case 'module': {
                const moduleSpec = MODULES[receiver.path];
                for (const property of moduleSpec?.properties ?? []) {
                    addProperty(property, receiver.path, vscode.CompletionItemKind.Property);
                }
                for (const substruct of moduleSpec?.substructs ?? []) {
                    if (seen.has(substruct)) {
                        continue;
                    }
                    seen.add(substruct);
                    const item = new vscode.CompletionItem(substruct, vscode.CompletionItemKind.Module);
                    item.detail = `${receiver.path}.${substruct}: Struct`;
                    item.documentation = new vscode.MarkdownString(
                        MODULES[`${receiver.path}.${substruct}`]?.description ?? 'Sub-struct.'
                    );
                    item.sortText = `1_${substruct}`;
                    items.push(item);
                }
                break;
            }

            case 'struct': {
                if (receiver.isTypeName) {
                    return undefined;
                }
                const struct = model.structs.get(receiver.name);
                for (const field of struct?.fields ?? []) {
                    addProperty(
                        {
                            name: field.name,
                            type: field.type ?? 'Any',
                            description: `Field of ${receiver.name}.`
                        },
                        receiver.name,
                        vscode.CompletionItemKind.Field
                    );
                }
                break;
            }

            case 'builtin': {
                const spec = BUILTIN_TYPES[receiver.name];
                for (const property of spec?.properties ?? []) {
                    addProperty(property, receiver.name, vscode.CompletionItemKind.Property);
                }
                break;
            }

            case 'map': {
                for (const key of receiver.keys) {
                    if (seen.has(key)) {
                        continue;
                    }
                    seen.add(key);
                    const item = new vscode.CompletionItem(key, vscode.CompletionItemKind.Field);
                    item.detail = `Map key "${key}"`;
                    item.documentation = new vscode.MarkdownString(`Key inferred from a map literal or assignment.`);
                    item.sortText = `0_${key}`;
                    items.push(item);
                }
                break;
            }
        }

        return items.length > 0 ? items : undefined;
    }
}

function formatParameter(parameter: { name: string; type?: string; optional: boolean; variadic: boolean }): string {
    return `${parameter.variadic ? '...' : ''}${parameter.name}${parameter.optional ? '?' : ''}${parameter.type ? `: ${parameter.type}` : ''}`;
}

/**
 * Returns true when the cursor sits right after a type annotation, where only
 * type names are valid completions.
 */
function isTypePosition(model: DocumentModel, offset: number, linePrefix: string): boolean {
    const annotation = /:\s*(?:[A-Za-z_][A-Za-z0-9_]*\s+or\s*)?$/;
    if (!annotation.test(linePrefix)) {
        return false;
    }

    for (const struct of model.structs.values()) {
        if (struct.declared && offset >= struct.start && offset <= struct.end) {
            return /^\s*(?:pub\s+)?[A-Za-z_][A-Za-z0-9_]*\s*:/.test(linePrefix);
        }
    }

    if (/^\s*(?:pub\s+)?(?:var|const)\s+[A-Za-z_][A-Za-z0-9_]*\s*:/.test(linePrefix)) {
        return true;
    }

    // Right-hand side of a type alias declaration.
    if (/^\s*(?:pub\s+)?type\s+[A-Za-z_][A-Za-z0-9_]*\s*=\s*(?:[A-Za-z_][A-Za-z0-9_]*\s+or\s*)?$/.test(linePrefix)) {
        return true;
    }

    // Parameter type inside a function or method signature, including
    // signatures that are still being typed and do not parse yet.
    if (insideSignatureParens(model, offset)) {
        return /(?:[A-Za-z_][A-Za-z0-9_]*)\s*:/.test(linePrefix);
    }

    // Return type of a complete or partially typed signature.
    return /^\s*(?:pub\s+)?(?:func|proc)\s+[A-Za-z_][A-Za-z0-9_]*\s*\([^)]*\)\s*:\s*$/.test(linePrefix)
        || /^\s*[A-Za-z_][A-Za-z0-9_]*::[A-Za-z_][A-Za-z0-9_]*\s*\([^)]*\)\s*:\s*$/.test(linePrefix);
}

/** Returns true when the offset is inside the parameter list of a declaration. */
function insideSignatureParens(model: DocumentModel, offset: number): boolean {
    const masked = model.mask.masked;
    let depth = 0;

    for (let index = offset - 1; index >= 0; index--) {
        const char = masked[index];

        if (char === ')') {
            depth++;
        } else if (char === '(') {
            if (depth > 0) {
                depth--;
                continue;
            }

            const before = masked.slice(0, index);
            return /(?:\b(?:func|proc)\s+[A-Za-z_][A-Za-z0-9_]*|[A-Za-z_][A-Za-z0-9_]*::[A-Za-z_][A-Za-z0-9_]*)\s*$/.test(before);
        }
    }

    return false;
}

function methodDocumentation(owner: string, spec: MemberSpec): vscode.MarkdownString {
    const markdown = new vscode.MarkdownString();
    markdown.appendCodeblock(`${owner}::${spec.signature}`, 'flr');
    markdown.appendMarkdown(spec.description);
    if (spec.isStatic) {
        markdown.appendMarkdown('\n\n*Static method.*');
    }
    return markdown;
}

function propertyDocumentation(owner: string, spec: PropertySpec): vscode.MarkdownString {
    const markdown = new vscode.MarkdownString();
    markdown.appendCodeblock(`${owner}.${spec.name}: ${spec.type}`, 'flr');
    markdown.appendMarkdown(spec.description);
    return markdown;
}
