import * as vscode from 'vscode';
import { parseDocument, type DocumentModel } from './model';

interface CacheEntry {
    version: number;
    model: DocumentModel;
}

const cache = new Map<string, CacheEntry>();
const MAX_ENTRIES = 40;

/**
 * Returns a cached document model for the current document version. The model
 * is rebuilt only when the document text changes.
 */
export function getDocumentModel(document: vscode.TextDocument): DocumentModel {
    const key = document.uri.toString();
    const cached = cache.get(key);

    if (cached && cached.version === document.version) {
        return cached.model;
    }

    const model = parseDocument(document.getText());

    if (cache.size >= MAX_ENTRIES && !cache.has(key)) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) {
            cache.delete(oldest);
        }
    }

    cache.set(key, { version: document.version, model });
    return model;
}

export function clearDocumentModel(uri?: vscode.Uri): void {
    if (uri) {
        cache.delete(uri.toString());
    } else {
        cache.clear();
    }
}
