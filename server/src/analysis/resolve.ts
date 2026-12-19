import { BUILTIN_TYPES, MODULES, getModuleMethod } from '../data';
import { maskSource } from './mask';
import type { DocumentModel, FunctionInfo, MethodInfo, VariableInfo } from './model';

export type Receiver =
    | { kind: 'module'; path: string }
    | { kind: 'struct'; name: string; isTypeName: boolean }
    | { kind: 'builtin'; name: string; isTypeName: boolean }
    | { kind: 'map'; keys: string[] }
    | { kind: 'unknown' };

export function primaryType(type: string | undefined): string | undefined {
    if (!type) {
        return undefined;
    }

    const first = type.split('|')[0]?.split(/\s+or\s+/)[0]?.trim();
    if (!first || first === 'Any' || first === 'Unknown' || first === 'Never') {
        return undefined;
    }
    return first;
}

export function lookupVariable(model: DocumentModel, name: string, position: number): VariableInfo | undefined {
    let best: VariableInfo | undefined;

    for (const variable of model.variables) {
        if (variable.name !== name) {
            continue;
        }
        if (position < variable.scopeStart || position > variable.scopeEnd) {
            continue;
        }

        if (!best || (variable.scopeEnd - variable.scopeStart) < (best.scopeEnd - best.scopeStart)) {
            best = variable;
        }
    }

    return best;
}

export function enclosingMethod(model: DocumentModel, position: number): MethodInfo | undefined {
    let best: MethodInfo | undefined;

    for (const method of model.methods) {
        if (position >= method.bodyStart && position <= method.bodyEnd) {
            if (!best || (method.bodyEnd - method.bodyStart) < (best.bodyEnd - best.bodyStart)) {
                best = method;
            }
        }
    }

    return best;
}

export function enclosingStruct(model: DocumentModel, position: number): string | undefined {
    const method = enclosingMethod(model, position);
    if (method) {
        return method.structName;
    }

    for (const struct of model.structs.values()) {
        if (struct.declared && position >= struct.start && position <= struct.end) {
            return struct.name;
        }
    }

    return undefined;
}

export function receiverFromType(
    model: DocumentModel,
    type: string,
    isTypeName: boolean,
    variableName?: string,
    seen: Set<string> = new Set()
): Receiver {
    const primary = primaryType(type);
    if (!primary) {
        return { kind: 'unknown' };
    }

    if (primary === 'Map') {
        return { kind: 'map', keys: variableName ? model.mapKeys.get(variableName) ?? [] : [] };
    }

    const alias = model.typeAliases.get(primary);
    if (alias) {
        if (seen.has(primary)) {
            return { kind: 'unknown' };
        }
        seen.add(primary);

        for (const option of alias.types) {
            const candidate = receiverFromType(model, option, isTypeName, variableName, seen);
            if (candidate.kind !== 'unknown') {
                return candidate;
            }
        }

        return { kind: 'unknown' };
    }

    if (BUILTIN_TYPES[primary]) {
        return { kind: 'builtin', name: primary, isTypeName };
    }

    if (model.structs.has(primary)) {
        return { kind: 'struct', name: primary, isTypeName };
    }

    return { kind: 'unknown' };
}

export function resolveBase(model: DocumentModel, name: string, position: number): Receiver {
    if (name === 'this') {
        const struct = enclosingStruct(model, position);
        return struct ? { kind: 'struct', name: struct, isTypeName: false } : { kind: 'unknown' };
    }

    const variable = lookupVariable(model, name, position);
    if (variable?.inferredType) {
        return receiverFromType(model, variable.inferredType, false, variable.name);
    }

    if (model.structs.has(name)) {
        return { kind: 'struct', name, isTypeName: true };
    }

    if (BUILTIN_TYPES[name]) {
        return { kind: 'builtin', name, isTypeName: true };
    }

    if (MODULES[name]) {
        return { kind: 'module', path: name };
    }

    return { kind: 'unknown' };
}

interface Chain {
    identifiers: string[];
    operators: Array<'.' | '::'>;
}

function tokenizeChain(chain: string): Chain | undefined {
    const identifiers: string[] = [];
    const operators: Array<'.' | '::'> = [];
    const regex = /\s*(?:(::)|(\.)|([A-Za-z_][A-Za-z0-9_]*))\s*/g;
    let expectIdentifier = true;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(chain)) !== null) {
        if (match[0].length === 0) {
            break;
        }

        if (match[1] || match[2]) {
            if (expectIdentifier) {
                return undefined;
            }
            operators.push(match[1] ? '::' : '.');
            expectIdentifier = true;
        } else {
            if (!expectIdentifier) {
                return undefined;
            }
            identifiers.push(match[3]!);
            expectIdentifier = false;
        }
    }

    if (expectIdentifier || identifiers.length === 0 || operators.length !== identifiers.length - 1) {
        return undefined;
    }

    return { identifiers, operators };
}

export function resolveReceiver(model: DocumentModel, receiver: string, position: number): Receiver {
    let trimmed = receiver.trim();
    while (trimmed.startsWith('@')) {
        trimmed = trimmed.slice(1).trim();
    }
    if (trimmed === 'this') {
        return resolveBase(model, 'this', position);
    }

    const chain = tokenizeChain(trimmed);
    if (!chain) {
        return { kind: 'unknown' };
    }

    let current = resolveBase(model, chain.identifiers[0]!, position);
    let modulePath = current.kind === 'module' ? chain.identifiers[0]! : '';

    for (let index = 0; index < chain.operators.length; index++) {
        const operator = chain.operators[index]!;
        const name = chain.identifiers[index + 1]!;

        if (current.kind === 'module') {
            if (operator === '.') {
                const child = `${modulePath}.${name}`;
                if (MODULES[child]) {
                    modulePath = child;
                    current = { kind: 'module', path: child };
                    continue;
                }

                const property = MODULES[modulePath]?.properties.find((entry) => entry.name === name);
                return property ? receiverFromType(model, property.type, false) : { kind: 'unknown' };
            }

            const method = getModuleMethod(modulePath, name);
            return method ? receiverFromType(model, method.returnType, false) : { kind: 'unknown' };
        }

        if (current.kind === 'struct') {
            const structName = current.name;
            if (operator === '.') {
                const field = model.structs.get(structName)?.fields.find((entry) => entry.name === name);
                return field?.type ? receiverFromType(model, field.type, false) : { kind: 'unknown' };
            }

            if (name === 'new' && current.isTypeName) {
                return { kind: 'struct', name: structName, isTypeName: true };
            }

            const method = model.methods.find((entry) => entry.structName === structName && entry.name === name);
            if (!method) {
                return { kind: 'unknown' };
            }
            return method.returnType ? receiverFromType(model, method.returnType, false) : { kind: 'unknown' };
        }

        if (current.kind === 'builtin') {
            const spec = BUILTIN_TYPES[current.name];
            if (operator === '::') {
                const methods = current.isTypeName ? spec?.staticMethods : spec?.instanceMethods;
                const method = methods?.find((entry) => entry.name === name);
                return method ? receiverFromType(model, method.returnType, false) : { kind: 'unknown' };
            }

            const property = spec?.properties.find((entry) => entry.name === name);
            return property ? receiverFromType(model, property.type, false) : { kind: 'unknown' };
        }

        if (current.kind === 'map') {
            if (operator === '::') {
                const method = BUILTIN_TYPES.Map?.instanceMethods.find((entry) => entry.name === name);
                return method ? receiverFromType(model, method.returnType, false) : { kind: 'unknown' };
            }
            return { kind: 'unknown' };
        }

        return { kind: 'unknown' };
    }

    return current;
}

export function receiverTypeName(receiver: Receiver): string | undefined {
    switch (receiver.kind) {
        case 'module': return 'Struct';
        case 'struct': return receiver.name;
        case 'builtin': return receiver.name;
        case 'map': return 'Map';
        default: return undefined;
    }
}

export function findFunction(model: DocumentModel, name: string): FunctionInfo | undefined {
    return model.functions.find((entry) => entry.name === name);
}

export function inferExpressionType(
    expression: string,
    model: DocumentModel,
    position: number,
    depth = 0
): string | undefined {
    if (depth > 8) {
        return undefined;
    }

    let value = expression.trim();
    if (value.endsWith(';')) {
        value = value.slice(0, -1).trim();
    }
    if (!value) {
        return undefined;
    }

    while (value.startsWith('(') && value.endsWith(')')) {
        let depthCount = 0;
        let wraps = true;
        for (let index = 0; index < value.length; index++) {
            if (value[index] === '(') {
                depthCount++;
            } else if (value[index] === ')') {
                depthCount--;
                if (depthCount === 0 && index !== value.length - 1) {
                    wraps = false;
                    break;
                }
            }
        }
        if (!wraps) {
            break;
        }
        value = value.slice(1, -1).trim();
    }

    const masked = maskSource(value).masked;

    const coalesce = findTopLevelOperator(masked, ['??']);
    if (coalesce !== undefined) {
        const left = inferExpressionType(value.slice(0, coalesce), model, position, depth + 1);
        if (left && primaryType(left) && primaryType(left) !== 'Null') {
            return left;
        }
        return inferExpressionType(value.slice(coalesce + 2), model, position, depth + 1) ?? left;
    }

    // The clone operator returns a deep copy with the same type as its operand.
    if (value.startsWith('@')) {
        return inferExpressionType(value.slice(1), model, position, depth + 1);
    }

    if (/^"/.test(value)) {
        return 'String';
    }
    if (/^#\[/.test(value)) {
        return 'Set';
    }
    if (/^\[/.test(value)) {
        return 'Array';
    }
    if (/^\{/.test(value)) {
        return 'Map';
    }
    if (/^(?:true|false)$/.test(value)) {
        return 'Boolean';
    }
    if (/^null$/.test(value)) {
        return 'Null';
    }
    if (/^func\s*\(/.test(value)) {
        return 'Function';
    }
    if (/^proc\s*\(/.test(value)) {
        return 'Procedure';
    }
    if (hasTopLevelRange(value)) {
        return 'Range';
    }
    if (/^-?(?:\d+(?:_\d+)*(?:\.(?!\.)\d+(?:_\d+)*)?|\.\d+(?:_\d+)*)$/.test(value)) {
        return 'Number';
    }
    if (/^\s*not\b/.test(masked) || /\b(?:and|or|xor)\b/.test(masked)) {
        return 'Boolean';
    }
    if (findTopLevelOperator(masked, ['==', '!=', '<=', '>=', '<', '>']) !== undefined) {
        return 'Boolean';
    }

    const addition = findTopLevelOperator(masked, ['+']);
    if (addition !== undefined) {
        const left = inferExpressionType(value.slice(0, addition), model, position, depth + 1);
        const right = inferExpressionType(value.slice(addition + 1), model, position, depth + 1);
        if (left === 'String' || right === 'String') {
            return 'String';
        }
        // Arrays and sets concatenate with `+` into a new collection of the same type.
        if (left && right && primaryType(left) === primaryType(right) && (left === 'Array' || left === 'Set')) {
            return left;
        }
        return 'Number';
    }
    if (findTopLevelOperator(masked, ['-', '*', '/', '%', '^']) !== undefined) {
        return 'Number';
    }

    const structLiteral = /^([A-Za-z_][A-Za-z0-9_]*)\s*\{/.exec(value);
    if (structLiteral) {
        const name = structLiteral[1]!;
        if (model.structs.has(name) || BUILTIN_TYPES[name] || /^[A-Z]/.test(name)) {
            return name;
        }
    }

    const call = /^([A-Za-z_][A-Za-z0-9_]*(?:\s*(?:\.|::)\s*[A-Za-z_][A-Za-z0-9_]*)*)\s*::\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(value);
    if (call) {
        const receiver = resolveReceiver(model, call[1]!, position);
        const methodName = call[2]!;
        return primaryType(methodReturnType(model, receiver, methodName));
    }

    const functionCall = /^([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(value);
    if (functionCall) {
        const func = findFunction(model, functionCall[1]!);
        return primaryType(func?.returnType);
    }

    const indexed = /^([A-Za-z_][A-Za-z0-9_]*)\s*\[([\s\S]*)\]$/.exec(value);
    if (indexed) {
        const name = indexed[1]!;
        const variable = lookupVariable(model, name, position);
        const containerType = primaryType(variable?.inferredType);
        if (containerType === 'Map') {
            return undefined;
        }
        // `collection[range]` is slicing shorthand and returns the same collection type.
        if (hasTopLevelRange(indexed[2]!)) {
            return containerType;
        }
        return model.elementTypes.get(name);
    }

    const chain = /^([A-Za-z_][A-Za-z0-9_]*(?:\s*(?:\.|::)\s*[A-Za-z_][A-Za-z0-9_]*)*)$/.exec(value);
    if (chain) {
        const receiver = resolveReceiver(model, chain[1]!, position);
        const type = receiverTypeName(receiver);
        if (type) {
            return type;
        }
    }

    const identifier = /^([A-Za-z_][A-Za-z0-9_]*)$/.exec(value);
    if (identifier) {
        const name = identifier[1]!;
        const variable = lookupVariable(model, name, position);
        if (variable?.inferredType) {
            return primaryType(variable.inferredType);
        }
        if (model.structs.has(name) || BUILTIN_TYPES[name]) {
            return name;
        }
        if (MODULES[name]) {
            return 'Struct';
        }
    }

    return undefined;
}

function methodReturnType(model: DocumentModel, receiver: Receiver, name: string): string | undefined {
    switch (receiver.kind) {
        case 'module':
            return getModuleMethod(receiver.path, name)?.returnType;
        case 'struct':
            if (name === 'new') {
                return receiver.name;
            }
            return model.methods.find((entry) => entry.structName === receiver.name && entry.name === name)?.returnType;
        case 'builtin': {
            const spec = BUILTIN_TYPES[receiver.name];
            const methods = receiver.isTypeName ? spec?.staticMethods : spec?.instanceMethods;
            return methods?.find((entry) => entry.name === name)?.returnType;
        }
        case 'map':
            return BUILTIN_TYPES.Map?.instanceMethods.find((entry) => entry.name === name)?.returnType;
        default:
            return undefined;
    }
}

export function hasTopLevelRange(value: string): boolean {
    let depth = 0;

    for (let index = 0; index < value.length - 1; index++) {
        const char = value[index];

        if (char === '(' || char === '[' || char === '{') {
            depth++;
        } else if (char === ')' || char === ']' || char === '}') {
            depth = Math.max(0, depth - 1);
        } else if (char === '.' && value[index + 1] === '.' && depth === 0) {
            return true;
        }
    }

    return false;
}

/** Returns the index of the first top-level operator from `operators`, or undefined. */
export function findTopLevelOperator(masked: string, operators: string[]): number | undefined {
    let depth = 0;

    for (let index = 0; index < masked.length; index++) {
        const char = masked[index]!;

        if (char === '(' || char === '[' || char === '{') {
            depth++;
            continue;
        }
        if (char === ')' || char === ']' || char === '}') {
            depth = Math.max(0, depth - 1);
            continue;
        }
        if (depth !== 0) {
            continue;
        }

        for (const operator of operators) {
            if (!masked.startsWith(operator, index)) {
                continue;
            }

            const after = masked[index + operator.length] ?? '';
            if (after === '=' && !operator.endsWith('=')) {
                continue;
            }
            if (operator === '-' && after === '>') {
                continue;
            }

            return index;
        }
    }

    return undefined;
}
