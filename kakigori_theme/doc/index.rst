=====================
Kakigori Glass Theme
=====================

A glass ("kakigori") design for the Odoo 19 Community backend, on top of the MuK
Backend Theme. Translucent surfaces, three variants (Clear, Aurora, Graphite),
light and dark mode, 16 accent templates, 16 bundled fonts and three menu layouts
(sidebar, icon bar, top bar). Administrators configure everything live in a theme
drawer; branding, a login page designer and the progressive web app manifest are
configured per company. Nothing is loaded from outside the server.

Compatibility: Odoo 19.0 Community. The module excludes ``web_enterprise``. Languages: en, de, fr, es, nl, it, pt_BR, ar (all but en and de are machine-assisted and need a native-speaker review; Arabic: layout not yet checked right-to-left).

Installation
============

To install this module, you need to:

1. Copy the module folders ``kakigori_theme`` (and its dependencies
   ``muk_web_theme``, ``muk_web_appsbar``) into your Odoo addons path.
2. Restart the Odoo server.
3. Log on as an administrator, open the Apps menu, turn on the developer mode and
   click "Update Apps List".
4. Search for "Kakigori Glass Theme" and click Install.

Upgrade
=======

To upgrade this module, you need to:

1. Replace the module folder with the new version.
2. Restart the Odoo server.
3. Open the Apps menu and click Upgrade on "Kakigori Glass Theme" (or run
   ``odoo -u kakigori_theme``).

The stored options and pictures are kept.

Uninstall
=========

Uninstalling restores the plain MuK Backend Theme. The login background and the
PWA pictures are deleted with the module; the company favicon is a field of the
MuK Backend Theme and stays.

Configuration
=============

System administrators open the theme drawer from the Appearance menu of the top
bar, from "Theme settings" in the user menu or from the "Kakigori theme" block in
Settings. The tabs are Look (Shell, Controls, Colors, Fonts), Features and
Identity (Branding, Login page, App install); with the optional AI add-on there is
also an AI tab. Changes are previewed live and saved per company.

Usage
=====

Every user can switch dark mode, set the presence status and choose the sidebar
width in the user menu. The Kakigori overview (menu "Dashboard") shows what needs
attention today. The record preview, print preview, line search, bookmarks and the
language switcher are controlled by the Features tab. See ``developer.rst`` for the
technical details.

Security
========

* Debranding is cosmetic only. It does not hide anything security relevant: to
  protect the database manager set ``list_db = False``, a ``dbfilter`` and a strong
  ``admin_passwd`` in ``odoo.conf``.
* No request leaves the server: fonts, icons and images are bundled.
* Options can only be changed by system administrators; every value is validated
  on the server before it reaches a page, a stylesheet or a URL.
* Uploads (favicon, login background, PWA pictures) accept PNG, JPEG and WEBP
  only and are re-encoded; SVG is refused.
* The public picture routes under ``/web/glass/`` are rate limited by your reverse
  proxy, not by Odoo; see the README for an example.

Third-party software
====================

The bundled fonts (16 families) are licensed under the SIL Open Font License 1.1.
See ``THIRD-PARTY.md`` and the license file in each font folder.

Credits
=======

Contributors
------------

* kinan9011

Author & Maintainer
-------------------

This module is written and maintained by kinan9011 (https://github.com/kinan9011/odoo-kakigori).

It is an independent add-on and is not affiliated with or endorsed by MuK IT GmbH.
It builds on the MuK Backend Theme by MuK IT GmbH (https://www.mukit.at), which is licensed under LGPL-3
and must be installed separately.
