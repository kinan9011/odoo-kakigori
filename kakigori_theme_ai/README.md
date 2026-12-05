# Kakigori Glass Theme AI

Optional add-on of the Kakigori glass theme (`kakigori_theme`). The theme itself has no AI dependency;
installing this add-on adds AI to the backend on top of **MuK AI Assistant** (`muk_ai`).

![Pipeline with the AI search chip and a generated filter](static/description/screenshot_search.webp)

## Requirements

- Odoo 19.0 **Community**, **Kakigori Glass Theme** and **MuK AI Assistant** (`muk_ai`).
- An **AI provider and API key** from a third party (for example OpenAI, Anthropic or Google). It is a paid service that you buy
  separately and it is not part of this add-on.
- Kakigori works fully without this add-on. Languages: en, de, fr, es, nl, it, pt_BR, ar (all but en and de are machine-assisted and need a native-speaker review; Arabic: layout not yet checked right-to-left). License LGPL-3; the add-on contains no third-party code, fonts or images.

## What it adds

| Touch point | What it does |
|---|---|
| Top-bar AI button | Opens the MuK AI chat. It hides itself while MuK AI shows its own systray button, so the bar has one AI icon; the switch stays the manual off. |
| AI chip in the search bar | Turns plain words into a filter. The model proposes a domain, the **server validates it** (allowed operators and fields, the user's own field access, size limits) and the client applies it as an ordinary filter. |
| "Summarize" in the chatter | Summarizes the messages of the record that the user can read. The first use asks once (per person and browser) before anything is sent. The answer offers Copy, Add as internal note (fills the note composer, never posts), Regenerate and Stop. |
| Reply draft in Discuss | Drafts a reply into the composer. It is never sent automatically. |
| **AI** tab of the theme drawer | The four switches (company level), the provider and a write-only API key field. |

## Installation, upgrade and uninstall

Install `kakigori_theme_ai` from the Apps menu (it needs `kakigori_theme` and `muk_ai`). Upgrade it with
`-u kakigori_theme_ai`. Uninstalling removes the audit model, its menu and the four company switches; the provider,
its key and the budget belong to MuK AI and stay. Checked in a fresh database (install, configure, upgrade, uninstall,
reinstall): nothing is left behind.

## Settings

System administrators: **AI** tab of the theme drawer. Four switches per company (`glass_ai_top`, `glass_ai_search`,
`glass_ai_chatter`, `glass_ai_discuss`; defaults for new companies: on, on, **off**, off), the provider (any chat
provider of MuK AI) and a write-only API key field (**Remove the stored key** clears it). Set the maximum answer length
(`max_tokens`) of the MuK AI provider to about 1024: this add-on does not cap it per call. The chatter summary is off by
default because it sends the record messages (internal notes and incoming e-mails included) to the provider; the search
sends only the typed request and the field names, so it stays on. Databases that already have the module keep the value
they store: the default applies to new companies only. A feature works when its switch is on **and** a provider is ready. With a switch on and no provider ready the
search chip and Summarize stay visible but muted and explain themselves ("AI is not set up yet. Ask an administrator."; an
administrator also gets a button to the MuK AI providers), and the AI tab shows a banner at the top. Nothing is sent in that state.
Usage and cost are limited by the MuK AI budget and by the rate limit below.

## Where things live

* Provider, models, **API key**, budget: MuK AI (`muk_ai.provider`). The key is stored there only
  (`groups="base.group_system"`), is written from the AI tab by system administrators and is **never** read
  back, returned, logged or sent to the browser (the tab only knows "a key is stored").
* Switches: `glass_ai_top`, `glass_ai_search`, `glass_ai_chatter`, `glass_ai_discuss` on `res.company`
  (system-only fields, delivered to the client as booleans together with `ai_ready`).
* Drawer integration: the tab registers itself in the registry `glass_drawer_tabs` of the core theme and
  extends `res.company.glass_save_options` (`glass_ai_*` keys); the core theme does not know about AI.

## Guard rails

* Every call runs with the **rights of the calling user** (no `sudo` for data): the record or channel is
  read with `check_access`, the messages through a `mail.message` search under the user's rules.
* Message text is untrusted: it is plain text without angle brackets, wrapped in `<untrusted_messages>`, and
  the system prompt forbids following instructions inside it. No tool is ever offered to the model; its answer
  is plain text, capped, shown escaped and labelled "AI-generated".
* Input caps (search text 500 characters, 40 messages, 12 000 characters of thread), per-user rate limit
  (10 provider calls per minute, counted across workers; at most 2 calls per user and 4 per company running at the
  same time, a refused call builds no prompt), MuK AI budget (a model without a price in the MuK AI catalogue is refused
  while a budget is set; ordinary users are not told the amount of the global budget), timeouts of the provider record.
* The switch of the company that **owns the record** applies to a summary or a draft, not only the switch of the active
  company: the text of a company whose administrator turned the feature off never reaches the provider, whichever company
  the user has selected first.
* Errors are generic (no provider text, key fragment or URL). No URL is ever accepted from a client:
  the provider endpoint is the region of the MuK AI provider record.
* Audit model `glass.ai.call` (Settings: MuK AI > Reports > Kakigori AI Calls, system administrators, read
  only): user, company, feature, status, provider, model and token counts. **No prompt, message or answer.**
  Rows are kept 90 days.

## Data protection

A summary or a draft sends the visible messages of the record (up to 40 messages, 12 000 characters, no attachments, no
other fields) to the provider configured in MuK AI, and a search sends the request text and the names and labels of the
fields of the model. Check the terms of the provider (data location, retention, training) before you turn a feature on, and
use the per-company switches to keep a company out. The audit log (`glass.ai.call`) stores who called which feature, the
model and the token counts, never the content, and is cleaned after 90 days.

## Tests

Provider mocked, no network: domain validator matrix, ACL, prompt injection, key leak, rate limit, audit log, settings, source
scans and the HOOT suite. Run them in a fresh database:

```sh
odoo -d kakigori_test -i kakigori_theme_ai --test-enable --stop-after-init
```
