# MuK Frost Glass Theme

Frost glass design layer for the Odoo 19 Community backend. It sits on top of
`muk_web_theme` and restyles the backend with translucent "frost" surfaces,
runtime CSS custom properties and a configurable accent.

> Status: **W0 foundation** — scaffold only. No visual changes yet; design work
> starts in the next waves.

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

Current state (W0, scaffold only: no models, controllers, uploads or settings
UI in this module yet; `security/ir.model.access.csv` is header-only):

- **Cosmetic only.** Debranding / white-label options only change what users
  see. They do **not** hide anything security-relevant: the Odoo version,
  module list and database selector remain reachable. To hide the database
  manager set `list_db = False` (and a strong `admin_passwd`) in `odoo.conf`.
- No runtime external requests: fonts, icons and images are bundled with the
  addon (no CDN, no Google Fonts, no analytics).
- The color settings come from `muk_web_colors`, which now validates every
  value server-side (`#rgb` / `#rrggbb` only, else `ValidationError`) and
  restricts reading/changing/resetting color assets to `base.group_system`.

Rules for the upcoming waves (not implemented here yet):

- Theme settings writable only by `base.group_system`; per-user preferences via
  `SELF_WRITEABLE_FIELDS`, Selection/Boolean only.
- Every value that reaches CSS/SCSS/HTML/URLs is validated server-side.
- Uploads allow-listed to png/jpeg/webp, never SVG.

## Tests

From the repository root (Docker, fresh database, installs the modules and runs
Python + HOOT tests):

```sh
.planning/glass/run-tests.sh muk_web_colors muk_web_theme muk_web_appsbar muk_web_glass_theme
```

Expect `RESULT: PASS` on the last line.

## License

LGPL-3, see `LICENSE`.
