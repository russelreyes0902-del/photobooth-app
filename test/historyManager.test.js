import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createHistoryState,
  pushHistorySnapshot,
  undoHistory,
  redoHistory,
  canUndoHistory,
  canRedoHistory,
} from '../src/utils/historyManager.js';

describe('Phase 3 Editor Undo/Redo History Regression Tests', () => {
  it('initializes baseline at index 0 so the VERY FIRST edit can be undone', () => {
    const baseline = { filterId: 'clean-original', filterIntensity: 100 };
    let h = createHistoryState(baseline);

    assert.equal(h.index, 0);
    assert.equal(canUndoHistory(h), false);
    assert.equal(canRedoHistory(h), false);

    // First edit
    h = pushHistorySnapshot(h, { filterId: 'peach-blossom', filterIntensity: 80 });
    assert.equal(h.index, 1);
    assert.equal(canUndoHistory(h), true);

    const undone = undoHistory(h);
    assert.equal(undone.changed, true);
    assert.equal(undone.snapshot.filterId, 'clean-original');
    assert.equal(undone.state.index, 0);
    assert.equal(canRedoHistory(undone.state), true);

    const redone = redoHistory(undone.state);
    assert.equal(redone.changed, true);
    assert.equal(redone.snapshot.filterId, 'peach-blossom');
  });

  it('clears redo branch on new modification after undo and deduplicates identical snapshots', () => {
    let h = createHistoryState({ step: 0 });
    h = pushHistorySnapshot(h, { step: 1 });
    h = pushHistorySnapshot(h, { step: 1 }); // duplicate should be ignored
    assert.equal(h.entries.length, 2);

    h = pushHistorySnapshot(h, { step: 2 });
    assert.equal(h.index, 2);

    const u1 = undoHistory(h);
    assert.equal(u1.snapshot.step, 1);
    assert.equal(canRedoHistory(u1.state), true);

    // Branch off from step 1 -> step 99; step 2 must be discarded
    const branched = pushHistorySnapshot(u1.state, { step: 99 });
    assert.equal(canRedoHistory(branched), false);
    assert.equal(branched.entries.length, 3);
    assert.equal(branched.entries[2].step, 99);
  });

  it('remains bounded and index-consistent across 50 consecutive edits (exceeding maxEntries=25)', () => {
    let h = createHistoryState({ step: 0 }, 25);
    for (let i = 1; i <= 50; i++) {
      h = pushHistorySnapshot(h, { step: i });
      assert.ok(h.entries.length <= 25);
      assert.equal(h.index, h.entries.length - 1);
      assert.equal(h.entries[h.index].step, i);
    }

    // Undo 24 times cleanly back to earliest retained snapshot (step 26)
    let stepsUndone = 0;
    while (canUndoHistory(h)) {
      const res = undoHistory(h);
      assert.equal(res.changed, true);
      h = res.state;
      stepsUndone++;
    }
    assert.equal(stepsUndone, 24);
    assert.equal(h.entries[h.index].step, 26);
  });
});
