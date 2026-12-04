/** What a failed inspectedWindow.eval tells the user (D11). */
import { describe, it, expect } from 'vitest';
import { evalErrorMessage } from '../src/devtools-io.js';

describe('evalErrorMessage', () => {
    it('a page exception reports what the page threw', () => {
        expect(evalErrorMessage({ isException: true, value: 'ReferenceError: rjs is not defined' })).toBe(
            'ReferenceError: rjs is not defined',
        );
    });

    it('a DevTools-side error fills its %s placeholders', () => {
        expect(
            evalErrorMessage({ isError: true, code: 'E_PROTOCOLERROR', description: 'Inspector protocol error: %s', details: ['no frame'] }),
        ).toBe('Inspector protocol error: no frame');
    });

    it('never an empty message', () => {
        expect(evalErrorMessage({ isException: true, value: '' })).toBe('the inspected page threw an exception');
        expect(evalErrorMessage({ isError: true, code: '', description: '', details: [] })).toBe('eval failed');
    });
});
