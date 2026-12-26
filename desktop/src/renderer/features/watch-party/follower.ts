/** Where the guest's player should be at this moment. */
export interface PlaybackTarget {
  playing: boolean;
  /** Seconds, already projected to now. */
  position: number;
  rate: number;
  /** Above zero when everybody is about to start together. */
  startsInMs: number;
}

/** Two pictures this close look simultaneous, also to people on a call. */
const SETTLED_S = 0.04;
/** Correction starts here, above {@link SETTLED_S} so that it does not flicker on and off. */
const CORRECT_ABOVE_S = 0.08;
/** Beyond this, catching up by speed would take too long and a jump is better. */
const JUMP_ABOVE_S = 1;
/** Largest change of speed. The browser keeps the pitch, so it goes unnoticed. */
const MAX_SPEED_CHANGE = 0.1;
/** Speed change per second of difference. */
const SPEED_GAIN = 0.4;
/** Time for a jump to load before judging where it landed. */
const JUMP_COOLDOWN_MS = 3000;
const MAX_JUMP_LEAD_S = 4;
/** A paused picture is aligned to this. */
const PAUSED_TOLERANCE_S = 0.1;
/** The last moments of an episode are left alone, so it can end normally. */
const ENDING_S = 1;

/**
 * Keeps one `<video>` on the host's timeline.
 *
 * Called several times a second with where the host is now, so it never depends on a
 * single message having arrived. Small differences are absorbed by playing slightly
 * faster or slower; only large ones cause a visible jump.
 */
export class PlaybackFollower {
  private lastJumpAt = -Infinity;
  private judgeJump = false;
  /** How long a jump takes to load here, learned from where earlier ones landed. */
  private jumpLead = 0.3;
  private isCorrecting = false;
  private startTimer: ReturnType<typeof setTimeout> | undefined;

  /** Returns the difference in seconds, positive when ahead, or null when unknown. */
  follow(video: HTMLVideoElement, target: PlaybackTarget): number | null {
    clearTimeout(this.startTimer);
    if (video.readyState < 1 || video.seeking) return null;
    const hasEnd = Number.isFinite(video.duration);
    if (hasEnd && target.position >= video.duration - ENDING_S) {
      video.playbackRate = target.rate;
      return null;
    }

    if (!target.playing || target.startsInMs > 0) {
      this.holdAt(video, target.position);
      if (target.playing) {
        this.startTimer = setTimeout(() => this.play(video), target.startsInMs);
      }
      return null;
    }

    const drift = video.currentTime - target.position;
    if (video.paused) {
      if (Math.abs(drift) > JUMP_ABOVE_S) this.jump(video, target.position);
      this.play(video);
      return drift;
    }
    // Waiting for data: any correction now would only throw away what is loading.
    if (video.readyState < 3) return drift;

    const now = performance.now();
    if (this.judgeJump && now - this.lastJumpAt > 500) {
      this.judgeJump = false;
      this.jumpLead = Math.min(MAX_JUMP_LEAD_S, Math.max(0, this.jumpLead - drift));
    }

    const distance = Math.abs(drift);
    if (distance > JUMP_ABOVE_S && now - this.lastJumpAt > JUMP_COOLDOWN_MS) {
      this.jump(video, target.position + this.jumpLead * target.rate);
      return drift;
    }
    if (distance > CORRECT_ABOVE_S) this.isCorrecting = true;
    else if (distance < SETTLED_S) this.isCorrecting = false;

    const change = this.isCorrecting
      ? Math.max(-MAX_SPEED_CHANGE, Math.min(MAX_SPEED_CHANGE, -drift * SPEED_GAIN))
      : 0;
    const rate = target.rate * (1 + change);
    if (Math.abs(video.playbackRate - rate) > 0.001) video.playbackRate = rate;
    return drift;
  }

  /** Stopped, on the host's frame. */
  holdAt(video: HTMLVideoElement, position: number, tolerance = PAUSED_TOLERANCE_S): void {
    clearTimeout(this.startTimer);
    if (!video.paused) video.pause();
    if (video.readyState < 1 || video.seeking) return;
    if (Math.abs(video.currentTime - position) > tolerance) video.currentTime = position;
  }

  /** Hands the player back to its user. */
  release(video: HTMLVideoElement | null): void {
    clearTimeout(this.startTimer);
    this.isCorrecting = false;
    if (video) video.playbackRate = 1;
  }

  private jump(video: HTMLVideoElement, position: number): void {
    video.currentTime = position;
    this.lastJumpAt = performance.now();
    this.judgeJump = true;
    this.isCorrecting = false;
  }

  private play(video: HTMLVideoElement): void {
    // Refused only when the element is being replaced; the next call tries again.
    void video.play().catch(() => undefined);
  }
}
