در زیر افزونه‌های کاربردی VS Code برای توسعه‌دهندگان معمولی (نه صرفاً هوش مصنوعی) آورده شده است. این افزونه‌ها بر اساس دسته‌بندی قابلیت‌ها مرتب شده‌اند و اکثر آن‌ها رایگان هستند.

### قالب‌بندی کد و کیفیت کد

| افزونه | شناسه | کاربرد اصلی |
| :--- | :--- | :--- |
| **Prettier** | `esbenp.prettier-vscode` | قالب‌بندی خودکار کد، پشتیبانی از JS/TS/HTML/CSS/JSON/Markdown و غیره، جلوگیری از بحث‌های سبک کدنویسی |
| **ESLint** | `dbaeumer.vscode-eslint` | بررسی هم‌زمان خطاهای نحوی و مشکلات سبک کدنویسی در JS/TS |
| **Error Lens** | `usernamehw.errorlens` | نمایش خطاها و هشدارها در انتهای خط، کاهش زمان جستجو برای مشکلات |
| **Code Spell Checker** | `streetsidesoftware.code-spell-checker` | بررسی غلط‌های املایی در کامنت‌ها، رشته‌ها و نام متغیرها |
| **Better Comments** | `aaron-bond.better-comments` | کامنت‌های رنگی، تمایز بین TODO/FIXME/سؤالات و غیره |

### Git و کنترل نسخه

| افزونه | شناسه | کاربرد اصلی |
| :--- | :--- | :--- |
| **GitLens** | `eamodio.gitlens` | تقویت قابلیت‌های Git، نمایش نویسنده خط به خط (blame)، تاریخچه کامیت‌ها، مقایسه نسخه‌ها |
| **Git Graph** | `mhutchie.git-graph` | نمایش بصری گراف مخزن Git، تاریخچه شاخه‌ها |
| **GitHub Pull Requests** | `github.vscode-pull-request-github` | مدیریت PR و Issues در VS Code |

### توسعه Frontend (HTML/CSS/JS)

| افزونه | شناسه | کاربرد اصلی |
| :--- | :--- | :--- |
| **Live Server** | `ritwickdey.LiveServer` | راه‌اندازی سرور محلی، بازخوانی خودکار مرورگر |
| **Auto Rename Tag** | `formulahendry.auto-rename-tag` | تغییر خودکار تگ‌های جفت HTML/XML |
| **CSS Peek** | `pranaygp.vscode-css-peek` | پرش به تعریف CSS از کلاس/id در HTML |
| **Path Intellisense** | `christian-kohler.path-intellisense` | تکمیل خودکار مسیر فایل‌ها |
| **Tailwind CSS IntelliSense** | `bradlc.vscode-tailwindcss` | تکمیل خودکار کلاس‌های Tailwind |

### Python و Data Science

| افزونه | شناسه | کاربرد اصلی |
| :--- | :--- | :--- |
| **Python** | `ms-python.python` | پشتیبانی زبان Python، تشخیص محیط مجازی، اجرا و اشکال‌زدایی |
| **Pylance** | `ms-python.vscode-pylance` | بررسی نوع سریع، تکمیل خودکار، حل import |
| **Jupyter** | `ms-toolsai.jupyter` | اجرا و ویرایش نوت‌بوک‌های Jupyter در VS Code |
| **Ruff** | `astral-sh.ruff` | ابزار سریع lint و format پایتون، جایگزین Black/isort/Flake8 |
| **autoDocstring** | `njpwerner.autodocstring` | تولید خودکار docstring پایتون |

### تست API و اشکال‌زدایی

| افزونه | شناسه | کاربرد اصلی |
| :--- | :--- | :--- |
| **REST Client** | `humao.rest-client` | ارسال درخواست HTTP در فایل `.http`، تست API بدون ترک ویرایشگر |
| **Thunder Client** | `rangav.vscode-thunder-client` | کلاینت REST سبک، جایگزین Postman |

### کار از راه دور و کانتینر

| افزونه | شناسه | کاربرد اصلی |
| :--- | :--- | :--- |
| **Remote - SSH** | `ms-vscode-remote.remote-ssh` | اتصال به سرور راه دور و ویرایش کد |
| **Dev Containers** | `ms-vscode-remote.remote-containers` | توسعه در کانتینر Docker |
| **Docker** | `ms-azuretools.vscode-docker` | مدیریت کانتینرها و ایمیج‌ها |

### ابزارهای کمکی

| افزونه | شناسه | کاربرد اصلی |
| :--- | :--- | :--- |
| **Todo Tree** | `gruntfuggly.todo-tree` | جمع‌آوری و نمایش TODO/FIXME در کامنت‌ها به صورت درختی |
| **Markdown All in One** | `yzhang.markdown-all-in-one` | میانبرهای Markdown، فهرست مطالب، ویرایش لیست |
| **Bookmarks** | `alefragnani.bookmarks` | نشانه‌گذاری خطوط کد، پرش سریع در پروژه‌های بزرگ |

### پیشنهادات

اگر تازه شروع کرده‌اید، می‌توانید ابتدا **ESLint + Prettier + Error Lens + GitLens** را نصب کنید. پس از آن بر اساس نیاز پروژه (Frontend/Python/API testing) افزونه‌های مربوطه را اضافه کنید. نصب بیش از حد افزونه‌ها سرعت VS Code را کاهش می‌دهد، توصیه می‌شود فقط ابزارهایی را نصب کنید که واقعاً استفاده می‌کنید.