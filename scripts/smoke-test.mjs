import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const examplesRoot = 'C:/Users/under/Programming/typescript/fleur-lang/exemples';
const serverPath = process.env.FLEUR_SERVER_PATH ?? path.join(root, 'server/out/server.js');

if (!fs.existsSync(serverPath)) {
    console.error('Build the server first with `npm run build`.');
    process.exit(1);
}

const server = spawn(process.execPath, [serverPath, '--stdio'], {
    stdio: ['pipe', 'pipe', 'pipe']
});

let buffer = Buffer.alloc(0);
let nextId = 1;
const pending = new Map();
const notifications = [];

server.stdout.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
        const headerEnd = buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) break;
        const header = buffer.subarray(0, headerEnd).toString();
        const length = Number(/Content-Length: (\d+)/i.exec(header)?.[1]);
        const start = headerEnd + 4;
        if (buffer.length < start + length) break;
        const message = JSON.parse(buffer.subarray(start, start + length).toString());
        buffer = buffer.subarray(start + length);
        if (message.id !== undefined && pending.has(message.id)) {
            const { resolve } = pending.get(message.id);
            pending.delete(message.id);
            resolve(message);
        } else if (message.method) {
            notifications.push(message);
        }
    }
});

let stderr = '';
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
            resolve: (message) => {
                clearTimeout(timer);
                if (message.error) {
                    reject(new Error(`${method}: ${JSON.stringify(message.error)}`));
                } else {
                    resolve(message.result);
                }
            }
        });
        send({ jsonrpc: '2.0', id, method, params });
    });
}

function notify(method, params) {
    send({ jsonrpc: '2.0', method, params });
}

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

await request('initialize', { processId: process.pid, rootUri: null, capabilities: {} });
notify('initialized', {});

const files = [];
function collect(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const full = path.join(directory, entry.name);
        if (entry.isDirectory()) {
            collect(full);
        } else if (entry.name.endsWith('.flr')) {
            files.push(full);
        }
    }
}
collect(examplesRoot);

let failures = 0;
let featureChecks = 0;

for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const uri = `file:///${file.replace(/\\/g, '/').replace(/^\/?/, '')}`;
    const lineCount = text.split(/\r\n|\r|\n/).length;
    const lastCharacter = text.split(/\r\n|\r|\n/).at(-1).length;
    const hasCode = text.replace(/\/\/[^\r\n]*/g, '').trim().length > 0;

    notify('textDocument/didOpen', {
        textDocument: { uri, languageId: 'fleur', version: 1, text }
    });
    await delay(20);

    const diagnostics = notifications
        .filter((entry) => entry.method === 'textDocument/publishDiagnostics' && entry.params.uri === uri)
        .at(-1)?.params.diagnostics ?? [];

    const symbols = await request('textDocument/documentSymbol', { textDocument: { uri } });
    const completion = await request('textDocument/completion', {
        textDocument: { uri },
        position: { line: lineCount - 1, character: lastCharacter }
    });
    const hover = await request('textDocument/hover', {
        textDocument: { uri },
        position: { line: 0, character: 0 }
    });
    const signature = await request('textDocument/signatureHelp', {
        textDocument: { uri },
        position: { line: 0, character: 0 }
    });
    const definition = await request('textDocument/definition', {
        textDocument: { uri },
        position: { line: 0, character: 0 }
    });

    featureChecks += 4;
    const problems = [];
    if (diagnostics.length > 0) {
        problems.push(`diagnostics: ${JSON.stringify(diagnostics)}`);
    }
    if (!Array.isArray(symbols) || (hasCode && symbols.length === 0)) {
        problems.push('no document symbols');
    }
    if (completion != null && !Array.isArray(completion)) {
        problems.push('completion did not return an array');
    }
    if (hover != null && typeof hover?.contents?.value !== 'string') {
        problems.push('malformed hover');
    }
    if (signature != null && !Array.isArray(signature?.signatures)) {
        problems.push('malformed signature help');
    }
    if (definition != null && !Array.isArray(definition) && typeof definition?.uri !== 'string') {
        problems.push('malformed definition');
    }

    if (problems.length > 0) {
        failures++;
        console.log(`FAIL ${path.relative(examplesRoot, file)}`);
        for (const problem of problems) {
            console.log(`  ${problem}`);
        }
    } else {
        console.log(`ok   ${path.relative(examplesRoot, file)} (${symbols.length} symbols, ${completion?.length ?? 0} completions)`);
    }
}

console.log(`\n${files.length} files, ${featureChecks} feature requests, ${failures} failures`);
if (stderr.trim()) {
    console.log(`stderr:\n${stderr.trim()}`);
}

server.kill();
process.exit(failures === 0 ? 0 : 1);
