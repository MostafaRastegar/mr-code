طراحی نهایی UI — AI Agent Workspace
بر اساس تصمیم‌های ثبت‌شده، طراحی را با این مشخصات جلو می‌بریم:
Hybrid Workspace
Live Editing
Single Agent
Dark Minimal

نام موقت محصول را Forge Agent می‌گذارم تا در طراحی از آن استفاده کنیم.
۱. نمای اصلی محصول

تصویر طراحی‌شده، ساختار اصلی محیط را مشخص می‌کند:

- سمت چپ: Explorer و ابزارهای اصلی VS Code
- مرکز: Editor واقعی با امکان ویرایش مستقیم
- سمت راست: Agent Workspace
- پایین: Terminal، Problems و Agent Logs
- پایین Sidebar: Context Manager
  نکته مهم این است که Agent و Editor هر دو در یک فضای کاری قرار دارند. هیچ انتقالی بین محیط چت و محیط برنامه‌نویسی لازم نیست.
  ۲. وایرفریم ساختاری
  FORGE AGENT · MENU BAR

Search · Commands · Settings

EXPLORER

⌄ src

　⌄ auth
　auth.service.ts

　auth.types.ts

　auth.test.ts

⌄ core

⌄ infrastructure

FORGE CONTEXT

EDITOR · auth.service.ts

12 export class AuthService {

13　async login(credentials) {
14 + validateCredentials()

15 + return user;

16　}

TERMINAL · PROBLEMS · LOGS

✓ Tests passed

AGENT
Active

Model · Context

Task Plan

✓ Analyze

✓ Refactor

◉ Test

○ Validate

Activity

auth.service.ts

+12 / −4
Ask your agent...

Git: feature/auth-refactor

TypeScript · UTF-8 · Ln 21

این وایرفریم ساختار منطقی صفحه است؛ تصویر قبلی نمای گرافیکی نزدیک به ظاهر نهایی آن را نشان می‌دهد.
۳. جزئیات پنل Agent
پنل Agent باید چهار Tab اصلی داشته باشد:
Forge Agent
Ready

ChatPlanChangesContext

Agent response

Authentication refactoring is complete. I've updated the service and added validation.
12 additions
4 deletions

You can continue editing the file while I work on the tests.

Conversation history and task messages appear here.

پیشنهاد من این است که در حالت عادی فقط Chat نمایش داده شود و سایر Tabها برای مدیریت جزئیات باشند. این کار فضای بصری پنل را خلوت نگه می‌دارد.
۴. تعامل Editor و Agent
این مهم‌ترین بخش تجربه کاربری است.
تعامل رفتار
انتخاب کد نمایش منوی Ask Agent
Agent در حال تایپ نمایش تغییرات زنده
ویرایش دستی ثبت تغییرات Developer
تغییر هم‌زمان تشخیص تداخل
کلیک روی فایل تغییرکرده باز شدن همان فایل
کلیک روی Change رفتن به محل تغییر در Editor
Undo بازگشت تغییرات مطابق تاریخچه و مالکیت تغییرات
رفتار Live Editing
برای جلوگیری از تجربه مخرب، سه سطح تغییر در نظر بگیریم:

1. Live Preview: تغییرات به‌تدریج در Editor قابل مشاهده باشند.
2. Live Apply: تغییرات مستقیماً در فایل اصلی اعمال شوند.
3. Protected Changes: اگر Developer همان محدوده را تغییر داده باشد، Agent بدون هماهنگی تغییرات او را overwrite نکند.
   نکته فنی: برای این قابلیت باید از WorkspaceEdit، TextDocument، Version Tracking و سیستم Checkpoint استفاده کنیم. تغییرات Agent باید در یک لایه مدیریت‌شده ثبت شوند تا Undo توسعه‌دهنده با Undo عملیات Agent اشتباه نشود.
   ۵. طراحی Context و تنظیمات
   به‌جای شلوغ کردن صفحه اصلی، Context را به شکل یک Inspector قابل باز و بسته شدن طراحی می‌کنیم.
   Context

Files · Rules · Memory

Token Budget
18.4K
Used of 32K

MCP & Tools

Connected services
3
Active servers

Skills

Project capabilities
4
Enabled skills

Checkpoints

Recovery points
6
Saved states

۶. ابعاد و Design System
ابعاد پیشنهادی برای نمایشگر دسکتاپ:
بخش عرض پیشنهادی
Activity Bar 48px
Explorer 220px
Editor فضای باقی‌مانده
Agent Panel 360px
Bottom Panel ارتفاع 180–240px
Agent Panel باید Resizable باشد و امکان انتقال به سمت چپ یا حالت Editor Tab را هم داشته باشد.
رنگ‌بندی
Background
#111318
Surface
#191D24
Border
#252B34
Accent
#16A34A

- Font: فونت Editor از تنظیمات VS Code به ارث برسد.
- UI Font: فونت سیستمی یا Inter.
- Radius: حدود 6 تا 9 پیکسل.
- آیکون‌ها: Lucide یا Codicons.
- Animation: کوتاه و محدود، بدون حرکت‌های تزئینی.
- Theme: ترجیحاً از Theme خود VS Code پیروی کند، با Dark Minimal به‌عنوان تم پیش‌فرض محصول.
  ۷. میانبرهای کلیدی
  Shortcut Action
  Ctrl + L Focus Agent
  Ctrl + Shift + L Ask Agent about Selection
  Ctrl + I Inline Agent Edit
  Ctrl + Enter Send Task
  Ctrl + Shift + A Open Agent Changes
  Ctrl + Shift + C Open Context Inspector
  Escape Cancel / Close Active Interaction
  این میانبرها پیشنهادی هستند و باید امکان شخصی‌سازی داشته باشند تا با Shortcutهای پیش‌فرض VS Code تداخل نکنند.
  ۸. جمع‌بندی ساختار نهایی
  Forge Agent
  Product UI Architecture

Workspace

- Explorer
- Editor
- Inline Agent
- Inline Diff
- Terminal

  Agent

- Chat
- Plan
- Changes
- Approvals
- Activity

  Context

- Files & Folders
- Rules
- Skills
- Memory
- Token Budget

  Integrations

- Models & Providers
- MCP Servers
- Tools
- Git

  History & Recovery

- Tasks
- Sessions
- Checkpoints
- Change Sets

توصیه مهم برای نسخه نهایی: این UI نباید یک Webview بزرگ باشد که کل VS Code را شبیه‌سازی می‌کند. بهتر است Editor، Terminal، Explorer و Diff از قابلیت‌های Native خود VS Code استفاده کنند و React Webview فقط برای Agent Workspace، Context Inspector و تنظیمات اختصاصی باشد. این تصمیم هم تجربه بومی‌تری ایجاد می‌کند و هم توسعه Extension را ساده‌تر می‌کند.

گام بعدی مناسب، تبدیل همین طراحی به یک High-Fidelity UI Kit و مجموعه صفحات قابل پیاده‌سازی React + TypeScript است؛ شامل صفحه اصلی، Agent، Context Inspector، Skills، MCP و Change Review.
