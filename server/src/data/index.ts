import { BUILTIN_TYPES } from './builtins';
import { CORE_MODULES } from './modules-core';
import { META_MODULES } from './modules-meta';
import { SYSTEM_MODULES } from './modules-system';
import type { ModuleSpec } from './types';

export * from './types';
export * from './keywords';
export { BUILTIN_TYPES };

export const MODULES: Record<string, ModuleSpec> = {
    ...CORE_MODULES,
    ...SYSTEM_MODULES,
    ...META_MODULES
};

export const MODULE_NAMES = Object.keys(MODULES).filter((path) => !path.includes('.'));

export function getModule(path: string): ModuleSpec | undefined {
    return MODULES[path];
}

export function getModuleMethod(path: string, name: string): ModuleSpec['methods'][number] | undefined {
    return MODULES[path]?.methods.find((entry) => entry.name === name);
}

export function getModuleProperty(path: string, name: string): ModuleSpec['properties'][number] | undefined {
    return MODULES[path]?.properties.find((entry) => entry.name === name);
}

export function getBuiltinType(name: string) {
    return BUILTIN_TYPES[name];
}
