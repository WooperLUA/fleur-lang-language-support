import { method, module, property, type ModuleSpec } from './types';

export const SYSTEM_MODULES: Record<string, ModuleSpec> = {
    file: module('file', 'File-system operations.', [
        method('read', 'path: String, encoding?: String', 'String|Array', 'Reads a file. Defaults to UTF-8; pass `"bytes"` to receive an Array of bytes.'),
        method('write', 'path: String, bytes: String|Array, encoding?: String', 'Null', 'Writes to a file, overwriting existing content.'),
        method('append', 'path: String, bytes: String|Array, encoding?: String', 'Null', 'Appends to a file.'),
        method('exists', 'path: String', 'Boolean', 'Returns true if a file or directory exists at `path`.'),
        method('remove', 'path: String', 'Null', 'Deletes the file at `path`.'),
        method('join_path', '...parts: String', 'String', 'Joins path segments into one path string.'),
        method('rename', 'old_path: String, new_path: String', 'Null', 'Renames a file.')
    ]),

    dir: module('dir', 'Directory-system operations.', [
        method('read', 'path: String', 'Array', 'Returns the paths of the entries in the directory at `path`.'),
        method('make', 'path: String', 'Null', 'Creates a directory.'),
        method('exists', 'path: String', 'Boolean', 'Returns true if a directory exists at `path`.'),
        method('remove', 'path: String', 'Null', 'Removes a directory.'),
        method('join_path', '...parts: String', 'String', 'Joins path segments into one path string.'),
        method('rename', 'old_path: String, new_path: String', 'Null', 'Renames a directory.')
    ]),

    encoding: module('encoding', 'Encoding names and conversion helpers.', [
        method('from', 'value: String, encoding: String', 'String', 'Decodes `value` from the given encoding to a UTF-8 string.'),
        method('to', 'value: String, encoding: String', 'String', 'Encodes a UTF-8 `value` into the given encoding.')
    ], [
        property('ascii', 'String', 'The string `"ascii"`.'),
        property('utf8', 'String', 'The string `"utf8"`.'),
        property('utf16le', 'String', 'The string `"utf16le"`.'),
        property('ucs2', 'String', 'The string `"ucs2"`.'),
        property('base64', 'String', 'The string `"base64"`.'),
        property('base64url', 'String', 'The string `"base64url"`.'),
        property('latin1', 'String', 'The string `"latin1"`.'),
        property('binary', 'String', 'The string `"binary"`.'),
        property('hex', 'String', 'The string `"hex"`.')
    ]),

    ffi: module('ffi', 'Call functions from native C libraries.', [
        method('open', 'path: String, signatures: Map', 'Struct', 'Loads the native library at `path`. `signatures` maps symbol names to C-style signatures such as `"int(int)"`.'),
        method('close', 'lib: Struct', 'Null', 'Closes a library returned by `ffi::open`. Safe to call more than once.'),
        method('callback', 'handler: Function, signature: String', 'Number', 'Wraps a Fleur function or procedure as a C function pointer with the given signature.'),
        method('close_callback', 'ptr: Number', 'Null', 'Releases a callback created by `ffi::callback`. Do not use the pointer afterwards.'),
        method('read_string', 'ptr: Number, length?: Number', 'String', 'Reads a UTF-8 C string from the memory address `ptr`.'),
        method('read_bytes', 'ptr: Number, length: Number', 'Array', 'Reads `length` bytes from the memory address `ptr` and returns them as numbers.'),
        method('write_bytes', 'ptr: Number, bytes: Array', 'Null', 'Writes an array of byte values to the memory address `ptr`.')
    ], [
        property('suffix', 'String', 'Platform-specific dynamic library extension without the leading dot (`dll`, `so`, or `dylib`).')
    ]),

    os: module('os', 'Operating-system and process information.', [
        method('exit', 'code: Number', 'Null', 'Exits the current process with `code`.'),
        method('exec', 'command: String', 'String', 'Runs a shell command and returns its standard output.'),
        method('change_cwd', 'path: String', 'String', 'Changes the current working directory to `path`.')
    ], [
        property('platform', 'String', 'The current platform, such as `"win32"` or `"linux"`.'),
        property('homedir', 'String', 'The current user home directory.'),
        property('cwd', 'String', 'The current working directory. It starts as the directory of the running .flr file.'),
        property('env', 'Struct', 'Sub-struct for reading and writing environment variables.')
    ], ['env']),

    'os.env': module('os.env', 'Environment-variable access.', [
        method('get', 'key: String', 'String|Null', 'Returns the value of the environment variable `key`, or null.'),
        method('set', 'key: String, val: String', 'Null', 'Sets the environment variable `key` to `val`.')
    ])
};
