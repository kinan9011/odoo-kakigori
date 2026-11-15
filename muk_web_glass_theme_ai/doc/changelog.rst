`1.1.0`
-------

Compatibility: Odoo 19.0 Community with MuK AI Assistant. Languages: en, de.

- Apps store release: new icon, banner and screenshots, a store page that states the
  requirements up front, translation template and German translation. Error messages
  of the search filter are translatable.
- Existing databases keep the AI switches they already store; the new defaults (chatter summary
  and Discuss reply draft off) apply to new companies only.

- Fixed: the cost of an answer is booked to the budget even when a refusal follows the provider call (an
  answer that is not JSON, a filter that the validator rejects); a request refused before it reaches the provider
  is not counted as a provider failure; a budget refusal shown to an administrator has no Retry button; the
  waiting text and the answer of the result dialog are announced; the Discuss reply draft is shown muted
  without a provider and shows a spinner while it waits; the AI search chip says what to do; errors of the
  database or of Python are never shown to people.
- Added: the top-bar button hides while MuK AI shows its own button; a switched-on
  feature without a provider is shown as unavailable (and the AI tab explains it)
  instead of being invisible; Summarize asks once before sending the messages and
  its answer dialog has Copy, Add as internal note, Regenerate and Stop.
- Privacy: the chatter summary switch is off for new companies (databases that
  already store a value keep it). The search stays on.
- Limits: at most two calls per user and four per company run at the same time,
  the per-user lock wait is bounded, the rate limit and the budget are checked
  before the prompt is built, and a model without a catalogue price is refused
  while a budget is set.
- Errors: a missing and an unreadable record give the same answer, ordinary users
  are not told the amount of the global budget, no audit row stays pending.
- Settings: the API key can be removed from the AI tab; the tab keeps the key
  that is waiting for Save.

`1.0.0`
-------

- Initial release: AI button, natural language search, chatter summary and
  Discuss reply draft on top of MuK AI, AI tab of the theme drawer, audit log
  of the calls (no content).
- Security: the company switch of the record applies, the per-user rate limit
  holds under parallel requests.
