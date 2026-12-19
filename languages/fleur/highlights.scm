; Syntax highlighting for Fleur.
; Tree-sitter captures supported by Zed.

(line_comment) @comment

(string) @string
(escape_sequence) @string.escape
(number) @number
(boolean) @boolean
(null) @constant.builtin

[
  "var" "const" "func" "proc" "struct" "type"
  "if" "else" "when" "for" "while" "in"
  "return" "try" "catch" "import" "pub"
  "break" "continue"
  "and" "or" "xor" "not" "band" "bor" "bxor" "bshl" "bshr"
] @keyword

[
  "=" "+=" "-=" "*=" "/=" "%=" "^=" "??="
  "??" "==" "!=" "<" ">" "<=" ">="
  "+" "-" "*" "/" "%" "^" ".." "=>" "@" "#"
] @operator

["." "::" "," ";" ":"] @punctuation.delimiter
["{" "}" "[" "]" "(" ")"] @punctuation.bracket

(type_annotation (type_union (identifier) @type))
(type_alias_declaration name: (identifier) @type)
(struct_declaration name: (identifier) @type)
(struct_literal type: (identifier) @type)
(method_declaration receiver: (identifier) @type)

((identifier) @type.builtin
  (#match? @type.builtin "^(Any|Array|Boolean|Function|Map|NativeFunction|Null|Number|Range|Set|String)$"))

(member_expression property: (identifier) @property)
(struct_field name: (identifier) @property)
(struct_property name: (identifier) @property)

; Call sites come after the property rule so methods/functions win the highlight.
(function_declaration name: (identifier) @function)
(procedure_declaration name: (identifier) @function)
(method_declaration name: (identifier) @function)
(call_expression function: (identifier) @function)
(call_expression function: (member_expression property: (identifier) @function))

; Struct types used as method receivers, e.g. `Point::new` or `Error::new`.
((member_expression object: (identifier) @type)
  (#match? @type "^[A-Z]"))

; Standard-library modules, e.g. `io::print`, `math::sqrt`, `str::format`.
; Use `@type` instead of `@namespace` so themes without a namespace color
; (such as Transparent Prism) still give modules a distinct highlight.
((member_expression object: (identifier) @type)
  (#match? @type "^(io|math|str|time|reflect|regex|crypto|json|http|test|tui|types|yaml|file|dir|encoding|ffi|os)$"))

(parameter name: (identifier) @variable.parameter)
(variable_declaration name: (identifier) @variable)
(for_statement name: (identifier) @variable)
(for_statement index: (identifier) @variable)
(try_statement error: (identifier) @variable)

((identifier) @variable.special
  (#eq? @variable.special "this"))
