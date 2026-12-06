import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CaptureSessionController, countCapturedPhotos } from '../src/utils/captureSession.js';

describe('Phase 2 Camera Capture Session & Cancellation Regression Tests', () => {
  it('survives 100 rapid start/cancel cycles without allowing cancelled sessions to resume or steal locks', async () => {
    const controller = new CaptureSessionController();
    const leakedUpdates = [];

    for (let i = 0; i < 100; i++) {
      const { acquired, sessionId } = controller.begin('burst');
      assert.equal(acquired, true);
      assert.equal(controller.isCurrent(sessionId), true);

      // Cancel session i
      controller.cancel();
      assert.equal(controller.isCurrent(sessionId), false);
      assert.equal(controller.isBusy(), false);

      // Immediately start next session i+1
      const next = controller.begin('burst');
      assert.equal(next.acquired, true);

      // Old session i cannot pass isCurrent or release new session's lock
      if (controller.isCurrent(sessionId)) {
        leakedUpdates.push(sessionId);
      }
      const releasedWrongly = controller.finish(sessionId);
      assert.equal(releasedWrongly, false);
      assert.equal(controller.isCurrent(next.sessionId), true);

      // Cleanly finish new session
      assert.equal(controller.finish(next.sessionId), true);
    }

    assert.equal(leakedUpdates.length, 0);
  });

  it('prevents concurrent retake or duplicate burst sessions while one session holds the lock', () => {
    const controller = new CaptureSessionController();

    const burst = controller.begin('burst');
    assert.equal(burst.acquired, true);

    const concurrentBurst = controller.begin('burst');
    assert.equal(concurrentBurst.acquired, false);

    const concurrentRetake = controller.begin('retake');
    assert.equal(concurrentRetake.acquired, false);

    controller.finish(burst.sessionId);
    const retakeAfter = controller.begin('retake');
    assert.equal(retakeAfter.acquired, true);
  });

  it('countCapturedPhotos accurately counts only valid non-null, non-missing slots', () => {
    assert.equal(countCapturedPhotos([]), 0);
    assert.equal(countCapturedPhotos([null, null, null, null]), 0);
    assert.equal(
      countCapturedPhotos([
        { id: '1', dataUrl: 'blob:ok' },
        null,
        { id: '3', dataUrl: null, isMissingMedia: true },
        { id: '4', blob: { size: 120 } },
      ]),
      2
    );
  });
});
