/** The state every constraint function reads and appends to: one per Asserter. */

import type { SnapshotStore, Violation } from '@responsivejs/core/types';
import type { StoreQuery } from '@responsivejs/core/snapshot';

export interface AssertContext {
    readonly store: SnapshotStore;
    readonly query: StoreQuery;
    violations: Violation[];
    /** Checks performed, failed or not: the report's total. */
    checks: number;
}
