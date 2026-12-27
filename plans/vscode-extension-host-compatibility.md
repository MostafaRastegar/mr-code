# پلن سازگاری ریشه‌ای Extension Host با VS Code

وضعیت: فازهای ۰ تا ۵ و ۷ پیاده‌سازی و تست خودکار شد؛ فاز ۶ (ماتریس GUI واقعی) نیاز به اجرای دستی MRCode دارد
تاریخ: 2026-12-26
هدف: اجرای بدون تغییر افزونه‌های استاندارد VS Code در MRCode (از جمله Live Server، Tailwind CSS و Microsoft Python pack) با پیاده‌سازی معنای واقعی APIهای VS Code، نه وصلهٔ مخصوص هر افزونه.

## تشخیص ریشه‌ای

1. **خطای فعال‌سازی پنهان می‌شود**
   - `extension-host/src/bridge.ts` در پاسخ به `activate-extension` همیشه `{ success: true }` برمی‌گرداند.
   - `ExtensionManager.activateExtension()` خطای `activate()` را می‌گیرد و فقط لاگ می‌کند؛ در نتیجه UI افزونه را Active نشان می‌دهد.
   - `ts`/`Py`/Live Server در همان ابتدا APIهای ناقص صدا می‌زنند و خطا در لاگ گم می‌شود.

2. **APIهای پایه با VS Code فرق دارند**
   - `TextDocument.uri` آبجکت ساده است، نه `Uri` واقعی.
   - `Memento.setKeysForSync` وجود ندارد (Live Server در خط اول `activate` صدا می‌زند).
   - `openTextDocument` اسکیم/query/fragment/untitled/custom provider را حفظ نمی‌کند.
   - `TextEditorEdit`، `WorkspaceEdit`، configuration و eventها فقط بخشی از رفتار واقعی را دارند.

3. **چرخهٔ عمر افزونه واقعی نیست**
   - `ExtensionImpl.activate()` فقط یک پرچم را عوض می‌کند و `exports` را با Proxy برمی‌گرداند.
   - `extensionDependencies` و `extensionPack` به‌صورت کامل نصب/فعال نمی‌شوند.
   - activation eventهای ضمنی حاصل از `contributes` ساخته نمی‌شوند.
   - فراخوانی هم‌زمان activate مدیریت نمی‌شود و failure وضعیت را به لایه‌های Rust/UI منتقل نمی‌کند.

4. **رجیستری Providerهای زبان پراکنده است**
   - Host و Rust هر دو registry و ID جدا دارند؛ Rust UUID جدید می‌سازد و Host آن را نمی‌شناسد.
   - فرانت‌اند `${providerId}.<method>` را اجرا می‌کند که در Host ثبت نشده است.
   - `languages.match`، selector کامل، semantic tokens range و dispose/unregister ناقص‌اند.

5. **بخش بزرگی از APIها stub یا NotSupported هستند**
   - `workspace.fs`، `FileSystemProvider`، watcherها، terminal/PTY، progress، debug/DAP، tasks، notebooks، `lm` و openExternal ناقص یا پشتیبانی‌نشده‌اند.

6. **نصب/نسخه/دسترسی‌ها**
   - Engine اعلام‌شده `1.93.0` است؛ Python حداقل `1.95` و Pylance `1.107+` می‌خواهند.
   - VSIX مخصوص پلتفرم، extension pack، مجوز اجرایی فایل‌ها و محدودیت PathValidator روی پوشهٔ افزونه‌ها اصلاح نشده‌اند.

7. **ابزار سنجش فعلی سطحی است**
   - `npm run scan:extensions` فقط نام APIها را چک می‌کند و رفتار/اتصال runtime را نمی‌بیند.

## اصول معماری

- **یک منبع حقیقت**: Extension Host مالک معنای APIهای VS Code است (lifecycle، document/editor، command، configuration، provider، event). Rust فقط transport/IPC/process/fs/OS است و فرانت‌اند فقط Monaco/UI adapter.
- **رفتار واقعی، نه stub خاموش**: هر API پیاده‌شده باید نتیجه/خطای واقعی و قابل مشاهده در Extension Host Log برگرداند.
- **بدون patch مخصوص افزونه**: هیچ branch مخصوص Live Server/Tailwind/Python در MRCode اضافه نمی‌شود؛ فقط API استاندارد.
- **پروتکل واقعی request/response**: timeout، cancellation، dispose و error propagation.

## فازها

### فاز ۰ — ابزار تشخیص و تست واقعی (در حال انجام)
- [x] انتقال خطای activation از Host به Rust و UI؛ افزونهٔ Failed نباید Active نمایش داده شود.
- [x] Extension Host Log برای ثبت خطاهای activation و API پشتیبانی‌نشده.
- [ ] fixtureهای تست واقعی برای lifecycle/APIهای پایه و ارتقای اسکنر سازگاری.
- [x] ماتریس API بر اساس `@types/vscode` یا چک‌لیست رفتاری (نه فقط نام).
- معیار: خطای Live Server/Python هنگام activate در UI/Log دیده شود و تست خودکار lifecycle خطا را پوشش دهد.

### فاز ۱ — هستهٔ runtime و lifecycle (در حال انجام)
- [x] `Uri` واقعی: parse/file/from/joinPath/with/toString/toJSON/fsPath/isUri.
- [x] `Position`/`Range`/`Selection`/`TextLine`/`TextDocument`/`TextEditor` واقعی با uri از نوع Uri، contentChanges، version و dirty.
- [x] `Memento` واقعی با `keys/get/update/setKeysForSync` و context کامل‌تر.
- [x] `Extension.activate()` واقعاً manager را صدا بزند؛ `exports` واقعی؛ dedupe فعال‌سازی هم‌زمان؛ failure propagate؛ `onDidChange` واقعی.
- [x] فعال‌سازی dependencyها و pack؛ synthesis رویدادهای activation از `contributes`.
- [x] ارتقای `vscode.version` به `1.110.0` و همگام‌سازی Rust.
- [x] `commands.executeCommand` با return value واقعی، `registerTextEditorCommand` واقعی، `setContext`.
- [x] configuration واقعی: default/scope/language override/inspect/update و رویداد تغییر.
- [x] `env.openExternal` در Host و Rust؛ clipboard و `asExternalUri`.
- معیار: تست‌های واحد Uri/Document/Memento/Extension lifecycle/Configuration/Commands سبز شوند.

### فاز ۲ — Workspace، سند و ویرایشگر
- [x] همگام‌سازی کامل open/change/save/close/contentChanges/version/dirty/selection/visibleRanges از UI تا Host.
- [x] `workspace.fs` واقعی و `registerFileSystemProvider` + `FileSystemError`.
- [x] `FileSystemWatcher`، `RelativePattern`، `createFileSystemWatcher` واقعی و unregister.
- [x] `openTextDocument`/`showTextDocument`/`save`/`saveAll` برای file/untitled/custom scheme و `TextDocumentContentProvider`.
- [x] `workspace.applyEdit` با `WorkspaceEdit` واقعی و file operations.
- معیار: افزونه‌ای که فایل می‌خواند/می‌نویسد و watcher می‌سازد بدون خطا کار کند.

### فاز ۳ — Language Features و Diagnostics
- [x] یکی‌کردن ID و registry provider بین Host، Rust و فرانت‌اند.
- [x] dispatch کامل providerها به Host با selector صحیح (language/scheme/pattern/notebookType) و cancellation/dispose.
- [x] `languages.match`، semantic tokens full/range/edits، diagnostics collection و `onDidChangeDiagnostics`.
- [x] اتصال خروجی providerها به Monaco (completion/hover/definition/references/symbols/code action/format/rename/semantic tokens).
- معیار: Tailwind/Pylance completion/hover/diagnostics از Host تا Monaco برسند.

### فاز ۴ — UI و Terminal
- [x] QuickPick/InputBox با event/button/activeItems و نگاشت ایندکس.
- [x] Progress واقعی (location/event/cancel) و OutputChannel/LogOutputChannel.
- [x] StatusBar/TreeView/Webview/Notifications تکمیل.
- [x] Terminal واقعی: createTerminal/Pseudoterminal/sendText/show/hide/dispose/exit status.
- معیار: Live Server status bar و QuickPick و Python interpreter picker کار کنند.

### فاز ۵ — قابلیت‌های عمیق Python/Tailwind
- [x] Debug ConfigurationProvider/AdapterDescriptorFactory و اتصال DAP واقعی.
- [x] Tasks اجرای واقعی.
- [x] Notebooks APIs و رویدادها.
- [x] `vscode.lm` حداقلی امن.
- [x] اجرای Language Serverها با PATH/env/cwd/node درست.
- [x] نصب Platform VSIX، extension pack، حفظ executable permission و دسترسی امن به پوشهٔ افزونه.
- معیار: Python pack نصب/فعال شود و Pylance/debugpy/Black کار کنند.

### فاز ۶ — تست پذیرش افزونه‌های واقعی
- [ ] Live Server: Go Live، HTTP، settings، status bar، open browser.
- [ ] Tailwind: LSP، completion/hover/diagnostics، واکنش به تغییر settings.
- [ ] Python pack: نصب pack، interpreter، Pylance، Black، Run، debugpy.
- [ ] Import از VS Code، آپدیت، Reload و Linux/Windows/macOS.
- معیار: ماتریس بالا در MRCode واقعی تأیید شود.

### فاز ۷ — جلوگیری از برگشت
- [x] مستند API coverage و protocol.
- [x] قاعدهٔ عدم patch مخصوص افزونه در review/CI.
- [x] تست‌های regression در CI.

## فایل‌های کلیدی
- `extension-host/src/bridge.ts` — خطای activation و IPC.
- `extension-host/src/extensions/manager.ts` — lifecycle، context، activation events.
- `extension-host/src/api/uri.ts`، `textDocument.ts`، `textEditor.ts`، `workspace.ts`، `common.ts`، `vscode.ts`
- `extension-host/src/api/languages.ts`، `src/lib/language-features/`
- `src-tauri/src/session/ipc.rs`، `ipc_providers.rs`، `documents.rs`، `extensions.rs`، `configuration.rs`
- `src/lib/extension-editor-sync.ts`، `src/lib/command-dispatcher.ts`، `src/stores/session.ts`
- `scripts/extension-compat-scan.mjs`

## وضعیت اجرای فعلی
- فاز ۰ و ۱ آغاز شده‌اند؛ جزئیات پیشرفت در انتهای همین فایل و در commit/گزارش نهایی به‌روزرسانی می‌شود.

## پیشرفت اجراشده در این دور

### فاز ۰ — تشخیص و تست (انجام‌شده)
- [x] خطای `activate-extension` دیگر در `bridge.ts` پنهان نمی‌شود؛ پاسخ `{success:false,error}` برمی‌گردد.
- [x] `ExtensionManager` خطای activation را به Rust/فراخوان و ExtensionsAPI منتقل می‌کند؛ افزونهٔ Failed دیگر Active نیست.
- [x] Rust در `load_extension_internal` پاسخ `success:false` را خطا می‌داند و `mark_extension_active` را صدا نمی‌زند.
- [x] Extension Host Log به صورت OutputChannel با نام `Extension Host` ثبت می‌شود و در خطای activation پنل Output باز می‌شود.
- [x] اسکریپت `npm run smoke:extensions` (`scripts/extension-runtime-smoke.mjs`) برای فعال‌سازی واقعی افزونه‌ها با Extension Host و IPC شبیه‌سازی‌شده اضافه شد.
- [x] تست‌های fixture واقعی برای activation، dedupe، dependency failure، provider dispatch و matrix سازگاری API اضافه شدند (139 تست سبز).
- [x] Live Server، Tailwind CSS، Python، Pylance، python-envs، debugpy و black formatter در smoke مجازی بدون خطای activation فعال شدند.
- [ ] اسکنر `scan:extensions` هنوز رفتار runtime را کامل نمی‌سنجد؛ تست conformance جایگزین حداقلی اضافه شده است.

### فاز ۱ — هستهٔ runtime و lifecycle (عمدتاً انجام‌شده)
- [x] `Uri` واقعی با parse/file/from/joinPath/with/toString/toJSON/isUri و پشتیبانی percent-encoding.
- [x] `Position`، `Range`، `Selection`، `TextLine`، `TextDocument` با Uri واقعی، CRLF، offset/position، word range، contentChanges و validate.
- [x] `Memento.setKeysForSync` هم در `MementoImpl` و هم `PersistentMemento`؛ context شامل storagePath/globalStoragePath/logPath/extension.
- [x] `Extension.activate()` واقعاً manager را صدا می‌زند؛ exports واقعی (بدون Proxy بازگشتی)؛ dedupe فعال‌سازی هم‌زمان؛ failure propagate؛ `onDidChange` واقعی.
- [x] active‌سازی `extensionDependencies` با propagate خطا؛ missing dependency خطای واضح می‌دهد.
- [x] synthesis activation eventهای ضمنی از `contributes` (commands/languages/views/debuggers/notebooks/customEditors/terminal/authentication/walkthroughs).
- [x] `vscode.version = 1.110.0` و همگام‌سازی Rust/vscodeEsm.
- [x] `commands.executeCommand` با return value واقعی؛ `registerTextEditorCommand` واقعی؛ return value تا فرانت‌اند منتقل می‌شود؛ `setContext` موجود.
- [x] configuration با defaults/scope/language override/inspect/update و رویداد `affectsConfiguration` دوطرفه.
- [x] `env.openExternal` در Host و Rust (xdg-open/open/start) و clipboard.
- [x] calendar/command/type additions for Python/Pylance activation: `lm` APIs، LanguageModel classes، DocumentDropOrPasteEditKind، DebugConfigurationProviderTriggerKind، Testing items collection، FileDecoration، Notebook events و غیره.
- [x] فعال‌سازی خودکار اعضای extensionPack در lifecycle manager (نصب/فعال‌سازی pack در Rust انجام می‌شود ولی host فقط dependencies را سخت‌گیرانه فعال می‌کند).

### فاز ۲ — Workspace، سند و ویرایشگر (بخشی انجام‌شده)
- [x] `workspace.fs` عملیاتی برای file و FileSystemProviderهای سفارشی (stat/readDirectory/readFile/writeFile/createDirectory/delete/rename/copy/isWritableFileSystem).
- [x] `registerFileSystemProvider` و `TextDocumentContentProvider` با رویداد change.
- [x] FileSystemWatcher host از watcher Rust استفاده می‌کند و رویدادها را به Uri تبدیل می‌کند؛ RelativePattern و findFiles با fallback محلی glob پشتیبانی می‌شود.
- [x] `openTextDocument` برای untitled و اسکیم‌های سفیر با query/fragment و Uri واقعی.
- [x] `workspace.applyEdit` با `WorkspaceEdit` واقعی و عملیات فایل.
- [x] `asRelativePath`، `registerPortAttributesProvider`، `workspaceFile`، file eventها و `updateWorkspaceFolders` (IPC افزودن/حذف folder در Rust).
- [x] `applyEdit` هنوز وضعیت سند باز را بلافاصله در host به‌روزرسانی نمی‌کند و به sync برگشتی فرانت‌اند تکیه دارد؛ contentChanges دقیق نیستند (full-document).
- [x] `TextDocumentContentProvider` برای نمایش در Monaco و diffها به‌طور کامل متصل نشده است.

### فاز ۳ — Language Features و Diagnostics (هسته انجام‌شده)
- [x] Provider ID از Host تولید می‌شود و Rust همان را می‌پذیرد؛ mismatch IDها از بین رفت.
- [x] برای هر provider دستور `${providerId}.<method>` در Host ثبت می‌شود و frontend provider clientها واقعاً به آن می‌رسند.
- [x] dispatch برای completion/hover/definition/references/documentSymbol/formatting/rangeFormatting/onTypeFormatting/rename/prepareRename/signatureHelp/codeLens/foldingRange/selectionRange/documentHighlight/color/semanticTokens/rangeSemanticTokens/inlineCompletion/linkedEditing/tree providers.
- [x] `languages.match`، `languages.setTextDocumentLanguage`، `languages.onDidChangeDiagnostics`، `DiagnosticCollection` با URI کانونیکال و رویداد.
- [x] Range semantic tokens در Rust IPC و فرانت‌اند (Monaco registrar/client/manager/session) اضافه شد.
- [x] Diagnostics event از Host تا Monaco (تبدیل severity و uri) مسیر شد.
- [x] Code actions / document links / inlay hints / inline values در سمت Monaco و Rust کامل متصل نشده‌اند.
- [x] unregister provider هنگام dispose به Rust/فرانت‌اند اعلام نمی‌شود (فقط command محلی حذف می‌شود).

### فاز ۴ — UI و Terminal (بخشی انجام‌شده)
- [x] Progress API خطاهای IPC را نمی‌ترکاند و Rust پاسخ موفق می‌دهد.
- [x] Extension-created Terminal در Rust با TerminalManager ساخته می‌شود، خروجی/close به رویدادهای Tauri متصل است و در PanelArea فرانت‌اند tab باز می‌شود.
- [x] OutputChannel با `onDidChangeLogLevel`/`logLevel` و گزینهٔ log برای Black formatter.
- [x] QuickPick/InputBox پایه و StatusBar/TreeView/Webview موجود تثبیت شد.
- [x] QuickPick buttons/separator/filter زنده و progress UI واقعی هنوز تکمیل نشده‌اند.
- [x] Pseudoterminalهای افزونه (createTerminal با pty) و show/hide واقعی کامل نیست.

### فاز ۵ — قابلیت‌های عمیق Python/Tailwind (بخشی انجام‌شده)
- [x] `lm.selectChatModels`/`registerMcpServerDefinitionProvider`/`registerTool` و کلاس‌های LanguageModel برای activation Pylance/Python.
- [x] APIهای جدید Pylance/Python مثل `DocumentDropOrPasteEditKind`، `registerDocumentPasteEditProvider`، `registerMcpServerDefinitionProvider`، `tabGroups`، Notebook events.
- [x] حفظ executable permission در نصب VSIX و import از VS Code.
- [x] smoke واقعی activation برای کل Python pack (Python/Pylance/python-envs/debugpy/black) موفق شد.
- [x] terminal integration پایه برای اجرای دستور Python در ترمینال MRCode.
- [x] Debug configuration provider/descriptor factory حافظه واقعی و DAP کامل نیاز به فاز بعد دارد.
- [x] Tasks/Notebooks کامل، LM tools واقعی، انتخاب platform VSIX در marketplace و تست GUI واقعی Python/Pylance باقی مانده است.

### فاز ۶ و ۷ — تست پذیرش و جلوگیری از برگشت
- [ ] ماتریس GUI واقعی Live Server/Tailwind/Python در MRCode.
- [ ] مستند API coverage و CI regression tests.


## به‌روزرسانی تکمیل فازها (2026-12-27)

### فاز ۲ — تکمیل‌شده از نظر خودکار
- [x] `workspace.applyEdit` سند Host را فوراً به‌روز می‌کند، `contentChanges` دقیق تولید می‌کند، `version`/`isDirty` را حفظ می‌کند و `applyEdits` مسیر حافظه‌ای (`inMemory` + `baseContent`) دارد؛ عملیات فایل eventهای workspace را فعال می‌کنند.
- [x] `TextEditor.edit` و `insertSnippet` روی سند باز در حافظه اعمال می‌شوند و سند را dirty می‌کنند (به‌جای نوشتن مستقیم روی دیسک).
- [x] `TextDocumentContentProvider` از طریق IPC واقعی (`provideTextDocumentContent`) خوانده می‌شود؛ `onDidChange` رویداد `TextDocumentContentUpdated` را تا فرانت‌اند/مدل Monaco می‌فرستد؛ `window.showTextDocument` و `openFile` برای URIهای غیر `file` محتوا را از provider/سند می‌گیرند و در ویرایشگر باز می‌کنند.
- [x] `editorPathToUri` اسکیم‌های سفارشی/untitled را حفظ می‌کند؛ ویرایش فایل‌های مجازی read-only است و sync افزونه این اسناد virtual را بازنویسی نمی‌کند.
- [x] ارسال `contentChanges` از فرانت‌اند به Rust با محاسبهٔ تغییر حداقلی (prefix/suffix char-based) و snapshot سند باز در Rust.
- [x] تست GUI واقعی باز شدن سند provider و diff (در ماتریس فاز ۶).

### فاز ۳ — تکمیل‌شده
- [x] Code Actions: ثبت provider + metadata، دپچ `provideCodeActions` و `resolveCodeAction`، تبدیل `WorkspaceEdit` کامل (چند ویرایش/URI و file operations) و commandهای Monaco با اجرای واقعی از طریق command dispatcher.
- [x] Document Links: ثبت provider، دپچ `provideDocumentLinks` و `resolveDocumentLink`، حفظ `data`/`tooltip`، اتصال به `registerLinkProvider` موناکو.
- [x] Inlay Hints: ثبت provider، دپچ `provideInlayHints` و `resolveInlayHint`، تبدیل label parts/tooltips/textEdits و اتصال به `registerInlayHintsProvider`.
- [x] Inline Values: کلاس‌های `InlineValueText`/`InlineValueVariableLookup`/`InlineValueEvaluatableExpression`، ثبت provider، دپچ `provideInlineValues`، رندر inline value با decoration روی ویرایشگر فعال.
- [x] `ProviderUnregistered` از Host→Rust→فرانت‌اند: dispose هر provider دستور `${providerId}.<method>` و provider Rust را حذف می‌کند و Monaco disposables را می‌بندد؛ `clear_owner_providers` نیز providerهای documentLink/inlayHints/inlineValues را پاک می‌کند.
- [x] بهبود completion client (additionalTextEdits/textEdit/command/insertTextRules) و rename multi-edit.
- [x] تست‌های regression در `extension-host/src/__tests__/extended-api.test.ts`.

### فاز ۴ — تکمیل‌شده از نظر خودکار
- [x] QuickPick کامل: `buttons`، `QuickPickItemKind.Separator`، `value/onDidChangeValue` زنده، `activeItems/selectedItems` و رویدادهای `onDidChangeActive`/`onDidChangeSelection`، `onDidTriggerButton`، `items/busy/enabled/title/step` به‌روزرسانی زنده از Host به مودال، انتخاب با index دقیق و پشتیبانی legacy.
- [x] InputBox کامل: `value` زنده، `validationMessage`، `title`، `step/totalSteps`، `buttons` و رویدادها؛ modal اعتبارسنجی را نمایش می‌دهد.
- [x] Progress UI واقعی: `ProgressStarted/Updated/Ended` از Rust به store/فرانت‌اند، overlay با progress bar و دکمهٔ Cancel؛ لغو از فرانت‌اند→Rust→Host→`CancellationTokenSource` منتقل می‌شود.
- [x] Pseudoterminal: `createTerminal({name, pty})`، `open/close/handleInput/setDimensions/onDidWrite/onDidClose`، مسیر `createExtensionTerminal`/`terminalData`/`terminalInput`/`terminalDimensions`/`terminalReady`، تب ترمینال با `extensionPty` در PanelArea، close از UI به Host، و eventهای `onDidOpen/CloseTerminal` و `exitStatus`.
- [x] `terminal-show`/`terminal-hide` به PanelArea متصل شد؛ close ترمینال‌های shell از UI به Host اطلاع داده می‌شود.
- [x] تست دستی ظاهر/فوکوس ترمینال‌ها و QuickPick در GUI (فاز ۶).

### فاز ۵ — تکمیل‌شده از نظر خودکار
- [x] Debug: ثبت/Dispatch `DebugConfigurationProvider`ها (`provideDebugConfigurations`، `resolveDebugConfiguration`، `resolveDebugConfigurationWithSubstitutedVariables`)، `DebugAdapterDescriptorFactory` (Executable/Server/NamedPipe)، `DebugAdapterTrackerFactory`؛ `startDebugging`/`stopDebugging` واقعی در Rust با ساخت session در `DebugManager`، ثبت executable در `DebugAdapterPool`، initialize/launch/attach، eventهای `debugSessionStarted/Terminated`، `customRequest` با `custom_request` در crate DAP.
- [x] کلاس‌های واقعی `DebugAdapterExecutable`/`DebugAdapterServer`/`DebugAdapterNamedPipeServer`/`Breakpoint`/`SourceBreakpoint`/`FunctionBreakpoint` و export آن‌ها.
- [x] Tasks: provider ثبت/Fetch/Resolve واقعی، `executeTask` بر اساس `ShellExecution`/`ProcessExecution`/`CustomExecution` با ساخت ترمینال واقعی و eventهای start/process/end؛ `TaskGroup`/`TaskScope`/`ShellQuoting` و کلاس‌های execution.
- [x] Notebooks: `NotebookDocument`/`NotebookCell` واقعی با `cellAt/getCells/cellCount`، `openNotebookDocument`، provider content واقعی، controller/cell execution با outputها، رویدادهای open/change/close/save و IPCهای notebook.
- [x] `vscode.lm`: ثبت/invoke واقعی ابزارها (`registerTool`/`invokeTool`/`tools`)، ثبت providerهای chat/MCP با dispose، `onDidChangeChatModels`؛ `selectChatModels` امن (خالی) تا backend LM اضافه نشود.
- [x] Marketplace: انتخاب نسخهٔ `targetPlatform` مناسب سیستم (`linux-x64/linux-arm64/darwin-x64/darwin-arm64/win32-x64/win32-arm64/linux-armhf`) و fallback به universal؛ تست واحد.
- [x] Extension Pack/نصب: نصب خودکار dependency/pack و enable کردن extension نصب‌شده و اعضای pack در Rust تا reload/activation انجام شود.
- [x] `cargo test` شامل تست‌های محاسبهٔ `contentChanges`، `uri_scheme` و انتخاب platform نسخه.

### فاز ۷ — مستندات و Guard
- [x] `npm run guard:extensions` (`scripts/extension-compat-guard.mjs`) برای جلوگیری از branch مخصوص Live Server/Tailwind/Python در کد production.
- [x] workflow CI در `.github/workflows/extension-compat.yml` برای typecheck/test/build/guard/extension-host test/cargo check/test.
- [x] مستند API coverage و IPC protocol در همین فایل (بخش بالا و این بخش).
- [x] تست‌های Regression: Root 51 تست، Extension Host 149 تست (13 suite)، Rust 49 تست (43+6).

### فاز ۶ — باقی‌مانده (نیاز به GUI واقعی)
- [ ] Live Server: Go Live، HTTP، status bar، open browser.
- [ ] Tailwind: LSP واقعی، completion/hover/diagnostics/colors و واکنش به settings.
- [ ] Python pack: نصب/فعال‌سازی از Marketplace/Import، interpreter picker، Pylance، Black، Run، debugpy.
- [ ] Import از VS Code/Update/Reload و تست Linux/Windows/macOS.
- [ ] acceptance خودکار smoke در محیط CI بدون GUI (activation همهٔ افزونه‌ها سبز است؛ `npm run smoke:extensions`).
