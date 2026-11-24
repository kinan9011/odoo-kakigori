{
    'name': 'Frost Glass Theme AI',
    'summary': 'AI search, chatter summary and reply drafts for the Frost glass theme, on MuK AI Assistant',
    'description': """
        Optional add-on for the Frost glass theme. It needs MuK AI Assistant and an AI provider
        with your own API key (a third-party service, not included).
        Adds an AI button in the top bar, natural language search, a chatter summary and a Discuss
        reply draft, plus an AI tab in the theme settings. The provider, model and API key stay in
        MuK AI (system administrators only, never sent to the browser). Every call runs with the
        rights of the calling user, is rate limited and audited, and no content is stored.
    """,
    'version': '19.0.1.1.0',
    'category': 'Themes/Backend',
    'license': 'LGPL-3',
    'author': 'kinan9011',
    'website': 'https://github.com/kinan9011/odoo-modules',
    'images': [
        'static/description/banner.png',
        'static/description/theme_screenshot.png',
    ],
    'contributors': [
        'kinan9011',
    ],
    'depends': [
        'mail',
        'muk_ai',
        'frost_glass_theme',
    ],
    'data': [
        'security/ir.model.access.csv',
        'views/glass_ai_call.xml',
        'views/res_config_settings.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'frost_glass_theme_ai/static/src/**/*.scss',
            'frost_glass_theme_ai/static/src/**/*.js',
            'frost_glass_theme_ai/static/src/**/*.xml',
            # the drawer tab and the result dialog ride in the theme's lazy bundle
            ('remove', 'frost_glass_theme_ai/static/src/ai_tab.*'),
            ('remove', 'frost_glass_theme_ai/static/src/result_dialog.*'),
        ],
        'frost_glass_theme.assets_lazy': [
            'frost_glass_theme_ai/static/src/ai_tab.js',
            'frost_glass_theme_ai/static/src/ai_tab.xml',
            'frost_glass_theme_ai/static/src/result_dialog.js',
            'frost_glass_theme_ai/static/src/result_dialog.xml',
        ],
        'web.assets_unit_tests': [
            'frost_glass_theme_ai/static/src/ai_tab.js',
            'frost_glass_theme_ai/static/src/ai_tab.xml',
            'frost_glass_theme_ai/static/src/result_dialog.js',
            'frost_glass_theme_ai/static/src/result_dialog.xml',
            'frost_glass_theme_ai/static/tests/**/*.test.js',
        ],
    },
    'installable': True,
    'application': False,
    'auto_install': False,
}
