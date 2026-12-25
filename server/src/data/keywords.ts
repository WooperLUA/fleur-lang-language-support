export const KEYWORDS = [
    'var', 'const', 'if', 'else', 'when', 'for', 'while', 'func', 'proc',
    'struct', 'type', 'return', 'try', 'catch', 'import', 'pub', 'break', 'continue',
    'in', 'and', 'or', 'xor', 'not', 'band', 'bor', 'bxor', 'bshl', 'bshr'
];

export const CONSTANTS = ['true', 'false', 'null'];

export const BUILTIN_TYPE_NAMES = [
    'Any', 'Number', 'String', 'Boolean', 'Array', 'Set', 'Map', 'Struct',
    'Range', 'Error', 'Null', 'Function', 'Procedure', 'NativeFunction'
];

export const KEYWORD_DOCS: Record<string, string> = {
    var: 'Declares a mutable variable.',
    const: 'Declares an immutable variable.',
    if: 'Runs a block when a condition is true.',
    else: 'Runs the alternative branch of an `if` or a `when` case.',
    when: 'Matches a value against a set of cases. Separate values with commas; Boolean cases act as guards.',
    for: 'Iterates over an Array, Set, Map, Range or other iterable value.',
    while: 'Repeats a block while a condition is true.',
    func: 'Declares a function that must return a value. Also starts a function lambda.',
    proc: 'Declares a procedure that does not return a value. Also starts a procedure lambda.',
    struct: 'Declares a struct with a comma-separated list of fields.',
    type: 'Declares a type alias: `type Name = Type;`. Aliases are expanded by the parser.',
    return: 'Returns a value from a function or method.',
    try: 'Starts a block whose errors are handled by the following `catch`.',
    catch: 'Catches an error thrown by the preceding `try` block.',
    import: 'Imports names from another Fleur file: `import [Name] in "path";`. Paths may use aliases from the nearest `fleur.json`.',
    pub: 'Marks a declaration as public.',
    break: 'Exits the nearest loop.',
    continue: 'Skips to the next iteration of the nearest loop.',
    in: 'Separates the loop variable from the iterable, or the import list from its source.',
    and: 'Logical AND.',
    or: 'Logical OR. Also separates union types in annotations.',
    xor: 'Logical exclusive OR.',
    not: 'Logical negation.',
    band: 'Bitwise AND.',
    bor: 'Bitwise OR.',
    bxor: 'Bitwise XOR.',
    bshl: 'Bitwise shift left.',
    bshr: 'Bitwise shift right.',
    true: 'Boolean true.',
    false: 'Boolean false.',
    null: 'The null value.'
};

export const TYPE_DOCS: Record<string, string> = {
    Any: 'Accepts any value, effectively disabling type checking for that variable, field or parameter.',
    Number: 'Numeric value. Supports underscores in literals, e.g. `1_000` or `1_000.5`.',
    String: 'Text value delimited by double quotes. Supports escapes such as `\\n`, `\\t` and `\\xHH`.',
    Boolean: '`true` or `false`.',
    Array: 'Ordered, mutable collection with `Array::new`, `Array::from` and instance methods such as `add`, `map` and `filtered`.',
    Set: 'Ordered collection of unique values with `Set::new`, `Set::from` and instance methods such as `add`, `remove` and `contains`.',
    Map: 'Key/value collection with `Map::new`, `Map::from`, `get`, `set`, `keys` and `values`.',
    Struct: 'Base type for user-defined structs and stdlib modules.',
    Range: 'Inclusive numeric range. Create one with `1..5`, `1..2..10` or `Range::new(...)`.',
    Error: 'Error value. Create one with `Error::new(message, type?)` and throw it with `err::throw()`.',
    Null: 'The type of `null`.',
    Function: 'A function value created with `func`.',
    Procedure: 'A procedure value created with `proc`.',
    NativeFunction: 'A function implemented by the Fleur runtime.'
};

export const OPERATOR_WORDS = new Set([
    'and', 'or', 'xor', 'not', 'band', 'bor', 'bxor', 'bshl', 'bshr'
]);
