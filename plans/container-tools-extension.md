# پلن: اسکیل تولید افزونه + افزونهٔ نمونهٔ Container Tools

## هدف
1. نوشتن skill پروژه‌ای برای ساخت افزونه‌های قابل نصب و قابل نمایش در منوی Extensions برنامه (MRCode/dscode).
2. ساخت افزونهٔ نمونهٔ «Container Tools» با متن توضیحات داده‌شده، بسته‌بندی به‌صورت VSIX، نصب در محیط برنامه و فعال‌سازی.
3. تکمیل حلقهٔ نصب از VSIX در UI و نمایش displayName در تب Installed.

## ۱. Skill
مسیر: `.opencode/skills/mrcode-extension/`

- `SKILL.md`: فرایند کامل تولید افزونه (مانیفست → کد → باندل → پکیج VSIX → نصب → فعال‌سازی → نمایش در Extensions).
- `references/manifest.md`: فیلدهای package.json، قواعد نام‌گذاری، engines (سازگاری با شیم 1.93.0)، activationEvents، contributes پشتیبانی‌شده.
- `references/api-shim.md`: APIهای موجود در `extension-host/src/api/` و الگوهای رایج.
- `references/packaging-and-install.md`: اسکریپت‌های build/package، ساختار VSIX و بررسی manifest، مسیرهای نصب (`~/.mrcode/extensions` یا `MRCODE_EXTENSIONS_DIR`)، فایل `~/.mrcode/storage/extensions-enabled.json`، عیب‌یابی.
- `assets/template/`: قالب حداقلی TypeScript + esbuild + vsce.

## ۲. افزونهٔ نمونه
مسیر: `examples/container-tools/`

- `package.json`: name=`container-tools`، publisher=`mrcode`، displayName=`Container Tools`، description دقیقاً متن ارسالی، version `1.0.0`، engines `^1.90.0`، commands و configuration.
- `src/extension.ts`: دستورات Build Image، Run Container، List Containers، Attach Shell، Compose Up، Compose Down، Debug in Container با استفاده از Terminal/QuickPick/InputBox/OutputChannel و مدیریت خطا.
- `build.mjs` (esbuild)، `tsconfig.json`، `.vscodeignore`، `README.md`، `LICENSE`.
- خروجی VSIX: `examples/container-tools/container-tools-1.0.0.vsix`.

## ۳. تغییرات برنامه
- `src/lib/contracts/commands.ts`: افزودن `installFromVsix` با فراخوانی `install_extension`.
- `src/components/ExtensionGallery.tsx`: دکمهٔ «Install from VSIX...» در تب Installed + نصب + فعال‌سازی خودکار + رفرش لیست؛ نمایش `displayName`.
- `src/lib/browser/backend.ts`: استاب `install_extension`.
- `src-tauri/src/session/extensions.rs`: افزودن `display_name` به `InstalledExtension` (با serde rename به `displayName`) و پر کردن آن از manifest در scan و install.

## ۴. نصب و تأیید
- ساخت VSIX و بررسی محتوای آن (`extension.vsixmanifest` + `extension/package.json` هماهنگ).
- استخراج VSIX به `~/.mrcode/extensions/mrcode.container-tools` و افزودن `"mrcode.container-tools": true` به `~/.mrcode/storage/extensions-enabled.json`.
- اجرای چک‌ها:
  - `npx tsc --noEmit`
  - `cd src-tauri && cargo check`
  - `cd extension-host && npx tsc --noEmit`
  - `npm run build`
