// @vitest-environment happy-dom
/** SELECTOR_FN is evaluated IN THE PAGE — test it the same way: eval the source. */
import { describe, it, expect } from 'vitest';
import { SELECTOR_FN, SELECTED_ELEMENT_EXPRESSION, type SelectedElement } from '../src/select-element.js';

const buildSelector = (0, eval)(SELECTOR_FN) as (el: Element | null) => string | null;

describe('SELECTOR_FN', () => {
    it('prefers a unique id', () => {
        document.body.innerHTML = '<div><p id="intro">x</p></div>';
        const selector = buildSelector(document.getElementById('intro'));
        expect(selector).toBe('#intro');
        expect(document.querySelectorAll(selector!)).toHaveLength(1);
    });

    it('disambiguates siblings with nth-of-type and stays unique', () => {
        document.body.innerHTML = '<section><article class="card">a</article><article class="card">b</article></section>';
        const second = document.querySelectorAll('article')[1];
        const selector = buildSelector(second);
        expect(selector).toContain(':nth-of-type(2)');
        expect(document.querySelectorAll(selector!)).toHaveLength(1);
        expect(document.querySelector(selector!)).toBe(second);
    });

    it('walks up until the path is unique', () => {
        document.body.innerHTML = '<div class="a"><span>x</span></div><div class="b"><span>y</span></div>';
        const target = document.querySelector('.b span')!;
        const selector = buildSelector(target);
        expect(document.querySelectorAll(selector!)).toHaveLength(1);
        expect(document.querySelector(selector!)).toBe(target);
    });

    it('null / non-element input → null', () => {
        expect(buildSelector(null)).toBeNull();
    });

    it('checks uniqueness in the element’s own document (D12)', () => {
        document.body.innerHTML = '<p class="x">top</p>';
        const doc = document.implementation.createHTMLDocument('frame');
        doc.body.innerHTML = '<section><p class="x">a</p></section><aside><p class="x">b</p></aside>';
        const target = doc.querySelector('aside p')!;
        const selector = buildSelector(target);
        expect(doc.querySelectorAll(selector!)).toHaveLength(1);
        expect(doc.querySelector(selector!)).toBe(target);
    });
});

describe('SELECTED_ELEMENT_EXPRESSION (D12)', () => {
    const select = (el: Element | null): SelectedElement => {
        (globalThis as { $0?: Element | null }).$0 = el;
        try {
            return (0, eval)(SELECTED_ELEMENT_EXPRESSION) as SelectedElement;
        } finally {
            delete (globalThis as { $0?: Element | null }).$0;
        }
    };

    it('a selection in the inspected document is measurable', () => {
        document.body.innerHTML = '<p id="intro">x</p>';
        expect(select(document.getElementById('intro'))).toEqual({ selector: '#intro', inFrame: false });
    });

    it('a selection inside a frame says so: the sweep measures the top document only', () => {
        const doc = document.implementation.createHTMLDocument('frame');
        doc.body.innerHTML = '<p id="inner">x</p>';
        expect(select(doc.getElementById('inner'))).toEqual({ selector: '#inner', inFrame: true });
    });

    it('nothing selected', () => {
        expect(select(null)).toEqual({ selector: null, inFrame: false });
    });
});
