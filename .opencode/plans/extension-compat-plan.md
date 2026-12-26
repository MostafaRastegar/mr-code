# طرح پیاده‌سازی سازگاری اکستنشن‌های VS Code در MRCode

## وضعیت فعلی (صحت‌سنجی‌شده)

- Extension host نودی وجود دارد: `extension-host/src/main.ts`, `bridge.ts`, `extensions/manager.ts`, `extensions/activation.ts`.
- شیم `vscode` در `extension-host/src/api/vscode.ts` و فایل‌های `api/*.ts` پیاده شده.
- نصب VSIX و Marketplace در `src-tauri/src/session/extensions.rs` و `src-tauri/src/marketplace/mod.rs` وجود دارد.
- پوشه اکستنشن MRCode جداست (`AppDirectories.extensions_dir`، قابل override با `MRCODE_EXTENSIONS_DIR`) و `~/.vscode/extensions` را نمی‌خواند.
- خط لوله contributions ناقص است:
  - `themes` / `iconThemes` / `snippets` / `languages` / `grammars` فقط در Rust struct (`src-tauri/src/session/contributions.rs`) parse می‌شوند و به UI/Monaco/Registry وصل نیستند.
  - `parse_and_register_extension_keybindings` و `parse_and_register_extension_menus` وجود دارند ولی در جریان scan/install فراخوانی نمی‌شوند.
  - `contributes.commands` در `CommandRegistry` ثبت نمی‌شود (فقط `command-registered` از host ثبت می‌کند).
  - `contributes.views` در `src/components/Sidebar.tsx` خوانده می‌شود.
- گپ‌های API شیم (تأییدشده با اسکن اکستنشن‌های نصب‌شده):
  - `window.showTextDocument`، export نشدن `window.registerTreeDataProvider`، `window.registerCustomEditorProvider`، `window.registerUriHandler`، `window.activeColorTheme`.
  - `workspace.textDocuments`، `workspace.getWorkspaceFolder`، `workspace.saveAll`، `workspace.onWillSaveTextDocument`.
  - `languages.getDiagnostics`، `tasks.taskExecutions`، APIهای notebook.

## اهداف MVP

- **Tier 1:** `mr-keymap`, `js-react-snippets`, `shellman`, `night-owl`, `auto-close-tag`, `auto-rename-tag`, `resourcemonitor`.
- **Tier 2:** `todo-tree`, `peacock`, `prettier-vscode`, `remove-unused-imports`, `vsc-python-indent`, `monorepo-workspace`, `liveserver`.
- **خارج از scope اولیه:** Python/Jupyter/Remote/Docker/AI/Debugger/Custom editor.

## فازها

### Phase 0 — ابزار سنجش و خط پایه
- اسکریپت `scripts/extension-compat-scan.mjs` برای استخراج سطح API شیم از `extension-host/src/api/vscode.ts` و مقایسه با APIهای استفاده‌شده در اکستنشن‌های نصب‌شده.
- اسکریپت npm: `npm run scan:extensions`.
- تعریف acceptance criteria هر Tier.

### Phase 1 — خط لوله contributions
1. **Commands / Keybindings / Menus (Rust):**
   - در `SessionManager::scan_extensions` (و بعد از install/reload) برای هر اکستنشن:
     - commands → `CommandRegistry` (با label/category از manifest)
     - keybindings → `KeybindingRegistry`
     - menus → `MenuRegistry`
   - پاک‌سازی آیتم‌های قبلی همان owner قبل از ثبت مجدد؛ در uninstall هم پاک‌سازی.
   - refactor توابع parser در `src-tauri/src/commands/extension_keybinding_parser.rs` و `extension_menu_parser.rs` به توابع قابل استفاده بدون `State`.
2. **Themes (Rust → Registry):**
   - خواندن فایل JSON تم از `contributes.themes` و ثبت `ColorTheme` در `ThemeRegistry`.
3. **Snippets (Rust → Frontend):**
   - افزودن دستور `get_extension_snippets` برای parse فایل‌های snippet اکستنشن‌ها.
   - ثبت Monaco completion provider با `InsertAsSnippet` در `src/lib/extension-snippets.ts` و فراخوانی هنگام init ادیتور.
4. **Languages (Frontend):**
   - بارگذاری `contributes.languages` و افزودن نگاشت پسوند → زبان به تشخیص زبان.

### Phase 2 — تکمیل API شیم و پل به UI
- `window.showTextDocument` + `workspace.textDocuments` + `workspace.getWorkspaceFolder` + `workspace.saveAll` + `workspace.onWillSaveTextDocument`.
- export `window.registerTreeDataProvider` و تکمیل پل tree view.
- `window.activeColorTheme`, `window.registerUriHandler`, `languages.getDiagnostics`, `tasks.taskExecutions`.
- تأیید end-to-end بودن providerهای `languages` (completion/hover/definition/format/codeActions/diagnostics).

### Phase 3 — چرخه عمر و مدیریت نصب
- trigger رویدادهای `onLanguage` / `onView` / `workspaceContains` / `onCommand` از frontend/Rust.
- نصب بازگشتی `extensionDependencies` و `extensionPack`.
- اعمال `engines.vscode` (نسخه شیم: `1.93.0`).
- (اختیاری) Import از `~/.vscode/extensions`.

### Phase 4 — فعال‌سازی تدریجی Tier 1 و Tier 2
- تست هر اکستنشن و رفع گپ‌های اختصاصی.

### Phase 5 — Open VSX (اختیاری)
- abstraction روی `marketplace/mod.rs` برای پشتیبانی از منبع Open VSX.

## وضعیت پیاده‌سازی

- [x] Phase 0: اسکریپت `scripts/extension-compat-scan.mjs` + `npm run scan:extensions`.
- [x] Phase 1.1: ثبت خودکار commands/keybindings/menus هنگام scan (و پاک‌سازی در uninstall) در `src-tauri/src/session/extensions.rs`.
- [x] Phase 1.2: ثبت تم‌های رنگی اکستنشن‌ها در `ThemeRegistry`.
- [x] Phase 1.3: دستور `get_extension_snippets` در Rust + ثبت Monaco snippet provider در `src/lib/extension-snippets.ts`.
- [x] Phase 1.4: بارگذاری `contributes.languages` و افزودن به تشخیص زبان در `src/lib/languages.ts`.
- [x] Phase 2 (بخشی): `window.showTextDocument` (+ رویداد `OpenFile`)، `workspace.textDocuments`، `workspace.getWorkspaceFolder`، `workspace.saveAll`، `workspace.onWillSaveTextDocument`، `window.registerTreeDataProvider`، `window.activeColorTheme` + `ColorThemeKind`، `window.registerUriHandler`، `languages.getDiagnostics`، `tasks.taskExecutions`، و `workspace.openTextDocument` با TextDocument کامل.
- [x] Phase 3 (بخشی): دستور `trigger_extension_activation` در Rust + فراخوانی از frontend برای `onLanguage` (EditorArea)، `onView` (Sidebar)، `workspaceContains` (باز شدن workspace، با glob matching در extension host)؛ هشدار `engines.vscode` ناسازگار در scan.
- [x] Phase 3: import از `~/.vscode/extensions` با دستور `import_vscode_extensions` (انتخاب بالاترین نسخه هر اکستنشن، کپی به پوشه MRCode، دکمه «Import from VS Code» در ExtensionGallery)؛ نصب بازگشتی `extensionDependencies`/`extensionPack` از قبل در `ensure_extension_dependencies` وجود داشت.
- [x] تست‌های واحد Rust برای engine warning، keybindingها، snippetها و import.
- [x] Phase 4 (بخشی): انتخاب تم اکستنشن‌ها در Settings → Theme و اعمال رنگ‌ها روی CSS variables اپ + Monaco؛ تست‌های واحد glob matching در extension host.
- [x] Phase 5: آداپتور Open VSX در `src-tauri/src/marketplace/mod.rs` با `MRCODE_MARKETPLACE_SOURCE=openvsx` (search/details/download).
- [x] Phase 4: تست runtime Tier 1/2 با اجرای واقعی activate در extension host (شامل auto-close-tag، auto-rename-tag، resourcemonitor، todo-tree، peacock، prettier، remove-unused-imports، vsc-python-indent، monorepo-workspace، LiveServer و اکستنشن‌های contribution-only) و رفع گپ‌های runtime:
  - اکستنشن‌های بدون `main` (snippet/keymap/theme) دیگر در حالت `Activating` گیر نمی‌کنند و `Active` می‌شوند.
  - پشتیبانی از `import ... from "vscode"` در اکستنشن‌های ESM (مثل prettier) با `module.registerHooks` و fallback بستهٔ `node_modules/vscode`.
  - اصلاح scanner برای تشخیص متدهای `async`/generic تا false-positive گپ‌ها حذف شود (`esbenp.prettier-vscode` اکنون OK).

## دروازه‌های تست
- `npx tsc --noEmit`
- `cd src-tauri && cargo check`
- `cd extension-host && npx tsc --noEmit`
- `npm run build`
- اسکن سازگاری با `npm run scan:extensions`
