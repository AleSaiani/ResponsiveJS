/**
 * Every section of a contract is validated, not only rules[]. Each case is a
 * contract the JSON Schema rejects: the loader must reject it too, at the
 * same path — otherwise an editor flags it and the CLI runs it anyway.
 */

import { describe, it, expect } from 'vitest';
import { validateContract } from '../src/index.js';

const base = { version: 1, rules: [] };

const INVALID: [string, object, string, string?][] = [
    // [name, contract, issue path, did-you-mean]
    ['viewport typo', { ...base, viewport: { width: [320] } }, 'viewport.width', 'widths'],
    ['step 0 (an endless sweep)', { ...base, viewport: { from: 320, to: 1280, step: 0 } }, 'viewport.step'],
    ['negative step', { ...base, viewport: { from: 320, to: 1280, step: -10 } }, 'viewport.step'],
    ['from > to', { ...base, viewport: { from: 1280, to: 320 } }, 'viewport'],
    ['from without to', { ...base, viewport: { from: 320 } }, 'viewport'],
    ['widths not numbers', { ...base, viewport: { widths: ['320'] } }, 'viewport.widths'],
    ['empty widths', { ...base, viewport: { widths: [] } }, 'viewport.widths'],
    ['container without harness', { ...base, container: { widths: [300] } }, 'container.harness'],
    ['container step 0', { ...base, container: { harness: '#h', from: 200, to: 400, step: 0 } }, 'container.step'],
    ['viewport and container together', { ...base, viewport: { widths: [320] }, container: { harness: '#h', widths: [300] } }, 'container'],
    ['alias to a number', { ...base, selectors: { title: 1 } }, 'selectors.title'],
    ['designSystem without profile', { ...base, designSystem: {} }, 'designSystem.profile'],
    ['designSystem typo', { ...base, designSystem: { profile: 'apple-hig', selector: {} } }, 'designSystem.selector', 'selectors'],
    ['score metric typo', { ...base, score: [{ metrics: { balanse: 0.5 } }] }, 'score[0].metrics.balanse', 'balance'],
    ['score min out of 0..1', { ...base, score: [{ min: 2 }] }, 'score[0].min'],
    ['score unknown field', { ...base, score: [{ minimum: 0.5 }] }, 'score[0].minimum'],
    ['score scope unresolved alias', { ...base, score: [{ scope: '$hero' }] }, 'score[0].scope'],
    ['baseline curve not pairs', { ...base, baselines: [{ selector: 'h1', prop: 'width', curve: [320, 400] }] }, 'baselines[0].curve'],
    ['baseline tolerance typo', { ...base, baselines: [{ selector: 'h1', prop: 'width', tolerance: { pc: 2 } }] }, 'baselines[0].tolerance.pc', 'px'],
    ['baseline unresolved alias', { ...base, baselines: [{ selector: '$title', prop: 'width' }] }, 'baselines[0].selector'],
];

describe('loader: every section is validated', () => {
    it.each(INVALID)('%s', (_name, contract, path, suggestion) => {
        const result = validateContract(contract);
        expect(result.contract).toBeNull();
        const issue = result.issues.find((i) => i.path === path);
        expect(issue, JSON.stringify(result.issues)).toBeDefined();
        if (suggestion) expect(issue!.suggestion).toContain(suggestion);
    });

    it('a contract using every section correctly still loads', () => {
        const result = validateContract({
            version: 1,
            viewport: { from: 320, to: 1280, step: 160, height: 900 },
            selectors: { title: 'h1' },
            designSystem: { profile: 'apple-hig', selectors: {} },
            rules: [{ assert: 'visible', args: { selector: '$title' } }],
            score: [{ scope: '$title', min: 0.4, metrics: { balance: 0.3 }, when: { min: 768 } }],
            baselines: [{ selector: '$title', prop: 'width', curve: [[320, 300]], tolerance: { px: 2, percent: 5 } }],
        });
        expect(result.issues).toEqual([]);
        expect(result.contract).not.toBeNull();
    });
});
