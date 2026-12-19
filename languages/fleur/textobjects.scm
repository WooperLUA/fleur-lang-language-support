(function_declaration body: (_) @function.inside) @function.around
(procedure_declaration body: (_) @function.inside) @function.around
(method_declaration body: (_) @function.inside) @function.around
(struct_declaration) @class.around
(line_comment)+ @comment.around
