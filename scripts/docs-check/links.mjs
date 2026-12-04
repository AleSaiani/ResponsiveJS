/**
 * Links and anchors, checked against what readers actually get: the BUILT
 * site (VitePress output), not the markdown. A link into the repository
 * (github.com/…/blob/main/<path>) must name a file that exists.
 */

import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, posix } from 'node:path';
import { ROOT } from './files.mjs';

const REPO_LINK = /^https:\/\/github\.com\/AleSaiani\/ResponsiveJS\/(?:blob|tree)\/main\/([^#?]+)/;

const decode = (s) => s.replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>');

async function htmlPages(dir, base = '') {
    const pages = [];
    for (const entry of await readdir(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) pages.push(...(await htmlPages(path, `${base}${entry.name}/`)));
        else if (entry.name.endsWith('.html')) pages.push({ url: `/${base}${entry.name}`, path });
    }
    return pages;
}

/** The dist file a site URL path serves (cleanUrls), or null. */
function servedFile(dist, urlPath) {
    const clean = urlPath.replace(/\/+$/, '/');
    const candidates = clean.endsWith('/') ? [`${clean}index.html`] : [clean, `${clean}.html`];
    return candidates.find((c) => existsSync(join(dist, c))) ?? null;
}

export async function checkLinks() {
    const dist = join(ROOT, 'site', '.vitepress', 'dist');
    if (!existsSync(dist)) return [`site not built: ${dist} is missing (run \`pnpm --filter responsivejs-site build:site\`)`];

    const pages = await htmlPages(dist);
    const html = new Map();
    const ids = new Map();
    for (const page of pages) {
        const text = await readFile(page.path, 'utf8');
        html.set(page.url, text);
        ids.set(page.url, new Set([...text.matchAll(/\sid="([^"]+)"/g)].map((m) => decode(m[1]))));
    }

    const problems = [];
    for (const page of pages) {
        if (page.url === '/404.html') continue;
        for (const m of html.get(page.url).matchAll(/<a\s[^>]*?href="([^"]*)"/g)) {
            const href = decode(m[1]);
            const repo = REPO_LINK.exec(href);
            if (repo) {
                if (!existsSync(join(ROOT, decodeURIComponent(repo[1])))) problems.push(`${page.url} → ${href}: no such file in the repository`);
                continue;
            }
            if (/^(https?:|mailto:|javascript:|data:)/.test(href) || href === '') continue;

            const [pathPart, hash] = href.split('#');
            const pathOnly = pathPart.split('?')[0];
            let targetUrl = page.url;
            if (pathOnly) {
                const absolute = pathOnly.startsWith('/') ? pathOnly : posix.join(posix.dirname(page.url), pathOnly);
                const file = servedFile(dist, absolute);
                if (!file) {
                    problems.push(`${page.url} → ${href}: no page or file at ${absolute}`);
                    continue;
                }
                targetUrl = file;
            }
            if (hash && targetUrl.endsWith('.html')) {
                const anchor = decodeURIComponent(hash);
                if (!ids.get(targetUrl)?.has(anchor)) problems.push(`${page.url} → ${href}: no #${anchor} on ${targetUrl}`);
            }
        }
    }
    return problems;
}
