from __future__ import annotations

import json
import math
import re
from datetime import datetime

from odoo.exceptions import AccessError, UserError
from odoo.tools.translate import LazyTranslate

_lt = LazyTranslate(__name__)

LOGICAL = ('&', '|', '!')
OPERATORS = ('=', '!=', '<', '<=', '>', '>=', 'in', 'not in', 'like', 'not like', 'ilike', 'not ilike')
TEXT_OPERATORS = ('like', 'not like', 'ilike', 'not ilike')
ORDER_OPERATORS = ('<', '<=', '>', '>=')
ORDER_TYPES = ('integer', 'float', 'monetary', 'date', 'datetime')
TEXT_TYPES = ('char', 'text', 'selection', 'many2one')
RELATIONAL_TYPES = ('many2one', 'one2many', 'many2many')
# Never filterable: their content is not what a person means with a search, or it is a secret.
BLOCKED_TYPES = (
    'binary', 'html', 'json', 'properties', 'properties_definition', 'reference', 'many2one_reference', 'image',
)
SECRET_WORDS = frozenset({
    'password', 'passwd', 'pwd', 'secret', 'token', 'totp', 'otp', 'signature', 'hash', 'credential', 'credentials',
    'apikey', 'key', 'private', 'salt', 'session',
})
PATH = re.compile(r'[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?')
ISO_DATE = re.compile(r'\d{4}-\d{2}-\d{2}( \d{2}:\d{2}:\d{2})?')

MAX_TOKENS = 30
MAX_LEAVES = 12
MAX_STRING = 200
MAX_LIST = 50
MAX_JSON = 4000
MAX_DESCRIPTION = 80


class DomainError(UserError):
    """The model's answer is not a domain this feature accepts (the message never echoes the answer)."""


def _bad(reason: str = ''):
    return DomainError(reason or _lt('The assistant could not build a filter for this request.'))


def _secret_name(name: str) -> bool:
    return any(word in SECRET_WORDS for word in name.split('_'))


def field_allowed(info: dict, name: str) -> bool:
    """Whether a field (a ``fields_get`` entry of the calling user) may appear in a generated domain."""
    return (
        bool(info)
        and bool(info.get('searchable'))
        and info.get('type') not in BLOCKED_TYPES
        and not _secret_name(name)
    )


def readable_fields(env, model_name: str, cache: dict | None = None) -> dict:
    """The fields of ``model_name`` the *calling user* may read and search, by name (``fields_get`` hides the rest).

    ``cache`` (one per request) avoids asking ``fields_get`` again for every leaf.
    """
    if cache is not None and model_name in cache:
        return cache[model_name]
    infos = env[model_name].fields_get(attributes=['string', 'type', 'selection', 'relation', 'searchable'])
    result = {name: info for name, info in infos.items() if field_allowed(info, name)}
    if cache is not None:
        cache[model_name] = result
    return result


def parse_model_json(text) -> dict:
    """Parse the answer of the model: one JSON object, optionally inside a fenced block."""
    if not isinstance(text, str) or not text.strip() or len(text) > MAX_JSON:
        raise _bad()
    body = text.strip()
    if body.startswith('```'):
        body = re.sub(r'^```[a-zA-Z]*\s*|\s*```$', '', body).strip()
    def refuse(_constant):  # NaN / Infinity are not JSON
        raise ValueError

    try:
        data = json.loads(body, parse_constant=refuse)
    except ValueError:
        raise _bad() from None
    if not isinstance(data, dict):
        raise _bad()
    return data


def _check_structure(tokens: list) -> None:
    """The prefix notation is complete: every ``&`` / ``|`` has two operands and every ``!`` one."""
    def term(i: int) -> int:
        if i >= len(tokens):
            raise _bad()
        token = tokens[i]
        if token in ('&', '|'):
            return term(term(i + 1))
        if token == '!':
            return term(i + 1)
        return i + 1

    i = 0
    while i < len(tokens):
        i = term(i)


MAX_INT = 2**53


def _scalar_ok(value) -> bool:
    if isinstance(value, str):
        return len(value) <= MAX_STRING and not any(ord(char) < 32 for char in value)
    if isinstance(value, bool) or value is None:
        return True
    if isinstance(value, int):
        return abs(value) <= MAX_INT
    return isinstance(value, float) and math.isfinite(value) and abs(value) <= MAX_INT


def _real_date(text: str) -> bool:
    try:
        datetime.strptime(text, '%Y-%m-%d %H:%M:%S' if ' ' in text else '%Y-%m-%d')
    except ValueError:
        return False
    return True


def _check_value(info: dict, operator: str, value) -> None:
    kind = info['type']
    if operator in ('in', 'not in'):
        if not isinstance(value, list) or not 0 < len(value) <= MAX_LIST:
            raise _bad()
        items = value
    else:
        if isinstance(value, (list, dict, tuple)):
            raise _bad()
        items = [value]
    for item in items:
        if not _scalar_ok(item):
            raise _bad()
        if operator in TEXT_OPERATORS:
            if not isinstance(item, str) or not item:
                raise _bad()
            continue
        if item is None:
            raise _bad()
        if item is False and kind != 'boolean':  # "is not set"
            if operator in ('=', '!=') and kind not in ('integer', 'float', 'monetary'):
                continue
            raise _bad()
        if kind in ('integer', 'float', 'monetary'):
            if isinstance(item, bool) or not isinstance(item, (int, float)):
                raise _bad()
        elif kind == 'boolean':
            if not isinstance(item, bool):
                raise _bad()
        elif kind in ('date', 'datetime'):
            if not isinstance(item, str) or not ISO_DATE.fullmatch(item) or not _real_date(item):
                raise _bad()
        elif kind in RELATIONAL_TYPES:
            if isinstance(item, bool) or not isinstance(item, int):
                raise _bad()
        elif kind == 'selection':
            allowed = {key for key, _label in info.get('selection') or []}
            if not isinstance(item, str) or item not in allowed:
                raise _bad()
        elif kind in ('char', 'text'):
            if not isinstance(item, str):
                raise _bad()
        else:
            raise _bad()


def _resolve(env, model_name: str, path: str, cache: dict | None = None) -> dict:
    """The field info the leaf ends on (one hop at most); every segment is readable by the calling user."""
    if not isinstance(path, str) or not PATH.fullmatch(path):
        raise _bad()
    segments = path.split('.')
    fields = readable_fields(env, model_name, cache)
    info = fields.get(segments[0])
    if not info:
        raise _bad()
    if len(segments) == 2:
        comodel = info.get('relation')
        if info['type'] not in RELATIONAL_TYPES or not comodel or comodel not in env:
            raise _bad()
        if not env[comodel].has_access('read'):
            raise _bad()
        info = readable_fields(env, comodel, cache).get(segments[1])
        if not info:
            raise _bad()
    return info


def check_model(env, model_name):
    """The model a search may target: installed, a real table and readable by the calling user."""
    if not isinstance(model_name, str) or model_name not in env:
        raise _bad()
    model = env[model_name]
    if model._abstract or model._transient or not model.has_access('read'):
        raise AccessError(env._('You cannot search this data.'))
    return model


def validate_domain(env, model_name: str, raw) -> list:
    """Return ``raw`` as a clean domain, or raise :class:`DomainError`.

    The caller's rights decide everything: the model must be readable, every field must be one ``fields_get``
    shows the user (so field groups apply), the operators and value types are allowlisted, the size is capped
    and the result is compiled by the ORM as the calling user. Nothing of ``raw`` is echoed back.
    """
    model = check_model(env, model_name)
    if not isinstance(raw, list) or not 0 < len(raw) <= MAX_TOKENS:
        raise _bad()
    domain = []
    leaves = 0
    cache: dict = {}
    for token in raw:
        if isinstance(token, str):
            if token not in LOGICAL:
                raise _bad()
            domain.append(token)
            continue
        if not isinstance(token, (list, tuple)) or len(token) != 3:
            raise _bad()
        path, operator, value = token
        leaves += 1
        if leaves > MAX_LEAVES or not isinstance(operator, str) or operator not in OPERATORS:
            raise _bad()
        info = _resolve(env, model_name, path, cache)
        kind = info['type']
        if operator in TEXT_OPERATORS and kind not in TEXT_TYPES:
            raise _bad()
        if operator in ORDER_OPERATORS and kind not in ORDER_TYPES:
            raise _bad()
        if kind in ('one2many', 'many2many') and operator not in ('=', '!=', 'in', 'not in'):
            raise _bad()
        _check_value(info, operator, value)
        domain.append([path, operator, value])
    _check_structure(domain)
    try:
        model._search(domain)  # compiled as the calling user: rules, field access, operator/type fit
    except AccessError:
        raise
    except Exception:  # noqa: BLE001 - any ORM refusal means "not a usable domain"; the answer is never echoed
        raise _bad() from None
    return domain


def clean_description(value, fallback: str) -> str:
    """Plain label of the facet: printable text, 80 characters at most (shown through ``t-esc`` only)."""
    text = value if isinstance(value, str) else ''
    text = ''.join(char if char.isprintable() else ' ' for char in text).strip()
    text = re.sub(r'\s+', ' ', text)[:MAX_DESCRIPTION]
    return text or fallback[:MAX_DESCRIPTION]
