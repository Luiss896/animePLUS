/** Samples kept: about half a minute, so a clock correction by Windows is picked up. */
const SAMPLE_COUNT = 8;

/**
 * Wall-clock time that never jumps. `Date.now()` does, whenever Windows corrects the
 * clock, and a jump would look like everybody drifting at once.
 */
export function partyNow(): number {
  return performance.timeOrigin + performance.now();
}

/**
 * Learns how far the host's clock is from ours.
 *
 * Two home computers easily disagree by a second or more. Positions are sent with the
 * host's time, so without this the difference between the clocks became a difference
 * in the picture.
 *
 * Each ping gives one estimate, wrong by at most half its round trip. The quickest
 * recent one is therefore the best, and a slow one does no harm.
 */
export class HostClock {
  private samples: Array<{ roundTrip: number; offset: number }> = [];

  addSample(sentAt: number, hostTime: number, receivedAt: number): void {
    const roundTrip = receivedAt - sentAt;
    if (roundTrip < 0) return;
    this.samples.push({ roundTrip, offset: hostTime - (sentAt + receivedAt) / 2 });
    if (this.samples.length > SAMPLE_COUNT) this.samples.shift();
  }

  get isReady(): boolean {
    return this.samples.length > 0;
  }

  /** The host's time right now. */
  now(): number {
    const best = this.samples.reduce<{ roundTrip: number; offset: number } | null>(
      (a, b) => (a && a.roundTrip <= b.roundTrip ? a : b),
      null
    );
    return partyNow() + (best?.offset ?? 0);
  }
}
