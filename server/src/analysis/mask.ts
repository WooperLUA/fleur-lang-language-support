export interface SourceSpan {
    start: number;
    end: number;
}

export interface MaskResult {
    masked: string;
    /** True for characters that are real code (not inside a comment or string). */
    code: boolean[];
    unterminatedString?: SourceSpan;
}

/**
 * Replaces comments and string contents with spaces while preserving offsets and
 * newlines. The resulting text can safely be searched with regular expressions.
 */
export function maskSource(text: string): MaskResult {
    const chars = text.split('');
    const code = new Array<boolean>(text.length).fill(true);
    let unterminatedString: SourceSpan | undefined;
    let index = 0;

    while (index < text.length) {
        if (text[index] === '/' && text[index + 1] === '/') {
            while (index < text.length && text[index] !== '\n') {
                chars[index] = ' ';
                code[index] = false;
                index++;
            }
            continue;
        }

        if (text[index] === '"') {
            const start = index;
            chars[index] = ' ';
            code[index] = false;
            index++;

            let closed = false;
            while (index < text.length) {
                const char = text[index];

                if (char === '\\') {
                    chars[index] = ' ';
                    code[index] = false;
                    if (index + 1 < text.length) {
                        chars[index + 1] = ' ';
                        code[index + 1] = false;
                    }
                    index += 2;
                    continue;
                }

                if (char === '"') {
                    chars[index] = ' ';
                    code[index] = false;
                    index++;
                    closed = true;
                    break;
                }

                chars[index] = char === '\n' ? '\n' : ' ';
                code[index] = false;
                index++;
            }

            if (!closed) {
                unterminatedString = { start, end: text.length };
            }
            continue;
        }

        index++;
    }

    return { masked: chars.join(''), code, unterminatedString };
}

export interface Segment {
    text: string;
    start: number;
    end: number;
}

/** Splits on a delimiter only when it is outside (), [] and {}. */
export function splitTopLevel(text: string, delimiter: string): Segment[] {
    const segments: Segment[] = [];
    let depth = 0;
    let start = 0;

    for (let index = 0; index < text.length; index++) {
        const char = text[index];

        if (char === '(' || char === '[' || char === '{') {
            depth++;
        } else if (char === ')' || char === ']' || char === '}') {
            depth = Math.max(0, depth - 1);
        } else if (char === delimiter && depth === 0) {
            segments.push({ text: text.slice(start, index), start, end: index });
            start = index + 1;
        }
    }

    segments.push({ text: text.slice(start), start, end: text.length });
    return segments;
}

/** Returns the index of the matching close bracket, or -1. */
export function findMatching(text: string, openIndex: number): number {
    const open = text[openIndex];
    const close = open === '{' ? '}' : open === '[' ? ']' : open === '(' ? ')' : '';
    if (!close) {
        return -1;
    }

    let depth = 0;
    for (let index = openIndex; index < text.length; index++) {
        if (text[index] === open) {
            depth++;
        } else if (text[index] === close) {
            depth--;
            if (depth === 0) {
                return index;
            }
        }
    }

    return -1;
}

/** Returns the index of the next top-level semicolon, or the end of the text. */
export function findStatementEnd(text: string, from: number): number {
    let depth = 0;

    for (let index = from; index < text.length; index++) {
        const char = text[index];

        if (char === '(' || char === '[' || char === '{') {
            depth++;
        } else if (char === ')' || char === ']' || char === '}') {
            depth = Math.max(0, depth - 1);
        } else if (char === ';' && depth === 0) {
            return index;
        }
    }

    return text.length;
}

/**
 * Returns the end of an expression that is not terminated by a semicolon,
 * such as the body of a `=>` function or method. Stops at a top-level newline
 * unless the expression clearly continues on the next line.
 */
export function findExpressionEnd(text: string, from: number): number {
    let depth = 0;

    for (let index = from; index < text.length; index++) {
        const char = text[index];

        if (char === '(' || char === '[' || char === '{') {
            depth++;
        } else if (char === ')' || char === ']' || char === '}') {
            depth = Math.max(0, depth - 1);
        } else if (char === ';' && depth === 0) {
            return index;
        } else if ((char === '\n' || char === '\r') && depth === 0) {
            const before = text.slice(from, index);
            const after = text.slice(index + 1).replace(/^[ \t]*/, '');

            if (!continuesExpression(before) && !startsWithContinuation(after)) {
                return index;
            }
        }
    }

    return text.length;
}

const CONTINUATION_KEYWORDS = /\b(?:and|or|xor|not|band|bor|bxor|bshl|bshr|in)$/;

function continuesExpression(text: string): boolean {
    const trimmed = text.trimEnd();
    if (!trimmed) {
        return false;
    }

    if (/[+\-*/%^,<>=&|?:.([{!~]$/.test(trimmed)) {
        return true;
    }

    return CONTINUATION_KEYWORDS.test(trimmed);
}

function startsWithContinuation(text: string): boolean {
    const trimmed = text.replace(/^[\r\n \t]+/, '');
    if (!trimmed) {
        return false;
    }

    if (/^(?:\.|::|\?|[+\-*/%^<>=&|])/.test(trimmed)) {
        return true;
    }

    return /^(?:and|or|xor|band|bor|bxor|bshl|bshr|in)\b/.test(trimmed);
}

