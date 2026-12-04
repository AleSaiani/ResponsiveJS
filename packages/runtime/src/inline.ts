/**
 * Inline-style ownership, shared by every construct that writes `el.style`.
 *
 * One slot per element × property holds the value that was there BEFORE any
 * r$ write (the original) and a stack of owners, each with the last value it
 * wrote. The most recent owner is the one on screen; when it lets go, the
 * next one's value comes back, and the original returns only when the last
 * owner is gone — so handles can be disposed in any order.
 *
 * Writes from the top owner are coalesced into one rAF flush per frame.
 */

// ─── write scheduler (rAF-coalesced) ────────────────────────────────────

const writeQueue = new Map<HTMLElement, Map<string, string>>();
let writeScheduled = false;

const schedule: (cb: () => void) => void =
    typeof requestAnimationFrame === 'function'
        ? (cb) => requestAnimationFrame(() => cb())
        : (cb) => queueMicrotask(cb);

function enqueueWrite(el: HTMLElement, prop: string, value: string): void {
    let props = writeQueue.get(el);
    if (!props) {
        props = new Map();
        writeQueue.set(el, props);
    }
    props.set(prop, value);
    if (!writeScheduled) {
        writeScheduled = true;
        schedule(() => {
            if (writeScheduled) flush();
        });
    }
}

function cancelWrite(el: HTMLElement, prop: string): void {
    const props = writeQueue.get(el);
    if (!props) return;
    props.delete(prop);
    if (props.size === 0) writeQueue.delete(el);
}

/** Synchronously drain the pending style writes (tests and imperative code). */
export function flush(): void {
    writeScheduled = false;
    for (const [el, props] of writeQueue) {
        for (const [prop, value] of props) {
            el.style.setProperty(prop, value);
        }
    }
    writeQueue.clear();
}

// ─── ownership registry ─────────────────────────────────────────────────

interface Slot {
    original: string;
    /** Insertion order is the stack: the last key is the owner on screen. */
    owners: Map<symbol, string>;
}

const slots = new WeakMap<HTMLElement, Map<string, Slot>>();

/** A writer identity: one per handle, so its writes and its release match. */
export type InlineOwner = symbol;

export function inlineOwner(label: string): InlineOwner {
    return Symbol(label);
}

function topOwner(slot: Slot): symbol | undefined {
    let last: symbol | undefined;
    for (const key of slot.owners.keys()) last = key;
    return last;
}

/**
 * Write `value` to `prop` on behalf of `owner`. The first write of an owner
 * claims the property (pushing it on the stack, recording the original if it
 * is the first owner at all). Only the owner on top reaches the element.
 * `immediate` writes synchronously instead of in the next frame.
 */
export function writeInline(el: HTMLElement, prop: string, owner: InlineOwner, value: string, immediate = false): void {
    let byProp = slots.get(el);
    if (!byProp) {
        byProp = new Map();
        slots.set(el, byProp);
    }
    let slot = byProp.get(prop);
    if (!slot) {
        slot = { original: el.style.getPropertyValue(prop), owners: new Map() };
        byProp.set(prop, slot);
    }
    slot.owners.set(owner, value);
    if (topOwner(slot) !== owner) return;
    if (immediate) {
        cancelWrite(el, prop);
        el.style.setProperty(prop, value);
    } else {
        enqueueWrite(el, prop, value);
    }
}

/** Does `owner` hold `prop` on `el`? */
export function ownsInline(el: HTMLElement, prop: string, owner: InlineOwner): boolean {
    return slots.get(el)?.get(prop)?.owners.has(owner) ?? false;
}

/**
 * `owner` lets go of `prop`. If it was on screen, the next owner's last value
 * replaces it synchronously; with no owner left, the original comes back.
 */
export function releaseInline(el: HTMLElement, prop: string, owner: InlineOwner): void {
    const byProp = slots.get(el);
    const slot = byProp?.get(prop);
    if (!slot || !slot.owners.has(owner)) return;
    const wasTop = topOwner(slot) === owner;
    slot.owners.delete(owner);
    if (!wasTop) return;
    cancelWrite(el, prop);
    const next = topOwner(slot);
    if (next !== undefined) {
        el.style.setProperty(prop, slot.owners.get(next)!);
        return;
    }
    if (slot.original) el.style.setProperty(prop, slot.original);
    else el.style.removeProperty(prop);
    byProp!.delete(prop);
    if (byProp!.size === 0) slots.delete(el);
}
