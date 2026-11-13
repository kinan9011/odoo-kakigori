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
scale; Branding / Login / PWA are placeholders for later waves).

- **Preview** sets the `data-glass-*` attributes / custom accent on `<html>`; **Cancel**
  (button, close, Escape) restores the snapshot taken when the drawer opened.
- **Save** calls one method, `res.company.glass_save_options(vals)`: system administrators
  only, only keys of `GLASS_FIELDS`, strict JSON types (a `bool` is not a font size), all keys
  validated before one `write()`; any failure writes nothing. It returns the same payload as
  `session_info` and the client adopts it. Options are **company-wide**: they apply to every
  user of the active company. Nothing is stored in the browser.
- The classic fields on `res.config.settings` keep working.

## Fonts (Geist, bundled)

`static/src/fonts/geist/` holds Geist 400/500/600/700 and Geist Mono 400/500 (woff2) with the
SIL OFL 1.1 text (`OFL.txt`). There is **no runtime fetch**. One-time build step used to
obtain them (npm package `geist` 1.9.2, tarball sha512
`UU1x2q5Khob0+i4csFvXk1Ki4DePdu7xISuXyEcj1tzQMg64oN7Kbuy4e5z5QhcUWbbvOMJNs3ZxYQqpsEMV3w==`):

```sh
curl -sSO https://registry.npmjs.org/geist/-/geist-1.9.2.tgz   # verify the sha512 above
tar -xzf geist-1.9.2.tgz package/dist/fonts package/LICENSE.txt
# copy dist/fonts/geist-sans/Geist-{Regular,Medium,SemiBold,Bold}.woff2 and
# dist/fonts/geist-mono/GeistMono-{Regular,Medium}.woff2 to static/src/fonts/geist/,
# LICENSE.txt -> OFL.txt
```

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

## License

LGPL-3, see `LICENSE`.
