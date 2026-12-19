/**
 * Tree-sitter grammar for the Fleur programming language.
 *
 * The grammar is intentionally permissive: it is used by Zed for syntax
 * highlighting, outlining and indentation, while semantic features come from
 * the Fleur language server.
 */
const PREC = {
    assignment: 1,
    null_coalesce: 2,
    or: 3,
    xor: 4,
    and: 5,
    band: 6,
    bxor: 7,
    bor: 8,
    equality: 9,
    relational: 10,
    shift: 11,
    range: 12,
    additive: 13,
    multiplicative: 14,
    unary: 15,
    call: 16,
    member: 17
};

const commaSep = (rule) => seq(rule, repeat(seq(',', rule)));

module.exports = grammar({
    name: 'fleur',

    extras: ($) => [/\s/, $.line_comment],

    word: ($) => $.identifier,

    conflicts: ($) => [
        [$.struct_literal, $._expression],
        [$.block, $.map_literal],
        [$.method_declaration, $._expression],
        [$._statement, $._expression],
        [$.try_statement, $._statement],
        [$.if_statement, $._statement],
        [$.for_statement, $._statement],
        [$.while_statement, $._statement],
        [$.arguments, $.parenthesized_expression],
        [$._statement, $.when_case],
        [$.range_expression]
    ],

    rules: {
        source_file: ($) => repeat(choice($._statement, $.method_declaration)),

        line_comment: ($) => token(seq('//', /[^\n]*/)),

        identifier: ($) => /[A-Za-z_][A-Za-z0-9_]*/,

        number: ($) => /(\d+(_\d+)*(\.\d+(_\d+)*)?|\.\d+(_\d+)*)/,

        string: ($) => seq(
            '"',
            repeat(choice(
                $.escape_sequence,
                /[^"\\]+/
            )),
            '"'
        ),

        escape_sequence: ($) => token(seq('\\', choice(/[ntr"\\]/, /x[0-9a-fA-F]{2}/))),

        _statement: ($) => choice(
            $.import_statement,
            $.type_alias_declaration,
            $.struct_declaration,
            $.function_declaration,
            $.procedure_declaration,
            $.variable_declaration,
            $.if_statement,
            $.when_expression,
            $.for_statement,
            $.while_statement,
            $.return_statement,
            $.try_statement,
            $.break_statement,
            $.continue_statement,
            $.block,
            $.expression_statement
        ),

        // ── Declarations ─────────────────────────────────────────────

        import_statement: ($) => seq(
            'import',
            '[',
            optional(commaSep($.identifier)),
            optional(','),
            ']',
            'in',
            field('source', $.string),
            ';'
        ),

        type_alias_declaration: ($) => seq(
            optional('pub'),
            'type',
            field('name', $.identifier),
            '=',
            field('value', $.type_union),
            ';'
        ),

        type_union: ($) => seq(
            $.identifier,
            repeat(seq('or', $.identifier))
        ),

        struct_declaration: ($) => seq(
            optional('pub'),
            'struct',
            field('name', $.identifier),
            '{',
            optional(commaSep($.struct_field)),
            optional(','),
            '}'
        ),

        struct_field: ($) => seq(
            field('name', $.identifier),
            optional($.type_annotation)
        ),

        function_declaration: ($) => seq(
            optional('pub'),
            'func',
            field('name', $.identifier),
            field('parameters', $.parameters),
            optional($.type_annotation),
            field('body', $._function_body)
        ),

        procedure_declaration: ($) => seq(
            optional('pub'),
            'proc',
            field('name', $.identifier),
            field('parameters', $.parameters),
            field('body', $._function_body)
        ),

        method_declaration: ($) => seq(
            field('receiver', $.identifier),
            '::',
            field('name', $.identifier),
            field('parameters', $.parameters),
            optional($.type_annotation),
            field('body', $._function_body)
        ),

        _function_body: ($) => choice(
            $.block,
            seq('=>', field('value', $._expression), optional(';')),
            $.return_statement,
            $.expression_statement
        ),

        parameters: ($) => seq(
            '(',
            optional(commaSep($.parameter)),
            optional(','),
            ')'
        ),

        parameter: ($) => seq(
            field('name', $.identifier),
            optional($.type_annotation),
            optional(seq('=', field('default', $._expression)))
        ),

        type_annotation: ($) => seq(':', $.type_union),

        variable_declaration: ($) => seq(
            optional('pub'),
            choice('var', 'const'),
            field('name', $.identifier),
            optional($.type_annotation),
            '=',
            field('value', $._expression),
            ';'
        ),

        // ── Statements ───────────────────────────────────────────────

        block: ($) => seq('{', repeat($._statement), '}'),

        if_statement: ($) => prec.right(seq(
            'if',
            field('condition', $._expression),
            field('consequent', choice($.block, $._statement)),
            optional(seq(
                'else',
                field('alternative', choice($.if_statement, $.block, $._statement))
            ))
        )),

        when_expression: ($) => seq(
            'when',
            field('value', $._expression),
            '{',
            repeat($.variable_declaration),
            repeat($.when_case),
            '}'
        ),

        when_case: ($) => seq(
            field('pattern', choice('else', commaSep1($._expression))),
            '=>',
            field('body', choice($.block, $._statement))
        ),

        for_statement: ($) => seq(
            'for',
            field('name', $.identifier),
            optional(seq(',', field('index', $.identifier))),
            'in',
            field('iterable', $._expression),
            field('body', choice($.block, $._statement))
        ),

        while_statement: ($) => seq(
            'while',
            field('condition', $._expression),
            field('body', choice($.block, $._statement))
        ),

        return_statement: ($) => seq('return', $._expression, ';'),

        try_statement: ($) => seq(
            'try',
            field('body', choice($.block, $._statement)),
            'catch',
            field('error', $.identifier),
            field('handler', choice($.block, $._statement))
        ),

        break_statement: ($) => seq('break', ';'),

        continue_statement: ($) => seq('continue', ';'),

        expression_statement: ($) => seq($._expression, ';'),

        // ── Expressions ──────────────────────────────────────────────

        _expression: ($) => choice(
            $.assignment_expression,
            $.binary_expression,
            $.range_expression,
            $.unary_expression,
            $.call_expression,
            $.member_expression,
            $.index_expression,
            $.lambda,
            $.when_expression,
            $.conditional_expression,
            $.struct_literal,
            $.map_literal,
            $.set_literal,
            $.array_literal,
            $.parenthesized_expression,
            $.identifier,
            $.number,
            $.string,
            $.boolean,
            $.null
        ),

        assignment_expression: ($) => prec.right(PREC.assignment, seq(
            field('left', $._expression),
            field('operator', choice('=', '+=', '-=', '*=', '/=', '%=', '^=', '??=')),
            field('right', $._expression)
        )),

        binary_expression: ($) => choice(
            prec.left(PREC.null_coalesce, seq($._expression, '??', $._expression)),
            prec.left(PREC.or, seq($._expression, 'or', $._expression)),
            prec.left(PREC.xor, seq($._expression, 'xor', $._expression)),
            prec.left(PREC.and, seq($._expression, 'and', $._expression)),
            prec.left(PREC.band, seq($._expression, 'band', $._expression)),
            prec.left(PREC.bxor, seq($._expression, 'bxor', $._expression)),
            prec.left(PREC.bor, seq($._expression, 'bor', $._expression)),
            prec.left(PREC.equality, seq($._expression, choice('==', '!='), $._expression)),
            prec.left(PREC.relational, seq($._expression, choice('<', '>', '<=', '>='), $._expression)),
            prec.left(PREC.shift, seq($._expression, choice('bshl', 'bshr'), $._expression)),
            prec.left(PREC.additive, seq($._expression, choice('+', '-'), $._expression)),
            prec.left(PREC.multiplicative, seq($._expression, choice('*', '/', '%', '^'), $._expression))
        ),

        range_expression: ($) => prec.left(PREC.range, seq(
            $._expression,
            '..',
            $._expression,
            optional(seq('..', $._expression))
        )),

        unary_expression: ($) => prec.left(PREC.unary, seq(
            choice('not', '-', '@'),
            $._expression
        )),

        call_expression: ($) => prec.left(PREC.call, seq(
            field('function', $._expression),
            field('arguments', $.arguments)
        )),

        arguments: ($) => seq('(', optional(commaSep($._expression)),
            optional(','),
            ')'),

        member_expression: ($) => prec.left(PREC.member, seq(
            field('object', $._expression),
            choice('.', '::'),
            field('property', $.identifier)
        )),

        index_expression: ($) => prec.left(PREC.call, seq(
            field('object', $._expression),
            '[',
            field('index', $._expression),
            ']'
        )),

        lambda: ($) => seq(
            choice('func', 'proc'),
            field('parameters', $.parameters),
            optional($.type_annotation),
            choice(
                $.block,
                seq(optional('=>'), $._expression)
            )
        ),

        conditional_expression: ($) => prec.right(seq(
            'if',
            field('condition', $._expression),
            field('consequent', $._expression),
            'else',
            field('alternative', $._expression)
        )),

        struct_literal: ($) => seq(
            field('type', $.identifier),
            '{',
            optional(commaSep($.struct_property)),
            optional(','),
            '}'
        ),

        struct_property: ($) => seq(
            field('name', $.identifier),
            ':',
            field('value', $._expression)
        ),

        map_literal: ($) => seq(
            '{',
            optional(commaSep($.map_entry)),
            optional(','),
            '}'
        ),

        map_entry: ($) => seq(
            field('key', $._expression),
            ':',
            field('value', $._expression)
        ),

        array_literal: ($) => seq(
            '[',
            optional(commaSep($._expression)),
            optional(','),
            ']'
        ),

        set_literal: ($) => seq(
            '#',
            '[',
            optional(commaSep($._expression)),
            optional(','),
            ']'
        ),

        parenthesized_expression: ($) => seq('(', $._expression, ')'),

        boolean: ($) => choice('true', 'false'),

        null: ($) => 'null'
    }
});

function commaSep1(rule) {
    return commaSep(rule);
}
