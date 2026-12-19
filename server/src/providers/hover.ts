import * as vscode from 'vscode';
import {
    BUILTIN_TYPES,
    KEYWORD_DOCS,
    MODULES,
    TYPE_DOCS,
    type MemberSpec
} from '../data';
import { type DocumentModel, type MethodInfo } from '../analysis/model';
import { getDocumentModel } from '../analysis/document';
import {
    enclosingMethod,
    enclosingStruct,
    findFunction,
    lookupVariable,
    primaryType,
    receiverTypeName,
    resolveReceiver,
    type Receiver
} from '../analysis/resolve';
import { getMemberContext, isCodePosition } from './context';

export class FleurHoverProvider implements vscode.HoverProvider {
    provideHover(
        document: vscode.TextDocument,
        position: vscode.Position
    ): vscode.Hover | undefined {
        const model = getDocumentModel(document);
        const offset = document.offsetAt(position);
        if (!isCodePosition(model, offset)) {
            return undefined;
        }

        const wordRange = document.getWordRangeAtPosition(position, /[A-Za-z_][A-Za-z0-9_]*/);
        if (!wordRange) {
            return undefined;
        }

        const word = document.getText(wordRange);
        const member = getMemberContext(document, position, model);

        if (member) {
            const receiver = resolveReceiver(model, member.receiver, offset);
            const markdown = memberHover(model, receiver, member.operator, word);
            return markdown ? new vscode.Hover(markdown, wordRange) : undefined;
        }

        const markdown = simpleHover(model, offset, word);
        return markdown ? new vscode.Hover(markdown, wordRange) : undefined;
    }
}

function simpleHover(model: DocumentModel, offset: number, word: string): vscode.MarkdownString | undefined {
    if (word === 'this') {
        const struct = enclosingStruct(model, offset);
        if (!struct) {
            return undefined;
        }
        const markdown = new vscode.MarkdownString();
        markdown.appendCodeblock(`this: ${struct}`, 'flr');
        markdown.appendMarkdown(`The current \`${struct}\` instance.`);
        return markdown;
    }

    const variable = lookupVariable(model, word, offset);
    if (variable) {
        const markdown = new vscode.MarkdownString();
        markdown.appendCodeblock(
            `${variable.kind === 'param' ? 'param' : variable.kind} ${variable.name}${variable.type ? `: ${variable.type}` : variable.inferredType ? `: ${variable.inferredType}` : ''}`,
            'flr'
        );
        if (variable.initializer) {
            markdown.appendMarkdown(`Initialized with \`${variable.initializer}\`.`);
        } else if (variable.kind === 'param') {
            markdown.appendMarkdown('Function or method parameter.');
        } else if (variable.kind === 'loop') {
            markdown.appendMarkdown('Loop variable.');
        } else if (variable.kind === 'catch') {
            markdown.appendMarkdown('Caught error value.');
        }
        return markdown;
    }

    const func = findFunction(model, word);
    if (func) {
        const markdown = new vscode.MarkdownString();
        markdown.appendCodeblock(
            `${func.kind} ${func.name}(${func.parameters.map(formatParameter).join(', ')})${func.returnType ? `: ${func.returnType}` : ''}`,
            'flr'
        );
        markdown.appendMarkdown('Declared in this file.');
        return markdown;
    }

    const struct = model.structs.get(word);
    if (struct?.declared) {
        const markdown = new vscode.MarkdownString();
        markdown.appendCodeblock(
            `struct ${struct.name} {\n${struct.fields.map((field) => `    ${field.name}${field.type ? `: ${field.type}` : ''}`).join(',\n')}\n}`,
            'flr'
        );
        const methods = model.methods.filter((entry) => entry.structName === struct.name);
        if (methods.length > 0) {
            markdown.appendMarkdown(`Methods: ${methods.map((entry) => `\`${entry.name}\``).join(', ')}`);
        }
        return markdown;
    }

    const alias = model.typeAliases.get(word);
    if (alias) {
        const markdown = new vscode.MarkdownString();
        markdown.appendCodeblock(`type ${alias.name} = ${alias.types.join(' or ')}`, 'flr');
        markdown.appendMarkdown('Type alias declared in this file.');
        return markdown;
    }

    const moduleSpec = MODULES[word];
    if (moduleSpec && !word.includes('.')) {
        const markdown = new vscode.MarkdownString();
        markdown.appendMarkdown(`**${word}** — standard library module.\n\n${moduleSpec.description}`);
        if (moduleSpec.properties.length > 0) {
            markdown.appendMarkdown(`\n\nProperties: ${moduleSpec.properties.map((entry) => `\`${entry.name}\``).join(', ')}`);
        }
        if (moduleSpec.methods.length > 0) {
            markdown.appendMarkdown(`\n\nMethods: ${moduleSpec.methods.map((entry) => `\`${entry.name}\``).join(', ')}`);
        }
        return markdown;
    }

    const builtin = BUILTIN_TYPES[word];
    if (builtin) {
        const markdown = new vscode.MarkdownString();
        markdown.appendMarkdown(`**${word}** — built-in type.\n\n${builtin.description}`);
        const methods = builtin.staticMethods.length + builtin.instanceMethods.length;
        if (methods > 0) {
            markdown.appendMarkdown(`\n\nMethods: ${[...builtin.staticMethods, ...builtin.instanceMethods].map((entry) => `\`${entry.name}\``).join(', ')}`);
        }
        return markdown;
    }

    if (KEYWORD_DOCS[word]) {
        const markdown = new vscode.MarkdownString();
        markdown.appendMarkdown(`**${word}** — ${KEYWORD_DOCS[word]}`);
        if (TYPE_DOCS[word]) {
            markdown.appendMarkdown(`\n\n${TYPE_DOCS[word]}`);
        }
        return markdown;
    }

    if (TYPE_DOCS[word]) {
        return new vscode.MarkdownString(TYPE_DOCS[word]);
    }

    for (const imported of model.imports) {
        if (imported.specifiers.includes(word)) {
            const markdown = new vscode.MarkdownString();
            markdown.appendCodeblock(`import [${word}] in "${imported.source}";`, 'flr');
            markdown.appendMarkdown('Imported symbol.');
            return markdown;
        }
    }

    return undefined;
}

function memberHover(
    model: DocumentModel,
    receiver: Receiver,
    operator: '.' | '::',
    word: string
): vscode.MarkdownString | undefined {
    if (operator === '::') {
        const specs = methodsForReceiver(model, receiver, word);
        if (!specs || specs.length === 0) {
            return undefined;
        }

        const owner = receiverName(receiver);
        const markdown = new vscode.MarkdownString();
        for (const spec of specs) {
            markdown.appendCodeblock(`${owner}::${spec.signature}`, 'flr');
        }
        markdown.appendMarkdown(specs[0]!.description);
        if (specs[0]!.isStatic) {
            markdown.appendMarkdown('\n\n*Static method.*');
        }
        return markdown;
    }

    switch (receiver.kind) {
        case 'module': {
            const childPath = `${receiver.path}.${word}`;
            if (MODULES[childPath]) {
                const markdown = new vscode.MarkdownString();
                markdown.appendCodeblock(`${childPath}: Struct`, 'flr');
                markdown.appendMarkdown(MODULES[childPath]!.description);
                return markdown;
            }
            const property = MODULES[receiver.path]?.properties.find((entry) => entry.name === word);
            if (!property) {
                return undefined;
            }
            const markdown = new vscode.MarkdownString();
            markdown.appendCodeblock(`${receiver.path}.${property.name}: ${property.type}`, 'flr');
            markdown.appendMarkdown(property.description);
            return markdown;
        }

        case 'struct': {
            if (receiver.isTypeName) {
                return undefined;
            }
            const field = model.structs.get(receiver.name)?.fields.find((entry) => entry.name === word);
            if (!field) {
                return undefined;
            }
            const markdown = new vscode.MarkdownString();
            markdown.appendCodeblock(`${receiver.name}.${field.name}: ${field.type ?? 'Any'}`, 'flr');
            markdown.appendMarkdown(`Field of \`${receiver.name}\`.`);
            return markdown;
        }

        case 'builtin': {
            const property = BUILTIN_TYPES[receiver.name]?.properties.find((entry) => entry.name === word);
            if (!property) {
                return undefined;
            }
            const markdown = new vscode.MarkdownString();
            markdown.appendCodeblock(`${receiver.name}.${property.name}: ${property.type}`, 'flr');
            markdown.appendMarkdown(property.description);
            return markdown;
        }

        case 'map': {
            if (!receiver.keys.includes(word)) {
                return undefined;
            }
            const markdown = new vscode.MarkdownString();
            markdown.appendCodeblock(`Map key "${word}"`, 'flr');
            markdown.appendMarkdown('Key inferred from a map literal or assignment.');
            return markdown;
        }

        default:
            return undefined;
    }
}

function methodsForReceiver(model: DocumentModel, receiver: Receiver, name: string): MemberSpec[] | undefined {
    switch (receiver.kind) {
        case 'module':
            return MODULES[receiver.path]?.methods.filter((entry) => entry.name === name);

        case 'struct': {
            if (receiver.isTypeName && name !== 'new') {
                return undefined;
            }
            return model.methods
                .filter((entry) => entry.structName === receiver.name && entry.name === name && entry.isStatic === (receiver.isTypeName && name === 'new'))
                .map((entry) => methodSpecFromInfo(entry, receiver.name));
        }

        case 'builtin': {
            const spec = BUILTIN_TYPES[receiver.name];
            const methods = receiver.isTypeName ? spec?.staticMethods : spec?.instanceMethods;
            return methods?.filter((entry) => entry.name === name);
        }

        case 'map':
            return BUILTIN_TYPES.Map?.instanceMethods.filter((entry) => entry.name === name);

        default:
            return undefined;
    }
}

function methodSpecFromInfo(method: MethodInfo, owner: string): MemberSpec {
    return {
        name: method.name,
        signature: `${method.name}(${method.parameters.map(formatParameter).join(', ')})${method.returnType ? `: ${method.returnType}` : ''}`,
        returnType: method.returnType ?? owner,
        description: method.isStatic ? 'Constructor declared in this file.' : `Instance method of ${owner}.`,
        isStatic: method.isStatic,
        parameters: method.parameters.map((parameter) => ({
            name: parameter.name,
            type: parameter.type,
            optional: parameter.optional,
            variadic: parameter.variadic
        }))
    };
}

function receiverName(receiver: Receiver): string {
    switch (receiver.kind) {
        case 'module': return receiver.path;
        case 'struct': return receiver.name;
        case 'builtin': return receiver.name;
        case 'map': return 'Map';
        default: return '';
    }
}

function formatParameter(parameter: { name: string; type?: string; optional: boolean; variadic: boolean }): string {
    return `${parameter.variadic ? '...' : ''}${parameter.name}${parameter.optional ? '?' : ''}${parameter.type ? `: ${parameter.type}` : ''}`;
}
