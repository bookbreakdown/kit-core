import { LINK_RECOVERY_POLICY, LinkRecovery, isAccessRefusal, renewedRecording, resumePlace } from '../link-recovery';

function clock() { let t = 1_000; return { now: () => t, advance: (ms: number) => { t += ms; } }; }
const place = (positionSeconds: number, key = '0') => ({ key, positionSeconds });

test('one renewal per proof of progress: a dead replacement surfaces, never loops', () => {
  const c = clock(); const r = new LinkRecovery(LINK_RECOVERY_POLICY, c.now);
  const d = r.onError();
  expect(d).toEqual({ kind: 'renew', ticket: expect.any(Number) });
  const t = (d as { ticket: number }).ticket;
  expect(r.onError()).toEqual({ kind: 'pending' }); // duplicate errors share one renewal
  r.replacing(t);
  expect(r.onError()).toEqual({ kind: 'surface' }); // the replacement's own error is terminal
  expect(r.isCurrent(t)).toBe(false);
});

test('a failed renewal spends the budget until the reset window passes', () => {
  const c = clock(); const r = new LinkRecovery(LINK_RECOVERY_POLICY, c.now);
  const t = (r.onError() as { ticket: number }).ticket; r.fail(); r.settle(t);
  expect(r.onError().kind).toBe('surface');
  c.advance(LINK_RECOVERY_POLICY.resetMs);
  expect(r.onError().kind).toBe('renew'); // a long pause: the renewed link may have expired again
});

test('real playback progress past the renewed place restores the budget; a paused tick does not', () => {
  const c = clock(); const r = new LinkRecovery(LINK_RECOVERY_POLICY, c.now);
  const t = (r.onError() as { ticket: number }).ticket; r.replacing(t); r.renewed(t, place(30)); r.settle(t);
  expect(r.onError().kind).toBe('surface');
  const r2 = new LinkRecovery(LINK_RECOVERY_POLICY, c.now);
  const t2 = (r2.onError() as { ticket: number }).ticket; r2.renewed(t2, place(30)); r2.settle(t2);
  r2.progress(place(40), false);
  expect(r2.onError().kind).toBe('surface');
  const r3 = new LinkRecovery(LINK_RECOVERY_POLICY, c.now);
  const t3 = (r3.onError() as { ticket: number }).ticket; r3.renewed(t3, place(30)); r3.settle(t3);
  r3.progress(place(32.5), true);
  expect(r3.onError().kind).toBe('renew');
});

test('moving to another place drops the running renewal and gives a fresh budget; reset does too', () => {
  const r = new LinkRecovery();
  const t = (r.onError() as { ticket: number }).ticket;
  r.moved();
  expect(r.isCurrent(t)).toBe(false);
  expect(r.pending).toBe(false);
  expect(r.onError().kind).toBe('renew');
  const before = (r as unknown as { generation: number }).generation;
  r.reset();
  expect(r.isCurrent(before)).toBe(false);
  r.moved(); // nothing running: no effect
  expect(r.onError().kind).toBe('renew');
});

test('resumePlace holds at a preview cut and otherwise keeps the place', () => {
  expect(resumePlace(61, null)).toEqual({ at: 61, pastCut: false });
  expect(resumePlace(20, 30)).toEqual({ at: 20, pastCut: false });
  expect(resumePlace(29.97, 30)).toEqual({ at: 30, pastCut: true });
});

test('a renewed recording is the same by digest, or by the same playlist; never by link', () => {
  const a = { sha256: 'aaa' }; const b = { sha256: 'bbb' };
  expect(renewedRecording({ previous: a, fresh: a, samePlaylist: false, sameLength: true })).toBe('same');
  expect(renewedRecording({ previous: a, fresh: b, samePlaylist: true, sameLength: true })).toBe('changed');
  expect(renewedRecording({ previous: a, fresh: b, samePlaylist: true, sameLength: true, narrowedToPreview: true })).toBe('same');
  expect(renewedRecording({ previous: {}, fresh: {}, samePlaylist: true, sameLength: true })).toBe('same');
  expect(renewedRecording({ previous: {}, fresh: {}, samePlaylist: false, sameLength: true })).toBe('changed');
  expect(renewedRecording({ previous: a, fresh: a, samePlaylist: false, sameLength: false })).toBe('changed');
  expect(renewedRecording({ previous: a, fresh: null, samePlaylist: true, sameLength: true })).toBe('changed');
});

test('an access refusal is a 401, a 403 or an editorial lock', () => {
  expect(isAccessRefusal({ status: 403 })).toBe(true);
  expect(isAccessRefusal({ status: 401 })).toBe(true);
  expect(isAccessRefusal({ code: 'editorial_locked' })).toBe(true);
  expect(isAccessRefusal({ status: 500 })).toBe(false);
  expect(isAccessRefusal(null)).toBe(false);
});
