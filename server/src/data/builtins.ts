import { method, property, type BuiltinTypeSpec, type MemberSpec } from './types';

const arrayInstance = [
    method('add', 'value: Any', 'Array', 'Appends a value and returns the array.'),
    method('remove', 'index: Number', 'Array', 'Removes the element at `index` and returns the array.'),
    method('length', '', 'Number', 'Returns the number of elements.'),
    method('clear', '', 'Array', 'Removes every element and returns the array.'),
    method('pop', '', 'Any', 'Removes and returns the last element.'),
    method('shift', '', 'Any', 'Removes and returns the first element.'),
    method('slip', 'index: Number', 'Any', 'Removes and returns the element at `index`, or null when out of range.'),
    method('index', 'value: Any', 'Number|Null', 'Returns the index of the first occurrence of `value`, or null.'),
    method('first', '', 'Any', 'Returns the first element, or null when empty.'),
    method('last', '', 'Any', 'Returns the last element, or null when empty.'),
    method('insert', 'index: Number, value: Any', 'Array', 'Inserts a value at `index` and returns the array.'),
    method('get', 'index: Number', 'Any', 'Returns the element at `index`, or null.'),
    method('set', 'index: Number, value: Any', 'Array', 'Sets the element at `index` and returns the array.'),
    method('contains', 'value: Any', 'Boolean', 'Checks for `value` using deep equality.'),
    method('slice', 'range: Range', 'Array', 'Mutates the array to the selected range and returns it.'),
    method('sliced', 'range: Range', 'Array', 'Returns a new array containing the selected range.'),
    method('reverse', '', 'Array', 'Reverses the array in place and returns it.'),
    method('reversed', '', 'Array', 'Returns a reversed copy of the array.'),
    method('fill', 'value: Any, range?: Range', 'Array', 'Fills the whole array or the given range with `value`.'),
    method('sort', '', 'Array', 'Sorts the array in place. Elements must share one comparable type.'),
    method('sorted', '', 'Array', 'Returns a sorted copy of the array.'),
    method('shuffle', '', 'Array', 'Shuffles the array in place and returns it.'),
    method('shuffled', '', 'Array', 'Returns a shuffled copy of the array.'),
    method('split', 'index: Number', 'Array', 'Replaces the array in place with a two-element array containing the elements before and from `index`. Negative indexes count from the end and are clamped to the array bounds.'),
    method('splitted', 'index: Number', 'Array', 'Returns a new two-element array containing the elements before and from `index`, leaving the original array untouched.'),
    method('group', 'size: Number', 'Array', 'Splits the array in place into sub-arrays of `size`.'),
    method('grouped', 'size: Number', 'Array', 'Returns a new array split into sub-arrays of `size`.'),
    method('empty', '', 'Boolean', 'Returns true when the array has no elements.'),
    method('collect', 'value: Any, keep_idx?: Boolean', 'Array', 'Returns every occurrence of `value`, optionally paired with its index.'),
    method('map', 'func: Function', 'Array', 'Replaces every element with `func(element, index?)` in place. The callback may take an optional second index parameter.'),
    method('mapped', 'func: Function', 'Array', 'Returns a new array with every element replaced by `func(element, index?)`. The callback may take an optional second index parameter.'),
    method('filter', 'predicate: Function', 'Array', 'Keeps elements for which `predicate(element)` is true, in place.'),
    method('filtered', 'predicate: Function', 'Array', 'Returns a new array with elements matching `predicate`.')
];

const setInstance = [
    method('add', 'value: Any', 'Set', 'Adds a value when it is not already present and returns the set.'),
    method('remove', 'value: Any', 'Set', 'Removes a value and returns the set.'),
    method('get', 'index: Number', 'Any', 'Returns the element at `index`, or null.'),
    method('set', 'index: Number, value: Any', 'Set', 'Replaces the element at `index`, keeping values unique.'),
    method('contains', 'value: Any', 'Boolean', 'Returns true when `value` is in the set.'),
    method('length', '', 'Number', 'Returns the number of elements.'),
    method('clear', '', 'Set', 'Removes every element and returns the set.'),
    method('pop', '', 'Any', 'Removes and returns the last element.'),
    method('shift', '', 'Any', 'Removes and returns the first element.'),
    method('slip', 'index: Number', 'Any', 'Removes and returns the element at `index`, or null when out of range.'),
    method('index', 'value: Any', 'Number|Null', 'Returns the index of `value`, or null.'),
    method('first', '', 'Any', 'Returns the first element, or null when empty.'),
    method('last', '', 'Any', 'Returns the last element, or null when empty.'),
    method('insert', 'index: Number, value: Any', 'Set', 'Inserts a value at `index` and returns the set.'),
    method('slice', 'range: Range', 'Set', 'Mutates the set to the selected range and returns it.'),
    method('sliced', 'range: Range', 'Set', 'Returns a new set containing the selected range.'),
    method('reverse', '', 'Set', 'Reverses the set in place and returns it.'),
    method('reversed', '', 'Set', 'Returns a reversed copy of the set.'),
    method('sort', '', 'Set', 'Sorts the set in place. Elements must share one comparable type.'),
    method('sorted', '', 'Set', 'Returns a sorted copy of the set.'),
    method('shuffle', '', 'Set', 'Shuffles the set in place and returns it.'),
    method('shuffled', '', 'Set', 'Returns a shuffled copy of the set.'),
    method('split', 'index: Number', 'Set', 'Replaces the set in place with a two-element set containing the elements before and from `index`. Negative indexes count from the end and are clamped to the set bounds.'),
    method('splitted', 'index: Number', 'Set', 'Returns a new two-element set containing the elements before and from `index`, leaving the original set untouched.'),
    method('group', 'size: Number', 'Set', 'Splits the set in place into sub-sets of `size`.'),
    method('grouped', 'size: Number', 'Set', 'Returns a new set split into sub-sets of `size`.'),
    method('empty', '', 'Boolean', 'Returns true when the set has no elements.'),
    method('map', 'func: Function', 'Set', 'Replaces every element with `func(element, index?)` in place and removes duplicates. The callback may take an optional second index parameter.'),
    method('mapped', 'func: Function', 'Set', 'Returns a new set with every element replaced by `func(element, index?)`. The callback may take an optional second index parameter.'),
    method('filter', 'predicate: Function', 'Set', 'Keeps elements for which `predicate(element)` is true, in place.'),
    method('filtered', 'predicate: Function', 'Set', 'Returns a new set with elements matching `predicate`.')
];

const mapInstance = [
    method('set', 'key: Any, value: Any', 'Map', 'Associates `value` with `key` and returns the map.'),
    method('get', 'key: Any', 'Any', 'Returns the value for `key`, or null.'),
    method('has', 'key: Any', 'Boolean', 'Returns true when `key` is present.'),
    method('remove', 'key: Any', 'Map', 'Removes `key` and returns the map.'),
    method('length', '', 'Number', 'Returns the number of key/value pairs.'),
    method('keys', '', 'Array', 'Returns every key in the map.'),
    method('values', '', 'Array', 'Returns every value in the map.'),
    method('pairs', '', 'Array', 'Returns an array of `[key, value]` tuples.'),
    method('clear', '', 'Map', 'Removes every pair and returns the map.')
];

const staticCollection = (name: string, otherType: string, description: string): MemberSpec[] => [
    method('new', '...args: Any', name, `Creates a new ${name} with optional initial values.`, true),
    method('from', `other: ${otherType}`, name, `Creates a new ${name} from ${description}.`, true),
    method('concat', `${name.toLowerCase()}: ${name}, other: ${name}`, name, `Returns a new ${name} containing the elements of both collections.`, true)
];

export const BUILTIN_TYPES: Record<string, BuiltinTypeSpec> = {
    Array: {
        name: 'Array',
        description: 'Ordered, mutable collection of values.',
        staticMethods: staticCollection('Array', 'Array|Set|Range', 'an Array, Set or Range'),
        instanceMethods: arrayInstance,
        properties: []
    },
    Set: {
        name: 'Set',
        description: 'Ordered collection of unique values.',
        staticMethods: staticCollection('Set', 'Array|Set|Range', 'an Array, Set or Range'),
        instanceMethods: setInstance,
        properties: []
    },
    Map: {
        name: 'Map',
        description: 'Collection of key/value pairs with deep-equality keys.',
        staticMethods: [
            method('new', 'initial?: Array', 'Map', 'Creates a Map, optionally from an Array of `[key, value]` tuples.', true),
            method('from', 'other: Struct', 'Map', 'Creates a Map from a struct instance properties.', true),
            method('concat', 'map: Map, other: Map', 'Map', 'Returns a new Map containing the pairs of both maps.', true)
        ],
        instanceMethods: mapInstance,
        properties: []
    },
    Range: {
        name: 'Range',
        description: 'Inclusive numeric range with an optional step.',
        staticMethods: [
            method('new', 'start: Number, end: Number', 'Range', 'Creates an inclusive range from `start` to `end`.', true),
            method('new', 'start: Number, step: Number, end: Number', 'Range', 'Creates a stepped inclusive range.', true)
        ],
        instanceMethods: [
            method('contains', 'value: Number', 'Boolean', 'Returns true when `value` is inside the range.'),
            method('reverse', '', 'Range', 'Reverses the range in place and returns it.'),
            method('reversed', '', 'Range', 'Returns a reversed copy of the range.')
        ],
        properties: [
            property('start', 'Number', 'The start (first element) of the range.'),
            property('end', 'Number', 'The end (last element) of the range.'),
            property('step', 'Number', 'The step of the range (defaults to `1` when not specified).')
        ]
    },
    Error: {
        name: 'Error',
        description: 'Error value that can be thrown and caught.',
        staticMethods: [
            method('new', 'msg: String, type?: String', 'Error', 'Creates an Error with a message and an optional type (defaults to Runtime).', true)
        ],
        instanceMethods: [
            method('throw', '', 'Never', 'Throws this error to the nearest catch block.')
        ],
        properties: [
            property('message', 'String', 'The error message.'),
            property('type', 'String', 'The error type (defaults to `Runtime`).')
        ]
    }
};
