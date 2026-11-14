from __future__ import annotations

from odoo.exceptions import AccessError
from odoo.tests.common import TransactionCase, new_test_user, tagged


@tagged('post_install', '-at_install')
class TestSettingsGuard(TransactionCase):
    """The colour editor only serves system administrators (``_check_color_admin``) and every settings model calls it
    unconditionally. That is safe only while core keeps users without the "Settings" group away from the settings
    model: this test fails if a core version ever lets an "Access Rights" user create ``res.config.settings`` records,
    which is the moment the settings callers must skip the colours for non-system users (audit S-9 / BL-018)."""

    def test_core_refuses_the_settings_model_before_the_editor_is_reached(self):
        manager = new_test_user(self.env, login='glass_guard_manager', groups='base.group_erp_manager')
        self.assertTrue(manager._is_admin())
        self.assertFalse(manager._is_system())
        with self.assertRaisesRegex(AccessError, 'res.config.settings'):
            self.env['res.config.settings'].with_user(manager).create({})
