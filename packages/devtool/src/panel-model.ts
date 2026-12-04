/**
 * The panel's decisions, pure of chrome.* and of the DOM: what the widths
 * field means, what a report is worth showing as, which page the pins belong
 * to, and when an operation may run or report. panel.ts only wires them.
 */

/** The widths field, read strictly: what could not be read is reported. */
export function parseWidths(text: string): { widths: number[]; invalid: string[] } {
    const widths = new Set<number>();
    const invalid: string[] = [];
    for (const raw of text.split(',')) {
        const entry = raw.trim();
        if (entry === '') continue;
        const n = Number(entry);
        if (Number.isFinite(n) && n > 0) widths.add(n);
        else invalid.push(entry);
    }
    return { widths: [...widths].sort((a, b) => a - b), invalid };
}

/** A report that checked nothing has no verdict to show. */
export function verdictLabel(report: { pass: boolean; total: number }): { text: string; cls: 'pass' | 'fail' } {
    if (report.total === 0) return { text: 'NOTHING MEASURED', cls: 'fail' };
    return report.pass ? { text: 'PASS', cls: 'pass' } : { text: 'FAIL', cls: 'fail' };
}

/** What the panel reads of the inspected page's location. */
export interface PageLocation {
    protocol: string;
    origin: string;
    pathname: string;
}

/** The location expression whose result pageKeyOf reads. */
export const PAGE_LOCATION_EXPRESSION =
    '({ protocol: location.protocol, origin: location.origin, pathname: location.pathname })';

/**
 * Pins belong to a PAGE: a contract verifies one URL. A file:// page has the
 * opaque origin "null" but a real path; any other opaque origin (data:,
 * about:) has nothing stable to key on, so nothing is persisted for it.
 */
export function pageKeyOf(loc: PageLocation): string {
    if (loc.protocol === 'file:') return `file://${loc.pathname}`;
    if (loc.origin === 'null' || loc.origin === '') return '';
    return `${loc.origin}${loc.pathname}`;
}

/** A contract's name, from the page key; never throws. */
export function contractName(pageKey: string): string {
    if (!URL.canParse(pageKey)) return 'recorded';
    const url = new URL(pageKey);
    const path = url.pathname.replace(/\/$/, '');
    if (!url.host) return path.split('/').pop() || 'recorded';
    return `${url.host}${path}`;
}

export type OpOutcome<T> = { status: 'done'; value: T } | { status: 'busy'; running: string } | { status: 'stale' };

/**
 * One measuring operation at a time — they share the page, its emulated
 * viewport and the debugger — and none reports about a page the user has
 * navigated away from: its result is discarded as stale.
 */
export class Ops {
    private generation = 0;
    private running: string | null = null;

    get busy(): string | null {
        return this.running;
    }

    /** The inspected page navigated: whatever is in flight is about the old one. */
    navigated(): void {
        this.generation++;
    }

    async run<T>(name: string, work: () => Promise<T>): Promise<OpOutcome<T>> {
        if (this.running) return { status: 'busy', running: this.running };
        this.running = name;
        const started = this.generation;
        try {
            const value = await work();
            return started === this.generation ? { status: 'done', value } : { status: 'stale' };
        } finally {
            this.running = null;
        }
    }
}
