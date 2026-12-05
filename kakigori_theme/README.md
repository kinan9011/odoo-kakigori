# Kakigori Glass Theme

Kakigori is a frosted-glass design for the **Odoo 19 Community** backend. It sits on top of MuK Backend Theme (`muk_web_theme`):
translucent chrome (top bar, sidebar, control panel) around solid, readable work surfaces. Administrators tune it live in a
theme drawer; nothing is loaded from outside your server.

![CRM pipeline in the Aurora variant, dark mode](static/description/screenshot_hero.webp)

| | |
|---|---|
| Odoo | 19.0 Community (`web_enterprise` is excluded) |
| Depends | `muk_web_theme`, `muk_web_appsbar`, `mail` (and `auth_signup`, installed with `mail`) |
| Optional | `kakigori_theme_ai`: AI search, chatter summary and reply drafts on MuK AI Assistant |
| Languages | en (source), de, fr, es, nl, it, pt_BR, ar (all but en and de: machine-assisted, see Translations) |
| License | LGPL-3. Bundled fonts: SIL OFL 1.1 (`THIRD-PARTY.md`) |

## What you get

- **3 variants** (Clear, Aurora, Graphite), each with light and dark mode, and **3 menu layouts** (sidebar, icon bar, top menu).
- **16 accent templates** plus your own light and dark accent (checked for contrast), **16 bundled fonts**, five text sizes.
- **Look controls**: top bar, tabs, buttons, checkboxes, radios, fields and popup animation styles.
- **7 login designs** with logo, headline, background and color mode; **PWA identity** (name, icons, start screen).
- **5 productivity switches**: record preview, print preview, line search, bookmarks, language switcher.
- **Kakigori overview**: today's activities, open money, an 8-week revenue chart and overdue invoices.
- **Debranding** (optional, off by default): hides "Powered by Odoo" and similar labels. Cosmetic only.

![Theme drawer, Look tab](static/description/screenshot_drawer_look.webp)

## Install, upgrade, uninstall

1. Copy `kakigori_theme` and its dependencies into your addons path, restart Odoo, update the apps list, install.
2. Upgrade: replace the folder, restart, upgrade the module. Stored options and pictures are kept.
3. Uninstall: the plain MuK Backend Theme comes back; login background and PWA pictures are deleted. The company favicon
   belongs to `muk_web_theme` and stays.

Administrators open the **theme drawer** from the Appearance menu in the top bar, from the user menu or from the "Kakigori theme"
block in Settings. Options are saved **per company**. Every user can choose dark mode and the sidebar width for themselves.

## Limitations

- Options can be changed by system administrators only, and apply to every user of the company.
- The menu layout (sidebar, icon bar, top menu) switches at once for the administrator who saves it. Every other open
  session of the company shows the saved layout at its next page load.
- The login design applies to the default company of the login page. The headline and text typed in the drawer are the default for every
  language; the two fields are translatable, but there is no input screen for other languages yet (use a data import with a language).
- Debranding does not cover the portal "Powered by" line, and does not hide the database selector.
- Made and tested with Chrome. Firefox and Safari are not tested yet. No screen reader pass has been done.
- Community only. Not compatible with Enterprise.
- With the `website` app installed, the login designer does not apply: `website` replaces the whole login layout with the website
  layout. The backend theme is not affected.
- A currency without a rate row is counted at 1.0 on the dashboard: keep a rate for every currency you use.
- Cold first paint is about 130 ms slower than plain MuK Backend Theme on our test machine (see Performance).

## Translations

`i18n/` holds the template (`kakigori_theme.pot`) and one file per language: `de`, `fr`, `es`, `nl`, `it`, `pt_BR` and `ar`. German is
reviewed. French, Spanish, Dutch, Italian, Brazilian Portuguese and Arabic are **machine-assisted translations and need a
native-speaker review before release**; each file says so in its first line. Arabic is translated but the layout has not been checked
right-to-left. Odoo loads `i18n/<code>.po` of an installed module on its own, so there is nothing to register.

To add a language: copy `kakigori_theme.pot` to `i18n/<code>.po` (`kakigori_theme_ai` has its own `i18n/`), set `Language`,
`Language-Team` and `Plural-Forms` in the header, translate every term, then add the code with its Odoo language and `Plural-Forms`
to `LANGUAGES` in `tests/test_i18n.py`. The tests fail for a file that is not in that list, a missing term, a changed
placeholder, a wrong `Language` or `Plural-Forms`, or a hidden control or direction character.

## Security

- Cosmetic only: Kakigori does not change access rights and is not a security feature.
- Every option is a field of `res.company` readable and writable by `base.group_system` only, saved through one method
  (`glass_save_options`) that checks keys and types; values are validated again before they reach CSS, HTML or a URL.
- Uploads accept PNG, JPEG and WEBP (never SVG), are size and dimension checked and re-encoded.
- No request leaves your server: fonts, icons and images are bundled.
- **Deployment note:** `/web/glass/login_background` and `/web/glass/pwa/<slot>` are public (login page and app icons). Rate limit
  them in your reverse proxy, for example with nginx:

  ```nginx
  limit_req_zone $binary_remote_addr zone=glass:10m rate=10r/s;
  location /web/glass/ { limit_req zone=glass burst=20 nodelay; proxy_pass http://odoo; }
  ```

- To protect the database manager set `list_db = False`, a `dbfilter` and a strong `admin_passwd` in `odoo.conf`.

## Accessibility

WCAG AA contrast is computed for every variant, mode and accent (`tests/contrast.py`). Keyboard focus is visible on every control
(also in Windows high contrast), reduced motion and reduced transparency are honored, and touch targets are 44 px on phones.
Lighthouse 13 accessibility scores 100 on login, list, kanban and dashboard and 94 on a sales order form (the rest is core markup and
colors); desktop and phone.

## Performance

Measured on one machine in Chrome against plain MuK Backend Theme: lists of 500 rows and the kanban scroll at 60 fps (also with
the CPU throttled 4x); the first paint adds about 156 KiB CSS and 83 KiB JavaScript (not compressed). The drawer, dashboard and
previews load when first used. Cold first paint is about 130 ms later than plain on a local server; cached loads are not affected.

## Tests

523 Odoo tests across `kakigori_theme` and `kakigori_theme_ai`, 0 failed. They include two HOOT browser suites with 305 JavaScript tests (Chrome is needed; without it they are skipped). Run them in a fresh database:

```sh
odoo -d kakigori_test -i account,kakigori_theme,kakigori_theme_ai --test-enable --test-tags /kakigori_theme,/kakigori_theme_ai --stop-after-init
```

CI (`.github/workflows/tests.yml`, locally `ci/run-tests.sh <base|website>`) runs this on a base database and on one with `website`, and prints the counts in the job summary. With `website` installed 21 login-page tests are skipped, because `website` replaces the login layout.

The contrast report runs without Odoo: `python3 kakigori_theme/tests/contrast.py`.

## More

Technical notes (tokens, shell, drawer, uploads, PWA, dashboard, extension point `glass_drawer_tabs`): `doc/developer.rst`.
Release notes: `doc/changelog.rst`. Third-party notices: `THIRD-PARTY.md`.
