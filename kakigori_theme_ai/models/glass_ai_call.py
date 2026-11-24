from __future__ import annotations

from contextlib import contextmanager
from datetime import timedelta

from psycopg2.errors import LockNotAvailable

from odoo import SUPERUSER_ID, api, fields, models

RATE_LIMIT = 10  # provider calls per user and minute
RATE_WINDOW = 60  # seconds
RETENTION_DAYS = 90
MIN_RETRY = 5  # seconds: the smallest wait the client is told about
INFLIGHT_WINDOW = 120  # seconds a booked call counts as running (a row that never finished stops holding a slot)
MAX_INFLIGHT_USER = 2  # running calls per user
MAX_INFLIGHT = 4  # running calls per company
COUNTED = ('pending', 'ok', 'error')
FEATURES = [
    ('search', 'Natural language search'),
    ('summary', 'Chatter summary'),
    ('draft', 'Discuss reply draft'),
]


class GlassAICall(models.Model):
    """Audit trail of the AI calls of the Kakigori theme: who, which feature, which model and how many tokens.

    **No content is stored** (neither prompts, nor messages, nor answers). The rows are written through a
    cursor of their own, so a refused or failed request is audited too, and they double as the per-user
    rate limit counter. Only system administrators can read them; nobody can change them.
    """

    _name = 'glass.ai.call'
    _description = 'Kakigori AI Call'
    _order = 'id desc'

    user_id = fields.Many2one('res.users', string='User', required=True, index=True, ondelete='cascade', readonly=True)
    company_id = fields.Many2one('res.company', string='Company', ondelete='cascade', readonly=True)
    feature = fields.Selection(FEATURES, string='Feature', required=True, readonly=True)
    status = fields.Selection(
        [
            ('pending', 'Pending'),
            ('ok', 'Done'),
            ('error', 'Failed'),
            ('refused', 'Refused'),
            ('limited', 'Rate limited'),
        ],
        string='Status', required=True, default='pending', readonly=True, index=True,
    )
    provider = fields.Char(string='Provider', readonly=True)
    model_name = fields.Char(string='Model', readonly=True)
    input_tokens = fields.Integer(string='Input Tokens', readonly=True)
    output_tokens = fields.Integer(string='Output Tokens', readonly=True)

    # ----------------------------------------------------------
    # Functions
    # ----------------------------------------------------------

    @api.model
    @contextmanager
    def _glass_audit_cursor(self):
        """A cursor of its own (committed on exit, even when the request itself fails and rolls back)."""
        with self.env.registry.cursor() as cr:
            yield cr

    @api.model
    def _glass_reserve(self, feature: str, company) -> int | None:
        """Count the user's calls and, below the limits, book a pending call.

        Returns the id of the audit row, or ``None`` when the user is over a limit (a ``limited`` row is
        then written at most once a minute): ``RATE_LIMIT`` calls per minute, ``MAX_INFLIGHT_USER`` calls of
        the user and ``MAX_INFLIGHT`` calls of the company that are booked and not finished (each of them
        holds a worker while it waits for the provider). The check and the insert run in a cursor of their own,
        inside an advisory lock of the user (held by a second cursor, waited for at most two seconds: a
        timeout counts as limited), so parallel requests cannot all pass the same count.
        """
        uid = self.env.uid
        # sudo scope: append-only audit rows of the calling user in private cursors; nothing is read back out
        # Two cursors on purpose: a transaction fixes its snapshot at its first statement (REPEATABLE READ), so the
        # count must run in a transaction that starts only *after* the per-user lock is held. The previous holder
        # commits its row (inner cursor) before it releases the lock (outer cursor), and the next holder's count
        # then sees it.
        try:
            with self._glass_audit_cursor() as lock_cr:
                lock_cr.execute("SET LOCAL lock_timeout = '2s'")
                lock_cr.execute('SELECT pg_advisory_xact_lock(%s, %s)', (7351, uid))
                with self._glass_audit_cursor() as cr:
                    env = api.Environment(cr, SUPERUSER_ID, {})
                    calls = env[self._name]
                    now = fields.Datetime.now()
                    since = now - timedelta(seconds=RATE_WINDOW)
                    running = now - timedelta(seconds=INFLIGHT_WINDOW)
                    mine = [('user_id', '=', uid), ('create_date', '>=', since)]
                    limited = (
                        calls.search_count(mine + [('status', 'in', COUNTED)]) >= RATE_LIMIT
                        or calls.search_count([('user_id', '=', uid), ('create_date', '>=', running), ('status', '=', 'pending')]) >= MAX_INFLIGHT_USER
                        or calls.search_count([('company_id', '=', company.id), ('create_date', '>=', running), ('status', '=', 'pending')]) >= MAX_INFLIGHT
                    )
                    if limited:
                        if not calls.search_count(mine + [('status', '=', 'limited')]):
                            calls.create({'user_id': uid, 'company_id': company.id, 'feature': feature, 'status': 'limited'})
                        return None
                    return calls.create({'user_id': uid, 'company_id': company.id, 'feature': feature}).id
        except LockNotAvailable:
            return None

    @api.model
    def _glass_retry_after(self) -> int:
        """Seconds until the oldest call of the user leaves the rate window (5 to 60, never 0: waiting less does not help)."""
        uid = self.env.uid
        since = fields.Datetime.now() - timedelta(seconds=RATE_WINDOW)
        with self._glass_audit_cursor() as cr:
            env = api.Environment(cr, SUPERUSER_ID, {})  # sudo scope: read the create date of the user's own audit rows
            oldest = env[self._name].search(
                [('user_id', '=', uid), ('create_date', '>=', since), ('status', 'in', COUNTED)], order='create_date asc', limit=1
            )
            left = RATE_WINDOW - int((fields.Datetime.now() - oldest.create_date).total_seconds()) if oldest else 0
        return max(MIN_RETRY, min(RATE_WINDOW, left))

    @api.model
    def _glass_finish(self, call_id: int, status: str, **values) -> None:
        """Close the audit row of a call (tokens and model names only)."""
        allowed = {key: values[key] for key in ('provider', 'model_name', 'input_tokens', 'output_tokens') if key in values}
        with self._glass_audit_cursor() as cr:
            env = api.Environment(cr, SUPERUSER_ID, {})  # sudo scope: the audit row this request booked
            env[self._name].browse(call_id).write({'status': status, **allowed})

    @api.model
    def _glass_charge(self, model, usage: dict) -> None:
        """Book the cost of a finished provider call to the *current user's* MuK AI ledger, in the cursor of the audit row.

        The amount comes from the model's price list and the provider's token counts, nothing is taken from the client.
        """
        uid = self.env.uid
        with self._glass_audit_cursor() as cr:
            env = api.Environment(cr, SUPERUSER_ID, {})  # sudo scope: one usage row of the requesting user (`user=` below)
            env['muk_ai.usage']._charge(model.with_env(env), usage, 'chat', user=env['res.users'].browse(uid))

    @api.autovacuum
    def _gc_glass_ai_calls(self) -> None:
        """Delete the audit rows older than the retention; a booked call that never finished (a killed worker) is closed."""
        now = fields.Datetime.now()
        stale = self.sudo().search([('status', '=', 'pending'), ('create_date', '<', now - timedelta(seconds=INFLIGHT_WINDOW))])
        stale.write({'status': 'error'})
        limit = now - timedelta(days=RETENTION_DAYS)
        self.sudo().search([('create_date', '<', limit)]).unlink()
