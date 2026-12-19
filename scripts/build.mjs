import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import * as path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

await build({
    entryPoints: [path.join(root, 'server/src/server.ts')],
    outfile: path.join(root, 'server/out/server.js'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    sourcemap: false,
    minify: false,
    alias: {
        vscode: path.join(root, 'server/src/vscode.ts')
    },
    logLevel: 'info'
});
