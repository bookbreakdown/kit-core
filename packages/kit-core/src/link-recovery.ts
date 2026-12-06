/**
 * Media link recovery (Sentio 505; one canonical implementation, owner 2026-12-05 / mf_340).
 *
 * Media links are disposable: a link can expire, rotate or be revoked while a listener is paused, seeking or
 * mid-chapter. Every player (the kit's PlayerProvider on native and Expo web, the browser hosts' player) asks its app for
 * a fresh link, re-checks access, and resumes the same recording at the same place with the same speed and queue. This
 * module is that behaviour's single home: the renewal budget, the stale-result guard, the resume place, the recording
 * identity rule and the access-refusal rule. It has no engine, DOM or React: a player supplies the engine calls and the
 * app's renewal request; it never re-decides any of these rules itself (openshelf ArchitectureCheck enforces that).
 */

/** The renewal budget, shared by every player. */
export const LINK_RECOVERY_POLICY = {
  /** Renewals allowed before a renewed link has proved itself. One: a renewed link that dies at once is terminal. */
  attempts: 1,
  /** Seconds of real playback past the renewed place that prove the renewed link works and restore the budget. */
  progressSeconds: 2,
  /** After this long the renewed link may itself have expired (a long pause), so one more renewal is allowed. */
  resetMs: 60_000,
} as const;

export type LinkRecoveryPolicy = { attempts: number; progressSeconds: number; resetMs: number };

/** What a player does with a media error: renew (with this ticket), wait for the renewal already running, or show it. */
export type RecoveryDecision = { kind: 'renew'; ticket: number } | { kind: 'pending' } | { kind: 'surface' };

/**
 * The renewal state machine for one player. Calls, in order:
 *  - `onError()` on every media error (a dead source, a failed seek range, a rejected play): renew, wait or surface.
 *  - `isCurrent(ticket)` after every await of the renewal: false means the listener moved on (another chapter, another
 *    book, close), so the result is dropped.
 *  - `replacing(ticket)` just before the replacement source loads: an error from here on is the replacement's, terminal.
 *  - `renewed(ticket, place)` once the replacement loaded at `place`; `settle(ticket)` in a finally.
 *  - `progress(place, playing)` on every progress tick; `moved()` when the listener chooses another place or recording;
 *    `reset()` for a new playlist or close.
 */
export class LinkRecovery {
  private generation = 0;
  private spent = 0;
  private attemptAt = 0;
  private mark: { key: string; positionSeconds: number } | null = null;
  private pendingTicket: number | null = null;
  private replacingTicket: number | null = null;
  private terminal = false;

  constructor(private readonly policy: LinkRecoveryPolicy = LINK_RECOVERY_POLICY, private readonly now: () => number = () => Date.now()) {}

  get pending(): boolean { return this.pendingTicket !== null; }
  /** True once a renewal ended in a surfaced error (the replacement was dead too). */
  get failed(): boolean { return this.terminal; }

  onError(): RecoveryDecision {
    if (this.pendingTicket !== null) {
      // Duplicate errors from the dead source share one renewal. Errors from the replacement are terminal.
      return this.replacingTicket === this.pendingTicket ? this.fail() : { kind: 'pending' };
    }
    // The reset window runs from each attempt, so a failed renewal spends the budget too.
    if (this.spent > 0 && this.now() - this.attemptAt >= this.policy.resetMs) this.spent = 0;
    if (this.spent >= this.policy.attempts) return this.fail();
    this.spent += 1;
    this.attemptAt = this.now();
    this.terminal = false;
    this.pendingTicket = this.generation;
    return { kind: 'renew', ticket: this.generation };
  }

  isCurrent(ticket: number): boolean { return ticket === this.generation && !this.terminal; }

  replacing(ticket: number): void { if (ticket === this.generation) this.replacingTicket = ticket; }

  /** The replacement loaded at this place: playback past it by `progressSeconds` restores the budget. */
  renewed(ticket: number, place: { key: string; positionSeconds: number }): void {
    if (ticket !== this.generation) return;
    this.attemptAt = this.now();
    this.mark = { ...place };
  }

  /** A renewal that ended without a usable link (none issued, a throw): the error shows; the budget stays spent. */
  fail(): { kind: 'surface' } {
    this.terminal = true;
    return { kind: 'surface' };
  }

  settle(ticket: number): void {
    if (ticket !== this.generation) return;
    this.pendingTicket = null;
    this.replacingTicket = null;
  }

  progress(place: { key: string; positionSeconds: number }, playing: boolean): void {
    const m = this.mark;
    if (!m || this.pendingTicket !== null || !playing) return;
    if (place.key !== m.key || place.positionSeconds >= m.positionSeconds + this.policy.progressSeconds) { this.spent = 0; this.mark = null; }
  }

  /** The listener chose another place or recording: a running renewal is dropped and the new one has a fresh budget. */
  moved(): void {
    if (this.pendingTicket === null) return;
    this.reset();
  }

  /** A new playlist or a close: drop any running renewal and start over. */
  reset(): void {
    this.generation += 1;
    this.pendingTicket = null;
    this.replacingTicket = null;
    this.terminal = false;
    this.spent = 0;
    this.mark = null;
  }
}

/**
 * Where a renewed recording resumes: the listener's place read after the renewal (a seek made meanwhile wins), held at a
 * preview cut when access narrowed to the preview and the place is past it (then the offer shows instead of playing).
 */
export function resumePlace(positionSeconds: number, cutSeconds: number | null): { at: number; pastCut: boolean } {
  const pastCut = cutSeconds !== null && positionSeconds >= cutSeconds - 0.05;
  return { at: pastCut ? (cutSeconds as number) : positionSeconds, pastCut };
}

/** A recording's identity: its bytes' digest, never its link. */
export interface RecordingIdentity { sha256?: string | null }

/**
 * Is a renewed track the same recording? By digest when both sides have one. Without digests, only the same playlist
 * (same fingerprint) vouches for it. A renewal that narrowed access to a separate preview recording is expected.
 */
export function renewedRecording(args: {
  previous: RecordingIdentity | null | undefined;
  fresh: RecordingIdentity | null | undefined;
  samePlaylist: boolean;
  sameLength: boolean;
  narrowedToPreview?: boolean;
}): 'same' | 'changed' {
  const { previous, fresh, samePlaylist, sameLength, narrowedToPreview = false } = args;
  if (!fresh) return 'changed';
  const both = !!(previous?.sha256 && fresh.sha256);
  if (!narrowedToPreview && both && previous!.sha256 !== fresh.sha256) return 'changed';
  if (samePlaylist) return 'same';
  return fresh.sha256 && sameLength ? 'same' : 'changed';
}

/** The app refused the renewal because access ended: the listener sees the unlock offer, never an error. */
export function isAccessRefusal(error: unknown): boolean {
  const e = error as { status?: unknown; code?: unknown } | null | undefined;
  return e?.status === 401 || e?.status === 403 || e?.code === 'editorial_locked';
}
