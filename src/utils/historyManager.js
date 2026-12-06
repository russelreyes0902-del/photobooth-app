/**
 * Pure Bounded Undo/Redo History Engine for RetroBooth Studio Editor.
 * Ensures baseline snapshots are always recorded at index 0, forward history clears on branch,
 * and index never drifts out of bounds past the maximum capacity limit.
 */

export const MAX_HISTORY_ENTRIES = 35;

function cloneSnapshot(state) {
  return JSON.parse(JSON.stringify(state));
}

export function createHistoryState(initialSnapshot, maxEntries = MAX_HISTORY_ENTRIES) {
  const baseline = cloneSnapshot(initialSnapshot);
  return {
    entries: [baseline],
    index: 0,
    maxEntries: Math.max(2, maxEntries),
  };
}

export function pushHistorySnapshot(historyState, nextSnapshot) {
  if (!historyState || !Array.isArray(historyState.entries) || historyState.entries.length === 0) {
    return createHistoryState(nextSnapshot);
  }

  const candidate = cloneSnapshot(nextSnapshot);
  const currentEntry = historyState.entries[historyState.index];

  // Skip exact duplicate snapshots
  if (currentEntry && JSON.stringify(currentEntry) === JSON.stringify(candidate)) {
    return historyState;
  }

  // Discard redo branch beyond current index
  const truncated = historyState.entries.slice(0, historyState.index + 1);
  truncated.push(candidate);

  const max = historyState.maxEntries || MAX_HISTORY_ENTRIES;
  const bounded = truncated.length > max ? truncated.slice(truncated.length - max) : truncated;

  return {
    ...historyState,
    entries: bounded,
    index: bounded.length - 1,
  };
}

export function canUndoHistory(historyState) {
  return Boolean(historyState && historyState.index > 0);
}

export function canRedoHistory(historyState) {
  return Boolean(
    historyState &&
    Array.isArray(historyState.entries) &&
    historyState.index < historyState.entries.length - 1
  );
}

export function undoHistory(historyState) {
  if (!canUndoHistory(historyState)) {
    return { state: historyState, snapshot: null, changed: false };
  }
  const nextIndex = historyState.index - 1;
  return {
    state: {
      ...historyState,
      index: nextIndex,
    },
    snapshot: cloneSnapshot(historyState.entries[nextIndex]),
    changed: true,
  };
}

export function redoHistory(historyState) {
  if (!canRedoHistory(historyState)) {
    return { state: historyState, snapshot: null, changed: false };
  }
  const nextIndex = historyState.index + 1;
  return {
    state: {
      ...historyState,
      index: nextIndex,
    },
    snapshot: cloneSnapshot(historyState.entries[nextIndex]),
    changed: true,
  };
}
