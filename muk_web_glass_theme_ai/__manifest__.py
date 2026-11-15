{
    'name': 'MuK Frost Glass Theme AI',
    'summary': 'AI touch points of the Frost glass theme on top of MuK AI Assistant',
    'description': """
        Optional bridge between the Frost glass theme and MuK AI Assistant: the AI
        button of the top bar, natural language search (validated domain), the
        chatter summary and the Discuss reply draft, plus the AI tab of the theme
        settings. Provider, model and API key stay in MuK AI (system administrators
        only, never sent to the browser); every call runs with the rights of the
        calling user and is rate limited and audited (no content is stored).
    """,
    'version': '19.0.1.0.0',
    'category': 'Themes/Backend',
    'license': 'LGPL-3',
    'author': 'MuK IT',
    'website': 'http://www.mukit.at',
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
    ],
    'assets': {
        'web.assets_backend': [
            'muk_web_glass_theme_ai/static/src/**/*.scss',
            'muk_web_glass_theme_ai/static/src/**/*.js',
            'muk_web_glass_theme_ai/static/src/**/*.xml',
            # W15 (BL-105): the drawer tab and the result dialog ride in the theme's lazy bundle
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
