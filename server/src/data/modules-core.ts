import { method, module, property, type ModuleSpec } from './types';

export const CORE_MODULES: Record<string, ModuleSpec> = {
    io: module('io', 'Basic input and output.', [
        method('print', '...args: Any', 'Null', 'Prints values to standard output, separated by spaces and followed by a newline.'),
        method('error', '...args: Any', 'Null', 'Prints values to standard error.'),
        method('read', 'prompt: String', 'String', 'Displays a prompt and reads a line of text from standard input.'),
        method('read_key', '', 'String', 'Reads a single keypress from standard input without waiting for Enter.'),
        method('clear', '', 'Null', 'Clears the terminal console.')
    ], [
        property('args', 'Array', 'Command-line arguments passed to the script.')
    ]),

    math: module('math', 'Mathematical constants and functions.', [
        method('random', 'range: Range', 'Number', 'Returns a random number inside `range`. Returns an integer when both bounds are integers, otherwise a float.'),
        method('abs', 'x: Number', 'Number', 'Returns the absolute value of `x`.'),
        method('sqrt', 'x: Number', 'Number', 'Returns the square root of `x`.'),
        method('pow', 'base: Number, exp: Number', 'Number', 'Returns `base` raised to `exp`. The `^` operator does the same.'),
        method('log', 'x: Number, base?: Number', 'Number', 'Returns the natural logarithm of `x`, or a logarithm with base 10, 2 or 1 (log1p).'),
        method('min', 'a: Number, b: Number', 'Number', 'Returns the smaller of `a` and `b`.'),
        method('max', 'a: Number, b: Number', 'Number', 'Returns the larger of `a` and `b`.'),
        method('round', 'x: Number', 'Number', 'Rounds `x` to the nearest integer.'),
        method('floor', 'x: Number', 'Number', 'Returns the largest integer less than or equal to `x`.'),
        method('ceil', 'x: Number', 'Number', 'Returns the smallest integer greater than or equal to `x`.'),
        method('cos', 'x: Number', 'Number', 'Returns the cosine of `x` in radians.'),
        method('sin', 'x: Number', 'Number', 'Returns the sine of `x` in radians.'),
        method('tan', 'x: Number', 'Number', 'Returns the tangent of `x` in radians.'),
        method('acos', 'x: Number', 'Number', 'Returns the inverse cosine of `x` in radians.'),
        method('asin', 'x: Number', 'Number', 'Returns the inverse sine of `x` in radians.'),
        method('atan', 'x: Number', 'Number', 'Returns the inverse tangent of `x` in radians.'),
        method('float', 'x: Number|String', 'Number', 'Formats a number or numeric string `x` to one decimal place.'),
        method('int', 'x: Number|String', 'Number', 'Truncates the decimals of a number, or parses a numeric string `x` into an integer.'),
        method('clamp', 'x: Number, range: Range', 'Number', 'Clamps `x` to the bounds of `range`.'),
        method('sum', 'ds: Array|Set|Range', 'Number', 'Sums a numeric Array, Set or Range. Array and Set elements must all be numbers.'),
        method('exp', 'x: Number', 'Number', 'Returns `e` raised to the power of `x`.'),
        method('length', 'x: Number', 'Number', 'Returns the number of digits in `x`, ignoring the decimal point.')
    ], [
        property('PI', 'Number', 'The ratio of a circle circumference to its diameter.'),
        property('E', 'Number', "Euler's number, the base of natural logarithms."),
        property('TAU', 'Number', 'The ratio of the circumference to the radius of a circle (2 * PI).'),
        property('INF', 'Number', 'The numeric value representing infinity.')
    ]),

    str: module('str', 'String manipulation helpers. These are static methods, because strings are primitives.', [
        method('length', 's: String', 'Number', 'Returns the number of characters in `s`.'),
        method('trim', 's: String', 'String', 'Removes whitespace from both ends of `s`.'),
        method('upper', 's: String', 'String', 'Returns `s` in uppercase.'),
        method('lower', 's: String', 'String', 'Returns `s` in lowercase.'),
        method('contains', 's: String, sub: String', 'Boolean', 'Returns true if `s` contains the substring `sub`.'),
        method('at', 's: String, index: Number', 'String', 'Returns the character at `index`. Supports negative indices.'),
        method('slice', 's: String, range: Range', 'String', 'Returns the characters of `s` selected by `range`.'),
        method('join', 'separator: String, ...args: Any', 'String', 'Joins the remaining arguments with `separator`.'),
        method('concat', '...args: Any', 'String', 'Concatenates the string form of every argument.'),
        method('unicode', 's: String', 'Number', 'Returns the Unicode code point of a single-character string.'),
        method('prefixed', 's: String, prefix: String', 'Boolean', 'Returns true if `s` starts with `prefix`.'),
        method('suffixed', 's: String, suffix: String', 'Boolean', 'Returns true if `s` ends with `suffix`.'),
        method('replace', 's: String, search: String, replacement: String', 'String', 'Replaces the first occurrence of `search` in `s`.'),
        method('split', 's: String, splitter: String', 'Array', 'Splits `s` on every occurrence of `splitter`.'),
        method('index', 's: String, value: String', 'Number|Null', 'Returns the index of the first occurrence of `value`, or null.'),
        method('format', 's: String, ...values: Any', 'String', 'Replaces each `%` in `s` with the next value. Use `\\%` for a literal percent sign.'),
        method('reverse', 's: String', 'String', 'Returns `s` reversed.')
    ]),

    time: module('time', 'Time-related utilities.', [
        method('now', '', 'Number', 'Returns the current timestamp in milliseconds.'),
        method('wait', 'ms: Number', 'Null', 'Synchronously pauses execution for `ms` milliseconds.')
    ])
};
