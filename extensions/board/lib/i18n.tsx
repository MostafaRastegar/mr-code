"use client";

import { createContext, useContext } from "react";
import type { Lang } from "./types";

const en = {
  // common
  cancel: "Cancel",
  keepIt: "Keep it",
  undo: "Undo",
  you: "You",
  errorGeneric: "Something went wrong",

  // sidebar
  workspace: "WORKSPACE",
  newBoard: "＋  New board",
  newBoardTitle: "New board",
  listsInThisBoard: "LISTS IN THIS BOARD",
  noBoardsYet: "No boards yet — make your first one!",
  sidebarTipTitle: "💡 Little tip",
  sidebarTipText: "Tap the moon for dark mode, press n for a new card, or / to search.",
  personalSpace: "Personal space",

  // header & toolbar
  openMenu: "Open boards & settings",
  boardMenu: "Board menu",
  renameBoard: "✏️ Rename board",
  deleteBoard: "🗑️ Delete board",
  darkMode: "Dark mode",
  exportJson: "↓  Export JSON",
  importJson: "↑  Import JSON",
  shortcutsHint: "/ search · n new card · Esc close",
  boardTitleAria: "Board title",
  switchToDark: "Switch to dark mode",
  switchToLight: "Switch to light mode",
  langToggle: "فارسی",
  langToggleAria: "Switch language",
  addList: "＋ Add list",
  cardCountOne: "{n} card",
  cardCountMany: "{n} cards",
  listCountOne: "{n} list",
  listCountMany: "{n} lists",
  savedLocally: "Saved locally",
  searchPlaceholder: "Search cards…",
  searchAria: "Search cards",
  clearSearch: "Clear search",
  filters: "Filters",
  labels: "LABELS",
  noLabelsYet: "No labels yet — add one from a card.",
  dueDate: "DUE DATE",
  filterAll: "Any date",
  filterOverdue: "Overdue",
  filterToday: "Today",
  filterUpcoming: "Upcoming",
  filterNone: "No date",
  clearFilters: "Clear filters",
  clearAll: "Clear all",
  removeFilterLabel: "Remove filter {name}",
  removeDueFilter: "Remove due date filter",
  showingCount: "Showing {visible} of {total} cards",
  archive: "Archive",
  openArchive: "Open archive",
  addAnotherList: "＋ Add another list",

  // toasts
  toastDeleted: "“{title}” deleted",
  toastTemplateSaved: "“{title}” saved as a template",

  // confirm dialogs
  deleteBoardTitle: "Delete this board?",
  deleteBoardBody:
    "“{title}” and all of its lists and cards will be gone for good. This can’t be undone.",
  deleteBoardConfirm: "Delete board",
  deleteListTitle: "Delete this list?",
  deleteListBody: "“{title}” and its {count} will be gone for good. This can’t be undone.",
  deleteListConfirm: "Delete list",
  deleteForever: "Delete forever",
  deleteForeverTitle: "Delete forever?",
  deleteForeverBody: "“{title}” will be permanently deleted. This can’t be undone.",
  deleteForeverConfirm: "Delete forever",
  importConfirmTitle: "Replace everything?",
  importConfirmBody:
    "Importing “{name}” replaces every board, list and card with the backup. This can’t be undone.",
  importConfirmOk: "Import backup",
  importBadFile: "That file doesn’t look like a mrc-board backup.",

  // list column
  listMenuAria: "List menu for {title}",
  renameList: "✏️ Rename list",
  deleteList: "🗑️ Delete list",
  listNameAria: "List name",
  noCardsYet: "No cards yet",
  noCardsHint: "Add your first card and get rolling.",
  noMatches: "🔍 No matches here",
  noMatchesHint: "Try another search or clear a filter",
  addCard: "＋ Add a card",
  cardTitleAria: "Card title",
  cardTitlePlaceholder: "Card title…",
  addCardSubmit: "＋ Add card",
  quickAddHint: "Press Enter to save · Esc to close",
  templates: "☆ Templates",
  templatesTitle: "TEMPLATES",
  templatesSub: "this board",
  templatesEmpty: "No templates yet — save one from a card.",
  templateUse: "Use",
  deleteTemplateAria: "Delete template {title}",
  templatesAria: "Templates",
  templatesFooter: "☆ Save any card as a template from its detail view.",
  loadOlder: "Show {n} older cards",
  loadingOlder: "Loading…",
  autoArchive: "Auto-archive Done after",
  autoArchiveOff: "Off",
  autoArchiveDaysOption: "{n} days",
  autoArchiveHint: "Cards that sit in the Done list longer than this move to the archive automatically.",
  searchLimitHint: "Showing the first {n} matches — narrow your search or filters.",

  // card modal
  cardId: "Card ID",
  copyCardId: "Copy card ID",
  cardIdCopied: "Card ID copied",
  closeCard: "Close card",
  inListEdited: "in list {list} · edited {time}",
  description: "DESCRIPTION",
  descriptionPlaceholder: "Add a little more detail…",
  descriptionAria: "Card description",
  checklist: "CHECKLIST",
  doneOf: "{done} of {total} done",
  addItemPlaceholder: "＋ Add an item — press Enter to save",
  addItemAria: "Add checklist item",
  markDone: "Mark “{text}” as done",
  markNotDone: "Mark “{text}” as not done",
  deleteItemAria: "Delete checklist item “{text}”",
  removeLabelAria: "Remove label {name}",
  noLabelsModal: "No labels yet — make the first one below.",
  newLabel: "＋ New label",
  labelNamePlaceholder: "Label name",
  labelNameAria: "New label name",
  addLabel: "Add label",
  labelColorAria: "{name} label color",
  dueDateAria: "Due date",
  clearDue: "Clear due date",
  today: "Today",
  tomorrow: "Tomorrow",
  nextWeek: "+1 week",
  priority: "PRIORITY",
  prioLow: "Low",
  prioMedium: "Medium",
  prioHigh: "High",
  saveAsTemplate: "☆  Save as template",
  comments: "COMMENTS",
  noComments: "No comments yet — start the conversation.",
  commentPlaceholder: "Write a comment…",
  commentAria: "Write a comment",
  post: "Post",
  deleteCommentAria: "Delete comment",
  archiveCard: "🗄️  Archive card",
  deleteCard: "🗑  Delete card",
  reallyDelete: "Really delete? Click again",
  saveChanges: "Save changes",
  saving: "Saving…",

  // archive drawer
  closeArchive: "Close archive",
  archiveSubtitle:
    "Archived cards are tucked away out of sight — they won’t show on the board, in search, or in filters. Restore one back to its list anytime.",
  nothingArchived: "Nothing archived yet",
  nothingArchivedHint: "Open a card and hit “Archive card” to tuck it away here.",
  archivedFrom: "from {list} · archived {date}",
  restore: "↩ Restore",
  archiveHint: "“Delete forever” removes a card for good — it can’t be undone.",

  // empty states
  noBoardTitle: "You don’t have a board yet",
  noBoardBody: "Make your first board and fill it with happy little lists.",
  createFirstBoard: "＋ Create your first board",
  noBoardHint: "It only takes a second 💗",
  emptyBoardTitle: "Your board is a blank canvas",
  emptyBoardBody:
    "Add your first list and let the ideas flow.\nTodo, Doing, Done — or whatever feels right.",
  addFirstList: "＋ Add your first list",
  emptyBoardHint: "No pressure — you can rename it any time 💗",
  composerListPlaceholder: "Name your list (e.g. Backlog)",
  composerFirstPlaceholder: "Name your first list (e.g. Todo)",

  // due pills
  dueToday: "Due today",
  dueOverdue: "Overdue · {date}",
};

export type StringKey = keyof typeof en;

const fa: Record<StringKey, string> = {
  cancel: "انصراف",
  keepIt: "بی‌خیال",
  undo: "واگرد",
  you: "تو",
  errorGeneric: "خطایی رخ داد",

  workspace: "فضای کاری",
  newBoard: "＋  برد جدید",
  newBoardTitle: "برد جدید",
  listsInThisBoard: "لیست‌های این برد",
  noBoardsYet: "هنوز بردی نداری — اولین بردت را بساز!",
  sidebarTipTitle: "💡 یک نکته",
  sidebarTipText: "برای تم تاریک روی ماه بزن، با n کارت جدید بساز، با / جستجو کن.",
  personalSpace: "فضای شخصی",

  openMenu: "باز کردن بردها و تنظیمات",
  boardMenu: "منوی برد",
  renameBoard: "✏️ تغییر نام برد",
  deleteBoard: "🗑️ حذف برد",
  darkMode: "حالت تاریک",
  exportJson: "↓  خروجی JSON",
  importJson: "↑  ورودی JSON",
  shortcutsHint: "/ جستجو · n کارت جدید · Esc بستن",
  boardTitleAria: "عنوان برد",
  switchToDark: "رفتن به حالت تاریک",
  switchToLight: "رفتن به حالت روشن",
  langToggle: "EN",
  langToggleAria: "Switch language",
  addList: "＋ افزودن لیست",
  cardCountOne: "{n} کارت",
  cardCountMany: "{n} کارت",
  listCountOne: "{n} لیست",
  listCountMany: "{n} لیست",
  savedLocally: "ذخیره‌شده روی همین دستگاه",
  searchPlaceholder: "جستجوی کارت‌ها…",
  searchAria: "جستجوی کارت‌ها",
  clearSearch: "پاک‌کردن جستجو",
  filters: "فیلترها",
  labels: "برچسب‌ها",
  noLabelsYet: "هنوز برچسبی نیست — از داخل کارت اضافه کن.",
  dueDate: "تاریخ سررسید",
  filterAll: "هر تاریخی",
  filterOverdue: "عقب‌افتاده",
  filterToday: "امروز",
  filterUpcoming: "پیش‌رو",
  filterNone: "بدون تاریخ",
  clearFilters: "پاک‌کردن فیلترها",
  clearAll: "پاک‌کردن همه",
  removeFilterLabel: "حذف فیلتر {name}",
  removeDueFilter: "حذف فیلتر تاریخ",
  showingCount: "نمایش {visible} از {total} کارت",
  archive: "آرشیو",
  openArchive: "باز کردن آرشیو",
  addAnotherList: "＋ افزودن لیست دیگر",

  toastDeleted: "«{title}» حذف شد",
  toastTemplateSaved: "«{title}» به‌عنوان قالب ذخیره شد",

  deleteBoardTitle: "این برد حذف شود؟",
  deleteBoardBody:
    "«{title}» و همه‌ی لیست‌ها و کارت‌هایش برای همیشه حذف می‌شوند. این کار برگشت‌پذیر نیست.",
  deleteBoardConfirm: "حذف برد",
  deleteListTitle: "این لیست حذف شود؟",
  deleteListBody: "«{title}» و {count} آن برای همیشه حذف می‌شوند. این کار برگشت‌پذیر نیست.",
  deleteListConfirm: "حذف لیست",
  deleteForever: "حذف برای همیشه",
  deleteForeverTitle: "برای همیشه حذف شود؟",
  deleteForeverBody: "«{title}» برای همیشه حذف می‌شود. این کار برگشت‌پذیر نیست.",
  deleteForeverConfirm: "حذف برای همیشه",
  importConfirmTitle: "همه‌چیز جایگزین شود؟",
  importConfirmBody:
    "ورود «{name}» همه‌ی بردها، لیست‌ها و کارت‌ها را با نسخه‌ی پشتیبان جایگزین می‌کند. این کار برگشت‌پذیر نیست.",
  importConfirmOk: "ورود پشتیبان",
  importBadFile: "این فایل شبیه پشتیبان mrc-board نیست.",

  listMenuAria: "منوی لیست {title}",
  renameList: "✏️ تغییر نام لیست",
  deleteList: "🗑️ حذف لیست",
  listNameAria: "نام لیست",
  noCardsYet: "هنوز کارتی نیست",
  noCardsHint: "اولین کارتت را اضافه کن و راه بیفت.",
  noMatches: "🔍 نتیجه‌ای اینجا نیست",
  noMatchesHint: "جستجو را عوض کن یا فیلتر را پاک کن",
  addCard: "＋ افزودن کارت",
  cardTitleAria: "عنوان کارت",
  cardTitlePlaceholder: "عنوان کارت…",
  addCardSubmit: "＋ افزودن کارت",
  quickAddHint: "Enter برای ذخیره · Esc برای بستن",
  templates: "☆ قالب‌ها",
  templatesTitle: "قالب‌ها",
  templatesSub: "همین برد",
  templatesEmpty: "هنوز قالبی نیست — از داخل یک کارت ذخیره کن.",
  templateUse: "استفاده",
  deleteTemplateAria: "حذف قالب {title}",
  templatesAria: "قالب‌ها",
  templatesFooter: "☆ هر کارت را از پنجره‌ی جزئیاتش به‌عنوان قالب ذخیره کن.",
  loadOlder: "نمایش {n} کارت قدیمی‌تر",
  loadingOlder: "در حال بارگذاری…",
  autoArchive: "آرشیو خودکار Done بعد از",
  autoArchiveOff: "خاموش",
  autoArchiveDaysOption: "{n} روز",
  autoArchiveHint: "کارت‌هایی که بیشتر از این مدت در لیست Done بمانند خودکار به آرشیو منتقل می‌شوند.",
  searchLimitHint: "نمایش {n} نتیجه‌ی اول — جستجو یا فیلتر را دقیق‌تر کن.",

  cardId: "شناسه کارت",
  copyCardId: "کپی شناسه کارت",
  cardIdCopied: "شناسه کارت کپی شد",
  closeCard: "بستن کارت",
  inListEdited: "در لیست {list} · ویرایش {time}",
  description: "توضیحات",
  descriptionPlaceholder: "کمی بیشتر توضیح بده…",
  descriptionAria: "توضیحات کارت",
  checklist: "چک‌لیست",
  doneOf: "{done} از {total} انجام شد",
  addItemPlaceholder: "＋ افزودن آیتم — Enter برای ذخیره",
  addItemAria: "افزودن آیتم چک‌لیست",
  markDone: "علامت‌زدن «{text}» به‌عنوان انجام‌شده",
  markNotDone: "برگرداندن «{text}» به انجام‌نشده",
  deleteItemAria: "حذف آیتم «{text}»",
  removeLabelAria: "حذف برچسب {name}",
  noLabelsModal: "هنوز برچسبی نیست — اولین را پایین بساز.",
  newLabel: "＋ برچسب جدید",
  labelNamePlaceholder: "نام برچسب",
  labelNameAria: "نام برچسب جدید",
  addLabel: "افزودن برچسب",
  labelColorAria: "رنگ برچسب {name}",
  dueDateAria: "تاریخ سررسید",
  clearDue: "پاک‌کردن تاریخ",
  today: "امروز",
  tomorrow: "فردا",
  nextWeek: "+۱ هفته",
  priority: "اولویت",
  prioLow: "کم",
  prioMedium: "متوسط",
  prioHigh: "زیاد",
  saveAsTemplate: "☆  ذخیره به‌عنوان قالب",
  comments: "کامنت‌ها",
  noComments: "هنوز کامنتی نیست — گفتگو را شروع کن.",
  commentPlaceholder: "یک کامنت بنویس…",
  commentAria: "نوشتن کامنت",
  post: "ارسال",
  deleteCommentAria: "حذف کامنت",
  archiveCard: "🗄️  آرشیو کارت",
  deleteCard: "🗑  حذف کارت",
  reallyDelete: "مطمئنی؟ دوباره بزن",
  saveChanges: "ذخیره تغییرات",
  saving: "در حال ذخیره…",

  closeArchive: "بستن آرشیو",
  archiveSubtitle:
    "کارت‌های آرشیوی از جلوی چشم دورند — در برد، جستجو و فیلترها دیده نمی‌شوند. هر وقت خواستی یکی را به لیستش برگردان.",
  nothingArchived: "هنوز چیزی آرشیو نشده",
  nothingArchivedHint: "یک کارت را باز کن و «آرشیو کارت» را بزن تا اینجا نگهداری شود.",
  archivedFrom: "از {list} · آرشیو {date}",
  restore: "↩ بازگردانی",
  archiveHint: "«حذف برای همیشه» کارت را کامل پاک می‌کند — برگشت ندارد.",

  noBoardTitle: "هنوز بردی نداری",
  noBoardBody: "اولین بردت را بساز و پرش کن از لیست‌های کوچک و شاد.",
  createFirstBoard: "＋ ساخت اولین برد",
  noBoardHint: "فقط یک ثانیه طول می‌کشد 💗",
  emptyBoardTitle: "برد تو مثل بوم سفید است",
  emptyBoardBody:
    "اولین لیستت را اضافه کن و بگذار ایده‌ها جاری شوند.\nTodo، Doing، Done — یا هر چیزی که مناسب توست.",
  addFirstList: "＋ افزودن اولین لیست",
  emptyBoardHint: "عجله‌ای نیست — هر وقت خواستی اسمش را عوض کن 💗",
  composerListPlaceholder: "اسم لیست (مثلاً ایده‌ها)",
  composerFirstPlaceholder: "اسم اولین لیست (مثلاً کارها)",

  dueToday: "امروز",
  dueOverdue: "عقب‌افتاده · {date}",
};

export const COLOR_NAMES: Record<Lang, Record<string, string>> = {
  en: { pink: "Bubblegum", purple: "Grape", yellow: "Lemon", mint: "Mint", sky: "Sky", peach: "Peach" },
  fa: { pink: "صورتی", purple: "بنفش", yellow: "زرد", mint: "نعنایی", sky: "آبی", peach: "هلویی" },
};

const STRINGS: Record<Lang, Record<StringKey, string>> = { en, fa };

export function translate(
  lang: Lang,
  key: StringKey,
  vars?: Record<string, string | number>
): string {
  let text = STRINGS[lang][key] ?? key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.split(`{${name}}`).join(String(value));
    }
  }
  return text;
}

export type Translate = (key: StringKey, vars?: Record<string, string | number>) => string;

type I18n = {
  lang: Lang;
  dir: "ltr" | "rtl";
  t: Translate;
};

const I18nContext = createContext<I18n>({
  lang: "en",
  dir: "ltr",
  t: (key, vars) => translate("en", key, vars),
});

export const I18nProvider = I18nContext.Provider;

export function useI18n(): I18n {
  return useContext(I18nContext);
}
