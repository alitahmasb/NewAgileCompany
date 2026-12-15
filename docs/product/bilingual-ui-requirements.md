# Bilingual UI Requirements — Persian First

- **Status:** Accepted product requirement
- **Date:** 2026-11-24

## Locale behavior

| Concern | Persian | English |
| --- | --- | --- |
| Locale | `fa` | `en` |
| Default | **Yes** | No |
| Document direction | `rtl` | `ltr` |
| Initial application language | **Yes** | User selectable |

## Functional requirements

1. The application starts in Persian for a new user/session unless an explicit saved language preference exists.
2. The language switch is available from the application shell and is keyboard accessible.
3. Changing language updates the translation resources and the root HTML `lang` and `dir` attributes.
4. Every user-visible string is localized: navigation, dashboard labels, tables, forms, validation, empty states, errors, dialogs, tooltips, notifications, accessibility labels and generated UI chrome.
5. API identifiers, persisted enum values, status codes, database columns, file hashes and canonical timestamps remain language-neutral. Translate only their presentation.
6. Use CSS logical properties rather than hard-coded left/right layout rules.
7. Handle mixed-direction text (Persian with English names, emails, URLs, file paths, code, hashes and numeric identifiers) explicitly using bidi isolation.
8. Mirror only directional controls/icons when appropriate. Do not mirror brand marks, charts or non-directional symbols.
9. Format dates, numbers and currencies by locale while preserving canonical API/database values.
10. Charts, diagrams and exports must use the selected locale where supported; source identifiers and evidence references must remain unchanged.

## Technical acceptance

- New session defaults to Persian, with `<html lang="fa" dir="rtl">`.
- Switching to English changes the root to `lang="en" dir="ltr"`.
- Reload preserves the selected language using the approved preference mechanism.
- No screen remains partially English when Persian is selected.
- Navigation, forms, modals, tables, graph views and responsive breakpoints are visually checked in both directions.
- Automated tests verify locale switching and root attributes; visual regression tests cover mixed-script strings and directional layouts.

## Current implementation status (`OBSERVED` 2026-12-14)

- `index.html` declares `<html lang="fa" dir="rtl">` and loads `Vazirmatn` alongside Latin fonts.
- `src/i18n/LocaleContext.tsx` provides centralized `fa`/`en` catalogs and runtime `lang`/`dir` toggling; `src/index.css` includes `html[lang="fa"]` font rules and `.bidi-ltr` isolation.
- **Remaining gaps:** automated RTL/LTR visual regression tests are not yet present; `src/components/AdminFoldersView.tsx` currently fails `tsc --noEmit` on lines 492/494; new Phase 2+ screens (Folder Mapping, Document Intake/Status, Hybrid Reports, Contracts) must continue using `LocaleContext` resources and CSS logical properties.
