import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverPath = process.env.FLEUR_SERVER_PATH ?? path.join(root, 'server/out/server.js');
const server = spawn(process.execPath, [serverPath, '--stdio'], {
    stdio: ['pipe', 'pipe', 'pipe']
});

let buffer = Buffer.alloc(0);
let nextId = 1;
const pending = new Map();
const diagnosticsByUri = new Map();
let stderr = '';

server.stdout.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
        const headerEnd = buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) break;
        const length = Number(/Content-Length: (\d+)/i.exec(buffer.subarray(0, headerEnd).toString())?.[1]);
        const start = headerEnd + 4;
        if (buffer.length < start + length) break;
        const message = JSON.parse(buffer.subarray(start, start + length).toString());
        buffer = buffer.subarray(start + length);
        if (message.id !== undefined && pending.has(message.id)) {
            const { resolve, reject } = pending.get(message.id);
            pending.delete(message.id);
            message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result);
        } else if (message.method === 'textDocument/publishDiagnostics') {
            diagnosticsByUri.set(message.params.uri, message.params.diagnostics);
        }
    }
});
server.stderr.on('data', (chunk) => { stderr += chunk; });

function send(message) {
    const body = JSON.stringify(message);
    server.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
}

function request(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timeout: ${method}\n${stderr}`)), 8000);
        pending.set(id, {
            resolve: (value) => { clearTimeout(timer); resolve(value); },
            reject: (error) => { clearTimeout(timer); reject(error); }
        });
        send({ jsonrpc: '2.0', id, method, params });
    });
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

await request('initialize', { processId: process.pid, rootUri: null, capabilities: {} });
send({ jsonrpc: '2.0', method: 'initialized', params: {} });

let failures = 0;
function check(name, condition, detail = '') {
    if (condition) {
        console.log(`ok   ${name}`);
    } else {
        failures++;
        console.log(`FAIL ${name}${detail ? `: ${detail}` : ''}`);
    }
}

const valid = `struct Point {
    x: Number,
    y: Number
}

Point::new(x: Number, y: Number) {
    return Point { x: x, y: y };
}

Point::length(): Number {
    return this.x + this.y;
}

func add(a: Number, b: Number): Number {
    return a + b;
}

const p = Point::new(1, 2);
const total = add(p.x, p.y);
`;
const validUri = 'file:///C:/tmp/fleur-valid.flr';
send({
    jsonrpc: '2.0',
    method: 'textDocument/didOpen',
    params: { textDocument: { uri: validUri, languageId: 'fleur', version: 1, text: valid } }
});
await delay(100);

check('valid file has no diagnostics', (diagnosticsByUri.get(validUri) ?? []).length === 0);

const completion = await request('textDocument/completion', {
    textDocument: { uri: validUri },
    position: { line: 18, character: 20 }
});
check('member completion on `p.` returns x and y', completion?.map((item) => item.label).sort().join(',') === 'x,y');

const hover = await request('textDocument/hover', {
    textDocument: { uri: validUri },
    position: { line: 18, character: 15 }
});
check('hover on `add` shows its signature', hover?.contents?.value?.includes('func add(a: Number, b: Number): Number'));

const signature = await request('textDocument/signatureHelp', {
    textDocument: { uri: validUri },
    position: { line: 18, character: 19 }
});
check('signature help for `add`', signature?.signatures?.[0]?.label?.includes('add(a: Number, b: Number)'));

const definition = await request('textDocument/definition', {
    textDocument: { uri: validUri },
    position: { line: 18, character: 18 }
});
check('go to definition on `p`', definition?.range?.start?.line === 17);

const symbols = await request('textDocument/documentSymbol', { textDocument: { uri: validUri } });
check('document symbols include structs and functions', symbols?.some((entry) => entry.name === 'Point') && symbols?.some((entry) => entry.name === 'add'));

const invalid = `func broken() {
    const text = "unterminated;
    if true {
        return 1;
}
`;
const invalidUri = 'file:///C:/tmp/fleur-invalid.flr';
send({
    jsonrpc: '2.0',
    method: 'textDocument/didOpen',
    params: { textDocument: { uri: invalidUri, languageId: 'fleur', version: 1, text: invalid } }
});
await delay(100);

const invalidDiagnostics = diagnosticsByUri.get(invalidUri) ?? [];
check('invalid file reports diagnostics', invalidDiagnostics.length >= 2, `${invalidDiagnostics.length} reported`);
check('unterminated string diagnostic', invalidDiagnostics.some((entry) => entry.message.includes('Unterminated string')));
check('unclosed delimiter diagnostic', invalidDiagnostics.some((entry) => entry.message.includes('Unclosed')));

const moduleUri = 'file:///C:/tmp/fleur-module.flr';
send({
    jsonrpc: '2.0',
    method: 'textDocument/didOpen',
    params: {
        textDocument: {
            uri: moduleUri,
            languageId: 'fleur',
            version: 1,
            text: 'proc broken() {\n    str::missing_method();\n}\n'
        }
    }
});
await delay(100);

const moduleDiagnostics = diagnosticsByUri.get(moduleUri) ?? [];
check('unknown module method diagnostic', moduleDiagnostics.some((entry) => entry.message.includes('Unknown method')));

send({
    jsonrpc: '2.0',
    method: 'workspace/didChangeConfiguration',
    params: { settings: { fleur: { diagnostics: { enabled: false } } } }
});
await delay(100);
check('diagnostics can be disabled', (diagnosticsByUri.get(moduleUri) ?? []).length === 0);

send({
    jsonrpc: '2.0',
    method: 'workspace/didChangeConfiguration',
    params: { settings: { fleur: { diagnostics: { enabled: true } } } }
});
await delay(100);
check(
    'diagnostics can be re-enabled',
    (diagnosticsByUri.get(moduleUri) ?? []).some((entry) => entry.message.includes('Unknown method'))
);

const modernLines = [
    'struct Point {',
    '    x: Number,',
    '    y: Number',
    '}',
    '',
    'const p = Point { x: 1, y: 2 };',
    'const copy = @p;',
    'const text = str::reverse("abc");',
    'var arr = [1, 2, 3];',
    'arr::shuffle();',
    'arr::splitted(1);',
    'arr::slip(0);',
    'for elt, idx in arr {',
    '    io::print(idx, elt);',
    '}',
    'const unique = #[1, 2, 2, 3];',
    'const combined = arr + [4, 5];',
    'const slice = arr[1..2];',
    'for ch in "fleur" {',
    '    io::print(ch);',
    '}',
    'const classified = when p.x {',
    '    const threshold = 1;',
    '    p.x > threshold => "high";',
    '    else => "low";',
    '};',
    'copy.',
    'arr::',
    'str::',
    'unique::',
    'ffi::',
    'ffi.',
    'const exponent = math::exp(1);',
    'const parsed = math::int("0x10") + math::float("1.24");',
    'math::',
    'const cb = ffi::callback(func(x) x, "int(int)");',
    'const range = 1..2..10;',
    'range.',
    'range::',
    'const err = Error::new("boom", "Custom");',
    'err.',
    'err::',
    'range.start;',
    'range.step;',
    'err.message;',
    'err.type;'
];
const modernUri = 'file:///C:/tmp/fleur-modern.flr';
send({
    jsonrpc: '2.0',
    method: 'textDocument/didOpen',
    params: {
        textDocument: {
            uri: modernUri,
            languageId: 'fleur',
            version: 1,
            text: modernLines.join('\n')
        }
    }
});
await delay(100);

check('new syntax has no diagnostics', (diagnosticsByUri.get(modernUri) ?? []).length === 0);
const copyHover = await request('textDocument/hover', {
    textDocument: { uri: modernUri },
    position: { line: 6, character: 7 }
});
check('clone operator preserves inferred type', copyHover?.contents?.value?.includes('const copy: Point'));
const reverseHover = await request('textDocument/hover', {
    textDocument: { uri: modernUri },
    position: { line: 7, character: 22 }
});
check('str::reverse hover', reverseHover?.contents?.value?.includes('str::reverse(s: String): String'));
const indexHover = await request('textDocument/hover', {
    textDocument: { uri: modernUri },
    position: { line: 13, character: 15 }
});
check('for-loop index variable hover', indexHover?.contents?.value?.includes('loop idx: Number'));
const uniqueHover = await request('textDocument/hover', {
    textDocument: { uri: modernUri },
    position: { line: 15, character: 8 }
});
check('set literal infers Set type', uniqueHover?.contents?.value?.includes('const unique: Set'));
const combinedHover = await request('textDocument/hover', {
    textDocument: { uri: modernUri },
    position: { line: 16, character: 8 }
});
check('array concatenation infers Array type', combinedHover?.contents?.value?.includes('const combined: Array'));
const sliceHover = await request('textDocument/hover', {
    textDocument: { uri: modernUri },
    position: { line: 17, character: 7 }
});
check('range slice infers Array type', sliceHover?.contents?.value?.includes('const slice: Array'));
const charHover = await request('textDocument/hover', {
    textDocument: { uri: modernUri },
    position: { line: 19, character: 15 }
});
check('string iteration loop variable is String', charHover?.contents?.value?.includes('loop ch: String'));
const copyCompletion = await request('textDocument/completion', {
    textDocument: { uri: modernUri },
    position: { line: 26, character: 5 }
});
check('clone result member completion', copyCompletion?.map((item) => item.label).sort().join(',') === 'x,y');
const arrayCompletion = await request('textDocument/completion', {
    textDocument: { uri: modernUri },
    position: { line: 27, character: 5 }
});
check(
    'array completion includes new collection methods',
    ['shuffle', 'shuffled', 'split', 'splitted', 'slip'].every((name) =>
        arrayCompletion?.some((item) => item.label === name)
    )
);
const strCompletion = await request('textDocument/completion', {
    textDocument: { uri: modernUri },
    position: { line: 28, character: 5 }
});
check('str completion includes reverse', strCompletion?.some((item) => item.label === 'reverse'));
const setCompletion = await request('textDocument/completion', {
    textDocument: { uri: modernUri },
    position: { line: 29, character: 8 }
});
check('set completion includes new collection methods', ['shuffle', 'split', 'slip'].every((name) =>
    setCompletion?.some((item) => item.label === name)
));
check(
    'array and set map completions document the optional index callback',
    ['map', 'mapped'].every((name) => {
        const arrayItem = arrayCompletion?.find((item) => item.label === name);
        const setItem = setCompletion?.find((item) => item.label === name);
        return [arrayItem, setItem].every((item) => item?.documentation?.value?.includes('index'));
    })
);
const ffiCompletion = await request('textDocument/completion', {
    textDocument: { uri: modernUri },
    position: { line: 30, character: 5 }
});
check('ffi completion includes native helpers', ['open', 'close', 'alloc', 'calloc', 'realloc', 'free', 'alloc_string', 'callback', 'close_callback', 'read_string', 'read_bytes', 'write_bytes', 'read_u32', 'write_u32'].every((name) =>
    ffiCompletion?.some((item) => item.label === name)
));
const ffiCallbackHover = await request('textDocument/hover', {
    textDocument: { uri: modernUri },
    position: { line: 35, character: 18 }
});
check('ffi callback hover documents the signature argument', ffiCallbackHover?.contents?.value?.includes('ffi::callback(handler: Function, signature: String): Number'));
const ffiPropertyCompletion = await request('textDocument/completion', {
    textDocument: { uri: modernUri },
    position: { line: 31, character: 4 }
});
check('ffi property completion includes suffix, pointer_size and libc', ['suffix', 'pointer_size', 'libc'].every((name) =>
    ffiPropertyCompletion?.some((item) => item.label === name)
));
const expHover = await request('textDocument/hover', {
    textDocument: { uri: modernUri },
    position: { line: 32, character: 24 }
});
check('math::exp hover shows its signature', expHover?.contents?.value?.includes('math::exp(x: Number): Number'));
const intHover = await request('textDocument/hover', {
    textDocument: { uri: modernUri },
    position: { line: 33, character: 22 }
});
check('math::int hover accepts Number or String', intHover?.contents?.value?.includes('math::int(x: Number|String): Number'));
const mathCompletion = await request('textDocument/completion', {
    textDocument: { uri: modernUri },
    position: { line: 34, character: 6 }
});
check('math completion includes exp', mathCompletion?.some((item) => item.label === 'exp'));
const rangePropertyCompletion = await request('textDocument/completion', {
    textDocument: { uri: modernUri },
    position: { line: 37, character: 6 }
});
check(
    'range property completion includes start, end and step',
    ['start', 'end', 'step'].every((name) => rangePropertyCompletion?.some((item) => item.label === name))
);
const rangeMethodCompletion = await request('textDocument/completion', {
    textDocument: { uri: modernUri },
    position: { line: 38, character: 7 }
});
check(
    'range methods no longer include start, end or step',
    ['contains', 'reverse', 'reversed'].every((name) => rangeMethodCompletion?.some((item) => item.label === name)) &&
    ['start', 'end', 'step'].every((name) => !rangeMethodCompletion?.some((item) => item.label === name))
);
const errorPropertyCompletion = await request('textDocument/completion', {
    textDocument: { uri: modernUri },
    position: { line: 40, character: 4 }
});
check(
    'error property completion includes message and type',
    ['message', 'type'].every((name) => errorPropertyCompletion?.some((item) => item.label === name))
);
const errorMethodCompletion = await request('textDocument/completion', {
    textDocument: { uri: modernUri },
    position: { line: 41, character: 5 }
});
check(
    'error method completion includes throw',
    errorMethodCompletion?.some((item) => item.label === 'throw')
);
const rangeStartHover = await request('textDocument/hover', {
    textDocument: { uri: modernUri },
    position: { line: 42, character: 8 }
});
check(
    'range property hover shows its type',
    rangeStartHover?.contents?.value?.includes('Range.start: Number'),
    JSON.stringify(rangeStartHover)
);
const rangeStepHover = await request('textDocument/hover', {
    textDocument: { uri: modernUri },
    position: { line: 43, character: 8 }
});
check('range step property hover demonstrates default', rangeStepHover?.contents?.value?.includes('Range.step: Number'));
const errorMessageHover = await request('textDocument/hover', {
    textDocument: { uri: modernUri },
    position: { line: 44, character: 5 }
});
check('error message property hover shows its type', errorMessageHover?.contents?.value?.includes('Error.message: String'));
const errorTypeHover = await request('textDocument/hover', {
    textDocument: { uri: modernUri },
    position: { line: 45, character: 5 }
});
check('error type property hover shows its type', errorTypeHover?.contents?.value?.includes('Error.type: String'));

const formatUri = 'file:///C:/tmp/fleur-format.flr';
const messyDocument = [
    '',
    '',
    'func add(a:Number,b:Number):Number{',
    '',
    '',
    'const total=a+b * -2; // keep // in comment',
    'if (total>0) or',
    '(total==0)',
    '{',
    'io::print("a // b", total, -1, #[1,2], arr[1..2], @p, math::sqrt(total));',
    '}',
    'else',
    'return total;',
    'const chain = LazyList::new([1, 2, 3])',
    '::add(67)',
    '::reversed();',
    'const fib = func(n: Number)',
    'when n {',
    '0 => 0;',
    'else => fib(n-1)+fib(n-2);',
    '};',
    '}',
    '',
    ''
].join('\n');
const formattedDocument = [
    'func add(a: Number, b: Number): Number {',
    '',
    '    const total = a + b * -2; // keep // in comment',
    '    if (total > 0) or',
    '        (total == 0)',
    '    {',
    '        io::print("a // b", total, -1, #[1, 2], arr[1..2], @p, math::sqrt(total));',
    '    }',
    '    else',
    '        return total;',
    '    const chain = LazyList::new([1, 2, 3])',
    '        ::add(67)',
    '        ::reversed();',
    '    const fib = func(n: Number)',
    '        when n {',
    '            0 => 0;',
    '            else => fib(n - 1) + fib(n - 2);',
    '        };',
    '}',
    ''
].join('\n');

send({
    jsonrpc: '2.0',
    method: 'textDocument/didOpen',
    params: {
        textDocument: {
            uri: formatUri,
            languageId: 'fleur',
            version: 1,
            text: messyDocument
        }
    }
});
await delay(50);

const formatEdits = await request('textDocument/formatting', {
    textDocument: { uri: formatUri },
    options: { tabSize: 4, insertSpaces: true }
});
check(
    'formatter normalizes spacing, indentation, comments and blank lines',
    formatEdits?.length === 1 && formatEdits[0]?.newText === formattedDocument,
    JSON.stringify(formatEdits?.[0]?.newText ?? formatEdits)
);
check(
    'formatter returns a full-document edit',
    formatEdits?.[0]?.range?.start?.line === 0 &&
    formatEdits?.[0]?.range?.start?.character === 0 &&
    formatEdits?.[0]?.range?.end?.line === messyDocument.split('\n').length - 1 &&
    formatEdits?.[0]?.range?.end?.character === 0
);

send({
    jsonrpc: '2.0',
    method: 'textDocument/didChange',
    params: {
        textDocument: { uri: formatUri, version: 2 },
        contentChanges: [{ text: formattedDocument }]
    }
});
await delay(50);
const secondFormat = await request('textDocument/formatting', {
    textDocument: { uri: formatUri },
    options: { tabSize: 4, insertSpaces: true }
});
check('formatter is idempotent', Array.isArray(secondFormat) && secondFormat.length === 0);

const tabsUri = 'file:///C:/tmp/fleur-tabs.flr';
send({
    jsonrpc: '2.0',
    method: 'textDocument/didOpen',
    params: {
        textDocument: {
            uri: tabsUri,
            languageId: 'fleur',
            version: 1,
            text: 'func tabs(){\nif true{\nreturn 1;\n}\n}\n'
        }
    }
});
await delay(50);
const tabEdits = await request('textDocument/formatting', {
    textDocument: { uri: tabsUri },
    options: { tabSize: 4, insertSpaces: false }
});
check(
    'formatter honors tab indentation when insertSpaces is false',
    tabEdits?.[0]?.newText === 'func tabs() {\n\tif true {\n\t\treturn 1;\n\t}\n}\n',
    JSON.stringify(tabEdits?.[0]?.newText ?? tabEdits)
);

const crlfUri = 'file:///C:/tmp/fleur-crlf.flr';
send({
    jsonrpc: '2.0',
    method: 'textDocument/didOpen',
    params: {
        textDocument: {
            uri: crlfUri,
            languageId: 'fleur',
            version: 1,
            text: 'func crlf(){\r\nreturn 1;\r\n}\r\n'
        }
    }
});
await delay(50);
const crlfEdits = await request('textDocument/formatting', {
    textDocument: { uri: crlfUri },
    options: { tabSize: 4, insertSpaces: true }
});
check(
    'formatter preserves CRLF line endings',
    crlfEdits?.[0]?.newText === 'func crlf() {\r\n    return 1;\r\n}\r\n',
    JSON.stringify(crlfEdits?.[0]?.newText ?? crlfEdits)
);

const aliasProject = fs.mkdtempSync(path.join(os.tmpdir(), 'fleur-alias-'));
fs.mkdirSync(path.join(aliasProject, 'src', 'nested'), { recursive: true });
fs.writeFileSync(
    path.join(aliasProject, 'fleur.json'),
    JSON.stringify({ aliases: { '@': './src' } })
);
const aliasLibrary = path.join(aliasProject, 'src', 'lib.flr');
fs.writeFileSync(aliasLibrary, 'pub const aliasValue = 42;\n');
const aliasMain = path.join(aliasProject, 'src', 'nested', 'main.flr');
const aliasText = 'import [aliasValue] in "@/lib.flr";\nconst x = aliasValue;\n';
fs.writeFileSync(aliasMain, aliasText);
const aliasUri = pathToFileURL(aliasMain).toString();
send({
    jsonrpc: '2.0',
    method: 'textDocument/didOpen',
    params: {
        textDocument: {
            uri: aliasUri,
            languageId: 'fleur',
            version: 1,
            text: aliasText
        }
    }
});
await delay(100);
const aliasDefinition = await request('textDocument/definition', {
    textDocument: { uri: aliasUri },
    position: { line: 1, character: 12 }
});
check(
    'go to definition resolves fleur.json path aliases from the project root',
    aliasDefinition?.uri === pathToFileURL(aliasLibrary).toString(),
    JSON.stringify(aliasDefinition)
);

for (const uri of [validUri, invalidUri, moduleUri, modernUri, formatUri, tabsUri, crlfUri, aliasUri]) {
    send({ jsonrpc: '2.0', method: 'textDocument/didClose', params: { textDocument: { uri } } });
}
fs.rmSync(aliasProject, { recursive: true, force: true });
await delay(50);

const fleurRepo = path.resolve(root, '../fleur-lang');
const fleurCli = path.join(fleurRepo, 'index.ts');
const bunAvailable = spawnSync('bun', ['--version'], { stdio: 'ignore' }).status === 0;
if (fs.existsSync(fleurCli) && bunAvailable) {
    send({
        jsonrpc: '2.0',
        method: 'workspace/didChangeConfiguration',
        params: {
            settings: {
                fleur: {
                    checker: {
                        enabled: true,
                        command: 'bun',
                        args: ['run', fleurCli, 'check', '--json', '--stdin'],
                        debounceMs: 20,
                        timeoutMs: 15000
                    }
                }
            }
        }
    });
    await delay(100);

    const externalFile = path.join(os.tmpdir(), 'fleur-external-check.flr');
    const externalUri = pathToFileURL(externalFile).toString();
    send({
        jsonrpc: '2.0',
        method: 'textDocument/didOpen',
        params: {
            textDocument: {
                uri: externalUri,
                languageId: 'fleur',
                version: 1,
                text: 'const value = 1;\n'
            }
        }
    });
    await delay(1000);
    check(
        'external checker accepts valid buffer',
        (diagnosticsByUri.get(externalUri) ?? []).length === 0,
        JSON.stringify(diagnosticsByUri.get(externalUri))
    );

    send({
        jsonrpc: '2.0',
        method: 'textDocument/didChange',
        params: {
            textDocument: { uri: externalUri, version: 2 },
            contentChanges: [{ text: 'func broken( {\n' }]
        }
    });
    await delay(1500);
    const externalDiagnostics = diagnosticsByUri.get(externalUri) ?? [];
    check(
        'external checker reports parser errors from unsaved buffer',
        externalDiagnostics.some((entry) =>
            entry.source === 'fleur' &&
            /Expected parameter name/.test(entry.message) &&
            entry.range.start.line === 0 &&
            entry.range.start.character === 13
        ),
        JSON.stringify(externalDiagnostics)
    );

    send({
        jsonrpc: '2.0',
        method: 'textDocument/didChange',
        params: {
            textDocument: { uri: externalUri, version: 3 },
            contentChanges: [{ text: 'const value = 2;\n' }]
        }
    });
    await delay(1500);
    check(
        'external checker clears parser errors after the buffer is fixed',
        (diagnosticsByUri.get(externalUri) ?? []).length === 0,
        JSON.stringify(diagnosticsByUri.get(externalUri))
    );
} else {
    console.log('skip external checker tests (bun or ../fleur-lang/index.ts not available)');
}

if (stderr.trim()) {
    console.log(`stderr:\n${stderr.trim()}`);
}

server.kill();
console.log(`\n${failures} failures`);
process.exit(failures === 0 ? 0 : 1);
