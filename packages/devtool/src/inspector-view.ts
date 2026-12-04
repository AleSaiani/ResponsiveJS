/// <reference types="chrome" />
/**
 * The element inspector's view: waiting for a pick on the page, and one
 * card per measured property — a curve for numbers, a discrete track for
 * the rest. Pinning a curve is handed back to the caller.
 */

import type { SnapshotStore } from '@responsivejs/core/types';
import { curveOf } from './engine.js';
import { evalInPage } from './devtools-io.js';
import { curveCard, discreteCard, el } from './cards.js';
import { toTrack } from './props.js';
import { PICKER_INSTALL_EXPRESSION, PICKER_POLL_EXPRESSION, PICKER_CANCEL_EXPRESSION, type PickState } from './picker.js';
import type { RecordedBaseline } from './recorder.js';

const MEASURABLE = ['fontSize', 'width', 'height', 'x', 'y'] as const;

/** Wait for a click on the page; null when cancelled or timed out (picker disarmed). */
export async function waitForPick(status: (text: string) => void): Promise<string | null> {
    await evalInPage(PICKER_INSTALL_EXPRESSION);
    status('🖱 click an element ON THE PAGE to measure it (Esc cancels)…');
    const deadline = Date.now() + 60_000;
    for (;;) {
        await new Promise((r) => setTimeout(r, 250));
        const pick = await evalInPage<PickState>(PICKER_POLL_EXPRESSION);
        if (pick.state === 'picked' && pick.selector) return pick.selector;
        if (pick.state === 'cancelled') {
            status('pick cancelled');
            return null;
        }
        if (Date.now() > deadline) {
            await evalInPage(PICKER_CANCEL_EXPRESSION);
            status('pick timed out — the picker is disarmed');
            return null;
        }
    }
}

export function renderElementProps(
    grid: HTMLElement,
    selector: string,
    inspection: { store: SnapshotStore; extra: Map<string, Map<number, string>> },
    onPin: (pin: RecordedBaseline) => void,
): void {
    grid.innerHTML = '';
    let rendered = 0;

    for (const prop of MEASURABLE) {
        const curve = curveOf(inspection.store, selector, prop);
        if (curve.size === 0) continue;
        rendered++;
        grid.append(curveCard(prop, curve, () => onPin({ selector, prop, curve: [...curve.entries()] })));
    }

    for (const [prop, values] of inspection.extra) {
        if (values.size === 0) continue;
        rendered++;
        const track = toTrack(values);
        grid.append(track.kind === 'curve' ? curveCard(prop, track.curve) : discreteCard(prop, track.values));
    }

    if (rendered === 0) {
        grid.append(el('div', 'hint', `nothing measured for "${selector}" — does it match an element?`));
    }
}
