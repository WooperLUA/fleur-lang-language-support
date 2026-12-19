import {
    findExpressionEnd,
    findMatching,
    findStatementEnd,
    maskSource,
    splitTopLevel,
    type MaskResult
} from './mask';
import {
    findTopLevelOperator,
    hasTopLevelRange,
    primaryType,
    inferExpressionType,
    lookupVariable
} from './resolve';

export interface ParameterInfo {
    name: string;
    type?: string;
    optional: boolean;
    variadic: boolean;
    start: number;
    end: number;
}

export interface FieldInfo {
    name: string;
    type?: string;
    start: number;
    end: number;
}

export interface MethodInfo {
    structName: string;
    name: string;
    parameters: ParameterInfo[];
    returnType?: string;
    bodyStart: number;
    bodyEnd: number;
    isStatic: boolean;
    start: number;
    end: number;
    nameStart: number;
    nameEnd: number;
}

export interface FunctionInfo {
    kind: 'func' | 'proc';
    name: string;
    parameters: ParameterInfo[];
    returnType?: string;
    bodyStart: number;
    bodyEnd: number;
    start: number;
    end: number;
    nameStart: number;
    nameEnd: number;
}

export type VariableKind = 'var' | 'const' | 'param' | 'loop' | 'catch';

export interface VariableInfo {
    name: string;
    kind: VariableKind;
    type?: string;
    inferredType?: string;
    initializer?: string;
    scopeStart: number;
    scopeEnd: number;
    start: number;
    end: number;
    nameStart: number;
    nameEnd: number;
}

export interface StructInfo {
    name: string;
    fields: FieldInfo[];
    start: number;
    end: number;
    nameStart: number;
    nameEnd: number;
    declared: boolean;
}

export interface TypeAliasInfo {
    name: string;
    types: string[];
    isPub: boolean;
    start: number;
    end: number;
    nameStart: number;
    nameEnd: number;
}

export interface ImportInfo {
    specifiers: string[];
    source: string;
    start: number;
    end: number;
    sourceStart: number;
    sourceEnd: number;
}

export interface DocumentModel {
    text: string;
    mask: MaskResult;
    structs: Map<string, StructInfo>;
    typeAliases: Map<string, TypeAliasInfo>;
    methods: MethodInfo[];
    functions: FunctionInfo[];
    variables: VariableInfo[];
    imports: ImportInfo[];
    varTypes: Map<string, string>;
    mapKeys: Map<string, string[]>;
    elementTypes: Map<string, string>;
}

export function parseDocument(text: string): DocumentModel {
    const model: DocumentModel = {
        text,
        mask: maskSource(text),
        structs: new Map(),
        typeAliases: new Map(),
        methods: [],
        functions: [],
        variables: [],
        imports: [],
        varTypes: new Map(),
        mapKeys: new Map(),
        elementTypes: new Map()
    };

    parseStructs(model);
    parseTypeAliases(model);
    parseMethods(model);
    parseFunctions(model);
    parseVariables(model);
    parseImports(model);
    addParameters(model);
    addLoopVariables(model);
    addCatchVariables(model);
    finalizeTypes(model);

    return model;
}

function parseParameters(masked: string, baseOffset: number): ParameterInfo[] {
    const parameters: ParameterInfo[] = [];

    for (const segment of splitTopLevel(masked, ',')) {
        if (!segment.text.trim()) {
            continue;
        }

        const match = /^\s*(\.\.\.)?([A-Za-z_][A-Za-z0-9_]*)\s*(?::\s*([A-Za-z_][A-Za-z0-9_]*(?:\s+or\s+[A-Za-z_][A-Za-z0-9_]*)*))?\s*(=)?/.exec(segment.text);
        if (!match) {
            continue;
        }

        const name = match[2]!;
        const nameStart = baseOffset + segment.start + match[0].indexOf(name);

        parameters.push({
            name,
            type: match[3]?.trim(),
            optional: Boolean(match[4]),
            variadic: Boolean(match[1]),
            start: nameStart,
            end: nameStart + name.length
        });
    }

    return parameters;
}

function parseStructs(model: DocumentModel): void {
    const { masked } = model.mask;
    const regex = /\bstruct\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/g;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(masked)) !== null) {
        const name = match[1]!;
        const open = match.index + match[0].lastIndexOf('{');
        const close = findMatching(masked, open);
        const bodyStart = open + 1;
        const bodyEnd = close === -1 ? model.text.length : close;
        const fields: FieldInfo[] = [];

        for (const segment of splitTopLevel(masked.slice(bodyStart, bodyEnd), ',')) {
            const fieldMatch = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*(?::\s*([A-Za-z_][A-Za-z0-9_]*(?:\s+or\s+[A-Za-z_][A-Za-z0-9_]*)*))?/.exec(segment.text);
            if (!fieldMatch) {
                continue;
            }

            const fieldName = fieldMatch[1]!;
            const nameStart = bodyStart + segment.start + fieldMatch[0].indexOf(fieldName);
            fields.push({
                name: fieldName,
                type: fieldMatch[2]?.trim(),
                start: nameStart,
                end: nameStart + fieldName.length
            });
        }

        const nameStart = match.index + match[0].indexOf(name);
        model.structs.set(name, {
            name,
            fields,
            start: match.index,
            end: close === -1 ? model.text.length : close + 1,
            nameStart,
            nameEnd: nameStart + name.length,
            declared: true
        });

        if (close !== -1) {
            regex.lastIndex = close + 1;
        }
    }
}

function parseTypeAliases(model: DocumentModel): void {
    const { masked } = model.mask;
    const regex = /(^|[;{}\n])[ \t]*(?:pub\s+)?type\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([^;]+);/g;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(masked)) !== null) {
        const name = match[2]!;
        const types = match[3]!
            .split(/\s+or\s+/)
            .map((entry) => entry.trim())
            .filter(Boolean);
        if (types.length === 0) {
            continue;
        }

        const keywordIndex = match[0].indexOf('type');
        const nameIndex = match[0].indexOf(name, keywordIndex + 'type'.length);
        const start = match.index + (match[1]?.length ?? 0);
        const nameStart = match.index + nameIndex;
        const end = match.index + match[0].length;

        model.typeAliases.set(name, {
            name,
            types,
            isPub: /\bpub\s+type\b/.test(match[0]),
            start,
            end,
            nameStart,
            nameEnd: nameStart + name.length
        });
    }
}

function parseMethods(model: DocumentModel): void {
    const { masked } = model.mask;
    const regex = /(^|\n)[ \t]*(?:pub\s+)?([A-Za-z_][A-Za-z0-9_]*)::([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(masked)) !== null) {
        const structName = match[2]!;
        const methodName = match[3]!;
        const openParen = match.index + match[0].lastIndexOf('(');
        const closeParen = findMatching(masked, openParen);
        if (closeParen === -1) {
            continue;
        }

        let cursor = closeParen + 1;
        while (/\s/.test(masked[cursor] ?? '')) {
            cursor++;
        }

        let returnType: string | undefined;
        if (masked[cursor] === ':') {
            const typeMatch = /^:\s*([A-Za-z_][A-Za-z0-9_]*(?:\s+or\s+[A-Za-z_][A-Za-z0-9_]*)*)/.exec(masked.slice(cursor));
            if (typeMatch) {
                returnType = typeMatch[1]!.trim();
                cursor += typeMatch[0].length;
            }
        }

        while (/\s/.test(masked[cursor] ?? '')) {
            cursor++;
        }

        let bodyEnd: number;
        if (masked[cursor] === '{') {
            const closeBrace = findMatching(masked, cursor);
            if (closeBrace === -1) {
                continue;
            }
            bodyEnd = closeBrace + 1;
        } else if (masked.slice(cursor, cursor + 2) === '=>') {
            bodyEnd = findExpressionEnd(masked, cursor + 2) + 1;
        } else {
            continue;
        }

        const start = match.index + (match[1]?.length ?? 0);
        const nameStart = match.index + match[0].lastIndexOf(methodName);

        model.methods.push({
            structName,
            name: methodName,
            parameters: parseParameters(masked.slice(openParen + 1, closeParen), openParen + 1),
            returnType,
            bodyStart: cursor,
            bodyEnd,
            isStatic: methodName === 'new',
            start,
            end: bodyEnd,
            nameStart,
            nameEnd: nameStart + methodName.length
        });

        if (!model.structs.has(structName)) {
            const structStart = match.index + match[0].indexOf(structName);
            model.structs.set(structName, {
                name: structName,
                fields: [],
                start: structStart,
                end: structStart + structName.length,
                nameStart: structStart,
                nameEnd: structStart + structName.length,
                declared: false
            });
        }

        regex.lastIndex = bodyEnd;
    }
}

function parseFunctions(model: DocumentModel): void {
    const { masked } = model.mask;
    const regex = /(^|\n)[ \t]*(?:pub\s+)?(func|proc)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(masked)) !== null) {
        const kind = match[2] as 'func' | 'proc';
        const name = match[3]!;
        const openParen = match.index + match[0].lastIndexOf('(');
        const closeParen = findMatching(masked, openParen);
        if (closeParen === -1) {
            continue;
        }

        let cursor = closeParen + 1;
        while (/\s/.test(masked[cursor] ?? '')) {
            cursor++;
        }

        let returnType: string | undefined;
        if (kind === 'func' && masked[cursor] === ':') {
            const typeMatch = /^:\s*([A-Za-z_][A-Za-z0-9_]*(?:\s+or\s+[A-Za-z_][A-Za-z0-9_]*)*)/.exec(masked.slice(cursor));
            if (typeMatch) {
                returnType = typeMatch[1]!.trim();
                cursor += typeMatch[0].length;
            }
        }

        while (/\s/.test(masked[cursor] ?? '')) {
            cursor++;
        }

        let bodyEnd: number;
        if (masked[cursor] === '{') {
            const closeBrace = findMatching(masked, cursor);
            bodyEnd = closeBrace === -1 ? model.text.length : closeBrace + 1;
        } else if (masked.slice(cursor, cursor + 2) === '=>') {
            bodyEnd = findExpressionEnd(masked, cursor + 2) + 1;
        } else {
            bodyEnd = findStatementEnd(masked, cursor) + 1;
        }

        const start = match.index + (match[1]?.length ?? 0);
        const nameStart = match.index + match[0].lastIndexOf(name);

        model.functions.push({
            kind,
            name,
            parameters: parseParameters(masked.slice(openParen + 1, closeParen), openParen + 1),
            returnType,
            bodyStart: cursor,
            bodyEnd,
            start,
            end: bodyEnd,
            nameStart,
            nameEnd: nameStart + name.length
        });
    }
}

function parseVariables(model: DocumentModel): void {
    const { masked } = model.mask;
    const regex = /(^|[;{}\n])[ \t]*(?:pub\s+)?(var|const)\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?::\s*([A-Za-z_][A-Za-z0-9_]*(?:\s+or\s+[A-Za-z_][A-Za-z0-9_]*)*))?\s*=/g;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(masked)) !== null) {
        const kind = match[2] as 'var' | 'const';
        const name = match[3]!;
        const annotation = match[4]?.trim();
        const equals = match.index + match[0].lastIndexOf('=');
        const end = findExpressionEnd(masked, equals + 1);
        const initializer = model.text.slice(equals + 1, end).trim();
        const start = match.index + (match[1]?.length ?? 0);
        const nameStart = match.index + match[0].lastIndexOf(name);

        model.variables.push({
            name,
            kind,
            type: annotation,
            initializer,
            scopeStart: 0,
            scopeEnd: model.text.length,
            start,
            end: end + 1,
            nameStart,
            nameEnd: nameStart + name.length
        });

        if (initializer.startsWith('{')) {
            const keys = extractMapKeys(initializer);
            if (keys.length > 0) {
                model.mapKeys.set(name, keys);
            }
        }
    }

    const dotAssignment = /\b([A-Za-z_][A-Za-z0-9_]*)\s*\.\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/g;
    while ((match = dotAssignment.exec(masked)) !== null) {
        addMapKey(model, match[1]!, match[2]!);
    }

    const indexAssignment = /\b([A-Za-z_][A-Za-z0-9_]*)\s*\[\s*"((?:[^"\\]|\\.)*)"\s*\]\s*=/g;
    while ((match = indexAssignment.exec(model.text)) !== null) {
        if (model.mask.code[match.index]) {
            addMapKey(model, match[1]!, unescapeString(match[2]!));
        }
    }
}

function addMapKey(model: DocumentModel, variable: string, key: string): void {
    const keys = model.mapKeys.get(variable) ?? [];
    if (!keys.includes(key)) {
        keys.push(key);
    }
    model.mapKeys.set(variable, keys);
}

function extractMapKeys(initializer: string): string[] {
    const masked = maskSource(initializer).masked;
    if (!masked.trim().startsWith('{')) {
        return [];
    }

    const open = masked.indexOf('{');
    const close = masked.lastIndexOf('}');
    if (open === -1 || close === -1 || close <= open) {
        return [];
    }

    const bodyMasked = masked.slice(open + 1, close);
    const bodyOriginal = initializer.slice(open + 1, close);
    const keys: string[] = [];

    for (const segment of splitTopLevel(bodyMasked, ',')) {
        const separator = segment.text.indexOf(':');
        if (separator === -1) {
            continue;
        }

        const rawKey = bodyOriginal.slice(segment.start, segment.start + separator).trim();
        let key: string | undefined;

        if (rawKey.startsWith('"') && rawKey.endsWith('"')) {
            key = unescapeString(rawKey.slice(1, -1));
        } else if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(rawKey)) {
            key = rawKey;
        } else if (/^-?\d+(?:\.\d+)?$/.test(rawKey)) {
            key = rawKey;
        }

        if (key && !keys.includes(key)) {
            keys.push(key);
        }
    }

    return keys;
}

function unescapeString(value: string): string {
    return value.replace(/\\(n|t|r|"|\\|x([0-9a-fA-F]{2}))/g, (_match, sequence: string, hex?: string) => {
        switch (sequence) {
            case 'n': return '\n';
            case 't': return '\t';
            case 'r': return '\r';
            case '"': return '"';
            case '\\': return '\\';
            default: return hex ? String.fromCharCode(parseInt(hex, 16)) : _match;
        }
    });
}

function parseImports(model: DocumentModel): void {
    const regex = /\bimport\s*\[([^\]]*)\]\s*in\s*"((?:[^"\\]|\\.)*)"\s*;/g;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(model.text)) !== null) {
        if (!model.mask.code[match.index]) {
            continue;
        }

        model.imports.push({
            specifiers: match[1]!.split(',').map((entry) => entry.trim()).filter((entry) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(entry)),
            source: match[2]!,
            start: match.index,
            end: match.index + match[0].length,
            sourceStart: match.index + match[0].lastIndexOf(`"${match[2]}"`) + 1,
            sourceEnd: match.index + match[0].lastIndexOf(`"${match[2]}"`) + 1 + match[2]!.length
        });
    }
}

function addParameters(model: DocumentModel): void {
    const add = (parameters: ParameterInfo[], bodyStart: number, bodyEnd: number): void => {
        for (const parameter of parameters) {
            model.variables.push({
                name: parameter.name,
                kind: 'param',
                type: parameter.type,
                scopeStart: bodyStart,
                scopeEnd: bodyEnd,
                start: parameter.start,
                end: parameter.end,
                nameStart: parameter.start,
                nameEnd: parameter.end
            });
        }
    };

    for (const method of model.methods) {
        add(method.parameters, method.bodyStart, method.bodyEnd);
    }
    for (const func of model.functions) {
        add(func.parameters, func.bodyStart, func.bodyEnd);
    }
}

function addLoopVariables(model: DocumentModel): void {
    const { masked } = model.mask;
    const regex = /\bfor\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s*,\s*([A-Za-z_][A-Za-z0-9_]*))?\s+in\s+([^\n{;]+)/g;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(masked)) !== null) {
        const name = match[1]!;
        const indexName = match[2];
        const nameOffset = /^for\s+/.exec(match[0])![0].length;
        const matchEnd = match.index + match[0].length;
        // The iterable may be a string literal, whose contents are masked to
        // whitespace. Locate its start in the original text after `in` instead
        // of relying on the masked capture.
        const header = /^\s*for\s+[A-Za-z_][A-Za-z0-9_]*(?:\s*,\s*[A-Za-z_][A-Za-z0-9_]*)?\s+in\b/.exec(match[0]);
        let iterableStart = match.index + (header ? header[0].length : nameOffset);
        while (iterableStart < matchEnd && /\s/.test(model.text[iterableStart] ?? '')) {
            iterableStart++;
        }
        const iterable = model.text.slice(iterableStart, matchEnd).trim();
        const after = matchEnd;
        let bodyEnd: number;

        if (masked[after] === '{') {
            const close = findMatching(masked, after);
            bodyEnd = close === -1 ? model.text.length : close + 1;
        } else {
            bodyEnd = findStatementEnd(masked, after) + 1;
        }

        const nameStart = match.index + nameOffset;
        model.variables.push({
            name,
            kind: 'loop',
            initializer: iterable,
            scopeStart: after,
            scopeEnd: bodyEnd,
            start: nameStart,
            end: nameStart + name.length,
            nameStart,
            nameEnd: nameStart + name.length
        });

        if (indexName) {
            const commaOffset = match[0].indexOf(',', nameOffset + name.length);
            const indexStart = match.index + match[0].indexOf(indexName, commaOffset + 1);
            model.variables.push({
                name: indexName,
                kind: 'loop',
                type: 'Number',
                inferredType: 'Number',
                scopeStart: after,
                scopeEnd: bodyEnd,
                start: indexStart,
                end: indexStart + indexName.length,
                nameStart: indexStart,
                nameEnd: indexStart + indexName.length
            });
        }
    }
}

function addCatchVariables(model: DocumentModel): void {
    const { masked } = model.mask;
    const regex = /\bcatch\s+([A-Za-z_][A-Za-z0-9_]*)/g;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(masked)) !== null) {
        const name = match[1]!;
        let cursor = match.index + match[0].length;
        while (/\s/.test(masked[cursor] ?? '')) {
            cursor++;
        }

        let bodyEnd: number;
        if (masked[cursor] === '{') {
            const close = findMatching(masked, cursor);
            bodyEnd = close === -1 ? model.text.length : close + 1;
        } else {
            bodyEnd = findStatementEnd(masked, cursor) + 1;
        }

        const nameStart = match.index + match[0].indexOf(name);
        model.variables.push({
            name,
            kind: 'catch',
            type: 'Error',
            inferredType: 'Error',
            scopeStart: cursor,
            scopeEnd: bodyEnd,
            start: nameStart,
            end: nameStart + name.length,
            nameStart,
            nameEnd: nameStart + name.length
        });
    }
}

function finalizeTypes(model: DocumentModel): void {
    const whenScopes = findWhenScopes(model);
    for (const variable of model.variables) {
        if (variable.kind !== 'var' && variable.kind !== 'const') {
            continue;
        }

        const owner = smallestScopeOwner(model, variable.start, whenScopes);
        if (owner) {
            variable.scopeStart = owner.start;
            variable.scopeEnd = owner.end;
        }
    }

    for (const variable of model.variables) {
        if (variable.kind === 'loop') {
            // A loop variable's type is the element type of its iterable, not
            // the type of the iterable expression itself.
            continue;
        }

        if (!variable.inferredType) {
            if (variable.type) {
                variable.inferredType = primaryType(variable.type) ?? variable.type;
            } else if (variable.initializer) {
                variable.inferredType = inferExpressionType(variable.initializer, model, variable.start, 0);
            }
        }
    }

    for (let pass = 0; pass < 4; pass++) {
        for (const variable of model.variables) {
            if (variable.kind === 'loop' || variable.inferredType || !variable.initializer) {
                continue;
            }

            const simple = /^[A-Za-z_][A-Za-z0-9_]*$/.exec(variable.initializer.trim());
            if (!simple) {
                continue;
            }

            const source = lookupVariable(model, variable.initializer.trim(), variable.start);
            if (source?.inferredType) {
                variable.inferredType = source.inferredType;
            }
        }
    }

    for (const variable of model.variables) {
        if ((variable.kind === 'var' || variable.kind === 'const') && variable.initializer) {
            const elementType = inferCollectionElementType(variable.initializer, model, variable.start);
            if (elementType) {
                model.elementTypes.set(variable.name, elementType);
            }
        }
    }

    // Index expressions can only be resolved once the element types of the
    // collections in this file are known, so retry the ones left unresolved.
    for (const variable of model.variables) {
        if (variable.kind === 'loop' || variable.inferredType || !variable.initializer) {
            continue;
        }

        variable.inferredType = inferExpressionType(variable.initializer, model, variable.start, 0);
    }

    for (const variable of model.variables) {
        if (variable.kind === 'loop' && !variable.inferredType && variable.initializer) {
            variable.inferredType = inferCollectionElementType(variable.initializer, model, variable.start);
        }
    }

    for (const method of model.methods) {
        if (!method.returnType) {
            method.returnType = inferReturnType(model, method.bodyStart, method.bodyEnd);
        }
    }

    for (const func of model.functions) {
        if (func.kind === 'func' && !func.returnType) {
            func.returnType = inferReturnType(model, func.bodyStart, func.bodyEnd);
        }
    }

    for (const variable of model.variables) {
        if (variable.inferredType) {
            model.varTypes.set(variable.name, variable.inferredType);
        }
    }
}

function inferCollectionElementType(
    initializer: string,
    model: DocumentModel,
    position: number,
    depth = 0
): string | undefined {
    if (depth > 6) {
        return undefined;
    }

    const value = initializer.trim().replace(/;$/, '').trim();
    if (!value) {
        return undefined;
    }

    if (value.startsWith('@')) {
        return inferCollectionElementType(value.slice(1), model, position, depth + 1);
    }

    if ((value.startsWith('[') || value.startsWith('#[')) && value.endsWith(']')) {
        const body = value.startsWith('#[') ? value.slice(2, -1) : value.slice(1, -1);
        return commonElementType(body, model, position, depth);
    }

    if (value.startsWith('{') && value.endsWith('}')) {
        // Iterating over a Map yields [key, value] pairs.
        return 'Array';
    }

    const collectionConstructor = /^(?:Array|Set)::new\s*\(([\s\S]*)\)$/.exec(value);
    if (collectionConstructor) {
        return commonElementType(collectionConstructor[1]!, model, position, depth);
    }

    const collectionFrom = /^(?:Array|Set)::from\s*\(([\s\S]*)\)$/.exec(value);
    if (collectionFrom) {
        return inferCollectionElementType(collectionFrom[1]!, model, position, depth + 1);
    }

    if (/^Map::new\s*\(/.test(value)) {
        return 'Array';
    }

    const sliced = /^([A-Za-z_][A-Za-z0-9_]*)\s*\[([\s\S]*)\]$/.exec(value);
    if (sliced && hasTopLevelRange(sliced[2]!)) {
        // Slicing a collection preserves the element type of the original.
        return inferCollectionElementType(sliced[1]!, model, position, depth + 1);
    }

    const masked = maskSource(value).masked;
    const concat = findTopLevelOperator(masked, ['+']);
    if (concat !== undefined) {
        const left = inferCollectionElementType(value.slice(0, concat), model, position, depth + 1);
        const right = inferCollectionElementType(value.slice(concat + 1), model, position, depth + 1);
        if (left && right && primaryType(left) === primaryType(right)) {
            return left;
        }
    }

    const identifier = /^([A-Za-z_][A-Za-z0-9_]*)$/.exec(value);
    if (identifier) {
        const name = identifier[1]!;
        const variable = lookupVariable(model, name, position);
        const primary = primaryType(variable?.inferredType);
        if (primary === 'Range') {
            return 'Number';
        }
        if (primary === 'Map') {
            return 'Array';
        }
        if (primary === 'String') {
            return 'String';
        }
        return model.elementTypes.get(name);
    }

    const type = inferExpressionType(value, model, position, depth);
    if (type === 'Range') {
        return 'Number';
    }
    if (type === 'Map') {
        return 'Array';
    }
    if (type === 'String') {
        return 'String';
    }

    return undefined;
}

function commonElementType(
    body: string,
    model: DocumentModel,
    position: number,
    depth: number
): string | undefined {
    const types = splitTopLevel(body, ',')
        .map((segment) => inferExpressionType(segment.text, model, position, depth + 1))
        .filter((type): type is string => Boolean(type));

    if (types.length === 0) {
        return undefined;
    }

    const first = primaryType(types[0]);
    if (!first) {
        return undefined;
    }

    return types.every((type) => primaryType(type) === first) ? first : undefined;
}

function findWhenScopes(model: DocumentModel): { start: number; end: number }[] {
    const { masked } = model.mask;
    const regex = /\bwhen\b/g;
    const scopes: { start: number; end: number }[] = [];
    let match: RegExpExecArray | null;

    while ((match = regex.exec(masked)) !== null) {
        let cursor = match.index + match[0].length;
        let parentheses = 0;
        let brackets = 0;
        let open = -1;

        for (; cursor < masked.length; cursor++) {
            const char = masked[cursor];
            if (char === '(') {
                parentheses++;
            } else if (char === ')') {
                parentheses = Math.max(0, parentheses - 1);
            } else if (char === '[') {
                brackets++;
            } else if (char === ']') {
                brackets = Math.max(0, brackets - 1);
            } else if (char === '{' && parentheses === 0 && brackets === 0) {
                open = cursor;
                break;
            } else if (char === ';' && parentheses === 0 && brackets === 0) {
                break;
            }
        }

        if (open === -1) {
            continue;
        }

        const close = findMatching(masked, open);
        scopes.push({
            start: open + 1,
            end: close === -1 ? model.text.length : close + 1
        });
    }

    return scopes;
}

function smallestScopeOwner(
    model: DocumentModel,
    position: number,
    extraScopes: { start: number; end: number }[] = []
): { start: number; end: number } | undefined {
    const candidates: { start: number; end: number }[] = [];

    for (const method of model.methods) {
        if (position >= method.bodyStart && position <= method.bodyEnd) {
            candidates.push({ start: method.bodyStart, end: method.bodyEnd });
        }
    }
    for (const func of model.functions) {
        if (position >= func.bodyStart && position <= func.bodyEnd) {
            candidates.push({ start: func.bodyStart, end: func.bodyEnd });
        }
    }
    for (const scope of extraScopes) {
        if (position >= scope.start && position <= scope.end) {
            candidates.push(scope);
        }
    }

    candidates.sort((a, b) => (a.end - a.start) - (b.end - b.start));
    return candidates[0];
}

function inferReturnType(model: DocumentModel, bodyStart: number, bodyEnd: number): string | undefined {
    const masked = model.mask.masked.slice(bodyStart, bodyEnd);
    const leadingWhitespace = masked.length - masked.trimStart().length;

    if (masked.slice(leadingWhitespace).startsWith('=>')) {
        const expressionStart = bodyStart + leadingWhitespace + 2;
        const expressionEnd = findExpressionEnd(model.mask.masked, expressionStart);
        const expression = model.text.slice(expressionStart, expressionEnd).trim();
        if (!expression) {
            return undefined;
        }
        return inferExpressionType(expression, model, expressionStart, 0);
    }

    const match = /\breturn\b/.exec(masked);
    if (!match) {
        return undefined;
    }

    const expressionStart = bodyStart + match.index + match[0].length;
    const expressionEnd = findExpressionEnd(model.mask.masked, expressionStart);
    const expression = model.text.slice(expressionStart, expressionEnd).trim();
    if (!expression) {
        return undefined;
    }

    return inferExpressionType(expression, model, expressionStart, 0);
}
