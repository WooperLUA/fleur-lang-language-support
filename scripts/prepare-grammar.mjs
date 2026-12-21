/**
 * Points `[grammars.fleur]` in extension.toml at a usable tree-sitter grammar
 * checkout.
 *
 * Prefers the published repository: when this project has a committed grammar
 * and a git remote, the manifest is pointed at the remote with
 * `path = "grammars/tree-sitter-fleur"`.
 *
 * Otherwise, Zed still needs a git repository it can clone, so a throwaway
 * repository is created in `.grammar-repo` and referenced through a `file://`
 * URL. That mode only works on the machine that generated it.
 */

import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const grammarSource = path.join(root, 'grammars', 'tree-sitter-fleur');
const grammarRepo = path.join(root, '.grammar-repo');
const manifestPath = path.join(root, 'extension.toml');

if (!fs.existsSync(path.join(grammarSource, 'src', 'parser.c'))) {
    console.error(
        'Missing grammars/tree-sitter-fleur/src/parser.c. Run `tree-sitter generate` in that directory first.'
    );
    process.exit(1);
}

function git(args, cwd, env) {
    return execFileSync('git', args, {
        cwd,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, ...env }
    }).trim();
}

function tryGit(args, cwd) {
    try {
        return git(args, cwd);
    } catch {
        return undefined;
    }
}

function httpsRemote(url) {
    const ssh = /^git@([^:]+):(.+?)(?:\.git)?$/.exec(url);
    if (ssh) {
        return `https://${ssh[1]}/${ssh[2]}`;
    }

    return url.replace(/\.git$/, '');
}

function resolveGrammarCheckout() {
    const overrideRepository = process.env.FLEUR_GRAMMAR_REPOSITORY;
    const overrideRev = process.env.FLEUR_GRAMMAR_REV;
    if (overrideRepository && overrideRev) {
        return {
            repository: overrideRepository,
            rev: overrideRev,
            path: process.env.FLEUR_GRAMMAR_PATH ?? 'grammars/tree-sitter-fleur'
        };
    }

    const head = tryGit(['rev-parse', 'HEAD'], root);
    const remote = tryGit(['remote', 'get-url', 'origin'], root);
    const tracked =
        tryGit(['ls-files', '--error-unmatch', 'grammars/tree-sitter-fleur/src/parser.c'], root) !== undefined;
    const grammarDirty =
        tryGit(['status', '--porcelain', '--', 'grammars/tree-sitter-fleur'], root) !== '';

    if (head && remote && tracked && !grammarDirty) {
        return {
            repository: httpsRemote(remote),
            rev: head,
            path: 'grammars/tree-sitter-fleur'
        };
    }

    fs.rmSync(grammarRepo, { recursive: true, force: true });
    fs.cpSync(grammarSource, grammarRepo, { recursive: true });
    git(['init', '-q'], grammarRepo);
    git(['config', 'user.name', 'Fleur Extension'], grammarRepo);
    git(['config', 'user.email', 'fleur@example.invalid'], grammarRepo);
    git(['add', '-A'], grammarRepo);
    git(
        ['commit', '-q', '-m', 'tree-sitter-fleur grammar'],
        grammarRepo,
        // Keep the revision stable so re-running the script does not churn extension.toml.
        { GIT_AUTHOR_DATE: '2000-01-01T00:00:00+0000', GIT_COMMITTER_DATE: '2000-01-01T00:00:00+0000' }
    );

    return {
        repository: pathToFileURL(grammarRepo).href,
        rev: git(['rev-parse', 'HEAD'], grammarRepo),
        path: ''
    };
}

function writeGrammarSection(grammar) {
    const lines = fs.readFileSync(manifestPath, 'utf8').split(/\r?\n/);
    const start = lines.findIndex((line) => line.trim() === '[grammars.fleur]');

    let sectionStart = start;
    if (sectionStart === -1) {
        if (lines.at(-1) !== '') {
            lines.push('');
        }
        sectionStart = lines.length;
    }

    let sectionEnd = sectionStart + 1;
    while (sectionEnd < lines.length && !lines[sectionEnd].trim().startsWith('[')) {
        sectionEnd++;
    }

    const section = ['[grammars.fleur]', `repository = "${grammar.repository}"`, `rev = "${grammar.rev}"`];
    if (grammar.path) {
        section.push(`path = "${grammar.path}"`);
    }
    section.push('');

    lines.splice(sectionStart, sectionEnd - sectionStart, ...section);

    const collapsed = lines.filter((line, index) => line !== '' || lines[index - 1] !== '');
    fs.writeFileSync(manifestPath, `${collapsed.join('\n').replace(/\n+$/, '')}\n`);
}

const grammar = resolveGrammarCheckout();
writeGrammarSection(grammar);

console.log(`Grammar checkout: ${grammar.repository}`);
console.log(`  rev  = ${grammar.rev}`);
console.log(`  path = ${grammar.path || '(repository root)'}`);

if (grammar.repository.startsWith('file://')) {
    console.log('');
    console.log('This manifest only works locally: Zed clones the grammar from this machine.');
    console.log('Commit the grammar and set FLEUR_GRAMMAR_REPOSITORY/FLEUR_GRAMMAR_REV (or add a git');
    console.log('remote and re-run) before publishing the extension.');
}
