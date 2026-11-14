==========================
MuK Frost Glass Theme AI
==========================

Optional addon of the Frost glass theme. It adds the AI touch points of the design
on top of the MuK AI Assistant: an AI button in the top bar, an AI chip in the
search bar that turns plain words into a filter, a summary of the messages of a
record in the chatter and a reply draft in Discuss. The theme itself does not
depend on it.

Installation
============

To install this module, you need to:

Download the module and add it to your Odoo addons folder together with
muk_web_glass_theme and muk_ai. Afterward, log on to your Odoo server and go to
the Apps menu. Trigger the debug mode and update the list by clicking on the
"Update Apps List" link. Now install the module by clicking on the install button.

Upgrade
=======

To upgrade this module, you need to:

Download the module and add it to your Odoo addons folder. Restart the server
and log on to your Odoo server. Select the Apps menu and upgrade the module by
clicking on the upgrade button.

Configuration
=============

System administrators open the AI tab of the theme drawer: four switches per
company (top bar, search, chatter, Discuss; the chatter summary is off for new
companies because it sends the record messages to the provider), the provider and a
write-only API key field (the stored key can be removed). The provider, the models, the key and the budget live in MuK AI.

Usage
=====

The features follow the switches of the company. The answer of the model is shown
as plain text and labelled as AI generated; a reply draft is only inserted into the
composer and never sent.

Security
========

* Every call runs with the rights of the calling user and without tools.
* The API key is stored by MuK AI (system administrators only) and is never read
  back or sent to the browser.
* Messages are untrusted input for the model, capped in size and rate limited
  (10 calls per user and minute); the audit log stores no content.
* A message or a record of a company whose switch is off is never sent to the
  provider.
* Content of the messages is sent to the provider configured in MuK AI: check its
  data protection terms before you enable a feature.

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

