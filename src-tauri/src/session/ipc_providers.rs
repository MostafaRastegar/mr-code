use crate::commands::{
    CodeActionProvider, CodeLensProvider, ColorProvider, CompletionProvider, DefinitionProvider,
    DocumentFormattingProvider, DocumentHighlightProvider, DocumentLinkProvider, DocumentSelector,
    DocumentSymbolsProvider, FoldingRangeProvider, HoverProvider, InlineValuesProvider,
    InlayHintsProvider, LanguageFeaturesRegistry, OnTypeFormattingProvider, RangeFormattingProvider, ReferencesProvider,
    RenameProvider, SelectionRangeProvider, SemanticTokensLegend, SemanticTokensProvider,
    SignatureHelpProvider, WorkspaceSymbolsProvider,
};
use serde_json::{json, Value};

pub(super) struct ProviderHandlerContext<'a> {
    pub payload: &'a Value,
    pub provider_type: &'a str,
}

pub(super) fn handle_register_provider(
    context: &ProviderHandlerContext, registry: &LanguageFeaturesRegistry,
) -> Result<Value, String> {
    let provider_id = context
        .payload
        .get("providerId")
        .and_then(|v| v.as_str())
        .filter(|value| !value.is_empty())
        .map(|value| value.to_string())
        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
    let owner =
        context.payload.get("owner").and_then(|v| v.as_str()).unwrap_or("unknown").to_string();

    let selector = parse_document_selector(context.payload);
    let payload = context.payload;
    let provider_type = context.provider_type;

    macro_rules! register_simple_provider {
        ($provider_struct:ident, $register_fn:ident) => {{
            let provider = $provider_struct {
                id: provider_id.clone(),
                owner: owner.clone(),
                selector: selector.clone(),
            };
            registry.$register_fn(provider)?;
        }};
    }

    match provider_type {
        "completion" => {
            let trigger_characters = payload
                .get("triggerCharacters")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter().filter_map(|v| v.as_str().map(|s| s.to_string())).collect::<Vec<_>>()
                })
                .unwrap_or_default();
            let provider = CompletionProvider {
                id: provider_id.clone(),
                owner: owner.clone(),
                selector: selector.clone(),
                trigger_characters: trigger_characters.clone(),
            };
            registry.register_completion_provider(provider)?;
        }
        "hover" => register_simple_provider!(HoverProvider, register_hover_provider),
        "definition" => register_simple_provider!(DefinitionProvider, register_definition_provider),
        "references" => register_simple_provider!(ReferencesProvider, register_references_provider),
        "documentLink" => register_simple_provider!(DocumentLinkProvider, register_document_link_provider),
        "inlayHints" => register_simple_provider!(InlayHintsProvider, register_inlay_hints_provider),
        "inlineValues" => register_simple_provider!(InlineValuesProvider, register_inline_values_provider),
        "codeAction" => {
            let code_action_kinds = payload
                .get("metadata")
                .and_then(|m| m.get("providedCodeActionKinds"))
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter().filter_map(|v| v.as_str().map(|s| s.to_string())).collect::<Vec<_>>()
                })
                .unwrap_or_default();
            let provider = CodeActionProvider {
                id: provider_id.clone(),
                owner: owner.clone(),
                selector: selector.clone(),
                code_action_kinds,
            };
            registry.register_code_action_provider(provider)?;
        }
        "documentSymbol" => register_simple_provider!(DocumentSymbolsProvider, register_document_symbols_provider),
        "formatting" => register_simple_provider!(DocumentFormattingProvider, register_document_formatting_provider),
        "rename" => {
            let prepare_provider =
                payload.get("prepareProvider").and_then(|v| v.as_bool()).unwrap_or(false);
            let provider = RenameProvider {
                id: provider_id.clone(),
                owner: owner.clone(),
                selector: selector.clone(),
                prepare_provider,
            };
            registry.register_rename_provider(provider)?;
        }
        "signatureHelp" => {
            let trigger_characters: Vec<String> = payload
                .get("triggerCharacters")
                .and_then(|v| v.as_array())
                .map(|arr| arr.iter().filter_map(|v| v.as_str().map(|s| s.to_string())).collect())
                .unwrap_or_default();
            let retrigger_characters: Vec<String> = payload
                .get("retriggerCharacters")
                .and_then(|v| v.as_array())
                .map(|arr| arr.iter().filter_map(|v| v.as_str().map(|s| s.to_string())).collect())
                .unwrap_or_default();
            let provider = SignatureHelpProvider {
                id: provider_id.clone(),
                owner: owner.clone(),
                selector: selector.clone(),
                trigger_characters: trigger_characters.clone(),
                retrigger_characters,
            };
            registry.register_signature_help_provider(provider)?;
        }
        "codeLens" => register_simple_provider!(CodeLensProvider, register_code_lens_provider),
        "documentHighlight" => register_simple_provider!(DocumentHighlightProvider, register_document_highlight_provider),
        "foldingRange" => register_simple_provider!(FoldingRangeProvider, register_folding_range_provider),
        "selectionRange" => register_simple_provider!(SelectionRangeProvider, register_selection_range_provider),
        "color" => register_simple_provider!(ColorProvider, register_color_provider),
        "rangeFormatting" => register_simple_provider!(RangeFormattingProvider, register_range_formatting_provider),
        "onTypeFormatting" => {
            let trigger_characters: Vec<String> = payload
                .get("triggerCharacters")
                .and_then(|v| v.as_array())
                .map(|arr| arr.iter().filter_map(|v| v.as_str().map(|s| s.to_string())).collect())
                .unwrap_or_default();
            let provider = OnTypeFormattingProvider {
                id: provider_id.clone(),
                owner: owner.clone(),
                selector: selector.clone(),
                trigger_characters: trigger_characters.clone(),
            };
            registry.register_on_type_formatting_provider(provider)?;
        }
        "semanticTokens" | "rangeSemanticTokens" => {
            let legend_val = payload.get("legend");
            let legend = legend_val
                .map(|l| SemanticTokensLegend {
                    token_types: l
                        .get("tokenTypes")
                        .and_then(|v| v.as_array())
                        .map(|arr| {
                            arr.iter().filter_map(|v| v.as_str().map(|s| s.to_string())).collect()
                        })
                        .unwrap_or_default(),
                    token_modifiers: l
                        .get("tokenModifiers")
                        .and_then(|v| v.as_array())
                        .map(|arr| {
                            arr.iter().filter_map(|v| v.as_str().map(|s| s.to_string())).collect()
                        })
                        .unwrap_or_default(),
                })
                .unwrap_or(SemanticTokensLegend {
                    token_types: Vec::new(),
                    token_modifiers: Vec::new(),
                });
            let provider = SemanticTokensProvider {
                id: provider_id.clone(),
                owner: owner.clone(),
                selector: selector.clone(),
                legend,
            };
            registry.register_semantic_tokens_provider(provider)?;
        }
        "workspaceSymbol" => {
            let provider =
                WorkspaceSymbolsProvider { id: provider_id.clone(), owner: owner.clone() };
            registry.register_workspace_symbols_provider(provider)?;
        }
        _ => {}
    }

    Ok(json!({
        "success": true,
        "providerId": provider_id,
    }))
}

fn parse_document_selector(payload: &Value) -> DocumentSelector {
    use crate::commands::DocumentFilter;

    let languages = payload
        .get("languages")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    if let Some(lang) = item.as_str() {
                        Some(DocumentFilter {
                            language: Some(lang.to_string()),
                            scheme: None,
                            pattern: None,
                        })
                    } else {
                        let lang =
                            item.get("language").and_then(|l| l.as_str()).map(|s| s.to_string());
                        let scheme =
                            item.get("scheme").and_then(|s| s.as_str()).map(|s| s.to_string());
                        let pattern =
                            item.get("pattern").and_then(|p| p.as_str()).map(|s| s.to_string());
                        if lang.is_some() || scheme.is_some() || pattern.is_some() {
                            Some(DocumentFilter { language: lang, scheme, pattern })
                        } else {
                            None
                        }
                    }
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    DocumentSelector { filters: languages }
}
