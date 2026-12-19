import * as vscode from 'vscode';
import { BUILTIN_TYPES, MODULES, type MemberSpec, type ParameterSpec } from '../data';
import type { DocumentModel } from '../analysis/model';
import { getDocumentModel } from '../analysis/document';
import { resolveReceiver, type Receiver } from '../analysis/resolve';
import { countActiveParameter, getCallContext } from './context';

interface CallableSpec {
    owner: string;
    signature: string;
    parameters: ParameterSpec[];
    description: string;
    returnType?: string;
}

export class FleurSignatureHelpProvider implements vscode.SignatureHelpProvider {
    provideSignatureHelp(
        document: vscode.TextDocument,
        position: vscode.Position
    ): vscode.SignatureHelp | undefined {
        const model = getDocumentModel(document);
        const call = getCallContext(document, position, model);
        if (!call) {
            return undefined;
        }

        const offset = document.offsetAt(position);
        const candidates = collectCandidates(model, call.receiver, call.name, offset);
        if (candidates.length === 0) {
            return undefined;
        }

        const activeParameter = countActiveParameter(model.mask.masked, call.openParen, offset);
        let activeSignature = candidates.findIndex((candidate) => candidate.parameters.length > activeParameter);
        if (activeSignature === -1) {
            activeSignature = candidates.findIndex(
                (candidate) => candidate.parameters[candidate.parameters.length - 1]?.variadic
            );
        }
        if (activeSignature === -1) {
            activeSignature = 0;
        }

        const help = new vscode.SignatureHelp();
        help.activeParameter = activeParameter;
        help.activeSignature = activeSignature;
        help.signatures = candidates.map((candidate) => toSignatureInformation(candidate));
        return help;
    }
}

function collectCandidates(
    model: DocumentModel,
    receiver: string | undefined,
    name: string,
    position: number
): CallableSpec[] {
    if (!receiver) {
        return model.functions
            .filter((entry) => entry.name === name)
            .map((entry) => ({
                owner: '',
                signature: `${entry.kind} ${entry.name}(${entry.parameters
                    .map(formatParameter)
                    .join(', ')})${entry.returnType ? `: ${entry.returnType}` : ''}`,
                parameters: entry.parameters.map(toParameterSpec),
                description: 'Declared in this file.',
                returnType: entry.returnType
            }));
    }

    const target = resolveReceiver(model, receiver, position);
    return candidatesForReceiver(model, target, name);
}

function candidatesForReceiver(model: DocumentModel, receiver: Receiver, name: string): CallableSpec[] {
    switch (receiver.kind) {
        case 'module':
            return (MODULES[receiver.path]?.methods ?? [])
                .filter((method) => method.name === name)
                .map((method) => fromMemberSpec(receiver.path, method));

        case 'struct': {
            const methods = model.methods.filter(
                (entry) =>
                    entry.structName === receiver.name &&
                    entry.name === name &&
                    entry.isStatic === receiver.isTypeName
            );

            return methods.map((entry) => ({
                owner: receiver.name,
                signature: `${entry.name}(${entry.parameters.map(formatParameter).join(', ')})${
                    entry.returnType ? `: ${entry.returnType}` : ''
                }`,
                parameters: entry.parameters.map(toParameterSpec),
                description: entry.isStatic
                    ? `Constructor of ${receiver.name}, declared in this file.`
                    : `Method of ${receiver.name}, declared in this file.`,
                returnType: entry.returnType
            }));
        }

        case 'builtin': {
            const spec = BUILTIN_TYPES[receiver.name];
            const methods = receiver.isTypeName ? spec?.staticMethods : spec?.instanceMethods;
            return (methods ?? [])
                .filter((method) => method.name === name)
                .map((method) => fromMemberSpec(receiver.name, method));
        }

        case 'map':
            return (BUILTIN_TYPES.Map?.instanceMethods ?? [])
                .filter((method) => method.name === name)
                .map((method) => fromMemberSpec('Map', method));

        default:
            return [];
    }
}

function fromMemberSpec(owner: string, spec: MemberSpec): CallableSpec {
    return {
        owner,
        signature: spec.signature,
        parameters: spec.parameters,
        description: spec.description,
        returnType: spec.returnType
    };
}

function toSignatureInformation(candidate: CallableSpec): vscode.SignatureInformation {
    const label = candidate.owner ? `${candidate.owner}::${candidate.signature}` : candidate.signature;
    const information = new vscode.SignatureInformation(label, candidate.description);
    information.parameters = candidate.parameters.map(
        (parameter) => new vscode.ParameterInformation(formatParameter(parameter))
    );
    return information;
}

function toParameterSpec(parameter: {
    name: string;
    type?: string;
    optional: boolean;
    variadic: boolean;
}): ParameterSpec {
    return {
        name: parameter.name,
        type: parameter.type,
        optional: parameter.optional,
        variadic: parameter.variadic
    };
}

function formatParameter(parameter: ParameterSpec): string {
    return `${parameter.variadic ? '...' : ''}${parameter.name}${parameter.optional ? '?' : ''}${
        parameter.type ? `: ${parameter.type}` : ''
    }`;
}
