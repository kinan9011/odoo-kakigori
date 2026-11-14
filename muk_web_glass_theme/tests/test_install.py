from __future__ import annotations

from odoo.tests.common import TransactionCase, tagged


@tagged('post_install', '-at_install')
class TestInstall(TransactionCase):
    """Prove the glass theme installs and registers its assets."""

    def test_module_is_installed(self):
        module = self.env['ir.module.module'].search(
            [('name', '=', 'muk_web_glass_theme')]
        )
        self.assertEqual(module.state, 'installed')
        self.assertEqual(module.latest_version.split('.')[:2], ['19', '0'])

    def test_depends_on_muk_web_theme(self):
        module = self.env['ir.module.module'].search(
            [('name', '=', 'muk_web_glass_theme')]
        )
        self.assertEqual(
            set(module.dependencies_id.mapped('name')), {'mail', 'muk_web_theme', 'muk_web_appsbar', 'auth_signup'}  # W13: login tabindex fix
        )

    def test_assets_are_registered_after_the_base_theme(self):
        asset = self.env['ir.asset']
        for bundle, ours, theirs in (
            (
                'web._assets_primary_variables',
                'muk_web_glass_theme/static/src/scss/primary_variables.scss',
                'muk_web_theme/static/src/scss/variables.scss',
            ),
            (
                'web.assets_backend',
                'muk_web_glass_theme/static/src/webclient/glass.scss',
                'muk_web_theme/static/src/webclient/navbar/navbar.scss',
            ),
        ):
            with self.subTest(bundle=bundle):
                paths = [path for path, *_rest in asset._get_asset_paths(bundle, {})]
                paths = [p.lstrip('/') for p in paths]
                self.assertIn(ours, paths)
                if theirs in paths:
                    self.assertGreater(paths.index(ours), paths.index(theirs))

    def test_only_the_bookmark_access_rule_exists(self):
        accesses = self.env['ir.model.data'].search(
            [('module', '=', 'muk_web_glass_theme'), ('model', '=', 'ir.model.access')]
        )
        self.assertEqual(accesses.mapped('name'), ['access_glass_bookmark_user'])

    def test_uninstall_hook_removes_login_pictures(self):
        import base64
        import io

        from PIL import Image

        from odoo.addons.muk_web_glass_theme import _uninstall_cleanup

        out = io.BytesIO()
        Image.new('RGB', (8, 8), (1, 2, 3)).save(out, format='PNG')
        company = self.env.company
        company.write({'glass_login_bg_image': base64.b64encode(out.getvalue())})
        domain = [('res_model', '=', 'res.company'), ('res_field', '=', 'glass_login_bg_image')]
        self.assertTrue(self.env['ir.attachment'].sudo().search(domain))
        _uninstall_cleanup(self.env)
        self.assertFalse(self.env['ir.attachment'].sudo().search(domain))
