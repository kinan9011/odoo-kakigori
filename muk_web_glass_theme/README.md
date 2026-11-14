# MuK Frost Glass Theme

Frost glass design layer for the Odoo 19 Community backend. It sits on top of
`muk_web_theme` and restyles the backend with translucent "frost" surfaces,
runtime CSS custom properties and a configurable accent.

> Status: **W1 tokens + options backend**. The token layer, company options and
> bundled fonts are in place; component/screen styling starts in W2.

## Design tokens and options (W1)

- **Tokens** are runtime CSS custom properties on `<html>` (`--bg --fg --muted --glass
  --card --pop --solid --acc --r --blur ...`), defined as Sass data in
  `static/src/scss/primary_variables.scss` and emitted by `static/src/webclient/tokens.scss`
  (light) and `static/src/scss/dark.scss` (`web.assets_web_dark`, Odoo's native dark mode
  selected by the `color_scheme` cookie; no custom dark switch). Mixin `glass-surface()`
  is the glass recipe for components.
- **Options** are company-scoped fields on `res.company` (`glass_variant`, `glass_menu`,
  `glass_topbar`, `glass_tabs`, `glass_buttons`, `glass_checkbox`, `glass_radio`,
  `glass_field`, `glass_popup_anim`, `glass_accent_template`, `glass_accent_custom_light/dark`,
  `glass_font_size`, `glass_rec_preview`, `glass_print_preview`, `glass_line_search`,
  `glass_bookmarks`, `glass_lang_switch`), mirrored on `res.config.settings`
  (settings UI comes in W5). Only `base.group_system` can read/write them; every value is
  validated (`@api.constrains`) and re-validated before it is delivered.
- **Delivery**: `data-glass-*` attributes on `<html>` (static CSS selectors do the rest) and
  `session_info()['user_companies']['allowed_companies'][id]['glass']`. A custom hex accent
  is only applied by the `glass_theme` service through `style.setProperty` after a regex check.
- **Fallbacks**: `prefers-reduced-motion`, `prefers-reduced-transparency`, `@supports not
  (backdrop-filter)` and the `.glass-no-blur` class (on `<html>` or `<body>`) switch glass
  surfaces to solid colors / disable animations.

## Theme settings drawer (W5)

Administrators (`base.group_system`) open a live-preview drawer from the top bar palette
button, the user menu ("Theme settings") or the "Theme" block of Settings. Tabs: Style
(layout presets, menu, top bar, tabs, buttons, checkboxes, radios, fields, popup
animation, feature toggles), Colours (16 templates + custom light/dark hex) and Fonts (size
scale), Branding and Login (W6, below); PWA is a placeholder for a later wave).

- **Preview** sets the `data-glass-*` attributes / custom accent on `<html>`; **Cancel**
  (button, close, Escape) restores the snapshot taken when the drawer opened.
- **Save** calls one method, `res.company.glass_save_options(vals)`: system administrators
  only, only keys of `GLASS_FIELDS`, strict JSON types (a `bool` is not a font size), all keys
  validated before one `write()`; any failure writes nothing. It returns the same payload as
  `session_info` and the client adopts it. Options are **company-wide**: they apply to every
  user of the active company. Nothing is stored in the browser.
- The classic fields on `res.config.settings` keep working.

## Branding and login designer (W6)

Both tabs of the drawer save through `glass_save_options` (same rules as above, new keys added to
the whitelist). All fields are company-scoped and `base.group_system` only.

**Branding** — `glass_brand_name` (plain text, 40 chars), `glass_help_url` (`https://` only),
`favicon` (the `muk_web_theme` field, validated: png/jpeg/webp), a master switch
`glass_debrand` and seven sub switches. A sub switch only applies while the master is on.
Debranding is **cosmetic**: it hides names and links, nothing security relevant. To keep the
database list and the database manager away from visitors set `list_db = False` (and a `dbfilter`)
in `odoo.conf`; hiding the "Manage databases" link does not protect anything.

| switch | template-level hook (no core file is edited) |
|---|---|
| `debrand_title` | `<title>`: `t-set title` in `web.webclient_bootstrap` and `web.login_layout` (core: `title or 'Odoo'`); client: service `glass_branding` rewrites the `Odoo` fallback (`(3) Odoo`) with `document.title` |
| `debrand_powered` | `web.login_layout`: `t-if` on the `utm_medium=auth` link; `web.brand_promotion`: `t-if` on `div.o_brand_promotion` (portal and website footers) |
| `debrand_email` | `mail.mail_notification_layout`, `mail.mail_notification_light`: the "Powered by Odoo" part is replaced by identical static markup behind `t-if`; the Unfollow link stays |
| `debrand_menu` | `user_menuitems`: `support` (Help -> `help_url`, hidden when empty) and `odoo_account` (hidden) |
| `debrand_errors` | patches of `ErrorDialog`, `RPCErrorDialog`, `WarningDialog`, `RedirectWarningDialog`, `SessionExpiredDialog` titles (text only) |
| `debrand_upgrade` | `data-glass-debrand-upgrade` on `<html>` + CSS: `.o_setting_box` containing `.o_field_upgrade_boolean` / `.o_enterprise_label` is hidden |
| `debrand_db` | `web.login_layout`: `t-if` on the "Manage Databases" link |

Not covered: `portal.portal_record_sidebar` "Powered by" (portal is not a dependency) and the
default `Dialog` title. The brand name is plain text everywhere (`t-esc`, OWL text,
`document.title`); it is never used to build markup, emails or CSS.

**Login** — `glass_login_design` (default, split, card, picture, gradient, minimal, side),
`glass_login_bg` (aurora, mesh, waves, grid, picture), `glass_login_mode` (light, dark, auto =
`prefers-color-scheme`), `glass_login_headline` (120) / `glass_login_subtext` (240) (plain text),
`glass_login_logo`, `glass_login_bg_image`. The layout is `web.login_layout` plus data attributes on
`<html>` (`data-glass-login-design|bg|mode`); styles are static CSS, nothing from the database is
written into a `style` attribute or a stylesheet. It applies to every page built on
`web.login_layout` (login, sign-up, password reset) for the company of the public user
(`request.env.company`). The public page only receives validated primitives
(`res.company._glass_login_values`): no record, no email/phone/address. A picture background
without a stored picture falls back to aurora.

- **Background picture**: `/web/glass/login_background` (public, GET). It takes no id (no company
  enumeration), serves the current company's picture only while `picture` is the chosen background,
  derives the mimetype from the magic bytes (png/jpeg), sends `nosniff` and
  `Content-Security-Policy: default-src 'none'`. The attachment stays **private**
  (`public = False`); it is read through `sudo()` on that one field because the page shows it publicly by design.
- **Preview**: "Preview login page" opens `/web/login?glass_preview=1` in a new tab. Only a signed-in
  system user gets the preview, and it renders the *saved* settings: the parameter is only checked
  for presence, no value from the URL is ever used. Everyone else gets the normal login page.
- **Uploads** (favicon, login background; shared helper `tools.glass_check_image` for W7):
  base64 -> 2 MB cap -> magic-byte allowlist (PNG / JPEG / WEBP; SVG, GIF, ICO, HTML are refused whatever
  the name or declared type) -> dimension cap (4096 px) checked on the header -> full decode
  (truncated files fail) -> **re-encode** (PNG or JPEG, metadata and appended bytes are dropped).
  `image_process` is not used on purpose: it returns WEBP and unchanged-format files verbatim.
  A constraint on `favicon` / `glass_login_bg_image` refuses non-raster content from any other
  write path.

## Fonts (16 bundled families, W7)

`static/fonts/<family>/` holds the woff2 files and the license of each of the 16 families of the picker
(Geist, Inter, Plus Jakarta Sans, Manrope, DM Sans, IBM Plex Sans, Outfit, Figtree, Work Sans, Rubik,
Source Sans 3, Nunito Sans, Lato, Open Sans, Noto Sans, Onest), all SIL OFL 1.1 (`LICENSE-OFL.txt` per
family). There is **no runtime fetch** and **no free-text font field**: the company option
`glass_font_family` is a Selection whose key only selects a rule generated from the constant SCSS map
`$glass-font-families` (`scss/font_families.scss`), i.e. no database value is ever written into CSS.

- `static/fonts/MANIFEST.json`: package@version, license, file names, sha256 and size of every file
  (`tests/test_fonts.py` checks them). Total **1.35 MB** of woff2 (budget 4 MB), latin + latin-ext
  subsets only, normal style only, variable `wght` builds (Lato: static 400 / 700).
- `scss/fonts.scss`: one `@font-face` per file with its `unicode-range`; faces are fetched only when text
  uses them, so a page loads only the chosen family (verified per family in Chrome: one latin file, Geist
  Mono for code, origin `127.0.0.1` only). The Fonts tab of the drawer previews every family, so opening
  that tab loads the 15 latin files (about 0.7 MB) once.
- Files were obtained one time (implementation, not at runtime) from the npm registry tarballs
  `@fontsource-variable/<family>` 5.3.x (`@fontsource/lato` 5.3.0) and Geist from the `geist` package 1.9.2;
  `package` + `sha256` per file are in `MANIFEST.json`. To add a family: add it to `FONT_FAMILIES`
  (`res_company.py`), to `$glass-font-families` (`primary_variables.scss`), regenerate the `glass-json`
  block of `drawer/options.js`, copy the woff2 + license, add the `@font-face` rules and the manifest entry.

## Progressive web app (W7)

Core already serves the manifest (`/web/manifest.webmanifest`), the service worker (scope `/odoo`), the
`pwa` service and the "Install App" user menu item / notification prompt (`beforeinstallprompt`, hidden when
unsupported or installed, state only in `localStorage`, no tracking). W7 brands that manifest per company
(`GlassWebManifest._get_webmanifest`, serialized by core with `json.dumps`) instead of adding a route:

| Option | Rule |
| --- | --- |
| `glass_pwa_name` / `glass_pwa_short_name` | plain text, 60 / 12 characters, no control characters |
| `glass_pwa_theme_color` / `glass_pwa_bg_color` | strict `#rrggbb` |
| `glass_pwa_start` | Selection home / discuss / calendar / contacts -> constant `/odoo`, `/odoo/discuss`, ... (`PWA_START_URLS`); an app whose module is not loaded opens `/odoo`; always inside the scope |
| `glass_pwa_display` | standalone / fullscreen / `minimal-ui` ("With browser buttons"; `browser` would not be installable) |
| `glass_pwa_icon` (512 x 512), `glass_pwa_icon_maskable` (512 x 512, PNG only), `glass_pwa_icon_ios` (square >= 180), `glass_pwa_splash` (1170 x 2532) | W6 upload pipeline (`tools.glass_check_image`: magic bytes, no SVG, caps, re-encode) + slot rules (`tools.check_pwa_image`); the manifest icons are stored as PNG because Chrome needs `type: image/png`; core's 1920 px attachment downsizing is skipped for these fields (`write` context `image_no_postprocess`) |

Pictures are served by `GET /web/glass/pwa/<slot>` (four fixed slot names, no record id, current company, magic-byte
mimetype, `nosniff`, `CSP default-src 'none'`, ETag): the fields are system-only, so `/web/image` could not serve
them to the browser. The HTML head gets the `theme-color` meta, the iOS touch icon and the start image from the
same validated values. Installability was checked in Chrome (`Page.getInstallabilityErrors` empty,
`beforeinstallprompt` fired); Lighthouse 12 no longer has a PWA category.

## UX extras (W8)

Five switches of the **Style** tab (company options, admin only) control the extras; each one appears
or disappears at once after *Save*, without a reload. Everything uses core routes and the user's own rights.

| Switch | What it does |
| --- | --- |
| Record preview | A **Preview** pill (the optional "open form view" column of the list) opens a 320 px glass panel beside the list: the fields of the model's own form view, read with `web_read` under the user's access. Fields hidden for the user's groups, `invisible` fields (evaluated per record), passwords, binaries, html and lines are never shown. `Esc` closes it. Not shown in dialogs, editable lists with their own button, or small screens. |
| Print preview | Printing a **PDF** report opens an overlay with the report's HTML (`/report/html/...`) in `<iframe sandbox="allow-same-origin allow-modals">` (no scripts, forms, popups or navigation), zoom 80-130 %, *Email* (core mail composer), *Download* (core `/report/download`), *Print*. |
| Line search | A search box above one2many lines hides the rows whose visible cells do not contain every word. Client side, only the rows loaded in the field, never writes. |
| Bookmarks | Model `glass.bookmark`: per user, name <= 80, the validated tuple `(res_model, res_id, action_id, view_type)` (no URL). Owner-only (global record rule), internal users only, 50 per user. The server validates the tuple against the *current* user's access when it is saved and again before each navigation (`glass_target`). |
| Language switcher | "EN" badge in the top bar, shown with more than one active language. Writes the user's own `lang` (self-writeable in core; `res.users` rejects inactive languages) and reloads. |

Also in W8: the **presence picker** is the W3 control over core's manual status (`/mail/set_manual_im_status`,
which core 19 provides; there is no limitation), and the home launcher shows up to four **recently used apps**.
Core keeps no usage data for apps, so they are remembered per user in the browser (`localStorage`, positive integers
only, intersected with the apps the menu service offers).

## How it coexists with `muk_web_theme`

- `depends: muk_web_theme`, so this module is loaded after it in every asset
  bundle. Nothing in `muk_web_theme` is patched or copied.
- Primary variables are inserted *after* `muk_web_theme/.../variables.scss` so
  glass tokens can override them.
- Backend styles are appended to `web.assets_backend`; at equal specificity the
  later rule wins. Dark overrides live in `web.assets_web_dark`.
- Design tokens are runtime CSS custom properties (OKLCH + `color-mix`), not
  Sass color math (libsass cannot do OKLCH).
- Uninstalling the module restores the plain `muk_web_theme` look
  (`uninstall_hook` removes data created by later waves).

## Installation

Install `muk_web_glass_theme` from the Apps menu (it pulls in `muk_web_theme`
and its dependencies). Not compatible with `web_enterprise` (use
`muk_web_enterprise_theme` there).

## Security notes

Current state (W1: company options model + delivery; no controllers, uploads or settings
UI yet; `security/ir.model.access.csv` is header-only because no new model exists):

- **Cosmetic only.** Debranding / white-label options only change what users
  see. They do **not** hide anything security-relevant: the Odoo version,
  module list and database selector remain reachable. To hide the database
  manager set `list_db = False` (and a strong `admin_passwd`) in `odoo.conf`.
- No runtime external requests: fonts, icons and images are bundled with the
  addon (no CDN, no Google Fonts, no analytics).
- The color settings come from `muk_web_colors`, which now validates every
  value server-side (`#rgb` / `#rrggbb` only, else `ValidationError`) and
  restricts reading/changing/resetting color assets to `base.group_system`.

- W1 options are `groups="base.group_system"` fields; `session_info` exposes only the validated,
  non-secret option values of the user's own allowed companies (internal users only).

Rules for the upcoming waves:

- Per-user preferences via
  `SELF_WRITEABLE_FIELDS`, Selection/Boolean only.
- Every value that reaches CSS/SCSS/HTML/URLs is validated server-side.
- Uploads allow-listed to png/jpeg/webp, never SVG.

## Components (W2)

Pure SCSS in `static/src/webclient/components/` (`controls`, `indicators`, `navigation`, `overlays`, `type`). Odoo 19
hooks are the **un-prefixed** Bootstrap CSS variables (`--btn-*`, `--dropdown-*`, `--nav-tabs-*`, `--modal-*`, ...), not `--bs-*`.
The button style tokens are `--glass-btn-bg` / `--glass-btn-fg` / `--btn-r` (Odoo owns `--btn-bg`). The `font-size` option
scales the root (`.875rem` == company font size), so rem-based components follow it. Overlays use `--pop` and never blur.
Check/dash/knob glyphs are static percent-encoded `data:` URIs (one set per mode); no user data reaches any selector or `url()`.

## Shell (W3)

App chrome in `static/src/webclient/shell/` (OWL + SCSS, no new models, routes or RPCs). It reuses what Odoo and the
MuK modules already provide:

- **Layouts** (`<html data-glass-menu>`, whitelisted server side, re-checked in `utils.js`): `sidebar` restyles the
  `muk_web_appsbar` sidebar (`sidebar_type` large 232px / small 62px / invisible 0, own preference, toggle in the
  sidebar), `iconbar` is the same sidebar as a 62px rail plus `GlassMenuPanel` (sections of the current app from the
  `menu` service tree), `top` hides the sidebar and mounts `GlassAppStrip` (apps in `app_menu` order, sections dropdown).
  The layout is read when the web client starts. Below 768px the core burger drawer takes over.
- **Header** (`data-glass-topbar`): `bar`, `pill`, `tiles` on `.o_main_navbar`; systray gets a search trigger that opens
  Odoo's command palette (Ctrl/Cmd+K) and a dark toggle that sets Odoo's native `color_scheme` cookie.
- **User menu**: identity card + presence control (mail's `manual_im_status` route) next to all native items.
  **Messaging menu**: SCSS only. **Company chip**: core `SwitchCompanyMenu` with an initial badge.
- **Home launcher**: the `muk_web_theme` apps menu as glass grid with date, greeting and a client side search of the
  loaded menus. Tile tint `--glass-app-h` is `FNV-1a(xmlid) % 360` (stable, not random).
- Names (menus, companies, users) are only rendered with `t-esc`; app icons only come from `data:image/*;base64`
  (`web_icon_data`) or same-origin core paths (`glassIconSrc`); logout is core's.

## Tests

From the repository root (Docker, fresh database, installs the modules and runs
Python + HOOT tests):

```sh
.planning/glass/run-tests.sh muk_web_colors muk_web_theme muk_web_appsbar muk_web_glass_theme
```

Expect `RESULT: PASS` on the last line.

## Dashboard (W9)

Menu **Dashboard** (client action `glass_dashboard`) shows the hero with quick create, "my day" counters,
KPI cards with the change against the previous period, an 8-week bar chart (plain SVG, no chart library)
and the overdue invoices. Everything comes from one RPC, `glass.dashboard.get_data(range)`, computed with the
rights of the calling user (record rules and the allowed companies apply, no `sudo`). A card whose app
(sales, accounting, CRM) is not installed, or that the user may not read, is simply not shown. Amounts are
converted to the currency of the active company.

## Extension point for other addons: `glass_drawer_tabs`

An addon can add a tab to the theme drawer by registering `{ label, span, component, keys, valid? }` in the
registry `glass_drawer_tabs`. `keys` are company options (without the `glass_` prefix) edited by the tab; the
drawer sends the ones that are not `null` with `glass_save_options`, which the addon extends and validates
(see `muk_web_glass_theme_ai`). The core theme knows nothing about the tabs of other addons.

## License

LGPL-3, see `LICENSE`.
