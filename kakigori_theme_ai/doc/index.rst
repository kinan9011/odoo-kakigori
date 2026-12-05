==========================
Kakigori Glass Theme AI
==========================

Optional add-on of the Kakigori glass theme. It adds AI to the backend on top of
MuK AI Assistant: an AI button in the top bar, an AI chip in the search bar that
turns plain words into a filter, a summary of the messages of a record in the
chatter and a reply draft in Discuss. The theme itself does not depend on it.

Requirements: Odoo 19.0 Community, Kakigori Glass Theme, MuK AI Assistant and an
AI provider with your own API key (a paid third-party service, not included).
Languages: en, de, fr, es, nl, it, pt_BR, ar (all but en and de are machine-assisted and need a
native-speaker review before release; Arabic: layout not yet checked right-to-left).

Installation
============

To install this module, you need to:

1. Copy the module folder ``kakigori_theme_ai`` into your Odoo addons path,
   next to ``kakigori_theme`` and ``muk_ai``.
2. Restart the Odoo server.
3. Open the Apps menu, turn on the developer mode and click "Update Apps List".
4. Search for "Kakigori Glass Theme AI" and click Install.

Upgrade
=======

To upgrade this module, you need to:

1. Replace the module folder with the new version.
2. Restart the Odoo server.
3. Open the Apps menu and click Upgrade on "Kakigori Glass Theme AI" (or run
   ``odoo -u kakigori_theme_ai``).

Configuration
=============

System administrators open the AI tab of the theme drawer: four switches per
company (top bar, search, chatter, Discuss; the chatter summary and the reply
draft are off for new companies because they send messages to the provider), the
provider and a write-only API key field (the stored key can be removed). The
provider, the models, the key and the budget live in MuK AI. Set the maximum
answer length (``max_tokens``) of the provider to about 1024.

Usage
=====

The features follow the switches of the company. Type a sentence in the search
bar and press the AI chip to get a filter; press Summarize in the chatter to get a
summary of a record; press the sparkle button in a Discuss composer to get a
reply draft. The answer of the model is shown as plain text and labelled as AI
generated; a reply draft is only inserted into the composer and never sent.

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

Third-party software
====================

This add-on contains no third-party code, fonts or images.

Credits
=======

Contributors
------------

* kinan9011

Author & Maintainer
-------------------

This module is written and maintained by kinan9011 (https://github.com/kinan9011/odoo-kakigori).

It is an independent add-on and is not affiliated with or endorsed by MuK IT GmbH.
It builds on the MuK Backend Theme and MuK AI Assistant by MuK IT GmbH (https://www.mukit.at), which are licensed under LGPL-3
and must be installed separately.
