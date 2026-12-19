/**
 * A tiny subset of the VS Code extension API implemented on top of plain
 * strings. The analysis and provider modules were originally written against
 * VS Code; this shim lets the language server reuse them without pulling in
 * the editor.
 */
import * as fs from 'node:fs/promises';
import * as nodePath from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export class Position {
    constructor(
        public readonly line: number,
        public readonly character: number
    ) {}
}

export class Range {
    public readonly start: Position;
    public readonly end: Position;

    constructor(start: Position, end: Position);
    constructor(startLine: number, startCharacter: number, endLine: number, endCharacter: number);
    constructor(
        startOrLine: Position | number,
        endOrCharacter: Position | number,
        endLine?: number,
        endCharacter?: number
    ) {
        if (startOrLine instanceof Position) {
            this.start = startOrLine;
            this.end = endOrCharacter as Position;
        } else {
            this.start = new Position(startOrLine, endOrCharacter as number);
            this.end = new Position(endLine ?? startOrLine, endCharacter ?? (endOrCharacter as number));
        }
    }
}

export class Uri {
    private constructor(
        private readonly href: string,
        public readonly scheme: string
    ) {}

    static file(fsPath: string): Uri {
        const url = pathToFileURL(fsPath);
        return new Uri(url.href, 'file');
    }

    static parse(value: string): Uri {
        const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(value)?.[1] ?? '';
        return new Uri(value, scheme);
    }

    static joinPath(base: Uri, ...segments: string[]): Uri {
        if (base.scheme !== 'file') {
            return Uri.parse(`${base.href.replace(/\/$/, '')}/${segments.join('/')}`);
        }
        return Uri.file(nodePath.resolve(nodePath.dirname(base.fsPath), ...segments));
    }

    get path(): string {
        return this.scheme === 'file' ? this.fsPath.replace(/\\/g, '/') : this.href;
    }

    get fsPath(): string {
        if (this.scheme !== 'file') {
            return this.href;
        }
        try {
            return fileURLToPath(this.href);
        } catch {
            return decodeURIComponent(this.href.replace(/^file:\/\//, ''));
        }
    }

    toString(): string {
        return this.href;
    }
}

export class Location {
    public readonly range: Range;

    constructor(
        public readonly uri: Uri,
        rangeOrPosition: Range | Position
    ) {
        this.range = rangeOrPosition instanceof Position
            ? new Range(rangeOrPosition, rangeOrPosition)
            : rangeOrPosition;
    }
}

export class MarkdownString {
    value: string;

    constructor(value = '') {
        this.value = value;
    }

    appendMarkdown(value: string): MarkdownString {
        this.value += value;
        return this;
    }

    appendCodeblock(code: string, language = ''): MarkdownString {
        this.value += `\n\`\`\`${language}\n${code}\n\`\`\`\n`;
        return this;
    }
}

export class SnippetString {
    constructor(public value: string) {}
}

export enum CompletionItemKind {
    Text = 1,
    Method = 2,
    Function = 3,
    Constructor = 4,
    Field = 5,
    Variable = 6,
    Class = 7,
    Interface = 8,
    Module = 9,
    Property = 10,
    Unit = 11,
    Value = 12,
    Enum = 13,
    Keyword = 14,
    Snippet = 15,
    Color = 16,
    File = 17,
    Reference = 18,
    Folder = 19,
    EnumMember = 20,
    Constant = 21,
    Struct = 22,
    Event = 23,
    Operator = 24,
    TypeParameter = 25
}

export interface CompletionItemLabel {
    label: string;
}

export class CompletionItem {
    detail?: string;
    documentation?: MarkdownString | string;
    sortText?: string;
    filterText?: string;
    insertText?: SnippetString | string;

    constructor(
        public label: string | CompletionItemLabel,
        public kind?: CompletionItemKind
    ) {}
}

export enum DiagnosticSeverity {
    Error = 1,
    Warning = 2,
    Information = 3,
    Hint = 4
}

export class Diagnostic {
    source?: string;

    constructor(
        public range: Range,
        public message: string,
        public severity: DiagnosticSeverity = DiagnosticSeverity.Error
    ) {}
}

export class Hover {
    constructor(
        public contents: MarkdownString | MarkdownString[],
        public range?: Range
    ) {}
}

export class ParameterInformation {
    constructor(public label: string) {}
}

export class SignatureInformation {
    parameters: ParameterInformation[] = [];

    constructor(
        public label: string,
        public documentation?: string
    ) {}
}

export class SignatureHelp {
    signatures: SignatureInformation[] = [];
    activeSignature = 0;
    activeParameter = 0;
}

export enum SymbolKind {
    File = 1,
    Module = 2,
    Namespace = 3,
    Package = 4,
    Class = 5,
    Method = 6,
    Property = 7,
    Field = 8,
    Constructor = 9,
    Enum = 10,
    Interface = 11,
    Function = 12,
    Variable = 13,
    Constant = 14,
    String = 15,
    Number = 16,
    Boolean = 17,
    Array = 18,
    Object = 19,
    Key = 20,
    Null = 21,
    EnumMember = 22,
    Struct = 23,
    Event = 24,
    Operator = 25,
    TypeParameter = 26
}

export class DocumentSymbol {
    children: DocumentSymbol[] = [];

    constructor(
        public name: string,
        public detail: string,
        public kind: SymbolKind,
        public range: Range,
        public selectionRange: Range
    ) {}
}

export class TextDocument {
    private readonly lineStarts: number[];

    constructor(
        public readonly uri: Uri,
        private readonly text: string,
        public readonly version: number
    ) {
        this.lineStarts = [0];
        for (let index = 0; index < text.length; index++) {
            if (text.charCodeAt(index) === 10) {
                this.lineStarts.push(index + 1);
            }
        }
    }

    get lineCount(): number {
        return this.lineStarts.length;
    }

    getText(range?: Range): string {
        if (!range) {
            return this.text;
        }
        return this.text.slice(this.offsetAt(range.start), this.offsetAt(range.end));
    }

    offsetAt(position: Position): number {
        const line = Math.max(0, Math.min(position.line, this.lineStarts.length - 1));
        const lineStart = this.lineStarts[line]!;
        const lineEnd = this.lineEnd(line);
        return Math.max(lineStart, Math.min(lineStart + position.character, lineEnd));
    }

    positionAt(offset: number): Position {
        const safeOffset = Math.max(0, Math.min(offset, this.text.length));
        let low = 0;
        let high = this.lineStarts.length - 1;

        while (low < high) {
            const middle = Math.ceil((low + high) / 2);
            if (this.lineStarts[middle]! > safeOffset) {
                high = middle - 1;
            } else {
                low = middle;
            }
        }

        return new Position(low, safeOffset - this.lineStarts[low]!);
    }

    lineAt(lineOrPosition: number | Position): { text: string } {
        const line = typeof lineOrPosition === 'number' ? lineOrPosition : lineOrPosition.line;
        const safeLine = Math.max(0, Math.min(line, this.lineStarts.length - 1));
        return { text: this.text.slice(this.lineStarts[safeLine]!, this.lineEnd(safeLine)) };
    }

    getWordRangeAtPosition(position: Position, regex: RegExp = /[A-Za-z_][A-Za-z0-9_]*/): Range | undefined {
        const line = this.lineAt(position).text;
        const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
        const matcher = new RegExp(regex.source, flags);
        let match: RegExpExecArray | null;

        while ((match = matcher.exec(line)) !== null) {
            const start = match.index;
            const end = start + match[0].length;

            if (position.character >= start && position.character <= end) {
                return new Range(position.line, start, position.line, end);
            }
            if (match[0].length === 0) {
                matcher.lastIndex++;
            }
        }

        return undefined;
    }

    private lineEnd(line: number): number {
        if (line + 1 >= this.lineStarts.length) {
            return this.text.length;
        }
        const nextStart = this.lineStarts[line + 1]!;
        let end = nextStart - 1;
        if (end > 0 && this.text.charCodeAt(end - 1) === 13) {
            end--;
        }
        return Math.max(this.lineStarts[line]!, end);
    }
}

export interface CompletionItemProvider {
    provideCompletionItems(document: TextDocument, position: Position): CompletionItem[] | undefined;
}

export interface HoverProvider {
    provideHover(document: TextDocument, position: Position): Hover | undefined;
}

export interface SignatureHelpProvider {
    provideSignatureHelp(document: TextDocument, position: Position): SignatureHelp | undefined;
}

export interface DefinitionProvider {
    provideDefinition(document: TextDocument, position: Position): Promise<Location | Location[] | undefined>;
}

export interface DocumentSymbolProvider {
    provideDocumentSymbols(document: TextDocument): DocumentSymbol[];
}

export const workspace = {
    fs: {
        readFile: async (uri: Uri): Promise<Uint8Array> => fs.readFile(uri.fsPath)
    }
};
