import { method, module, property, type ModuleSpec } from './types';

const propertyOps = [
    method('has', 'struct: Struct, key: String', 'Boolean', 'Returns true if the instance has a property named `key`.'),
    method('get', 'struct: Struct, key: String', 'Any|Null', 'Returns the value of property `key`, or null if absent.'),
    method('set', 'struct: Struct, key: String, val: Any', 'Null', 'Sets property `key` on the instance.'),
    method('remove', 'struct: Struct, key: String', 'Boolean', 'Deletes property `key`. Returns true if it existed.'),
    method('pairs', 'struct: Struct', 'Map', 'Returns a Map of every property name and value on the instance.')
];

const methodOps = [
    method('has', 'struct: Struct, key: String', 'Boolean', 'Returns true if the instance has a method named `key`.'),
    method('get', 'struct: Struct, key: String', 'Function|Procedure|NativeFunction|Null', 'Returns method `key`, or null if absent.'),
    method('set', 'struct: Struct, key: String, val: Function|Procedure|NativeFunction', 'Null', 'Sets method `key` on the instance.'),
    method('remove', 'struct: Struct, key: String', 'Boolean', 'Deletes method `key`. Returns true if it existed.'),
    method('pairs', 'struct: Struct', 'Map', 'Returns a Map of every method name and value on the instance.')
];

const tuiColors = [
    'BLACK', 'RED', 'GREEN', 'YELLOW', 'BLUE', 'MAGENTA', 'CYAN', 'WHITE', 'GRAY',
    'BG_RED', 'BG_GREEN', 'BG_YELLOW', 'BG_BLUE', 'BOLD', 'UNDERLINE'
];

export const META_MODULES: Record<string, ModuleSpec> = {
    reflect: module('reflect', 'Metaprogramming and introspection for structs and other data structures.', [
        method('identifier', 'struct: Struct', 'String', 'Returns the name of the struct definition used to create an instance.'),
        method('fields', 'struct_decl: Struct', 'Array', 'Returns the field names of a struct declaration.'),
        method('methods', 'struct_decl: Struct', 'Array', 'Returns the method names of a struct declaration.'),
        method('is', 'a: Any, b: Any', 'Boolean', 'Returns true when both values are the exact same object in memory.'),
        method('clone', 'ds: Struct|Array|Set|Map|Range|Error', 'Any', 'Returns a deep copy of a data structure.')
    ], [
        property('properties', 'Struct', 'Sub-struct for instance property operations.'),
        property('methods', 'Struct', 'Sub-struct for instance method operations.')
    ], ['properties', 'methods']),

    'reflect.properties': module('reflect.properties', 'Instance property operations.', propertyOps),
    'reflect.methods': module('reflect.methods', 'Instance method operations.', methodOps),

    regex: module('regex', 'Regular-expression utilities.', [
        method('test', 'pattern: String, s: String, flags?: String', 'Boolean', 'Returns true if `pattern` matches anywhere in `s`.'),
        method('match', 'pattern: String, s: String, flags?: String', 'Array|Null', 'Returns the matches of `pattern` in `s`, or null when there are none.')
    ]),

    crypto: module('crypto', 'Hashing and unique identifier generation.', [
        method('sha256', 'data: String', 'String', 'Returns the SHA-256 hash of `data` as hexadecimal.'),
        method('sha512', 'data: String', 'String', 'Returns the SHA-512 hash of `data` as hexadecimal.'),
        method('md5', 'data: String', 'String', 'Returns the MD5 hash of `data` as hexadecimal.'),
        method('uuid4', '', 'String', 'Returns a random UUID v4 string.'),
        method('uuid7', '', 'String', 'Returns a random UUID v7 string.')
    ]),

    json: module('json', 'JSON parsing and stringification.', [
        method('parse', 's: String', 'Map', 'Parses a JSON string into a Map.'),
        method('string', 'map_or_struct: Map|Struct', 'String', 'Serializes a Map or Struct to a JSON string.')
    ]),

    http: module('http', 'Synchronous HTTP requests.', [
        method('request', 'config: Map', 'Map', 'Makes an HTTP request from a configuration Map and returns a response Map with status, body, url and ok.')
    ]),

    test: module('test', 'Small assertion helpers.', [
        method('assert', 'assertion: Boolean, name?: String', 'Boolean', 'Returns true when `assertion` is true, otherwise throws an Error with the optional name.')
    ]),

    tui: module('tui', 'Double-buffered terminal user interface engine.', [
        method('init', '', 'Null', 'Clears the screen, hides the cursor and enables raw terminal mode.'),
        method('close', '', 'Null', 'Restores the terminal to its normal state.'),
        method('set', 'x: Number, y: Number, char: String, color?: String', 'Null', 'Draws one character at the given coordinates.'),
        method('box', 'x: Number, y: Number, width: Number, height: Number, color?: String', 'Null', 'Draws an empty box with Unicode box-drawing characters.'),
        method('line', 'x1: Number, y1: Number, x2: Number, y2: Number, char: String, color?: String', 'Null', 'Draws a line between two points.'),
        method('fill', 'x: Number, y: Number, width: Number, height: Number, char: String, color?: String', 'Null', 'Fills a rectangle with `char`.'),
        method('progress', 'x: Number, y: Number, width: Number, percent: Number, color?: String', 'Null', 'Draws a progress bar.'),
        method('text', 'x: Number, y: Number, string: String, color?: String', 'Null', 'Draws a string starting at the given coordinates.'),
        method('render', '', 'Null', 'Flushes the back buffer to the screen.'),
        method('width', '', 'Number', 'Returns the terminal width in columns.'),
        method('height', '', 'Number', 'Returns the terminal height in rows.')
    ], tuiColors.map((name) => property(name, 'String', `ANSI color/style constant \`${name}\`.`))),

    types: module('types', 'Type inspection and explicit conversion.', [
        method('of', 'value: Any', 'String', 'Returns the internal type name of `value`, such as `"Number"` or `"Array"`.'),
        method('check', 'value: Any, type: String', 'Boolean', 'Returns true when `value` matches the named type.'),
        method('number', 'value: Any', 'Number', 'Converts `value` to a number, returning 0 when conversion fails.'),
        method('string', 'value: Any', 'String', 'Converts `value` to its string representation.'),
        method('boolean', 'value: Any', 'Boolean', 'Converts `value` to a boolean.')
    ]),

    yaml: module('yaml', 'YAML parsing and stringification.', [
        method('parse', 's: String', 'Map', 'Parses a YAML string into a Map.'),
        method('string', 'map_or_struct: Map|Struct', 'String', 'Serializes a Map or Struct to a YAML string.')
    ])
};
