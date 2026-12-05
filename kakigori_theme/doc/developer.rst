Developer notes
===============

Deep dive for integrators and contributors. The user facing summary is in ``README.md``.

Design tokens and options
~~~~~~~~~~~~~~~~~~~~~~~~~


- **Tokens** are runtime CSS custom properties on ``<html>`` (`--bg --fg --muted --glass
  --card --pop --solid --acc --r --blur ...`), defined as Sass data in
  ``static/src/scss/primary_variables.scss`` and emitted by ``static/src/webclient/tokens.scss``
  (light) and ``static/src/scss/dark.scss`` (``web.assets_web_dark``, Odoo's native dark mode
  selected by the ``color_scheme`` cookie; no custom dark switch). Mixin ``glass-surface()``
  is the glass recipe for components.
- **Options** are company-scoped fields on ``res.company`` (``glass_variant``, ``glass_menu``,
  ``glass_topbar``, ``glass_tabs``, ``glass_buttons``, ``glass_checkbox``, ``glass_radio``,
  ``glass_field``, ``glass_popup_anim``, ``glass_accent_template``, ``glass_accent_custom_light/dark``,
  ``glass_font_size``, ``glass_rec_preview``, ``glass_print_preview``, ``glass_line_search``,
  ``glass_bookmarks``, ``glass_lang_switch``), (the classic ``glass_*`` fields of ``res.config.settings`` stay for imports; the form shows the Kakigori theme block instead)
  (the drawer below is the settings UI). Only ``base.group_system`` can read/write them; every value is
  validated (``@api.constrains``) and re-validated before it is delivered.
- **Delivery**: ``data-glass-*`` attributes on ``<html>`` (static CSS selectors do the rest) and
  ``session_info()['user_companies']['allowed_companies'][id]['glass']``. A custom hex accent
  is only applied by the ``glass_theme`` service through ``style.setProperty`` after a regex check.
- **Fallbacks**: ``prefers-reduced-motion``, ``prefers-reduced-transparency``, ``@supports not (backdrop-filter)`` and the ``.glass-no-blur`` class (on ``<html>`` or ``<body>``) switch glass
  surfaces to solid colors / disable animations.

Theme settings drawer
~~~~~~~~~~~~~~~~~~~~~


Administrators (``base.group_system``) open a live-preview drawer from the **Appearance** menu of the top bar (next to the
personal dark mode switch), the user menu ("Theme settings") or the **Kakigori theme** block of Settings (one row per section,
searchable by what it contains: Look, Colors, Fonts, Branding, Login page, App install; each opens the drawer on its section).
Three tabs hold the options: **Look** (sections Shell: look, menu layout, top bar; Controls: tabs, buttons, checkboxes, radios,
fields, popup animation; Colors: 16 templates, custom light/dark hex, dashboard color; Fonts: size scale and 16 families),
**Features** (the five company-wide switches) and **Identity** (Branding, Login page and App install, below). The footer counts
the unsaved changes and Save stays off while there are none. Below 768px the drawer is a bottom sheet.

- **Preview** sets the ``data-glass-*`` attributes / custom accent on ``<html>``; **Cancel**
  (button, close, Escape) restores the snapshot taken when the drawer opened.
- **Save** calls one method, ``res.company.glass_save_options(vals)``: system administrators
  only, only keys of ``GLASS_FIELDS``, strict JSON types (a ``bool`` is not a font size), all keys
  validated before one ``write()``; any failure writes nothing. It returns the same payload as
  ``session_info`` and the client adopts it. Options are **company-wide**: they apply to every
  user of the active company. The drawer stores nothing in the browser.
- The **menu layout** switches live, with no reload: the preview and Save set ``<html data-glass-menu>`` and the reactive
  ``shellState.menuLayout``, the web client mounts the icon bar panel or the app strip from it, and every layout rule is
  keyed on that attribute (muk's sidebar is always mounted, the open action is not re-rendered). It is live for the
  administrator who saves; every other open session of the company reads the saved layout from the server at its next page
  load (there is no push).
- The classic fields on ``res.config.settings`` keep working.
- **Onboarding card** (``dashboard/dashboard.js``): the dashboard shows "Make it yours" to system administrators only (the
  group the drawer and ``glass_save_options`` check) until the card is dismissed, its button was used, a save happened while the
  dashboard was open, or the company look differs from the defaults (the options of ``ATTRS`` and the custom accents, so it also
  ends when another administrator saved a look). The end is one flag in ``localStorage`` (``glass_onboarding_<database>_<user id>``,
  per viewer like the recent apps); with blocked storage the card shows again at the next load. Limits: the drawer never writes to
  the browser, so opening it from the Appearance menu without saving does not end the card; a save made from another page that
  changes only branding, login, features or app settings (or sets every look option back to the defaults) does not either.
- **Settings:** under Kakigori the four menu color rows of MuK's *Backend Theme* block (Menu Text, Apps Text, Apps Active,
  Background) are hidden: the sidebar, icon bar and launcher paint with Kakigori tokens, so they change nothing in light or dark
  (the view inherits MuK's, nothing is deleted, ``muk_web_theme`` is not edited). Brand, Primary and the context colors still tint
  links, badges and alerts, and the background image and favicon work, so those rows stay.

Branding and login designer
~~~~~~~~~~~~~~~~~~~~~~~~~~~


Both tabs of the drawer save through ``glass_save_options`` (same rules as above, new keys added to
the whitelist). All fields are company-scoped and ``base.group_system`` only.

**Branding** — ``glass_brand_name`` (plain text, 40 chars), ``glass_help_url`` (``https://`` only),
``favicon`` (the ``muk_web_theme`` field, validated: png/jpeg/webp), a master switch
``glass_debrand`` and seven sub switches. A sub switch only applies while the master is on.
Debranding is **cosmetic**: it hides names and links, nothing security relevant. To keep the
database list and the database manager away from visitors set ``list_db = False`` (and a ``dbfilter``)
in ``odoo.conf``; hiding the "Manage databases" link does not protect anything.

.. list-table::
   :header-rows: 1
   :widths: auto

   * - switch
     - template-level hook (no core file is edited)
   * - ``debrand_title``
     - ``<title>``: ``t-set title`` in ``web.webclient_bootstrap`` and ``web.login_layout`` (core: ``title or 'Odoo'``); client: service ``glass_branding`` rewrites the ``Odoo`` fallback (``(3) Odoo``) with ``document.title``
   * - ``debrand_powered``
     - ``web.login_layout``: ``t-if`` on the ``utm_medium=auth`` link; ``web.brand_promotion``: ``t-if`` on ``div.o_brand_promotion`` (portal and website footers)
   * - ``debrand_email``
     - ``mail.mail_notification_layout``, ``mail.mail_notification_light``: the "Powered by Odoo" part is replaced by identical static markup behind ``t-if``; the Unfollow link stays
   * - ``debrand_menu``
     - ``user_menuitems``: ``support`` (Help -> ``help_url``, hidden when empty) and ``odoo_account`` (hidden)
   * - ``debrand_errors``
     - patches of ``ErrorDialog``, ``RPCErrorDialog``, ``WarningDialog``, ``RedirectWarningDialog``, ``SessionExpiredDialog`` titles (text only)
   * - ``debrand_upgrade``
     - ``data-glass-debrand-upgrade`` on ``<html>`` + CSS: ``.o_setting_box`` containing ``.o_field_upgrade_boolean`` / ``.o_enterprise_label`` is hidden
   * - ``debrand_db``
     - ``web.login_layout``: ``t-if`` on the "Manage Databases" link


Not covered: ``portal.portal_record_sidebar`` "Powered by" (portal is not a dependency) and the
default ``Dialog`` title. The brand name is plain text everywhere (``t-esc``, OWL text,
``document.title``); it is never used to build markup, emails or CSS.

**Login** — ``glass_login_design`` (default, split, card, picture, gradient, minimal, side),
``glass_login_bg`` (aurora, mesh, waves, grid, picture), ``glass_login_mode`` (light, dark, auto =
``prefers-color-scheme``), ``glass_login_headline`` (120) / ``glass_login_subtext`` (240) (plain text),
``glass_login_logo``, ``glass_login_bg_image``. The layout is ``web.login_layout`` plus data attributes on
``<html>`` (``data-glass-login-design|bg|mode``); styles are static CSS, nothing from the database is
written into a ``style`` attribute or a stylesheet. It applies to every page built on
``web.login_layout`` (login, sign-up, password reset) for the company of the public user
(``request.env.company``). The public page only receives validated primitives
(``res.company._glass_login_values``): no record, no email/phone/address. A picture background
without a stored picture falls back to aurora. With ``website`` installed, ``website.login_layout`` (priority 20) replaces
the ``t-call`` of ``web.login_layout``, so none of this applies there; every kakigori extension of that template therefore
keeps the default priority (``tests/test_views.py`` asserts it), otherwise view validation would fail on such a database.

- **Background picture**: ``/web/glass/login_background`` (public, GET). It takes no id (no company
  enumeration), serves the current company's picture only while ``picture`` is the chosen background,
  derives the mimetype from the magic bytes (png/jpeg), sends ``nosniff`` and
  ``Content-Security-Policy: default-src 'none'``. The attachment stays **private**
  (``public = False``); it is read through ``sudo()`` on that one field because the page shows it publicly by design.
- **Preview**: "Preview login page" opens ``/web/login?glass_preview=1`` in a new tab. Only a signed-in
  system user gets the preview, and it renders the *saved* settings: the parameter is only checked
  for presence, no value from the URL is ever used. Everyone else gets the normal login page.
- **Uploads** (favicon, login background; shared helper ``tools.glass_check_image``, also used by the PWA pictures):
  base64 -> 2 MB cap -> magic-byte allowlist (PNG / JPEG / WEBP; SVG, GIF, ICO, HTML are refused whatever
  the name or declared type) -> dimension cap (4096 px) checked on the header -> full decode
  (truncated files fail) -> **re-encode** (PNG or JPEG, metadata and appended bytes are dropped).
  ``image_process`` is not used on purpose: it returns WEBP and unchanged-format files verbatim.
  A constraint on ``favicon`` / ``glass_login_bg_image`` refuses non-raster content from any other
  write path.

Fonts (16 bundled families)
~~~~~~~~~~~~~~~~~~~~~~~~~~~


``static/fonts/<family>/`` holds the woff2 files and the license of each of the 16 families of the picker
(Geist, Inter, Plus Jakarta Sans, Manrope, DM Sans, IBM Plex Sans, Outfit, Figtree, Work Sans, Rubik,
Source Sans 3, Nunito Sans, Lato, Open Sans, Noto Sans, Onest), all SIL OFL 1.1 (``LICENSE-OFL.txt`` per
family). There is **no runtime fetch** and **no free-text font field**: the company option
``glass_font_family`` is a Selection whose key only selects a rule generated from the constant SCSS map
``$glass-font-families`` (``scss/font_families.scss``), i.e. no database value is ever written into CSS.

- ``static/fonts/MANIFEST.json``: package@version, license, file names, sha256 and size of every file
  (``tests/test_fonts.py`` checks them). Total **2.51 MB** of woff2 in 74 files (2,628,408 bytes, budget 4 MB =
  4,194,304 bytes), variable ``wght`` builds (Lato: static 400 / 700). Twelve families ship ``latin`` +
  ``latin-ext``, normal style only. Noto Sans, Open Sans and IBM Plex Sans also ship ``cyrillic``,
  ``cyrillic-ext``, ``greek`` and ``vietnamese`` (normal) and the italic style of all six subsets (12 files each).
  Rubik ships ``cyrillic`` and ``cyrillic-ext`` (normal) and the italic style of ``latin``, ``latin-ext``,
  ``cyrillic`` and ``cyrillic-ext`` (8 files): its package has **no** ``greek`` and **no** ``vietnamese`` subset,
  so Greek and Vietnamese text in Rubik falls back to the next family of the stack. ``greek-ext`` is not bundled.
  The other twelve families have no Cyrillic, Greek, Vietnamese or italic files (Cyrillic users of those get
  the system fallback font).
- ``scss/fonts.scss``: one ``@font-face`` per file with its ``unicode-range`` (copied from the package CSS); faces are
  fetched only when text uses them, so a page loads only the chosen family (verified per family in Chrome: one
  latin file, Geist Mono for code, origin ``127.0.0.1`` only; a Cyrillic string adds the one cyrillic file). The
  new normal faces come before the old latin faces so codepoints shared by two subsets (``U+0304``, ``U+0308``,
  ``U+0329``) still resolve to the files that were bundled before. The Fonts tab of the drawer previews every
  family, so opening that tab loads the 15 latin files (about 0.7 MB) once.
- The page head still preloads one file only: the latin normal file of the chosen family (``FONT_PRELOAD``);
  the new subsets and the italics are never preloaded.
- Files were obtained one time (implementation, not at runtime) from the npm registry tarballs
  ``@fontsource-variable/<family>`` 5.3.x (``@fontsource/lato`` 5.3.0) and Geist from the ``geist`` package 1.9.2;
  ``package`` + ``sha256`` per file are in ``MANIFEST.json``. To add a family: add it to ``FONT_FAMILIES``
  (``res_company.py``), to ``$glass-font-families`` (``primary_variables.scss``), regenerate the ``glass-json``
  block of ``drawer/options.js``, copy the woff2 + license, add the ``@font-face`` rules and the manifest entry.

Progressive web app
~~~~~~~~~~~~~~~~~~~


Core already serves the manifest (``/web/manifest.webmanifest``), the service worker (scope ``/odoo``), the
``pwa`` service and the "Install App" user menu item / notification prompt (``beforeinstallprompt``, hidden when
unsupported or installed, state only in ``localStorage``, no tracking). The module brands that manifest per company
(``GlassWebManifest._get_webmanifest``, serialized by core with ``json.dumps``) instead of adding a route:

.. list-table::
   :header-rows: 1
   :widths: auto

   * - Option
     - Rule
   * - ``glass_pwa_name`` / ``glass_pwa_short_name``
     - plain text, 60 / 12 characters, no control characters
   * - ``glass_pwa_theme_color`` / ``glass_pwa_bg_color``
     - strict ``#rrggbb``
   * - ``glass_pwa_start``
     - Selection home / discuss / calendar / contacts -> constant ``/odoo``, ``/odoo/discuss``, ... (``PWA_START_URLS``); an app whose module is not loaded opens ``/odoo``; always inside the scope
   * - ``glass_pwa_display``
     - standalone / fullscreen / ``minimal-ui`` ("With browser buttons"; ``browser`` would not be installable)
   * - ``glass_pwa_icon`` (512 x 512), ``glass_pwa_icon_maskable`` (512 x 512, PNG only), ``glass_pwa_icon_ios`` (square, 180 to 1024), ``glass_pwa_splash`` (1170 x 2532)
     - upload pipeline (``tools.glass_check_image``: magic bytes, no SVG, caps, re-encode) + slot rules (``tools.check_pwa_image``); the manifest icons are stored as PNG because Chrome needs ``type: image/png``; core's 1920 px attachment downsizing is skipped for these fields (``write`` context ``image_no_postprocess``)


Pictures are served by ``GET /web/glass/pwa/<slot>`` (four fixed slot names, no record id, current company, magic-byte
mimetype, ``nosniff``, ``CSP default-src 'none'``, ETag): the fields are system-only, so ``/web/image`` could not serve
them to the browser. The route answers a matching ``If-None-Match`` with ``304`` before it reads the file (ETag = the SHA-1
checksum of the stored bytes), sends ``Vary: Cookie`` (the company comes from the session) and ``?v=`` in the HTML is the first 12
characters of that checksum, so it changes only when the picture changes and never discloses a write time. The HTML head gets the ``theme-color`` meta, the iOS touch icon and the start image from the
same validated values. Installability was checked in Chrome (``Page.getInstallabilityErrors`` empty,
``beforeinstallprompt`` fired); Lighthouse 12 no longer has a PWA category.

UX extras
~~~~~~~~~


Five switches of the **Features** tab (company options, admin only) control the extras; each one appears
or disappears at once after *Save*, without a reload. Everything uses core routes and the user's own rights.

.. list-table::
   :header-rows: 1
   :widths: auto

   * - Switch
     - What it does
   * - Record preview
     - A **Preview** pill (the optional "open form view" column of the list) opens a 320 px glass panel beside the list: the fields of the model's own form view, read with ``web_read`` under the user's access. Fields hidden for the user's groups, ``invisible`` fields (evaluated per record), passwords, binaries, html and lines are never shown. ``Esc`` closes it. Not shown in dialogs, editable lists with their own button, or small screens.
   * - Print preview
     - Printing a **PDF** report opens an overlay with the report's HTML (``/report/html/...``) in ``<iframe sandbox="allow-same-origin allow-modals">`` (no scripts, forms, popups or navigation), zoom 80-130 %, *Email* (core mail composer), *Download* (core ``/report/download``), *Print*.
   * - Line search
     - A search box above one2many lines hides the rows whose visible cells do not contain every word. Client side, only the rows loaded in the field, never writes.
   * - Bookmarks
     - Model ``glass.bookmark``: per user, name <= 80, the validated tuple ``(res_model, res_id, action_id, view_type)`` (no URL). Owner-only (global record rule), internal users only, 50 per user. The server validates the tuple against the *current* user's access when it is saved and again before each navigation (``glass_target``).
   * - Language switcher
     - "EN" badge in the top bar, shown with more than one active language. Writes the user's own ``lang`` (self-writeable in core; ``res.users`` rejects inactive languages) and reloads.


**Browser print** (Ctrl+P of a list or form, not the *Print preview* switch above): ``static/src/webclient/print.scss`` is one
``@media print`` block in the backend bundle (light and dark). It turns the ambient blobs off (``body.o_web_client::before``),
makes the glass surfaces solid (the ``glass-solid-surfaces`` tokens of ``scss/fallbacks.scss``) and removes ``box-shadow``,
``text-shadow`` and ``backdrop-filter`` everywhere (``!important``, only inside this block). In dark mode it also re-points the
colour tokens to the light palette, because a printer drops backgrounds and the dark palette would print light text on white
paper. The block wins by specificity (``:root:root[data-glass-variant]``, one class more than every glass token rule), not by
position: the file is globbed before the shell and view partials and the dark rules come after it. The record print preview is
untouched: it prints its own report document (``/report/html/...``), which does not load this bundle.
Limit: only the theme's tokens are re-pointed. A colour that core or Bootstrap compile into their own ``*.dark.scss`` (not through
``--fg`` / ``--bs-body-color``) stays in the dark palette in print and can print light on white. Checked in Chrome with print
emulation on the users list in dark mode: no visible text below 3:1 against white (screen: 22 of 28 text nodes below 3:1; print: 0 of 11),
but views other than that list were not audited.

Also: the **presence picker** is the shell control over core's manual status (``/mail/set_manual_im_status``,
which core 19 provides; there is no limitation), and the home launcher shows up to four **recently used apps**.
Core keeps no usage data for apps, so they are remembered per user in the browser (``localStorage``, positive integers
only, intersected with the apps the menu service offers).

How it coexists with ``muk_web_theme``
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~


- ``depends: muk_web_theme``, so this module is loaded after it in every asset
  bundle. Nothing in ``muk_web_theme`` is patched or copied.
- Primary variables are inserted *after* ``muk_web_theme/.../variables.scss``. They only define
  ``$glass-*`` maps, mixins and one function (no ``$o-*`` / ``$mk*`` variable is redefined), so nothing of
  ``muk_web_theme`` or ``muk_web_colors`` is overridden at compile time; the glass tokens recolor the page at runtime
  through the ``--bs-*`` bridge (``webclient/views/bridge.scss``).
- Backend styles are appended to ``web.assets_backend``; at equal specificity the
  later rule wins. Dark overrides live in ``web.assets_web_dark``.
- Design tokens are runtime CSS custom properties (OKLCH + ``color-mix``), not
  Sass color math (libsass cannot do OKLCH).
- Uninstalling the module restores the plain ``muk_web_theme`` look
  (``uninstall_hook`` removes the attachments of the login background and the PWA pictures, see *Uninstall*).

Installation, upgrade and uninstall
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~


**Install**: Apps menu, install ``kakigori_theme`` (it pulls in ``muk_web_theme``, ``muk_web_appsbar`` and ``mail``).
After the install every internal user sees the Kakigori theme; administrators get a palette button in the top bar
(and *Theme settings* in the user menu). Defaults match the design (variant Clear, sidebar layout, Geist, ocean accent).
Optional: install ``kakigori_theme_ai`` for the AI touch points.

**Upgrade**: replace the folder, restart and upgrade the module (``-u kakigori_theme``, and ``kakigori_theme_ai``
if installed). Stored options and pictures survive an upgrade (checked in a fresh database: install, configure, upgrade,
compare).

**Uninstall**: the module restores the plain ``muk_web_theme`` look. The uninstall hook deletes the attachments of the
login background and the four PWA pictures; the fields, views, menus, models, rules and access rights of the module are
removed by Odoo. Checked in a fresh database: nothing of the module is left in ``ir.attachment``, ``ir.asset``,
``ir.config_parameter``, views, menus, actions, access rights or the database schema, and a reinstall works. The only value
that stays is the company **favicon**, because it is a field of ``muk_web_theme`` (core ``res.company.favicon``) and not owned
by this module.

Settings
~~~~~~~~


.. list-table::
   :header-rows: 1
   :widths: auto

   * - Where
     - What
     - Who
   * - Theme drawer (palette button)
     - all options below, live preview, saved with *Save*
     - system administrators
   * - Settings > General Settings > Kakigori theme block
     - six rows that open the theme drawer on a section
     - system administrators
   * - User menu
     - presence, dark mode toggle, sidebar width
     - every user (own preference)


Options are **per company** (``res.company.glass_*``, readable and writable only by ``base.group_system``); they apply to every
user of the company. They reach the browser only as validated values (``session_info`` for internal users, ``data-glass-*``
attributes on ``<html>``).

Accessibility
~~~~~~~~~~~~~


- **Contrast**: ``tests/contrast.py`` computes OKLCH -> sRGB -> WCAG contrast for every token pair of the matrix
  (light/dark x Clear/Aurora/Graphite x the 16 accent templates x the page background and each blob x glass / card / popup
  surfaces): text and accent text 4.5:1 (also on the 12 % accent tint and on hover tints), accent indicators 3:1;
  ``python3 kakigori_theme/tests/contrast.py`` prints the report and ``tests/test_contrast.py`` fails on a regression.
  A **custom** accent color (hex) is clamped: the drawer shows an error and disables Save below 4.5:1 and the server
  darkens (light mode) or lightens (dark mode) an accent that is too pale or too dark (``contrast_math.clamp_accent``), so a
  typical mid-tone blue such as ``#2f5bd3`` is stored as ``#284fba`` in light mode. The accent text color is pure black or white,
  whichever measures better.
- **Keyboard**: every control of the shell, the drawer (tabs with arrow keys, ``Esc`` closes and returns the focus) and the
  login page is reachable and shows a focus ring; the drawer is a labelled modal dialog, switches and tiles expose
  ``role`` / ``aria-pressed``, icon-only buttons have an accessible name.
- **Lighthouse accessibility >= 90** (measured on login, partner form, Contacts list, dashboard, Discuss and CRM kanban, light and dark, Clear and
  Graphite, desktop and phone; see the release notes): ``<html lang>``, pinch zoom allowed (no ``user-scalable=no``), one focus ring recipe
  (``@mixin glass-focus-ring``, a box-shadow plus a transparent outline), **forced colors / Windows High Contrast** rules
  (``scss/forced_colors.scss``), 3:1 control boundaries (``--control-edge``, asserted by ``tests/contrast.py``), a skip link on every backend page,
  a login with a state-aware password toggle and the DOM tab order, a data table behind the revenue chart, 44px touch targets on glass
  controls (coarse pointers and phones), ``aria-sort`` on sorted list headers. Markup that core renders without names or with invalid ARIA
  is repaired by ``webclient/a11y/a11y.js`` (attribute removal and constant labels only, one batch per frame). Not changed: core-owned
  ``td-has-header`` on list tables and ``role=link`` kanban cards.
- **Preferences**: ``prefers-reduced-motion`` removes the popup animation and transitions, ``prefers-reduced-transparency``
  (and browsers without ``backdrop-filter``) switch every glass surface to a solid color and turn the blobs off.

Performance
~~~~~~~~~~~


Blur is the expensive part, so it is only used on chrome: header, sidebar, control panel, the form status bar and the launcher
panels (eight ``backdrop-filter`` rules, three to five layers in view). Content frames (chatter, search panel, settings tabs, the Discuss
sidebar, the dashboard cards, the record preview) are flat cards, and overlays never blur. The ``graphite`` variant uses a smaller blur;
``prefers-reduced-transparency`` removes it. Code the first paint does not need is loaded on first use from its own bundle
(``kakigori_theme.assets_lazy``: theme drawer, dashboard, record and print preview, AI tab and dialog), the active font family's
regular file is preloaded and the login art uses gradients instead of a 100px blur filter.

Measured against plain ``muk_web_theme`` (same data, GPU raster, Odoo 19 in Docker, cold loads, 9 interleaved rounds): the 500-row list and the
kanban scroll at 60 fps with **no frame above 33 ms** (also with the CPU throttled 4x), the theme's JavaScript causes no forced reflow,
and the core theme adds **+156 KiB CSS (+19 KiB gzip) and +83 KiB JavaScript (+18 KiB gzip)** to the backend bundles (the lazy bundle adds 38 KiB CSS and 109 KiB JS the first time the drawer, dashboard or a preview is opened). A cold first paint is still
about 125-135 ms later than plain on a local server: the cost is one larger first layout of the glass shell (web font text, stylesheet
size, the shell's own DOM), not bytes; cached loads are not affected.

Security notes
~~~~~~~~~~~~~~


- **Debranding is cosmetic only.** It changes what users see (title, footer, "Powered by", help links, error dialog titles,
  upgrade prompts, the "Manage Databases" link). It does **not** hide anything security relevant: the Odoo version, the
  module list and the database selector stay reachable. To protect the database manager set ``list_db = False``, a ``dbfilter``
  and a strong ``admin_passwd`` in ``odoo.conf``.
- **No external requests**: fonts, icons, images and the dashboard chart are bundled or drawn locally (no CDN, Google Fonts,
  analytics). The network panel of the click-through (3 variants x light/dark x 3 layouts) shows only the Odoo origin.
- **Authorization**: every option is a ``groups="base.group_system"`` field of ``res.company``; one RPC
  (``res.company.glass_save_options``) writes them, for system administrators of their own companies only, with a key
  whitelist and strict types, all or nothing. Per-user preferences are only core's ``sidebar_type`` and ``lang``. Bookmarks are
  owner-only (record rule and access rights); the dashboard and the AI addon run with the rights of the calling user (no
  ``sudo`` for data).
- **Validation before anything reaches CSS, HTML or URLs**: selections are enums, colors ``#rrggbb``/``#rgb``, the font size an
  integer 12-16, text options have length caps and no control characters, the help URL is ``https://`` only. Option values are
  never written into stylesheets: the accent, font and shape options select precompiled rules, the custom accent is set
  through ``style.setProperty`` after a regex check. Templates only use escaped output (``t-esc``).
- **Uploads** (favicon, login background, PWA pictures): PNG, JPEG or WEBP (the favicon also ICO and GIF; never SVG or HTML,
  whatever the file name), 2 MB, 4096 px, full decode and re-encode. The check runs in ``create()`` and ``write()`` of the
  company, so the drawer, the form, import and RPC share it; a WEBP or JPEG written by any of them is stored as PNG. Stored pictures are served by routes without a record id
  (``/web/glass/login_background``, ``/web/glass/pwa/<slot>``), mimetype from the magic bytes, ``nosniff`` and
  ``Content-Security-Policy: default-src 'none'``; they are public by design (login page and app icons).
- **Known limits** (documented, not code): the public picture routes are ``auth=public``, so put a ``limit_req`` rule for
  ``/web/glass/`` in front of them if the server is exposed; the color editor of ``muk_web_colors`` is for system administrators
  and a custom group with access rights on ``res.config.settings`` but without the Settings group would meet its ``AccessError``.
- The color settings come from ``muk_web_colors``, which validates every value server-side (``#rgb`` / ``#rrggbb``, else
  ``ValidationError``) and restricts reading, changing and resetting color assets to ``base.group_system``.
- The optional AI add-on has its own README.

Components
~~~~~~~~~~


Pure SCSS in ``static/src/webclient/components/`` (``controls``, ``indicators``, ``navigation``, ``overlays``, ``type``). Odoo 19
hooks are the **un-prefixed** Bootstrap CSS variables (``--btn-*``, ``--dropdown-*``, ``--nav-tabs-*``, ``--modal-*``, ...), not ``--bs-*``.
The button style tokens are ``--glass-btn-bg`` / ``--glass-btn-fg`` / ``--btn-r`` (Odoo owns ``--btn-bg``). The ``font-size`` option
scales the root (``.875rem`` == company font size), so rem-based components follow it. Overlays use ``--pop`` and never blur.
Check/dash/knob glyphs are static percent-encoded ``data:`` URIs (one set per mode); no user data reaches any selector or ``url()``.

Shell
~~~~~


App chrome in ``static/src/webclient/shell/`` (OWL + SCSS, no new models, routes or RPCs). It reuses what Odoo and the
MuK modules already provide:

- **Layouts** (``<html data-glass-menu>``, whitelisted server side, re-checked in ``utils.js``): ``sidebar`` restyles the
  ``muk_web_appsbar`` sidebar (``sidebar_type`` large 232px / small 62px / invisible 0, own preference, toggle in the
  sidebar), ``iconbar`` is the same sidebar as a 62px rail plus ``GlassMenuPanel`` (sections of the current app from the
  ``menu`` service tree), ``top`` hides the sidebar and mounts ``GlassAppStrip`` (apps in ``app_menu`` order, sections dropdown).
  The layout is read when the web client starts. Below 768px the core burger drawer takes over.
- **Header** (``data-glass-topbar``): ``bar``, ``pill``, ``tiles`` on ``.o_main_navbar``; systray gets a search trigger that opens
  Odoo's command palette (Ctrl/Cmd+K) and a dark toggle that sets Odoo's native ``color_scheme`` cookie.
- **User menu**: identity card + presence control (mail's ``manual_im_status`` route) next to all native items.
  **Messaging menu**: SCSS only. **Company chip**: core ``SwitchCompanyMenu`` with an initial badge.
- **Home launcher**: the ``muk_web_theme`` apps menu as glass grid with date, greeting and a client side search of the
  loaded menus. Tile tint ``--glass-app-h`` is ``FNV-1a(xmlid) % 360`` (stable, not random).
- Names (menus, companies, users) are only rendered with ``t-esc``; app icons only come from ``data:image/*;base64``
  (``web_icon_data``) or same-origin core paths (``glassIconSrc``); logout is core's.

Translations
~~~~~~~~~~~~

``i18n/kakigori_theme.pot`` is the template and ``i18n/<code>.po`` the translation of one language (``kakigori_theme_ai`` has the same
layout). Languages: ``en`` (source), ``de``, ``fr``, ``es``, ``nl``, ``it``, ``pt_BR``, ``ar``. German is reviewed. The other six are
machine-assisted and need a native-speaker review before release; the first line of each file says so. Arabic is translated but the
layout has not been checked right-to-left. Odoo loads ``i18n/<code>.po`` of an installed module by itself, so a new language needs no
manifest change.

To add a language:

1. Copy the ``.pot`` to ``i18n/<code>.po`` in each addon, set ``Language``, ``Language-Team`` and ``Plural-Forms`` in the header and
   translate every term. Keep the placeholders (``%s``, ``%(name)s``, ``%%``, ``{x}``), the leading and trailing spaces and the
   markup-free text of the source.
2. Add the code to ``LANGUAGES`` in ``kakigori_theme/tests/test_i18n.py`` (Odoo language and ``Plural-Forms``).
3. Run the tests. ``check_catalogs`` fails for a ``.po`` that is not in the list, a language without a file in either addon, a missing
   term, a changed placeholder, a wrong ``Language`` or ``Plural-Forms``, a fuzzy or empty entry, added markup, and control, non-breaking, tatweel or direction
   characters.

Tests
~~~~~


Install the modules in a fresh database with Odoo's test runner; the Python tests and the HOOT tests (run through
``HttpCase``) both run:

::

    odoo -d kakigori_test -i kakigori_theme,kakigori_theme_ai --test-enable --stop-after-init


The run must end without ``ERROR`` or ``CRITICAL`` lines and with ``0 failed``. The dashboard cards of sales, accounting and CRM are tested when those apps are
installed (``SkipTest`` otherwise). The contrast report runs without Odoo: ``python3 kakigori_theme/tests/contrast.py``.

Dashboard
~~~~~~~~~


Menu **Dashboard** (client action ``glass_dashboard``) shows the hero with quick create, "my day" counters,
KPI cards with the change against the previous period, an 8-week bar chart (plain SVG, no chart library)
and the overdue invoices. Everything comes from one RPC, ``glass.dashboard.get_data(range)``, computed with the
rights of the calling user (record rules and the allowed companies apply, no ``sudo``). A card whose app
(sales, accounting, CRM) is not installed, or that the user may not read, is simply not shown. Amounts are
converted to the currency of the active company (the owning company's rate for records grouped by company; ``mixed_currency``
in the answer marks a total that needed a conversion, and the cards then read "converted"). The tiles are grouped as
"Selected period" (the period tabs apply) and "Right now" (they do not). There is deliberately no server cache: the
answer depends on the user's rights, record rules, companies, language and time zone. ``get_data`` is ``@api.readonly``, the client
keeps an answer for 30 seconds per period and company set, and a failed call shows a Retry button.

Dashboard color
---------------


**Look > Colors** section, *Dashboard color* (``glass_accent_custom_dash``, one hex value, empty = follow the accent). It sets the
token ``--dash``, used for the date line, the last bar and its label. It is independent of the template and of the two
custom accents, validated like them (``#rgb`` / ``#rrggbb``, system administrators only) and made readable per mode at the
client with the same maths as the accent clamp (``clampAccent``, tests keep it equal to ``contrast_math.clamp_accent``), so a
pale color shows darker in light mode. ``tests/contrast.py`` checks the token for every variant, mode and surface.

Chatter position
~~~~~~~~~~~~~~~~


When ``muk_web_chatter`` is installed, the chatter header has a button that moves the chatter beside the form or below it. It
only writes the user's own ``chatter_position`` preference (nothing else, nothing stored by the theme) and reloads the current
view; the button is hidden on small screens and without ``muk_web_chatter``. The header never scrolls: beside the form the
tools (search, notifications, attachments, followers, this button) sit on a second row.

Extension point for other addons: ``glass_drawer_tabs``
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~


An addon can add a tab to the theme drawer by registering ``{ label, span, component, keys, valid? }`` in the
registry ``glass_drawer_tabs``. ``keys`` are company options (without the ``glass_`` prefix) edited by the tab; the
drawer sends the ones that are not ``null`` with ``glass_save_options``, which the addon extends and validates
(see ``kakigori_theme_ai``). The core theme knows nothing about the tabs of other addons.

