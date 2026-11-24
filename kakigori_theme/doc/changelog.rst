`1.1.0`
-------

Compatibility: Odoo 19.0 Community (``web_enterprise`` is excluded). Languages: en, de.

- Apps store release: new icon, banner and screenshots, a rewritten store page,
  translation templates (``i18n/*.pot``) and a German translation (``de.po``), the
  README is now a short user guide and the technical notes moved to ``doc/developer.rst``.
  The login headline and text are translatable per language (the drawer saves the default text, shown in every language
  until a translation exists).
- Fixed: the top menu layout still showed the sidebar next to the app strip (a stylesheet
  rule was never applied). It now shows the app strip alone.
- Refinement: the theme drawer has three tabs (Look, Features, Identity) with sections, an unsaved-changes
  count and a bottom sheet on phones; Settings has a searchable "Kakigori theme" block with a row per section; the
  dashboard has empty, loading and failure states, clickable tiles, one primary figure and a chart that fits its
  container; AI failures say why (rate limit with seconds, budget, provider down, not set up) and offer Retry;
  one vocabulary and US spelling in every label; content surfaces are near opaque and popovers solid; the chatter
  External / Internal buttons are neutral with icons; seven login designs improved, labelled error state, a
  company name in the tab title; the dark mode switch and theme settings share an Appearance menu; Odoo's
  placeholder logo no longer shows in the sidebar of staff users; an empty search offers "Clear filters".
- Accessibility (Lighthouse accessibility 94 to 100 on login, form, list and dashboard): ``<html lang>``
  on the web client and the login page; pinch zoom is allowed again (no
  ``user-scalable=no``) with 16 px fields on touch; one focus ring for every control
  (also in Windows High Contrast / forced colors, which now has its own rules); the
  boundaries of checkboxes, radios, switches and fields reach 3:1; dark login and
  facet chip contrast; Reset Password keeps the DOM tab order, the login has a skip
  target and a password toggle with a state; the revenue chart has a data table; icon
  buttons have names; touch targets are 44 px; the phone menu and the theme drawer
  handle Escape and focus. Adds ``auth_signup`` (core, auto-installed) as a dependency.
- Review fixes: the Appearance menu (dark mode, theme settings) works with the keyboard; menu search results
  in the launcher are a readable list; the chatter position toggle appears only where the chatter can sit beside
  the form (wide screens), keeps the keyboard focus and says what it did; the Schedule Activity dialog has its
  padding; the kanban column header is solid; the search facet chip and its focus ring fit; the record preview
  lies over the list instead of squeezing its columns; dashboard tiles open lists named after the period (and
  explain an empty one); Settings has a row for every area of the theme drawer and a pointer at the top of
  MuK's block; a failed download of the drawer or the preview says so; the notebook tabs follow the tab pattern;
  the drawer asks before it discards changes; the login hide-password and signing-in texts are translated.
- Added: a chatter position toggle in the chatter header (needs ``muk_web_chatter``;
  it writes the user's own preference only) and a dashboard color option in the
  Colors tab (validated and made readable per mode). The chatter header no longer
  scrolls: Followers, Attachments and Search stay reachable beside the form.
- Fixed: the header fits at tablet width (the search is an icon below 1100 px),
  the record form keeps two columns, the dashboard groups its tiles as "Selected
  period" and "Right now" with a labelled chart window and a Retry button, the
  period tabs fit on phones, presence options and bookmark remove buttons are
  reachable by keyboard, the app launcher focuses its search, Shift+Enter opens
  the record preview, reduced transparency applies to the login page, the preview
  scrim and the dashboard blur, arrow keys follow right-to-left languages, and
  background loads (bookmarks, languages) no longer raise error dialogs.
- Security: custom accent colors are checked for contrast (drawer and server),
  pictures are validated on every write path (create, write, import), the public
  picture routes answer ``304`` before reading the file and no longer disclose a
  write time, the mail footer keeps core translations, the dashboard runs on a
  read-only cursor and converts with the owning company's rate.

`1.0.0`
-------

- Initial release of the Kakigori glass theme: design tokens (Clear, Aurora,
  Graphite; light and dark), components, shell with three menu layouts, glass
  views, theme settings drawer, branding and login page designer, 16 bundled
  fonts, progressive web app branding, UX extras (record and print preview,
  line search, bookmarks, language switcher) and the dashboard.
- Security: options only for system administrators, strict server-side
  validation, uploads re-encoded (no SVG), public picture routes without ids.
- Accessibility: WCAG AA contrast checked for every variant, mode and accent
  template (``tests/contrast.py``); reduced motion and reduced transparency;
  accessible name of the password toggle on the login page.
