# MuK Frost Glass Theme AI

Optional addon of the Frost glass theme (`muk_web_glass_theme`). The theme itself has no AI dependency;
installing this addon adds the AI touch points of the design on top of **MuK AI Assistant** (`muk_ai`):

| Touch point | What it does |
|---|---|
| Top-bar AI button | Opens the MuK AI chat. |
| AI chip in the search bar | Turns plain words into a filter. The model proposes a domain, the **server validates it** (allowed operators and fields, the user's own field access, size limits) and the client applies it as an ordinary filter. |
| "Summarise" in the chatter | Summarises the messages of the record that the user can read. |
| Reply draft in Discuss | Drafts a reply into the composer. It is never sent automatically. |
| **AI** tab of the theme drawer | The four switches (company level), the provider and a write-only API key field. |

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
  (10 provider calls per minute, counted across workers), MuK AI budget, timeouts of the provider record.
* Errors are generic (no provider text, key fragment or URL). No URL is ever accepted from a client:
  the provider endpoint is the region of the MuK AI provider record.
* Audit model `glass.ai.call` (Settings: MuK AI > Reports > Frost AI Calls, system administrators, read
  only): user, company, feature, status, provider, model and token counts. **No prompt, message or answer.**
  Rows are kept 90 days.

## Tests

`.planning/glass/run-tests.sh muk_web_glass_theme_ai` (provider mocked, no network): domain validator
matrix, ACL, prompt injection, key leak, rate limit, audit log, settings, source scans and the HOOT suite.
