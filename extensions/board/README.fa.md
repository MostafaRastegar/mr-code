# mrc-board — برد تسک و باگ هر پروژه

یک برد کانبان کوچک و شاد که **داخل خود پروژه** زندگی می‌کند:

```
<پروژه>/.opencode/mrc-board/board.db          ← یک فایل SQLite؛ با git commit کن
<پروژه>/.opencode/skills/mrc-board/SKILL.md   ← اسکیل ایجنت (هنگام فعال‌سازی نوشته می‌شود)
<پروژه>/opencode.json (یا .opencode/opencode.json) ← mcp.servers["mrc-board"]
```

برد را می‌توانی **در VS Code / MRCode** (تب ادیتور قابل جابجایی) یا **در مرورگر** (`http://127.0.0.1:47123`) ببینی؛
و **ایجنت‌های هوش مصنوعی** (mrc-agent / OpenCode و هر کلاینت MCP) از طریق سرور MCP همراه
(`mrc-board`) می‌توانند برد را بخوانند، تسک و باگ بسازند، کامنت بگذارند، چک‌لیست تیک بزنند و کارت‌ها را
بین ستون‌ها جابه‌جا کنند. بدون اکانت، بدون ابر، و بدون نیاز به نصب Node روی سیستم (الکترون خود VS Code
هم سرور و هم MCP را اجرا می‌کند).

![برد کانبان mrc-board](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/board/extensions/mrc-board/media/screenshots/board-view-light.png)

## تصاویر

### نمای برد (تم روشن)

![نمای برد mrc-board در تم روشن](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/board/extensions/mrc-board/media/screenshots/board-view-light.png)

### نمای برد (تم تاریک)

![نمای برد mrc-board در تم تاریک](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/board/extensions/mrc-board/media/screenshots/board-view-dark.png)

### جزئیات کارت

![پنجره‌ی جزئیات کارت در mrc-board](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/board/extensions/mrc-board/media/screenshots/card-detail.png)

### جستجو و فیلترها

![جستجو و فیلترهای فعال در mrc-board](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/board/extensions/mrc-board/media/screenshots/search-filter.png)

### کشوی آرشیو

![کشوی آرشیو mrc-board](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/board/extensions/mrc-board/media/screenshots/archive-drawer.png)

### قالب‌های کارت

![پاپ‌اور قالب‌های کارت در mrc-board](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/board/extensions/mrc-board/media/screenshots/card-templates.png)

## دو روش استفاده

### الف) به‌صورت اکستنشن VS Code (پیشنهادی)

فایل `extensions/mrc-board/mrc-board-0.1.0.vsix` را نصب کن:

```bash
code --install-extension extensions/mrc-board/mrc-board-0.1.0.vsix
# یا: Extensions → … → Install from VSIX…
```

بعد هر پوشه‌ای را باز کن. اکستنشن هنگام فعال‌سازی:

1. سرور باندل‌شده‌ی برد را روی `127.0.0.1` (پورت پیش‌فرض **47123**، اولین پورت آزاد بعدی اگر اشغال بود)
   بالا می‌آورد و `<پوشه>/.opencode/mrc-board/board.db` را می‌سازد/مهاجرت می‌دهد؛
2. ورودی **MCP** را در کانفیگ OpenCode همان پروژه (`opencode.json(c)` یا `.opencode/opencode.json(c)`،
   کلید `mcp.servers.mrc-board`) می‌نویسد — سرور با همان باینری VS Code در حالت Node
   (`ELECTRON_RUN_AS_NODE=1`) و مسیر DB پروژه (`MRC_BOARD_DB_PATH`) اجرا می‌شود؛ یعنی هیچ نصب
   اضافه‌ای لازم نیست؛
3. **اسکیل** `.opencode/skills/mrc-board/SKILL.md` را می‌نویسد تا ایجنت بداند «تسک و باگ» = همین برد؛
4. برد را در این جاها نشان می‌دهد:
   - **Activity bar → mrc-board** در هر دو VS Code و MRCode برد را در یک تب ویرایشگر باز می‌کند (کلیک دوباره همان تب را فوکوس می‌دهد)،
   - دستور **«mrc-board: Open Board in Editor Tab»** (تب تمام‌عرض)،
   - دستور **«mrc-board: Open Board in Browser»** یا کلیک روی `mrc-board :47123` در نوار وضعیت،
   - یا خودت `http://127.0.0.1:47123` را باز کن (تا وقتی پورت آزاد است، قابل بوکمارک است).

اگر **mrc-agent / OpenCode** از قبل باز است، یک‌بار پنجره را reload کن تا MCP و اسکیل جدید لود شوند.
در سشن بعدی ایجنت، ابزارهای `mrc-board` را می‌بینی و کافی است بگویی:

> «این باگ رو به برد اضافه کن: صفحه ورود کرش می‌کنه» · «دارم روی تسک X کار می‌کنم» · «چی عقب‌افتاده دارم؟»

تغییرات ایجنت تا حدود ۴ ثانیه در بردِ باز نمایش داده می‌شوند (بدون رفرش).

**دستورهای اکستنشن**

| دستور | کار |
|---|---|
| `mrc-board: Open Board in Editor Tab` | برد تمام‌عرض در تب VS Code |
| `mrc-board: Open Board in Browser` | باز کردن `http://127.0.0.1:<port>` در مرورگر پیش‌فرض |
| `mrc-board: Set up MCP & Skill for Agents` | بازنویسی ورودی MCP + اسکیل پروژه (idempotent) |
| `mrc-board: Restart Board Server` | ری‌استارت سرور (اعمال تغییرات پورت/شبکه) |
| `mrc-board: Copy Manual MCP Setup Command` | کپی دستور `opencode mcp add --global …` |

**تنظیمات اکستنشن**

| تنظیم | پیش‌فرض | توضیح |
|---|---|---|
| `mrc-board.port` | `47123` | پورت ترجیحی (اگر اشغال باشد، پورت آزاد بعدی) |
| `mrc-board.network` | `loopback` | `lan` برد را در شبکه هم باز می‌کند — برد لاگین ندارد، فقط در شبکه‌ی مطمئن |
| `mrc-board.autoSetup` | `true` | نوشتن خودکار MCP + اسکیل در پروژه هنگام فعال‌سازی |

**راه‌اندازی دستی MCP (اگر autoSetup خاموش باشد یا نسخه‌ی global بخواهی)**

```bash
# دقیقاً همان کاری که اکستنشن می‌کند — با دکمه‌ی Copy Manual MCP Setup Command کپی می‌شود
opencode mcp add --env ELECTRON_RUN_AS_NODE=1 \
  --env MRC_BOARD_DB_PATH="$PWD/.opencode/mrc-board/board.db" \
  mrc-board -- "<vscode exec path>" "<extension>/mcp/mrc-board-mcp.mjs"
```

در **mrc-agent → Agent Center → MCP** هم می‌شود دستی اضافه کرد: command =
`<vscode exec path> <extension>/mcp/mrc-board-mcp.mjs` و environment شامل
`ELECTRON_RUN_AS_NODE=1` و `MRC_BOARD_DB_PATH=<پروژه>/.opencode/mrc-board/board.db`.

### ب) اجرای مستقیم وب‌اپ (توسعه)

Node 22.5+ لازم است (از `node:sqlite` داخلی استفاده می‌کند، بدون کامپایل نیتیو).

```bash
npm install
npm run dev          # http://localhost:3000
# دیتابیس: ./.opencode/mrc-board/board.db (بار اول ساخته و seed می‌شود)
```

- `MRC_BOARD_DB_PATH=/path/to/board.db` مسیر دیتابیس را عوض می‌کند.
- `npm run build && npm start` برای production (خروجی standalone در `.next/standalone/server.js`
  با `node server.js` و envهای `PORT`، `HOSTNAME`، `MRC_BOARD_DB_PATH` اجرا می‌شود).
- ساخت مجدد و پکیج اکستنشن:

```bash
npm run package:extension                  # .next/standalone، باندل dist/ + server/ + mcp/ و ساخت VSIX
# یا مرحله‌به‌مرحله:
npm run build                              # .next/standalone تازه
cd extensions/mrc-board
npm install
npm run typecheck
npm run package                            # → mrc-board-0.1.0.vsix
```

## امکانات برد

- **برد → لیست → کارت**: چند برد با سوییچ سریع در سایدبار؛ برد جدید با `Todo / Doing / Done` و
  برچسب‌های پیش‌فرض `Design، Brand، Marketing، Ops`.
- **Drag & Drop** کارت بین لیست‌ها و مرتب‌سازی داخل لیست.
- **کارت**: عنوان، توضیح، **شناسه‌ی کوتاه ثابت** (`C-1`، `C-2`، …) که روی هر کارت و در پنجره‌ی
  جزئیاتش با **دکمه‌ی کپی** نمایش داده می‌شود (یک کلیک `C-12` را در کلیپ‌بورد کپی می‌کند)،
  **برچسب رنگی** (ساخت برچسب دلخواه)، **تاریخ سررسید** (امروز/فردا/+۱ هفته،
  «امروز»، «عقب‌افتاده · …»، حلقه‌ی قرمز برای عقب‌افتاده)، **چک‌لیست** (با نوار پیشرفت `✓ 2/4`)،
  **اولویت** (کم/متوسط/زیاد)، **کامنت**، **قالب** (ذخیره کارت به‌عنوان Template و استفاده از
  `☆ Templates` در فوتر هر لیست)، **آرشیو** (با Restore و Delete forever).
- **جستجو** (زنده روی عنوان+توضیح+شناسه‌ی کوتاه/UUID، `/` برای فوکوس)، **فیلتر** (برچسب‌ها + وضعیت تاریخ، چیپ‌های فعال،
  «نمایش X از Y کارت»)؛ هنگام فیلتر درگ غیرفعال است.
- **Undo**: حذف کارت → توست ~۶ ثانیه‌ای با Undo؛ کارت با برچسب‌ها، چک‌لیست، کامنت‌ها، اولویت و جایگاهش برمی‌گردد.
- **Export / Import JSON** از منوی ⋯ برد (بکاپ کامل / جایگزینی کل دیتابیس با تأیید و اعتبارسنجی).
- **حالت تاریک** (☾ / ☀ در هدر) و **انگلیسی / فارسی (RTL)** (دکمه‌ی زبان در هدر: ترجمه‌ی کل UI،
  RTL، فونت Vazirmatn، تاریخ جلالی). هر دو در `localStorage` ذخیره می‌شوند.
- **میان‌برها**: `/` جستجو، `n` کارت جدید در اولین لیست، `Esc` بستن پاپ‌اور/مودال.

## برای ایجنت‌های هوش مصنوعی

- **سرور MCP** `mcp/mrc-board-mcp.mjs` (stdio، بدون dependency، مستقل از اپ؛ مستقیم با SQLite کار می‌کند).
  ۱۸ ابزار: `list_boards`, `create_board`, `get_board`, `list_cards`, `get_card`, `search_cards`,
  `create_card`, `update_card`, `move_card`, `create_list`, `rename_list`, `add_checklist_item`,
  `set_checklist_done`, `add_comment`, `create_label`, `archive_card`, `trash_card`, `use_template`.
  هر کارت یک شناسه‌ی کوتاه ثابت دارد (`C-12` که به‌صورت `shortId` برگردانده می‌شود)؛ `cardId` در همه‌ی
  ابزارها هم شناسه‌ی کوتاه و هم UUID کامل را می‌پذیرد و جستجو هر دو را پیدا می‌کند.
- **اسکیل** `SKILL.md` (همراه اکستنشن؛ در `.opencode/skills/mrc-board/` نوشته می‌شود) به ایجنت می‌گوید
  کی و چطور از برد استفاده کند: باگ جدید → `Todo`، شروع کار → `Doing`، تمام → `Done`، شکستن کار → چک‌لیست و…
- **HTTP API** (وقتی سرور/اپ بالاست؛ `http://127.0.0.1:47123`، بدون auth، فقط loopback) — همان
  مسیرهای جدول README اصلی: `GET/POST /api/boards`، `GET/PATCH/DELETE /api/boards/[id]`،
  `POST /api/cards`، `PATCH /api/cards/[id]`، `POST /api/cards/[id]/archive|trash|checklist|comments`،
  `POST /api/cards/move`، `POST /api/labels`، قالب‌ها `/api/templates*` و `/api/export` + `/api/import`.

## داده و git

- کل برد **یک فایل SQLite** در `<پروژه>/.opencode/mrc-board/board.db` است. با پروژه commit کن تا بین
  سیستم‌ها جابه‌جا شود. فایل‌های `*.db-wal`، `*.db-shm`، `*.db-journal` ignore می‌شوند (WAL عمداً خاموش
  است تا `.db` همیشه خودکفا باشد).
- مهاجرت‌های اسکیما هنگام شروع خودکار اجرا می‌شوند (داده‌ی قبلی حفظ می‌شود).
- اگر `.db` را پاک کنی، برد نمونه‌ی «Launch Plan 🚀» دوباره ساخته می‌شود.
- `Export JSON` از منوی برد، یک snapshot خوانا برای git است اگر ترجیح بدهی.

## عیب‌یابی

- **ایجنت ابزارهای `mrc-board` را نمی‌بیند** — پنجره‌ی VS Code را reload کن، دستور
  «Set up MCP & Skill for Agents» را بزن و در `Agent Center → MCP` (یا `opencode.json` پروژه)
  وجود `mcp.servers.mrc-board` را چک کن.
- **پیام «mrc-board could not start»** — پنل Output با نام `mrc-board` را ببین؛ معمولاً پورت اشغال است
  (در تنظیمات پورت دیگری بده) یا باندل `server/` از اکستنشن rebuild نشده است.
- **آدرس مرورگر از دستگاه دیگر باز نمی‌شود** — تنظیم `mrc-board.network` را `lan` کن (لاگین ندارد).
- **دیتابیس کدام پوشه است؟** — اکستنشن از **اولین فولدر** workspace استفاده می‌کند؛ خود پوشه‌ی پروژه را
  به‌عنوان ریشه باز کن.
