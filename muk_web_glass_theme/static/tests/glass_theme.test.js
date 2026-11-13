import { describe, expect, test } from '@odoo/hoot';

describe.current.tags('desktop');

test.tags('muk_web_glass_theme');
test('glass theme test suite is wired up', () => {
    expect(true).toBe(true);
});
