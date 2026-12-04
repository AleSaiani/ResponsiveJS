// @vitest-environment happy-dom
/**
 * The adapter's whole job is the lifecycle: apply on mount, update on
 * change, dispose on unmount. So that is what these test — against a real
 * React renderer, not a mock.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { StrictMode, useEffect, useRef, useState, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { r$, manifest } from '@responsivejs/runtime';
import { __resetProvenance } from '@responsivejs/runtime/provenance';
import { __resetViewportHub } from '@responsivejs/runtime/viewport';
import { __resetConfig, configure } from '@responsivejs/runtime/config';
import { useResponsive, useGeometry, useViewportWidth, useBreakpoint, useScope } from '../src/index.js';
import { installMatchMediaStub } from '../../runtime/tests/helpers.js';

let container: HTMLElement;
let root: Root;

beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    document.body.innerHTML = '';
    document.head.querySelectorAll('style[data-responsivejs]').forEach((s) => s.remove());
    configure({ breakpoints: [320, 1280] });
    (window as { innerWidth: number }).innerWidth = 320;
    __resetProvenance();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    __resetProvenance();
    __resetViewportHub();
    __resetConfig();
});

describe('useResponsive', () => {
    function Card({ size }: { size: number }) {
        const ref = useRef<HTMLDivElement>(null);
        useResponsive(ref, { fontSize: r$.fluid(size, size * 2, { curve: 'exponential' }) }, [size]);
        return <div ref={ref} className="card" />;
    }

    it('applies on mount and disposes on unmount', () => {
        act(() => root.render(<Card size={10} />));
        r$.flush();
        const el = container.querySelector<HTMLElement>('.card')!;
        expect(el.style.getPropertyValue('font-size')).toBe('10px');
        expect(manifest()).toHaveLength(1);

        act(() => root.render(<></>));
        expect(manifest()).toHaveLength(0); // the construct released with the component
    });

    it('updates the live handle when the declaration changes', () => {
        act(() => root.render(<Card size={10} />));
        r$.flush();
        act(() => root.render(<Card size={30} />));
        r$.flush();
        expect(container.querySelector<HTMLElement>('.card')!.style.getPropertyValue('font-size')).toBe('30px');
        expect(manifest()).toHaveLength(1); // updated, not stacked
    });

    it('survives StrictMode double-invocation without leaking constructs', () => {
        act(() => root.render(<StrictMode><Card size={12} /></StrictMode>));
        r$.flush();
        expect(manifest()).toHaveLength(1);
    });
});

describe('useGeometry', () => {
    it('mirrors measured facts into attributes and cleans up', () => {
        function Nav() {
            const ref = useRef<HTMLElement>(null);
            useGeometry(ref, { wrapped: r$.whenWraps });
            return <nav ref={ref} className="nav" />;
        }
        act(() => root.render(<Nav />));
        expect(manifest().some((e) => e.construct === 'geometry')).toBe(true);
        act(() => root.render(<></>));
        expect(manifest()).toHaveLength(0);
    });
});

describe('reactive readers', () => {
    it('useViewportWidth tracks the hub', async () => {
        function Probe() {
            return <span className="w">{useViewportWidth()}</span>;
        }
        act(() => root.render(<Probe />));
        expect(container.querySelector('.w')!.textContent).toBe('320');

        // the signal notifies on a microtask — await the act, don't assume sync
        await act(async () => {
            (window as { innerWidth: number }).innerWidth = 900;
            window.dispatchEvent(new Event('resize'));
            await Promise.resolve();
        });
        expect(container.querySelector('.w')!.textContent).toBe('900');
    });

    it('useBreakpoint holds one media-query listener while mounted and none after', () => {
        const mm = installMatchMediaStub(320);
        try {
            function Probe() {
                return <span className="bp">{String(useBreakpoint(768))}</span>;
            }
            act(() => root.render(<Probe />));
            expect(container.querySelector('.bp')!.textContent).toBe('false');
            expect(mm.listenerCount(QUERY_768)).toBe(1);
            act(() => root.render(<></>));
            expect(mm.listenerCount(QUERY_768)).toBe(0);
        } finally {
            mm.uninstall();
        }
    });
});

const QUERY_768 = '(min-width: 768px)';

describe('the lifecycle matrix (A2, A13)', () => {
    it('StrictMode: useBreakpoint still follows the viewport, with one listener', async () => {
        const mm = installMatchMediaStub(320);
        try {
            function Probe() {
                return <span className="bp">{String(useBreakpoint(768))}</span>;
            }
            act(() => root.render(<StrictMode><Probe /></StrictMode>));
            expect(mm.listenerCount(QUERY_768)).toBe(1);
            // the signal notifies on a microtask
            await act(async () => {
                mm.setWidth(1024);
                await Promise.resolve();
            });
            expect(container.querySelector('.bp')!.textContent).toBe('true');
            act(() => root.render(<></>));
            expect(mm.listenerCount(QUERY_768)).toBe(0);
        } finally {
            mm.uninstall();
        }
    });

    it('StrictMode: useScope accepts handles after the simulated remount, and releases them', () => {
        function Card() {
            const s = useScope();
            const ref = useRef<HTMLDivElement>(null);
            useEffect(() => {
                s.add(r$(ref.current!, { padding: r$.fluid(4, 8, { curve: 'exponential' }) }));
            }, [s]);
            return <div ref={ref} className="scoped" />;
        }
        expect(() => act(() => root.render(<StrictMode><Card /></StrictMode>))).not.toThrow();
        expect(manifest()).toHaveLength(1);
        act(() => root.render(<></>));
        expect(manifest()).toHaveLength(0);
    });

    it('late mount: an element that appears after the first render gets the map', () => {
        function Late({ show }: { show: boolean }) {
            const ref = useRef<HTMLDivElement>(null);
            useResponsive(ref, { fontSize: r$.fluid(10, 20, { curve: 'exponential' }) });
            return show ? <div ref={ref} className="late" /> : null;
        }
        act(() => root.render(<Late show={false} />));
        expect(manifest()).toHaveLength(0);
        act(() => root.render(<Late show />));
        r$.flush();
        expect(container.querySelector<HTMLElement>('.late')!.style.getPropertyValue('font-size')).toBe('10px');
        expect(manifest()).toHaveLength(1);
    });

    it('element swap (a new key): the new element is styled, the old one released', () => {
        function Swap({ k }: { k: string }) {
            const ref = useRef<HTMLDivElement>(null);
            useResponsive(ref, { fontSize: r$.fluid(10, 20, { curve: 'exponential' }) });
            return <div key={k} ref={ref} className={k} />;
        }
        act(() => root.render(<Swap k="a" />));
        r$.flush();
        act(() => root.render(<Swap k="b" />));
        r$.flush();
        expect(container.querySelector<HTMLElement>('.b')!.style.getPropertyValue('font-size')).toBe('10px');
        expect(manifest()).toHaveLength(1);
    });

    it('useGeometry follows a late element too', () => {
        function Nav({ show }: { show: boolean }) {
            const ref = useRef<HTMLElement>(null);
            useGeometry(ref, { wrapped: r$.whenWraps });
            return show ? <nav ref={ref} /> : null;
        }
        act(() => root.render(<Nav show={false} />));
        act(() => root.render(<Nav show />));
        expect(manifest().filter((e) => e.construct === 'geometry')).toHaveLength(1);
        act(() => root.render(<></>));
        expect(manifest()).toHaveLength(0);
    });
});

describe('state changes that keep the same element', () => {
    it('a re-render without dep changes does not recreate the construct', () => {
        function Counter() {
            const [n, setN] = useState(0);
            const ref = useRef<HTMLDivElement>(null);
            useResponsive(ref, { padding: r$.fluid(4, 8, { curve: 'exponential' }) }, []);
            return <div ref={ref} className="c" onClick={() => setN(n + 1)}>{n}</div>;
        }
        act(() => root.render(<Counter />));
        const before = manifest()[0].id;
        act(() => container.querySelector<HTMLElement>('.c')!.click());
        expect(manifest()).toHaveLength(1);
        expect(manifest()[0].id).toBe(before); // same construct, not re-created
    });
});
