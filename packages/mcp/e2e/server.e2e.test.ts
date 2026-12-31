import { createServer as http } from 'node:http';
import { once } from 'node:events';
import { expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../src/server.js';

it('serves all seven tools via MCP against an isolated fixture', async () => {
    const site = http((req, res) => {
        if (req.url === '/redirect') {
            res.writeHead(302, { location: 'http://localhost:5000/' }).end();
            return;
        }
        res.setHeader('content-type', 'text/html');
        res.end(`<!doctype html><html lang="en"><title>test</title>
            <style>button{width:12px;height:12px;padding:0}
            main{display:grid;grid-template-columns:1fr}
            @media(min-width:350px){main{grid-template-columns:1fr 1fr}}</style>
            <main><button aria-label="test"></button><div style="height:16px"></div></main>
            ${req.url === '/after' ? '<div style="width:800px;height:20px"></div>' : ''}</html>`);
    });
    site.listen(0, '127.0.0.1');
    await once(site, 'listening');
    const address = site.address();
    if (!address || typeof address === 'string') throw new Error('No fixture port');
    const url = 'http://127.0.0.1:' + address.port;
    const client = new Client({ name: 'test', version: '1' });
    const server = createServer(url);
    const [a, b] = InMemoryTransport.createLinkedPair();
    try {
        await server.connect(a);
        await client.connect(b);
        expect((await client.listTools()).tools).toHaveLength(7);
        const call = async (name: string, args: object) => {
            const result = await client.callTool({ name, arguments: { url, ...args } });
            expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
            return JSON.parse((result.content as { text: string }[])[0].text);
        };
        const denied = await client.callTool({ name: 'analyze_page', arguments: { url: 'http://localhost:5000/' } });
        expect(denied.isError).toBe(true);
        const redirect = await client.callTool({ name: 'inspect_element', arguments: {
            url: url + '/redirect', selector: 'body', widths: [320],
        } });
        expect(redirect.isError).toBe(true);
        expect(JSON.stringify(redirect.content)).toContain('ERR_BLOCKED_BY_CLIENT');
        const large = await client.callTool({ name: 'verify_contract', arguments: {
            url, contract: { version: 1, viewport: { widths: [20000] }, rules: [] },
        } });
        expect(large.isError).toBe(true);
        const widths = [320, 384];
        const page = { widths, selectors: ['main', 'button'] };
        expect((await call('analyze_page', page)).pass).toBe(false);
        expect((await call('inspect_element', { widths, selector: 'button' }))[0].matches[0].rect.width).toBe(12);
        const found = await call('discover_breakpoints', { ...page, budget: 16 });
        expect(found.elements[0].ranges.map((r: { from: number }) => r.from)).toEqual([320, 350]);
        expect((await call('compare_layouts', { ...page, after: url + '/after' })).pass).toBe(false);
        const contract = { version: 1, viewport: { widths }, rules: [{ assert: 'visible', args: { selector: 'main' } }] };
        expect((await call('verify_contract', { contract })).pass).toBe(true);
        const suggested = await call('suggest_fix', page);
        expect(suggested.trials[0].verified).toBe(true);
        expect(suggested.pass).toBe(false);
        const trial = await call('validate_fix', { ...page, selector: 'button', styles: { width: '900px' } });
        expect(trial.trial.verified).toBe(false);
        expect(trial.trial.introduced.length).toBeGreaterThan(0);
    } finally {
        await client.close();
        await server.close();
        site.close();
    }
}, 120000);
