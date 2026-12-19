/**
 * Conservative Fleur formatter.
 *
 * Preserves the author's line breaks and comments while normalizing
 * indentation, operator/comma spacing, trailing whitespace and blank lines.
 */
export interface FleurFormattingOptions {
    tabSize: number;
    insertSpaces: boolean;
}

type TokenKind = 'identifier' | 'number' | 'string' | 'operator' | 'punct' | 'comment' | 'unknown';

interface Token {
    kind: TokenKind;
    text: string;
    unary?: boolean;
}

interface Line {
    tokens: Token[];
    code: Token[];
    comment?: Token;
}

type BodyKind = 'if' | 'loop' | 'else' | 'try' | 'catch' | 'function';

type Frame =
    | { type: 'delimiter'; close: '}' | ')' | ']'; level: number }
    | { type: 'body'; kind: BodyKind; level: number; baseDelimDepth: number };

interface PendingHeader {
    kind: BodyKind;
    startIndent: number;
    baseDelimDepth: number;
    sawArrow: boolean;
}

const KEYWORDS = new Set([
    'var', 'const', 'if', 'else', 'when', 'for', 'while', 'func', 'proc', 'struct',
    'return', 'true', 'false', 'null', 'in', 'try', 'catch', 'import', 'pub',
    'break', 'continue', 'type',
    'and', 'or', 'xor', 'band', 'bor', 'bxor', 'bshl', 'bshr', 'not'
]);

const BINARY_WORD_OPERATORS = new Set(['and', 'or', 'xor', 'band', 'bor', 'bxor', 'bshl', 'bshr']);

const CONTINUING_WORD_TOKENS = new Set([
    ...BINARY_WORD_OPERATORS, 'not', 'return', 'in'
]);

const MULTI_CHAR_OPERATORS = new Set([
    '??=', '==', '!=', '=>', '<=', '>=', '+=', '-=', '*=', '/=', '%=', '^=', '??'
]);

const PUNCTUATION = new Set(['{', '}', '[', ']', '(', ')', ',', ';', ':', '.']);
const SINGLE_OPERATORS = new Set(['=', '<', '>', '+', '-', '*', '/', '%', '^', '?', '@', '#']);
const CLOSING_DELIMITERS = new Set(['}', ')', ']']);

function tokenizeLine(line: string): Token[] {
    const tokens: Token[] = [];
    let index = 0;

    while (index < line.length) {
        const char = line[index]!;

        if (/\s/.test(char)) {
            index++;
            continue;
        }

        if (char === '/' && line[index + 1] === '/') {
            tokens.push({ kind: 'comment', text: line.slice(index).replace(/\s+$/, '') });
            break;
        }

        if (char === '"') {
            let end = index + 1;
            while (end < line.length) {
                if (line[end] === '\\') {
                    end += 2;
                    continue;
                }
                if (line[end] === '"') {
                    end++;
                    break;
                }
                end++;
            }
            tokens.push({ kind: 'string', text: line.slice(index, end) });
            index = end;
            continue;
        }

        const rest = line.slice(index);

        const numberMatch = /^(?:\d+(_\d+)*(?:\.\d+(_\d+)*)?|\.\d+(_\d+)*)/.exec(rest);
        if (numberMatch) {
            tokens.push({ kind: 'number', text: numberMatch[0] });
            index += numberMatch[0].length;
            continue;
        }

        const identifierMatch = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest);
        if (identifierMatch) {
            tokens.push({ kind: 'identifier', text: identifierMatch[0] });
            index += identifierMatch[0].length;
            continue;
        }

        const three = rest.slice(0, 3);
        if (MULTI_CHAR_OPERATORS.has(three)) {
            tokens.push({ kind: 'operator', text: three });
            index += 3;
            continue;
        }

        const two = rest.slice(0, 2);
        if (two === '::' || two === '..') {
            tokens.push({ kind: 'punct', text: two });
            index += 2;
            continue;
        }
        if (MULTI_CHAR_OPERATORS.has(two)) {
            tokens.push({ kind: 'operator', text: two });
            index += 2;
            continue;
        }

        if (PUNCTUATION.has(char)) {
            tokens.push({ kind: 'punct', text: char });
        } else if (SINGLE_OPERATORS.has(char)) {
            tokens.push({ kind: 'operator', text: char });
        } else {
            tokens.push({ kind: 'unknown', text: char });
        }
        index++;
    }

    return tokens;
}

function isOperandEnding(token: Token): boolean {
    if (token.kind === 'number' || token.kind === 'string') {
        return true;
    }
    if (token.kind === 'punct') {
        return token.text === ')' || token.text === ']' || token.text === '}';
    }
    if (token.kind === 'identifier') {
        if (token.text === 'true' || token.text === 'false' || token.text === 'null') {
            return true;
        }
        return !KEYWORDS.has(token.text);
    }
    return false;
}

function annotateUnary(tokens: Token[]): void {
    let previous: Token | undefined;

    for (const token of tokens) {
        if (token.kind === 'comment') {
            continue;
        }
        if (token.kind === 'operator' && (token.text === '+' || token.text === '-')) {
            token.unary = !previous || !isOperandEnding(previous);
        }
        previous = token;
    }
}

function isWordLike(token: Token): boolean {
    return token.kind === 'identifier' || token.kind === 'number' || token.kind === 'string';
}

function needsSpace(previous: Token, current: Token): boolean {
    const p = previous.text;
    const c = current.text;

    // Prefix operators bind tightly to their operand.
    if (p === '@' || p === '#' || ((p === '-' || p === '+') && previous.unary)) {
        return false;
    }
    if (p === 'not') {
        return true;
    }
    if (p === 'func' || p === 'proc') {
        if (c === '(') {
            return false;
        }
    }

    // Opening delimiters.
    if (p === '(' || p === '[') {
        return false;
    }
    if (p === '{') {
        return c !== '}';
    }

    // Punctuation that hugs the previous token.
    if (c === '.' || c === '::' || c === '..') {
        return false;
    }
    if (c === ')' || c === ']' || c === ';' || c === ',' || c === ':') {
        return false;
    }
    if (c === '}') {
        return true;
    }

    // Punctuation that hugs the following token.
    if (p === '.' || p === '::' || p === '..') {
        return false;
    }

    // Calls and indexing attach to the callee unless it is a keyword/operator.
    if (c === '(') {
        if (p === ')' || p === ']') {
            return false;
        }
        if (previous.kind === 'identifier' && !KEYWORDS.has(p)) {
            return false;
        }
        return true;
    }
    if (c === '[') {
        if (p === ')' || p === ']') {
            return false;
        }
        if (previous.kind === 'identifier' && !KEYWORDS.has(p)) {
            return false;
        }
        return true;
    }

    if (c === '{') {
        return true;
    }

    // Punctuation that is followed by a space.
    if (p === ')' || p === ']' || p === '}' || p === ';' || p === ',' || p === ':') {
        return true;
    }

    if (isWordLike(previous) && isWordLike(current)) {
        return true;
    }
    if (previous.kind === 'operator' || current.kind === 'operator') {
        return true;
    }
    if (previous.kind === 'identifier' && BINARY_WORD_OPERATORS.has(p)) {
        return true;
    }
    if (current.kind === 'identifier' && BINARY_WORD_OPERATORS.has(c)) {
        return true;
    }

    return true;
}

function formatTokens(tokens: Token[]): string {
    let output = '';
    let previous: Token | undefined;

    for (const token of tokens) {
        if (token.kind === 'comment') {
            if (output.length > 0) {
                output += ` ${token.text}`;
            } else {
                output += token.text;
            }
            continue;
        }
        if (previous && needsSpace(previous, token)) {
            output += ' ';
        }
        output += token.text;
        previous = token;
    }

    return output;
}

function opensDelimiter(text: string): boolean {
    return text === '{' || text === '(' || text === '[';
}

function closesDelimiter(text: string): boolean {
    return text === '}' || text === ')' || text === ']';
}

function matchingClose(opener: string): '}' | ')' | ']' {
    if (opener === '(') {
        return ')';
    }
    if (opener === '[') {
        return ']';
    }
    return '}';
}

function delimiterDepth(stack: Frame[]): number {
    let depth = 0;
    for (const frame of stack) {
        if (frame.type === 'delimiter') {
            depth++;
        }
    }
    return depth;
}

function topLevel(stack: Frame[]): number {
    return stack.length > 0 ? stack[stack.length - 1]!.level : 0;
}

function popDelimiter(stack: Frame[], close: string): void {
    for (let index = stack.length - 1; index >= 0; index--) {
        const frame = stack[index]!;
        if (frame.type === 'delimiter' && frame.close === close) {
            stack.length = index;
            return;
        }
    }
}

function endsWithContinuation(token: Token | undefined): boolean {
    if (!token) {
        return false;
    }
    if (token.kind === 'operator') {
        return true;
    }
    if (token.kind === 'punct') {
        return token.text === ':' || token.text === '..' || token.text === '.' || token.text === '::';
    }
    if (token.kind === 'identifier') {
        return CONTINUING_WORD_TOKENS.has(token.text);
    }
    return false;
}

function startsWithContinuation(token: Token): boolean {
    if (token.kind === 'operator') {
        if (token.text === '@' || token.text === '#') {
            return false;
        }
        if ((token.text === '+' || token.text === '-') && token.unary) {
            return false;
        }
        return true;
    }
    if (token.kind === 'identifier') {
        return BINARY_WORD_OPERATORS.has(token.text);
    }
    if (token.kind === 'punct') {
        return token.text === '.' || token.text === '::' || token.text === '..';
    }
    return false;
}

function controlHeaderKind(tokens: Token[]): BodyKind | undefined {
    const first = tokens[0];
    if (!first || first.kind !== 'identifier') {
        return undefined;
    }

    switch (first.text) {
        case 'if':
            return 'if';
        case 'while':
        case 'for':
            return 'loop';
        case 'else':
            if (tokens[1]?.text === '=>') {
                return undefined;
            }
            return tokens[1]?.text === 'if' ? 'if' : 'else';
        case 'try':
            return 'try';
        case 'catch':
            return 'catch';
        default:
            return undefined;
    }
}

function detectHeaderStart(line: Line, leadingCloserCount: number): { kind: BodyKind; sawArrow: boolean } | undefined {
    const tokens = line.code.slice(leadingCloserCount);
    const first = tokens[0];
    if (!first) {
        return undefined;
    }

    const sawArrow = tokens.some((token) => token.text === '=>');

    // When-case arms (e.g. "else => ...") are not control headers.
    if (!sawArrow) {
        const control = controlHeaderKind(tokens);
        if (control) {
            return { kind: control, sawArrow: false };
        }
    }

    // Named/ anonymous function or procedure declaration.
    if (first.text === 'func' || first.text === 'proc') {
        return { kind: 'function', sawArrow };
    }
    if (first.text === 'pub' && (tokens[1]?.text === 'func' || tokens[1]?.text === 'proc')) {
        return { kind: 'function', sawArrow };
    }

    // Function literal assigned to a variable: "const f = func(...)".
    if (first.text === 'const' || first.text === 'var' || first.text === 'pub') {
        const equalsIndex = tokens.findIndex((token) => token.text === '=');
        if (equalsIndex >= 0) {
            const afterEquals = tokens.slice(equalsIndex + 1);
            if (
                (afterEquals[0]?.text === 'func' || afterEquals[0]?.text === 'proc') &&
                afterEquals[1]?.text === '('
            ) {
                return { kind: 'function', sawArrow };
            }
        }
    }

    // Method declaration: "Receiver::method(...)".
    if (first.kind === 'identifier' && !KEYWORDS.has(first.text)) {
        let index = 1;
        let sawMemberAccess = false;
        while (tokens[index]?.text === '::' && tokens[index + 1]?.kind === 'identifier') {
            sawMemberAccess = true;
            index += 2;
        }
        if (sawMemberAccess && tokens[index]?.text === '(') {
            return { kind: 'function', sawArrow };
        }
    }

    return undefined;
}

function isHeaderComplete(
    header: PendingHeader,
    last: Token,
    currentDelimiterDepth: number,
    nextToken: Token | undefined
): boolean {
    if (last.text === ';' || last.text === '}' || last.text === '{') {
        return true;
    }
    if (currentDelimiterDepth > header.baseDelimDepth) {
        return false;
    }
    if (endsWithContinuation(last)) {
        return false;
    }
    if (nextToken && startsWithContinuation(nextToken)) {
        return false;
    }
    if (isOperandEnding(last)) {
        return true;
    }
    if (last.kind === 'identifier') {
        if (header.kind === 'catch' && last.text === 'catch') {
            return true;
        }
        if (header.kind === 'else' && last.text === 'else') {
            return true;
        }
        if (header.kind === 'try' && last.text === 'try') {
            return true;
        }
    }
    return false;
}

function finalizeHeader(
    header: PendingHeader,
    line: Line,
    currentDelimiterDepth: number,
    nextToken: Token | undefined,
    stack: Frame[]
): void {
    const last = line.code[line.code.length - 1]!;
    if (last.text === ';' || last.text === '}' || last.text === '{') {
        return;
    }
    if (header.kind === 'function' && header.sawArrow) {
        return;
    }
    if (!nextToken || nextToken.text === '{') {
        return;
    }
    stack.push({
        type: 'body',
        kind: header.kind,
        level: header.startIndent + 1,
        baseDelimDepth: currentDelimiterDepth
    });
}

function popBodyFramesAfterStatement(stack: Frame[], currentDelimiterDepth: number, nextToken: Token | undefined): void {
    const popThroughKind = (kind: BodyKind): void => {
        while (stack.length > 0) {
            const top = stack[stack.length - 1]!;
            if (top.type !== 'body') {
                return;
            }
            stack.pop();
            if (top.kind === kind) {
                return;
            }
        }
    };

    if (nextToken?.text === 'else') {
        popThroughKind('if');
        return;
    }
    if (nextToken?.text === 'catch') {
        popThroughKind('try');
        return;
    }

    while (stack.length > 0) {
        const top = stack[stack.length - 1]!;
        if (top.type !== 'body') {
            return;
        }
        if (currentDelimiterDepth <= top.baseDelimDepth) {
            stack.pop();
        } else {
            return;
        }
    }
}

const defaultTabSize = 4;

export function formatFleurDocument(text: string, options: FleurFormattingOptions): string {
    if (text.length === 0) {
        return '';
    }

    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const rawLines = text.replace(/\r\n/g, '\n').split('\n');
    const tokenizedLines = rawLines.map((raw) => tokenizeLine(raw));
    annotateUnary(tokenizedLines.flat());
    const lines: Line[] = tokenizedLines.map((tokens) => ({
        tokens,
        code: tokens.filter((token) => token.kind !== 'comment'),
        comment: tokens.find((token) => token.kind === 'comment')
    }));

    const tabSize = Math.max(1, Math.min(8, Math.floor(options.tabSize) || defaultTabSize));
    const indentUnit = options.insertSpaces ? ' '.repeat(tabSize) : '\t';

    const nextCodeToken = (from: number): Token | undefined => {
        for (let index = from; index < lines.length; index++) {
            if (lines[index]!.code.length > 0) {
                return lines[index]!.code[0];
            }
        }
        return undefined;
    };

    const output: string[] = [];
    const stack: Frame[] = [];
    const pendingHeaders: PendingHeader[] = [];
    let lastCodeToken: Token | undefined;

    for (let index = 0; index < lines.length; index++) {
        const line = lines[index]!;

        if (line.tokens.length === 0) {
            output.push('');
            continue;
        }

        if (line.code.length === 0) {
            const base = topLevel(stack);
            const continuation = endsWithContinuation(lastCodeToken) ? 1 : 0;
            output.push(`${indentUnit.repeat(base + continuation)}${line.comment!.text}`);
            continue;
        }

        const firstCode = line.code[0]!;

        let leadingCloserCount = 0;
        while (
            leadingCloserCount < line.code.length &&
            CLOSING_DELIMITERS.has(line.code[leadingCloserCount]!.text)
        ) {
            leadingCloserCount++;
        }

        const peekStack = stack.slice();
        for (let closerIndex = 0; closerIndex < leadingCloserCount; closerIndex++) {
            popDelimiter(peekStack, line.code[closerIndex]!.text);
        }

        const baseLevel = topLevel(peekStack);
        const effectiveStartDelimDepth = delimiterDepth(peekStack);

        let continuation = endsWithContinuation(lastCodeToken) ? 1 : 0;
        if (
            continuation === 0 &&
            startsWithContinuation(firstCode) &&
            lastCodeToken !== undefined &&
            isOperandEnding(lastCodeToken)
        ) {
            continuation = 1;
        }

        const lineIndent = Math.max(0, baseLevel + continuation);
        output.push(`${indentUnit.repeat(lineIndent)}${formatTokens(line.tokens)}`);

        for (const token of line.code) {
            if (opensDelimiter(token.text)) {
                stack.push({ type: 'delimiter', close: matchingClose(token.text), level: lineIndent + 1 });
            } else if (closesDelimiter(token.text)) {
                popDelimiter(stack, token.text);
            }
        }

        const lastCode = line.code[line.code.length - 1]!;
        const nextToken = nextCodeToken(index + 1);
        const currentDelimiterDepth = delimiterDepth(stack);

        if (lastCode.text === ';' || lastCode.text === '}') {
            popBodyFramesAfterStatement(stack, currentDelimiterDepth, nextToken);
        }

        // Respect pending multi-line headers unless this line begins inside
        // one of their nested delimiter expressions (e.g. a lambda argument).
        const topPending = pendingHeaders[pendingHeaders.length - 1];
        const allowHeaderStart =
            topPending === undefined || effectiveStartDelimDepth > topPending.baseDelimDepth;

        if (allowHeaderStart) {
            const detected = detectHeaderStart(line, leadingCloserCount);
            if (detected) {
                const header: PendingHeader = {
                    kind: detected.kind,
                    startIndent: lineIndent,
                    baseDelimDepth: effectiveStartDelimDepth,
                    sawArrow: detected.sawArrow
                };
                if (isHeaderComplete(header, lastCode, currentDelimiterDepth, nextToken)) {
                    finalizeHeader(header, line, currentDelimiterDepth, nextToken, stack);
                } else {
                    pendingHeaders.push(header);
                }
            }
        }

        // Resolve any pending headers that are structurally back at their
        // starting delimiter depth (innermost first, then enclosing headers).
        while (pendingHeaders.length > 0) {
            const header = pendingHeaders[pendingHeaders.length - 1]!;
            if (
                header.kind === 'function' &&
                line.code.some((token) => token.text === '=>')
            ) {
                header.sawArrow = true;
            }
            const eligible =
                effectiveStartDelimDepth <= header.baseDelimDepth ||
                currentDelimiterDepth <= header.baseDelimDepth;
            if (!eligible) {
                break;
            }
            if (!isHeaderComplete(header, lastCode, currentDelimiterDepth, nextToken)) {
                break;
            }
            pendingHeaders.pop();
            finalizeHeader(header, line, currentDelimiterDepth, nextToken, stack);
        }

        lastCodeToken = lastCode;
    }

    // Remove leading/trailing blank lines and collapse runs of blank lines.
    const normalized: string[] = [];
    for (const line of output) {
        if (line.length === 0) {
            if (normalized.length === 0 || normalized[normalized.length - 1] === '') {
                continue;
            }
        }
        normalized.push(line);
    }
    while (normalized.length > 0 && normalized[normalized.length - 1] === '') {
        normalized.pop();
    }

    if (normalized.length === 0) {
        return '';
    }

    return normalized.join(eol) + eol;
}
