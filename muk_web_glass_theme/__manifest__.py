{
    'name': 'MuK Frost Glass Theme',
    'summary': 'Translucent glass backend for Odoo 19 Community: 3 variants, dark mode, 16 accents, 16 bundled fonts, login designer',
    'description': """
        Frost is a frosted-glass design layer on top of the MuK Backend Theme for Odoo 19 Community.
        Three variants (Clear, Aurora, Graphite) with light and dark mode, 16 accent templates, 16 bundled
        fonts, three menu layouts, a login designer and PWA identity, all tuned live in a theme drawer.
        Cosmetic only: it restyles the backend and does not change access rights.
    """,
    'version': '19.0.1.1.0',
    'category': 'Themes/Backend',
    'license': 'LGPL-3',
    'author': 'MuK IT',
    'website': 'http://www.mukit.at',
    'images': [
        'static/description/banner.png',
        'static/description/theme_screenshot.png',
    ],
    'contributors': [
        'Mathias Markl <mathias.markl@mukit.at>',
    ],
    'depends': [
        'mail',
        'muk_web_theme',
        'muk_web_appsbar',
        'auth_signup',  # the login template drops its tabindex="1" on Reset Password (auto_install, always present with mail)
    ],
    'excludes': [
        'web_enterprise',
    ],
    'data': [
        'security/ir.model.access.csv',
        'security/glass_bookmark_rules.xml',
        'data/dashboard.xml',
        'templates/webclient.xml',
        'templates/login.xml',
        'templates/mail.xml',
        'views/res_config_settings.xml',
    ],
    'assets': {
        'web._assets_primary_variables': [
            (
                'after',
                'muk_web_theme/static/src/scss/variables.scss',
                'muk_web_glass_theme/static/src/scss/primary_variables.scss',
            ),
        ],
        'web.assets_backend': [
            'muk_web_glass_theme/static/src/scss/fonts.scss',
            'muk_web_glass_theme/static/src/scss/font_families.scss',
            'muk_web_glass_theme/static/src/scss/fallbacks.scss',
            'muk_web_glass_theme/static/src/scss/forced_colors.scss',
            'muk_web_glass_theme/static/src/webclient/**/*.scss',
            'muk_web_glass_theme/static/src/webclient/**/*.js',
            'muk_web_glass_theme/static/src/webclient/**/*.xml',
            'muk_web_glass_theme/static/src/core/**/*.js',
            # what the first paint does not need is fetched on first use (core/lazy.js)
            ('remove', 'muk_web_glass_theme/static/src/webclient/drawer/theme_drawer.*'),
            ('remove', 'muk_web_glass_theme/static/src/webclient/drawer/options.js'),
            ('remove', 'muk_web_glass_theme/static/src/webclient/dashboard/dashboard.*'),
            ('remove', 'muk_web_glass_theme/static/src/webclient/dashboard/bar_chart.js'),
            ('remove', 'muk_web_glass_theme/static/src/webclient/features/record_preview_panel.js'),
            ('remove', 'muk_web_glass_theme/static/src/webclient/features/print_preview.js'),
            ('remove', 'muk_web_glass_theme/static/src/webclient/features/preview_panels.*'),
        ],
        # Own lazy bundle (not core's web.assets_backend_lazy: opening the drawer must not load graph / pivot).
        # Loaded by `loadBundle('muk_web_glass_theme.assets_lazy')`; the AI addon adds its tab and result dialog.
        'muk_web_glass_theme.assets_lazy': [
            ('include', 'web._assets_helpers'),
            ('include', 'web._assets_backend_helpers'),
            'web/static/src/scss/pre_variables.scss',
            'web/static/lib/bootstrap/scss/_variables.scss',
            'web/static/lib/bootstrap/scss/_variables-dark.scss',
            'web/static/lib/bootstrap/scss/_maps.scss',
            'muk_web_glass_theme/static/src/webclient/drawer/theme_drawer.scss',
            'muk_web_glass_theme/static/src/webclient/drawer/theme_drawer.js',
            'muk_web_glass_theme/static/src/webclient/drawer/theme_drawer.xml',
            'muk_web_glass_theme/static/src/webclient/drawer/options.js',
            'muk_web_glass_theme/static/src/webclient/dashboard/dashboard.scss',
            'muk_web_glass_theme/static/src/webclient/dashboard/dashboard.js',
            'muk_web_glass_theme/static/src/webclient/dashboard/dashboard.xml',
            'muk_web_glass_theme/static/src/webclient/dashboard/bar_chart.js',
            'muk_web_glass_theme/static/src/webclient/features/record_preview_panel.js',
            'muk_web_glass_theme/static/src/webclient/features/print_preview.js',
            'muk_web_glass_theme/static/src/webclient/features/preview_panels.scss',
            'muk_web_glass_theme/static/src/webclient/features/preview_panels.xml',
        ],
        'web.assets_frontend': [
            'muk_web_glass_theme/static/src/scss/fonts.scss',
            'muk_web_glass_theme/static/src/scss/font_families.scss',
            'muk_web_glass_theme/static/src/login/login.scss',
            'muk_web_glass_theme/static/src/scss/fallbacks.scss',
            'muk_web_glass_theme/static/src/scss/forced_colors.scss',
            'muk_web_glass_theme/static/src/login/login_a11y.js',
        ],
        'web.assets_web_dark': [
            'muk_web_glass_theme/static/src/scss/dark.scss',
        ],
        'web.assets_unit_tests': [
            # the lazy bundle's code (no styles) is part of the unit test bundle, as core does for web.assets_backend_lazy
            'muk_web_glass_theme/static/src/webclient/drawer/theme_drawer.js',
            'muk_web_glass_theme/static/src/webclient/drawer/theme_drawer.xml',
            'muk_web_glass_theme/static/src/webclient/drawer/options.js',
            'muk_web_glass_theme/static/src/webclient/dashboard/dashboard.js',
            'muk_web_glass_theme/static/src/webclient/dashboard/dashboard.xml',
            'muk_web_glass_theme/static/src/webclient/dashboard/bar_chart.js',
            'muk_web_glass_theme/static/src/webclient/features/record_preview_panel.js',
            'muk_web_glass_theme/static/src/webclient/features/print_preview.js',
            'muk_web_glass_theme/static/src/webclient/features/preview_panels.xml',
            'muk_web_glass_theme/static/tests/**/*.test.js',
        ],
    },
    'installable': True,
    'application': False,
    'auto_install': False,
    'uninstall_hook': '_uninstall_cleanup',
}
