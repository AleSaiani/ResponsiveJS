/**
 * The browser engine the runtime e2e suites run in. Chromium by default; CI
 * runs the engine-sensitive suites (css-js, container) again in Firefox and
 * WebKit with RJS_E2E_BROWSER=firefox|webkit, since clamp(), calc(), @container
 * and ResizeObserver delivery are exactly where engines differ.
 */

import { chromium, firefox, webkit, type BrowserType } from '@playwright/test';

const ENGINES: Record<string, BrowserType> = { chromium, firefox, webkit };

export const engineName = process.env.RJS_E2E_BROWSER ?? 'chromium';

export function engine(): BrowserType {
    const found = ENGINES[engineName];
    if (!found) throw new Error(`RJS_E2E_BROWSER must be one of ${Object.keys(ENGINES).join(', ')}, got '${engineName}'`);
    return found;
}
