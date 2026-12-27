import type * as monaco from 'monaco-editor';
import { getLoadedMonaco } from '../../monaco-loader';
import {
  convertRangeToMonaco,
  convertWorkspaceEditToMonaco,
} from '../monaco-conversions';
import { BaseProviderClient, toProviderRange } from './shared';

const registeredCommands = new Set<string>();

function ensureExtensionCommand(command: any): monaco.languages.Command | undefined {
  if (!command || typeof command !== 'object') return undefined;
  const id = typeof command.command === 'string' ? command.command : command.id;
  if (!id) return undefined;
  if (!registeredCommands.has(id)) {
    const monaco = getLoadedMonaco();
    if (monaco) {
      registeredCommands.add(id);
      try {
        monaco.editor.registerCommand(id, (_accessor: any, ...args: any[]) => {
          void import('../../command-dispatcher')
            .then(({ executeCommand }) => executeCommand(id, args))
            .catch((error) => console.error(`[LanguageFeatures] Command ${id} failed:`, error));
        });
      } catch {}
    }
  }
  return {
    id,
    title: typeof command.title === 'string' ? command.title : id,
    arguments: Array.isArray(command.arguments) ? command.arguments : undefined,
  };
}

function convertTooltip(tooltip: unknown): string | monaco.IMarkdownString | undefined {
  if (tooltip === undefined || tooltip === null) return undefined;
  if (typeof tooltip === 'string') return tooltip;
  if (typeof tooltip === 'object' && typeof (tooltip as any).value === 'string') {
    return { value: (tooltip as any).value };
  }
  return undefined;
}

function fromMonacoRange(range: monaco.IRange) {
  return {
    start: { line: range.startLineNumber - 1, character: range.startColumn - 1 },
    end: { line: range.endLineNumber - 1, character: range.endColumn - 1 },
  };
}

function toProviderSeverity(severity: number): number {
  const monaco = getLoadedMonaco();
  if (!monaco) return 0;
  switch (severity) {
    case monaco.MarkerSeverity.Error:
      return 0;
    case monaco.MarkerSeverity.Warning:
      return 1;
    case monaco.MarkerSeverity.Info:
      return 2;
    case monaco.MarkerSeverity.Hint:
      return 3;
    default:
      return 0;
  }
}

export class AdvancedProviderClient extends BaseProviderClient {
  async provideCodeActions(
    uri: string,
    range: monaco.IRange,
    context: monaco.languages.CodeActionContext,
    providerId: string,
  ): Promise<monaco.languages.CodeAction[] | null> {
    try {
      const diagnostics = (context.markers || []).map((marker) => ({
        range: fromMonacoRange(marker),
        message: marker.message,
        severity: toProviderSeverity(marker.severity),
        code: marker.code,
        source: marker.source,
      }));
      const result = await this.executeProviderCommand<any>(
        providerId,
        'provideCodeActions',
        [
          uri,
          toProviderRange(range),
          {
            diagnostics,
            only: context.only,
            triggerKind: context.trigger === 2 ? 2 : 1,
          },
        ],
      );

      if (!result) return [];
      const actions = Array.isArray(result) ? result : result.actions || [];
      const monaco = getLoadedMonaco();
      return actions.map((action: any) => {
        const converted: monaco.languages.CodeAction = {
          title: action.title || '',
          kind: typeof action.kind === 'string' ? action.kind : action.kind?.value,
          isPreferred: Boolean(action.isPreferred),
          disabled:
            typeof action.disabled === 'string'
              ? action.disabled
              : action.disabled?.reason,
          edit: convertWorkspaceEditToMonaco(action.edit),
          command: ensureExtensionCommand(action.command),
        };
        if (monaco && Array.isArray(action.diagnostics)) {
          converted.diagnostics = action.diagnostics.map((diagnostic: any) => ({
            severity: diagnostic.severity ?? 0,
            startLineNumber: (diagnostic.range?.start?.line ?? 0) + 1,
            startColumn: (diagnostic.range?.start?.character ?? 0) + 1,
            endLineNumber: (diagnostic.range?.end?.line ?? 0) + 1,
            endColumn: (diagnostic.range?.end?.character ?? 0) + 1,
            message: diagnostic.message ?? '',
            source: diagnostic.source,
            code: diagnostic.code,
          }));
        }
        (converted as any).__raw = action;
        (converted as any).__uri = uri;
        return converted;
      });
    } catch (error) {
      console.error('[LanguageFeatures] Code action provider error:', error);
      return null;
    }
  }

  async resolveCodeAction(
    uri: string,
    action: monaco.languages.CodeAction,
    providerId: string,
  ): Promise<monaco.languages.CodeAction | null> {
    try {
      const raw = (action as any).__raw || {
        title: action.title,
        kind: action.kind,
        isPreferred: action.isPreferred,
      };
      const result = await this.executeProviderCommand<any>(
        providerId,
        'resolveCodeAction',
        [uri, raw],
      );
      if (!result) return null;
      const monaco = getLoadedMonaco();
      return {
        title: result.title || action.title,
        kind: result.kind,
        isPreferred: Boolean(result.isPreferred),
        edit: convertWorkspaceEditToMonaco(result.edit),
        command: ensureExtensionCommand(result.command),
        diagnostics: monaco && Array.isArray(result.diagnostics) ? result.diagnostics : undefined,
      };
    } catch (error) {
      console.error('[LanguageFeatures] Resolve code action error:', error);
      return null;
    }
  }

  async provideDocumentLinks(
    uri: string,
    providerId: string,
  ): Promise<monaco.languages.ILink[] | null> {
    try {
      const result = await this.executeProviderCommand<any>(
        providerId,
        'provideDocumentLinks',
        [uri],
      );
      if (!Array.isArray(result)) return [];
      const monaco = getLoadedMonaco();
      return result.map((raw: any) => {
        const link: any = {
          range: convertRangeToMonaco(raw.range),
          url: raw.target && monaco ? monaco.Uri.parse(raw.target) : undefined,
          tooltip: raw.tooltip,
          __raw: raw,
          __providerId: providerId,
          __uri: uri,
        };
        return link as monaco.languages.ILink;
      });
    } catch (error) {
      console.error('[LanguageFeatures] Document link provider error:', error);
      return null;
    }
  }

  async resolveDocumentLink(
    uri: string,
    link: monaco.languages.ILink,
    providerId: string,
  ): Promise<monaco.languages.ILink | null> {
    try {
      const raw: any = (link as any).__raw || {
        range: fromMonacoRange(link.range),
        target: typeof link.url === 'string' ? link.url : link.url?.toString(),
        tooltip: link.tooltip,
      };
      const result = await this.executeProviderCommand<any>(
        providerId,
        'resolveDocumentLink',
        [uri, raw],
      );
      if (!result) return null;
      const monaco = getLoadedMonaco();
      return {
        range: convertRangeToMonaco(result.range ?? raw.range),
        url: result.target && monaco ? monaco.Uri.parse(result.target) : link.url,
        tooltip: result.tooltip ?? link.tooltip,
      };
    } catch (error) {
      console.error('[LanguageFeatures] Resolve document link error:', error);
      return null;
    }
  }

  async provideInlayHints(
    uri: string,
    range: monaco.IRange,
    providerId: string,
  ): Promise<monaco.languages.InlayHint[] | null> {
    try {
      const result = await this.executeProviderCommand<any>(
        providerId,
        'provideInlayHints',
        [uri, toProviderRange(range)],
      );
      if (!Array.isArray(result)) return [];
      return result.map((hint: any) => {
        const label =
          typeof hint.label === 'string'
            ? hint.label
            : Array.isArray(hint.label)
              ? hint.label.map((part: any) => ({
                  label: typeof part === 'string' ? part : part.label ?? part.value ?? '',
                  tooltip: convertTooltip(part.tooltip),
                  command: ensureExtensionCommand(part.command),
                  location: part.location
                    ? {
                        range: convertRangeToMonaco(part.location.range),
                        uri: getLoadedMonaco()!.Uri.parse(part.location.uri),
                      }
                    : undefined,
                }))
              : '';
        const converted: monaco.languages.InlayHint = {
          position: {
            lineNumber: (hint.position?.line ?? 0) + 1,
            column: (hint.position?.character ?? 0) + 1,
          },
          label,
          kind: hint.kind,
          tooltip: convertTooltip(hint.tooltip),
          paddingLeft: hint.paddingLeft,
          paddingRight: hint.paddingRight,
          textEdits: Array.isArray(hint.textEdits)
            ? hint.textEdits.map((edit: any) => ({
                range: convertRangeToMonaco(edit.range),
                text: edit.newText ?? edit.text ?? '',
              }))
            : undefined,
        };
        return converted;
      });
    } catch (error) {
      console.error('[LanguageFeatures] Inlay hints provider error:', error);
      return null;
    }
  }

  async provideInlineValues(
    uri: string,
    range: monaco.IRange,
    context: { frameId: number; stoppedLocation: monaco.IRange } | undefined,
    providerId: string,
  ): Promise<Array<{ range: monaco.IRange; text: string }>> {
    try {
      const result = await this.executeProviderCommand<any>(
        providerId,
        'provideInlineValues',
        [
          uri,
          toProviderRange(range),
          context
            ? {
                frameId: context.frameId,
                stoppedLocation: toProviderRange(context.stoppedLocation),
              }
            : {},
        ],
      );
      if (!Array.isArray(result)) return [];
      return result
        .map((value: any) => {
          let text = '';
          if (typeof value.text === 'string') text = value.text;
          else if (typeof value.variableName === 'string') text = value.variableName;
          else if (typeof value.expression === 'string') text = value.expression;
          return {
            range: convertRangeToMonaco(value.range),
            text,
          };
        })
        .filter((entry: any) => entry.text);
    } catch (error) {
      console.error('[LanguageFeatures] Inline values provider error:', error);
      return [];
    }
  }
}
