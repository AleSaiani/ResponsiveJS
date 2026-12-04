/**
 * Wire format — the serialization boundary of measurements.
 *
 * ViewportSnapshot/SnapshotStore carry `Map`s, which do not survive
 * page.evaluate / CDP Runtime.evaluate (returnByValue) / JSON.stringify.
 * The wire types are the arrays-of-entries mirror; hydrate/dehydrate live
 * here and nowhere else.
 */

import type { ElementSnapshot, ViewportSnapshot, ChildRelation, SnapshotStore, SweepAxis, ProvenanceEntry } from '@responsivejs/core/types';
import { fromDOMRect, type Rect } from '@responsivejs/core/rect';

export interface RawRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** `max-width: none` is Infinity in memory; JSON (and CDP returnByValue,
 *  and text transports) turn it into null on the way. */
type WireStyles = Omit<ElementSnapshot['styles'], 'maxWidth' | 'maxHeight'> & {
    maxWidth: number | null;
    maxHeight: number | null;
};

export interface ElementSnapshotWire {
    selector: string;
    index: number;
    rect: RawRect;
    styles: WireStyles;
    computed: ElementSnapshot['computed'];
}

/** Restore what JSON lost: an unbounded max size is Infinity again. */
function hydrateStyles(styles: WireStyles): ElementSnapshot['styles'] {
    return {
        ...styles,
        maxWidth: styles.maxWidth ?? Infinity,
        maxHeight: styles.maxHeight ?? Infinity,
    };
}

export interface ChildRelationWire {
    parentSelector: string;
    parentRect: RawRect;
    childRects: RawRect[];
}

export interface ViewportSnapshotWire {
    width: number;
    height: number;
    scrollY?: number;
    /** documentElement.scrollWidth: the page's own horizontal reach. An element
     *  whose BOX fits can still push the document wider (a nowrap block, a
     *  fixed-width table), and that is the overflow users actually notice. */
    pageScrollWidth?: number;
    timestamp: number;
    elements: [selector: string, snapshots: ElementSnapshotWire[]][];
    childRelations: [selector: string, relations: ChildRelationWire[]][];
    /** Runtime provenance manifest (window.__rjs_manifest), when present. */
    manifest?: ProvenanceEntry[];
}

export interface SerializedStore {
    /** Shape of this JSON. Absent in stores written before 1.0, which had the same shape. */
    formatVersion?: 1;
    /** The axis `widths` lie on. Absent: 'viewport'. */
    axis?: SweepAxis;
    widths: number[];
    selectors: string[];
    snapshots: [width: number, snapshot: ViewportSnapshotWire][];
    /** Runtime provenance manifest of the measured page, when it runs the runtime. */
    manifest?: ProvenanceEntry[];
}

/** Rebuild the derived Rect fields (right/bottom/center/area) from a raw rect. */
export function expandRect(r: RawRect): Rect {
    return fromDOMRect(r);
}

/** Hydrate a wire snapshot into the full in-memory ViewportSnapshot. */
export function fromWire(wire: ViewportSnapshotWire): ViewportSnapshot {
    const elements = new Map<string, ElementSnapshot[]>();
    for (const [selector, snaps] of wire.elements) {
        elements.set(
            selector,
            snaps.map((s) => ({
                selector: s.selector,
                index: s.index,
                rect: expandRect(s.rect),
                styles: hydrateStyles(s.styles),
                computed: s.computed,
            })),
        );
    }

    const childRelations = new Map<string, ChildRelation[]>();
    for (const [selector, relations] of wire.childRelations) {
        childRelations.set(
            selector,
            relations.map((r) => ({
                parentSelector: r.parentSelector,
                parentRect: expandRect(r.parentRect),
                childRects: r.childRects.map(expandRect),
            })),
        );
    }

    return {
        width: wire.width,
        height: wire.height,
        ...(wire.scrollY !== undefined ? { scrollY: wire.scrollY } : {}),
        ...(wire.pageScrollWidth !== undefined ? { pageScrollWidth: wire.pageScrollWidth } : {}),
        ...(wire.manifest ? { manifest: wire.manifest } : {}),
        elements,
        childRelations,
        timestamp: wire.timestamp,
    };
}

/** Dehydrate a snapshot back to the wire shape (JSON transport of stores). */
export function toWire(snapshot: ViewportSnapshot): ViewportSnapshotWire {
    const trim = (r: Rect): RawRect => ({ x: r.x, y: r.y, width: r.width, height: r.height });
    return {
        width: snapshot.width,
        height: snapshot.height,
        ...(snapshot.scrollY !== undefined ? { scrollY: snapshot.scrollY } : {}),
        ...(snapshot.pageScrollWidth !== undefined ? { pageScrollWidth: snapshot.pageScrollWidth } : {}),
        ...(snapshot.manifest ? { manifest: snapshot.manifest } : {}),
        timestamp: snapshot.timestamp,
        elements: [...snapshot.elements].map(([sel, snaps]) => [
            sel,
            snaps.map((s) => ({
                selector: s.selector,
                index: s.index,
                rect: trim(s.rect),
                styles: s.styles,
                computed: s.computed,
            })),
        ]),
        childRelations: [...snapshot.childRelations].map(([sel, relations]) => [
            sel,
            relations.map((r) => ({
                parentSelector: r.parentSelector,
                parentRect: trim(r.parentRect),
                childRects: r.childRects.map(trim),
            })),
        ]),
    };
}

/** Serialize a SnapshotStore to a JSON-safe object. */
export function storeToJSON(store: SnapshotStore): SerializedStore {
    return {
        formatVersion: 1,
        ...(store.axis ? { axis: store.axis } : {}),
        widths: [...store.widths],
        selectors: [...store.selectors],
        snapshots: [...store.snapshots].map(([w, snap]) => [w, toWire(snap)]),
        ...(store.manifest ? { manifest: store.manifest } : {}),
    };
}

/** Rebuild a SnapshotStore from its serialized form. */
export function storeFromJSON(json: SerializedStore): SnapshotStore {
    // the shape, not every field: enough that a wrong file fails here, by name
    const malformed = (what: string): Error => new Error(`r$: not a serialized store — ${what}`);
    if (typeof json !== 'object' || json === null) throw malformed('expected an object');
    if (!Array.isArray(json.widths)) throw malformed('widths must be an array');
    if (!Array.isArray(json.selectors)) throw malformed('selectors must be an array');
    if (!Array.isArray(json.snapshots)) throw malformed('snapshots must be an array of [width, snapshot] pairs');
    json.snapshots.forEach((entry, i) => {
        const ok = Array.isArray(entry) && typeof entry[0] === 'number' && typeof entry[1] === 'object' && entry[1] !== null;
        if (!ok) throw malformed(`snapshots[${i}] must be a [width, snapshot] pair`);
    });
    const version: unknown = json.formatVersion;
    if (version !== undefined && version !== 1) {
        throw new Error(`r$: serialized store has formatVersion ${String(version)} — this version of r$ reads formatVersion 1`);
    }
    return {
        ...(json.axis ? { axis: json.axis } : {}),
        widths: [...json.widths],
        selectors: [...json.selectors],
        snapshots: new Map(json.snapshots.map(([w, wire]) => [w, fromWire(wire)])),
        ...(json.manifest ? { manifest: json.manifest } : {}),
    };
}
