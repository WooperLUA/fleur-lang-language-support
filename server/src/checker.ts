import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as path from 'node:path';

export interface CheckerSettings {
    enabled?: boolean;
    command?: string;
    args?: string[];
    timeoutMs?: number;
    debounceMs?: number;
}

export interface ResolvedCheckerOptions {
    enabled: boolean;
    command: string;
    args: string[];
    timeoutMs: number;
    debounceMs: number;
}

export interface CheckerError {
    type: string;
    message: string;
    line: number | null;
    column: number | null;
    file: string | null;
    metadata: string | null;
}

export type CheckResult =
    | { kind: 'ok' }
    | { kind: 'error'; error: CheckerError }
    | { kind: 'unavailable'; detail: string }
    | { kind: 'timeout' }
    | { kind: 'cancelled' }
    | { kind: 'invalid-output'; detail: string };

export interface RunningCheck {
    promise: Promise<CheckResult>;
    cancel(): void;
}

export const DEFAULT_CHECKER_OPTIONS: ResolvedCheckerOptions = {
    enabled: true,
    command: 'fleur',
    args: ['check', '--json', '--stdin'],
    timeoutMs: 5000,
    debounceMs: 300
};

const MAX_OUTPUT_BYTES = 1024 * 1024;

function readString(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

function readArgs(value: unknown): string[] | undefined {
    if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string')) {
        return undefined;
    }
    return value as string[];
}

export function resolveCheckerOptions(raw: unknown): ResolvedCheckerOptions {
    const source = raw && typeof raw === 'object' ? raw as CheckerSettings : {};
    const timeout = typeof source.timeoutMs === 'number' && Number.isFinite(source.timeoutMs)
        ? Math.min(60000, Math.max(250, Math.round(source.timeoutMs)))
        : DEFAULT_CHECKER_OPTIONS.timeoutMs;
    const debounce = typeof source.debounceMs === 'number' && Number.isFinite(source.debounceMs)
        ? Math.min(5000, Math.max(0, Math.round(source.debounceMs)))
        : DEFAULT_CHECKER_OPTIONS.debounceMs;

    return {
        enabled: typeof source.enabled === 'boolean' ? source.enabled : DEFAULT_CHECKER_OPTIONS.enabled,
        command: readString(source.command) ?? DEFAULT_CHECKER_OPTIONS.command,
        args: readArgs(source.args) ?? [...DEFAULT_CHECKER_OPTIONS.args],
        timeoutMs: timeout,
        debounceMs: debounce
    };
}

export function startCheck(
    options: ResolvedCheckerOptions,
    filePath: string,
    text: string
): RunningCheck {
    let child: ChildProcessWithoutNullStreams | undefined;
    let settled = false;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const promise = new Promise<CheckResult>((resolve) => {
        const finish = (result: CheckResult): void => {
            if (settled) {
                return;
            }
            settled = true;
            if (timer) {
                clearTimeout(timer);
                timer = undefined;
            }
            resolve(result);
        };

        try {
            const directory = path.dirname(filePath);
            child = spawn(options.command, [...options.args, filePath], {
                ...(existsSync(directory) ? { cwd: directory } : {}),
                stdio: ['pipe', 'pipe', 'pipe'],
                windowsHide: true
            });
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            const code = (error as NodeJS.ErrnoException | undefined)?.code;
            finish(code === 'ENOENT' ? { kind: 'unavailable', detail } : { kind: 'invalid-output', detail });
            return;
        }

        let stdout = '';
        let stderr = '';
        let outputBytes = 0;

        const append = (chunk: Buffer, target: 'stdout' | 'stderr'): void => {
            outputBytes += chunk.length;
            if (outputBytes > MAX_OUTPUT_BYTES) {
                child?.kill();
                finish({ kind: 'invalid-output', detail: 'checker output exceeded 1 MB' });
                return;
            }
            if (target === 'stdout') {
                stdout += chunk.toString('utf8');
            } else {
                stderr += chunk.toString('utf8');
            }
        };

        child.stdout.on('data', (chunk: Buffer) => append(chunk, 'stdout'));
        child.stderr.on('data', (chunk: Buffer) => append(chunk, 'stderr'));
        child.stdin.on('error', () => {
            // The checker may exit before reading stdin (for example, on a bad command line).
        });

        child.on('error', (error: NodeJS.ErrnoException) => {
            if (cancelled) {
                finish({ kind: 'cancelled' });
                return;
            }
            finish(error.code === 'ENOENT'
                ? { kind: 'unavailable', detail: error.message }
                : { kind: 'invalid-output', detail: error.message });
        });

        child.on('close', () => {
            if (cancelled) {
                finish({ kind: 'cancelled' });
                return;
            }
            finish(parseCheckerOutput(stdout, stderr));
        });

        timer = setTimeout(() => {
            timer = undefined;
            child?.kill();
            finish({ kind: 'timeout' });
        }, options.timeoutMs);

        try {
            child.stdin.end(text, 'utf8');
        } catch {
            // Handled by the error/close listeners.
        }
    });

    return {
        promise,
        cancel(): void {
            cancelled = true;
            if (timer) {
                clearTimeout(timer);
                timer = undefined;
            }
            if (child && !settled) {
                child.kill();
            }
        }
    };
}

function parseCheckerOutput(stdout: string, stderr: string): CheckResult {
    const json = readJsonResult(stdout) ?? readJsonResult(stderr);
    if (json) {
        return json;
    }

    const pretty = parsePrettyError(stderr) ?? parsePrettyError(stdout);
    if (pretty) {
        return pretty;
    }

    const detail = (stderr.trim() || stdout.trim() || 'checker produced no output').slice(0, 500);
    return { kind: 'invalid-output', detail };
}

function readJsonResult(output: string): CheckResult | undefined {
    const trimmed = output.trim();
    if (!trimmed) {
        return undefined;
    }

    const candidates = [trimmed, ...trimmed.split(/\r?\n/).map((line) => line.trim()).reverse()];
    for (const candidate of candidates) {
        if (!candidate.startsWith('{')) {
            continue;
        }
        try {
            const value = JSON.parse(candidate) as {
                ok?: unknown;
                error?: {
                    type?: unknown;
                    message?: unknown;
                    line?: unknown;
                    column?: unknown;
                    file?: unknown;
                    metadata?: unknown;
                };
            };
            if (value && typeof value === 'object' && typeof value.ok === 'boolean') {
                if (value.ok) {
                    return { kind: 'ok' };
                }
                if (value.error && typeof value.error.message === 'string') {
                    return {
                        kind: 'error',
                        error: {
                            type: typeof value.error.type === 'string' ? value.error.type : 'Error',
                            message: value.error.message,
                            line: typeof value.error.line === 'number' ? value.error.line : null,
                            column: typeof value.error.column === 'number' ? value.error.column : null,
                            file: typeof value.error.file === 'string' ? value.error.file : null,
                            metadata: typeof value.error.metadata === 'string' ? value.error.metadata : null
                        }
                    };
                }
                return { kind: 'invalid-output', detail: candidate.slice(0, 300) };
            }
        } catch {
            // Try the next line.
        }
    }

    return undefined;
}

const ANSI_PATTERN = /\x1b\[[0-9;]*m/g;

function parsePrettyError(output: string): CheckResult | undefined {
    const clean = output.replace(ANSI_PATTERN, '');
    const header = /LysError\s*\[([^\]]+)\]\s*:\s*(.+)/.exec(clean);
    if (!header) {
        return undefined;
    }

    const location = /-->\s*(.+?):(\d+):(\d+)\s*$/m.exec(clean);
    return {
        kind: 'error',
        error: {
            type: header[1]!.trim(),
            message: header[2]!.trim(),
            line: location ? Number(location[2]) : null,
            column: location ? Number(location[3]) : null,
            file: location ? location[1]!.trim() : null,
            metadata: null
        }
    };
}
