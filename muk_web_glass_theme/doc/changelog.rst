`1.0.0`
-------

- Initial release of the Frost glass theme: design tokens (Clear, Aurora,
  Graphite; light and dark), components, shell with three menu layouts, glass
  views, theme settings drawer, branding and login page designer, 16 bundled
  fonts, progressive web app branding, UX extras (record and print preview,
  line search, bookmarks, language switcher) and the dashboard.
- Security: options only for system administrators, strict server-side
  validation, uploads re-encoded (no SVG), public picture routes without ids.
- Accessibility: WCAG AA contrast checked for every variant, mode and accent
  template (``tests/contrast.py``); reduced motion and reduced transparency;
  accessible name of the password toggle on the login page.
