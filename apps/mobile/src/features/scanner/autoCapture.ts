import type { PreviewQuad } from '../../../modules/cardcorpus-runtime/liveQuad';

/** Require sustained, fresh observations rather than a timer firing on a lost card. */
export function createAutoCaptureGate() {
  let anchor: PreviewQuad | null = null;
  let since = 0;
  let last = 0;
  let fired = false;
  function reset() {
    anchor = null;
    since = 0;
    last = 0;
    fired = false;
  }
  return {
    reset,
    /** `captured` holds until the card leaves the frame, so one card is photographed once. */
    observe(
      quad: PreviewQuad | null,
      now: number,
    ): 'searching' | 'steady' | 'capture' | 'captured' {
      if (!quad) {
        reset();
        return 'searching';
      }
      if (fired) return 'captured';
      const moved =
        !anchor ||
        quad.some(
          (point, i) => Math.hypot(point[0] - anchor![i][0], point[1] - anchor![i][1]) > 0.025,
        );
      if (moved || now - last > 450 || now < last) {
        anchor = quad;
        since = now;
      }
      last = now;
      if (now - since >= 200) {
        fired = true;
        return 'capture';
      }
      return 'steady';
    },
  };
}
