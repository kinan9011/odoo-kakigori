import { browser } from '@web/core/browser/browser';

// What leaves the instance when a record is summarised. The same numbers as `MAX_MESSAGES` / `MAX_THREAD_CHARS` in
// models/glass_ai.py (`tests/test_sources.py` asserts they are equal), so the notice never promises less than the server sends.
export const SUMMARY_MESSAGES = 40;
export const SUMMARY_CHARS = 12000;

const NOTICE_KEY = 'muk_web_glass_theme_ai.summarise_notice';

/**
 * First-use notice of "Summarize" (BL-042): one boolean per user in this browser, nothing else is stored. The storage may
 * be unavailable (private window, blocked site data): then the notice is shown every time, which is the safe side.
 */
export function noticeSeen(userId) {
    try {
        return browser.localStorage.getItem(`${NOTICE_KEY}.${userId}`) === '1';
    } catch {
        return false;
    }
}

export function rememberNotice(userId) {
    try {
        browser.localStorage.setItem(`${NOTICE_KEY}.${userId}`, '1');
    } catch {
        // no storage: the notice comes back next time
    }
}
