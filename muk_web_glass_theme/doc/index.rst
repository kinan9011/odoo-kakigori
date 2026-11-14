=====================
MuK Frost Glass Theme
=====================

A glass ("frost") design for the Odoo 19 Community backend, on top of the MuK
Backend Theme. Translucent surfaces, three variants (Clear, Aurora, Graphite),
light and dark mode, 16 accent templates, 16 bundled fonts and three menu layouts
(sidebar, icon bar, top bar). Administrators configure everything live in a theme
drawer; branding, a login page designer and the progressive web app manifest are
configured per company. Nothing is loaded from outside the server.

Installation
============

To install this module, you need to:

Download the module and add it to your Odoo addons folder. Afterward, log on to
your Odoo server and go to the Apps menu. Trigger the debug mode and update the
list by clicking on the "Update Apps List" link. Now install the module by
clicking on the install button. The module is not compatible with web_enterprise
(use muk_web_enterprise_theme there).

Upgrade
=======

To upgrade this module, you need to:

Download the module and add it to your Odoo addons folder. Restart the server
and log on to your Odoo server. Select the Apps menu and upgrade the module by
clicking on the upgrade button. The stored options and pictures are kept.

Uninstall
=========

Uninstalling restores the plain MuK Backend Theme. The login background and the
PWA pictures are deleted with the module; the company favicon is a field of the
MuK Backend Theme and stays.

Configuration
=============

System administrators open the theme drawer with the palette button of the top
bar (or "Theme settings" in the user menu). The tabs are Style, Colours, Fonts,
Branding, Login, PWA and (with the optional AI addon) AI. Changes are previewed
live and saved per company.

Usage
=====

After the module is installed, the design is adjusted accordingly. Users can
choose the dark mode, the presence status and the sidebar width in the user menu.

Security
========

* Debranding is cosmetic only. It does not hide anything security relevant: to
  protect the database manager set list_db = False, a dbfilter and a strong
  admin_passwd in odoo.conf.
* No request leaves the server: fonts, icons and images are bundled.
* Options can only be changed by system administrators; every value is validated
  on the server before it reaches a page, a stylesheet or a URL.
* Uploads (favicon, login background, PWA pictures) accept PNG, JPEG and WEBP
  only and are re-encoded; SVG is refused.

Third-party software
====================

The bundled fonts (16 families) are licensed under the SIL Open Font License 1.1.
See static/fonts/THIRD-PARTY.md and the license file in each font folder.

Credits
=======

Contributors
------------

* Mathias Markl <mathias.markl@mukit.at>

Author & Maintainer
-------------------

This module is maintained by the `MuK IT GmbH <https://www.mukit.at/>`_.

MuK IT is an Austrian company specialized in customizing and extending Odoo.
We develop custom solutions for your individual needs to help you focus on
your strength and expertise to grow your business.

If you want to get in touch please contact us via mail
(sale@mukit.at) or visit our website (https://mukit.at).

