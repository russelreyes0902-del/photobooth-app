/**
 * Synchronous, monotonic generation-token controller for asynchronous camera capture loops.
 * Prevents the classic shared-boolean race condition where cancelling session A and
 * immediately starting session B sets `aborted = false`, allowing session A to resume.
 */
export class CaptureSessionController {
  constructor() {
    this._latestId = 0;
    this._activeId = null;
    this._activeKind = null; // 'burst' | 'retake' | null
  }

  /**
   * Attempts to begin a new capture session.
   * Returns `{ acquired: true, sessionId }` or `{ acquired: false, reason }` if another session holds the lock.
   */
  begin(kind = 'burst') {
    if (this._activeId !== null) {
      return {
        acquired: false,
        sessionId: null,
        reason: `Cannot start ${kind}: a ${this._activeKind} session is currently active.`,
      };
    }
    this._latestId += 1;
    this._activeId = this._latestId;
    this._activeKind = kind;
    return { acquired: true, sessionId: this._activeId };
  }

  /**
   * Checks whether `sessionId` is still the current, uncancelled active session.
   */
  isCurrent(sessionId) {
    return sessionId !== null && this._activeId === sessionId;
  }

  /**
   * Cancels any active session by advancing the token and releasing the lock.
   * Any in-flight async loop holding an older sessionId will fail `isCurrent(oldId)`.
   */
  cancel() {
    const cancelledId = this._activeId;
    this._latestId += 1;
    this._activeId = null;
    this._activeKind = null;
    return cancelledId;
  }

  /**
   * Releases the session lock ONLY if `sessionId` is still the owner (prevents an aborted
   * older session's `finally` block from releasing a newer session's lock!).
   */
  finish(sessionId) {
    if (this._activeId === sessionId) {
      this._activeId = null;
      this._activeKind = null;
      return true;
    }
    return false;
  }

  isBusy() {
    return this._activeId !== null;
  }

  getActiveKind() {
    return this._activeKind;
  }
}

/**
 * Counts actual valid, non-null photographs in a slot array.
 */
export function countCapturedPhotos(photos = []) {
  if (!Array.isArray(photos)) return 0;
  return photos.filter((p) => p && (p.dataUrl || p.blob || p.img) && !p.isMissingMedia).length;
}
