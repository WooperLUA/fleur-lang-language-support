export interface ParameterSpec {
    name: string;
    type?: string;
    optional: boolean;
    variadic: boolean;
}

export interface MemberSpec {
    name: string;
    signature: string;
    returnType: string;
    description: string;
    isStatic: boolean;
    parameters: ParameterSpec[];
}

export interface PropertySpec {
    name: string;
    type: string;
    description: string;
}

export interface ModuleSpec {
    path: string;
    description: string;
    methods: MemberSpec[];
    properties: PropertySpec[];
    substructs: string[];
}

export interface BuiltinTypeSpec {
    name: string;
    description: string;
    staticMethods: MemberSpec[];
    instanceMethods: MemberSpec[];
    properties: PropertySpec[];
}

export function parseParameterSpecs(raw: string): ParameterSpec[] {
    if (!raw.trim()) {
        return [];
    }

    return raw.split(',').map((part) => {
        const text = part.trim();
        const variadic = text.startsWith('...');
        const withoutVariadic = variadic ? text.slice(3) : text;
        const optional = withoutVariadic.includes('?');
        const separator = withoutVariadic.indexOf(':');
        const name = (separator === -1 ? withoutVariadic : withoutVariadic.slice(0, separator))
            .replace('?', '')
            .trim();
        const type = separator === -1 ? undefined : withoutVariadic.slice(separator + 1).trim();

        return { name, type, optional, variadic };
    });
}

export function method(
    name: string,
    params: string,
    returnType: string,
    description: string,
    isStatic = false
): MemberSpec {
    return {
        name,
        signature: `${name}(${params}): ${returnType}`,
        returnType,
        description,
        isStatic,
        parameters: parseParameterSpecs(params)
    };
}

export function property(name: string, type: string, description: string): PropertySpec {
    return { name, type, description };
}

export function module(
    path: string,
    description: string,
    methods: MemberSpec[],
    properties: PropertySpec[] = [],
    substructs: string[] = []
): ModuleSpec {
    return { path, description, methods, properties, substructs };
}
