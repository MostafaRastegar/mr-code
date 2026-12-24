# پلن: تبدیل کامل Agent به افزونهٔ mrc-agent

## هدف
- تبدیل منوی Agent به یک افزونهٔ کامل با نام `mrc-agent` (نام نمایشی `MRCode Agent`، شناسه `mrcode.mrc-agent`).
- کارکرد کامل در MRCode و Visual Studio Code با یک کدبیس واحد و APIهای استاندارد VS Code.
- نمایش در Activity Bar/Sidebar بعد از نصب و حذف کامل کد Agent داخلی از دسکتاپ MRCode.
- انتقال Git commit message generation به افزونه و حفظ بخش remote/مرورگر.

## ۱. زیرساخت Webview و Container در MRCode
- `src-tauri/src/session/contributions.rs`:
  - افزودن `viewsContainers` و `ViewContainerContribution`.
  - افزودن `type` (`webview`/`tree`) و `contextualTitle` به `ViewContribution`.
- `src-tauri/src/session/webview.rs` (جدید):
  - نگهداری وضعیت Webview Viewها و Webview Panelها.
  - رویدادهای `WebviewViewUpdated/Disposed/Message` و `WebviewPanelCreated/Updated/Disposed/Message`.
  - مسیر پیام‌رسانی دوطرفه بین UI، SessionManager و extension host.
  - custom protocol `mrcode-ext` برای سرو کردن امن فایل‌های داخل پوشهٔ extensions.
- `src-tauri/src/session/ipc.rs` و `commands/extension_ops.rs`:
  - دستورات Tauri: `extension_webview_view_resolve/state/post_message/set_visible/dispose` و
    `extension_webview_panel_state/post_message/dispose`.
  - پشتیبانی از پیام‌های `webviewView:*` و `webviewPanel:*` از extension host.
  - پشتیبانی از `openSettings`/`openSettingsJson` برای باز کردن تنظیمات از داخل افزونه.
- `extension-host/src/api/ui.ts` و `bridge.ts`:
  - پیاده‌سازی `window.registerWebviewViewProvider` و `WebviewView`.
  - پیاده‌سازی `createWebviewPanel` و `Webview` با `asWebviewUri`/`cspSource` استاندارد.
  - پیام‌رسانی `onDidReceiveMessage`/`postMessage` و رویداد dispose/visibility.
- فرانت‌اند:
  - `src/stores/webviews.ts`: وضعیت webviewها و صف پیام‌ها.
  - `src/components/ExtensionWebview.tsx`: میزبان iframe، شیم `acquireVsCodeApi`، تبادل پیام.
  - `src/components/ExtensionWebviewPanels.tsx`: نمایش webview panel در overlay تمام‌صفحه.
  - `ActivityBar.tsx` و `Sidebar.tsx`: نمایش containerهای extension و viewهای webview/tree.
  - `ExtensionWebview.css` و به‌روزرسانی CSP در `src-tauri/tauri.conf.json`.

## ۲. ساخت افزونهٔ `mrc-agent` از صفر
مسیر: `extensions/mrc-agent/`

- `package.json`:
  - `name: mrc-agent`، `publisher: mrcode`، `displayName: MRCode Agent`.
  - Activity Bar container، webview view، دستورات (شامل Git commit generation)،
    activation events و تنظیمات `mrc-agent.binaryPath`، `mrc-agent.readPermissionPolicy`،
    `mrc-agent.prewarm`.
- `src/` (Node extension host):
  - `opencode/discovery.ts`: کشف OpenCode از PATH/nvm/... و اعتبارسنجی نسخه `>= 2.6.0`.
  - `opencode/manager.ts`: مدیریت پروسهٔ `opencode serve`، SSE، permission، retry/health،
    و همهٔ APIهای session/model/agent/form/inbox/shell/config/integration.
  - `rpc.ts`: نگاشت درخواست‌های webview به manager و APIهای میزبان.
  - `git-commit.ts`: تولید پیام‌های Commit با OpenCode + Git CLI، بدون وابستگی به MRCode.
  - `extension.ts`: registerWebviewViewProvider، createWebviewPanel، دستورات، Status Bar،
    همگام‌سازی تنظیمات/ادیتورها و prewarm.
- `webview/src/` (UI):
  - انتقال UI فعلی Agent از `src` به افزونه (AgentView، AgentCenter، Markdown، لیست مجازی،
    storeها و controller) با شیم‌های `vscode`/`tauri`.
  - DiffViewer سبک و داخلی بدون Monaco.
  - پل `vscode.ts` سازگار با VS Code (`acquireVsCodeApi`) و MRCode (fallback).
- خروجی: `extensions/mrc-agent/mrc-agent-1.0.0.vsix`.

## ۳. حذف Agent داخلی از دسکتاپ MRCode
- حذف فایل‌های `src/components/Agent*`، `src/components/agent/*`، `src/lib/agent/*`،
  `src/lib/git-commit-generation.ts` و `src/stores/agent.ts`.
- حذف Activity Bar داخلی `agent` و commandهای `mrcode.agent.*`.
- حذف Settings tab و تنظیمات `mrcode.agent.*` از schema و `vscode-settings`.
- حذف ارجاعات در Sidebar، AppShell، CommandPalette، LayoutGrid/layout store،
  command-dispatcher و browser builtins.
- حذف `src-tauri` dependency/commandهای agent (`agent_ops.rs`، bootstrap، main) در حالی که
  `crates/mrcode-agent` و `crates/mrcode-remote` برای سرور مرورگر حفظ می‌شوند.
- GitView برای دکمهٔ Generate Commit Messages از دستور افزونه
  `mrc-agent.generateCommitMessages` / `mrc-agent.stopCommitGeneration` استفاده می‌کند.

## ۴. مستندات
- به‌روزرسانی `.opencode/skills/mrcode-extension/`:
  - `SKILL.md`، `references/manifest.md`، `references/api-shim.md`.
  - افزودن `references/webviews.md` برای Sidebar webview، Webview Panel و سازگاری VS Code.

## ۵. تست و تأیید
- `npx tsc --noEmit` (frontend)
- `cd extension-host && npx tsc --noEmit`
- `cd src-tauri && cargo check`
- `cd extensions/mrc-agent && npm run typecheck && npm run package`
- `npm run build`
- نصب VSIX در MRCode (`~/.mrcode/extensions/mrcode.mrc-agent`) و تست عملی:
  - نمایش آیکن MRCode Agent در Activity Bar
  - باز شدن Sidebar webview و اتصال به OpenCode
  - ساخت Session
  - باز شدن Agent Center و بستن آن
- نصب VSIX در VS Code با `code --install-extension` و بررسی قرارگیری در Extensions.
