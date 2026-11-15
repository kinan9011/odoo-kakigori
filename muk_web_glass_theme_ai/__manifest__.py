{
    'name': 'MuK Frost Glass Theme AI',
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
        'muk_ai',
        'muk_web_glass_theme',
    ],
    'data': [
        'security/ir.model.access.csv',
        'views/glass_ai_call.xml',
        'views/res_config_settings.xml',
    ],
    'assets': {
        'web.assets_backend': [
            'muk_web_glass_theme_ai/static/src/**/*.scss',
            'muk_web_glass_theme_ai/static/src/**/*.js',
            'muk_web_glass_theme_ai/static/src/**/*.xml',
            # the drawer tab and the result dialog ride in the theme's lazy bundle
            ('remove', 'muk_web_glass_theme_ai/static/src/ai_tab.*'),
            ('remove', 'muk_web_glass_theme_ai/static/src/result_dialog.*'),
        ],
        'muk_web_glass_theme.assets_lazy': [
            'muk_web_glass_theme_ai/static/src/ai_tab.js',
            'muk_web_glass_theme_ai/static/src/ai_tab.xml',
            'muk_web_glass_theme_ai/static/src/result_dialog.js',
            'muk_web_glass_theme_ai/static/src/result_dialog.xml',
        ],
        'web.assets_unit_tests': [
            'muk_web_glass_theme_ai/static/src/ai_tab.js',
            'muk_web_glass_theme_ai/static/src/ai_tab.xml',
            'muk_web_glass_theme_ai/static/src/result_dialog.js',
            'muk_web_glass_theme_ai/static/src/result_dialog.xml',
            'muk_web_glass_theme_ai/static/tests/**/*.test.js',
        ],
    },
    'installable': True,
    'application': False,
    'auto_install': False,
}
