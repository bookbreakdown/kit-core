/**
 * Chunk 9b: the Android engine over react-native-track-player (mocked here). A failed setup is not cached; "player
 * already initialized" is success; `attach` reads back the running service's queue and place; the notification's and
 * lock screen's jumps are back 15 / forward 30, the same as the player's buttons.
 */
const mockListeners = new Map<string, Array<(e: unknown) => unknown>>();
const mockRntp = {
  setupPlayer: jest.fn(async () => {}),
  updateOptions: jest.fn(async () => {}),
  addEventListener: jest.fn((event: string, fn: (e: unknown) => unknown) => {
    mockListeners.set(event, [...(mockListeners.get(event) ?? []), fn]);
    return { remove: () => { mockListeners.set(event, (mockListeners.get(event) ?? []).filter((f) => f !== fn)); } };
  }),
  getQueue: jest.fn(async () => [] as Array<Record<string, unknown>>),
  getActiveTrackIndex: jest.fn(async () => undefined as number | undefined),
  getProgress: jest.fn(async () => ({ position: 0, duration: 0, buffered: 0 })),
  getPlaybackState: jest.fn(async () => ({ state: 'paused' })),
  getRate: jest.fn(async () => 1),
  pause: jest.fn(async () => {}),
  reset: jest.fn(async () => {}),
  add: jest.fn(async () => {}),
  skip: jest.fn(async () => {}),
  setRate: jest.fn(async () => {}),
  seekBy: jest.fn(async () => {}),
  registerPlaybackService: jest.fn(),
};
jest.mock('react-native-track-player', () => ({
  __esModule: true,
  default: mockRntp,
  Event: {
    PlaybackProgressUpdated: 'progress', PlaybackActiveTrackChanged: 'active', PlaybackQueueEnded: 'queue-ended', PlaybackState: 'state',
    PlaybackError: 'error', RemotePlay: 'remote-play', RemotePause: 'remote-pause', RemoteStop: 'remote-stop', RemoteNext: 'remote-next',
    RemotePrevious: 'remote-previous', RemoteJumpForward: 'remote-jump-forward', RemoteJumpBackward: 'remote-jump-backward', RemoteSeek: 'remote-seek',
  },
  Capability: { Play: 'play', Pause: 'pause', SkipToNext: 'next', SkipToPrevious: 'prev', SeekTo: 'seek', JumpForward: 'jf', JumpBackward: 'jb' },
  AppKilledPlaybackBehavior: { ContinuePlayback: 'continue' },
  State: { Playing: 'playing', Buffering: 'buffering', Paused: 'paused' },
}));

// Required (not imported) so the module reads the mock after it is defined (imports are hoisted above it).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { TrackPlayerEngine, playbackService, resetTrackPlayerSetupForTests } = require('../engine/TrackPlayerEngine') as typeof import('../engine/TrackPlayerEngine');

beforeEach(() => {
  resetTrackPlayerSetupForTests();
  mockListeners.clear();
  jest.clearAllMocks();
});

test('a rejected setup is not cached: the next setup tries again and succeeds', async () => {
  mockRntp.setupPlayer.mockRejectedValueOnce(Object.assign(new Error('The player cannot be set up in the background'), { code: 'android_cannot_setup_player_in_background' }));
  const engine = new TrackPlayerEngine();
  await expect(engine.setup()).rejects.toThrow(/background/);
  await expect(engine.setup()).resolves.toBeUndefined();
  expect(mockRntp.setupPlayer).toHaveBeenCalledTimes(2);
  // Set up once it worked: a third call does not set the native player up again.
  await engine.setup();
  expect(mockRntp.setupPlayer).toHaveBeenCalledTimes(2);
});

test('"player already initialized" counts as success (the service survived the JavaScript app)', async () => {
  mockRntp.setupPlayer.mockRejectedValueOnce(Object.assign(new Error('The player has already been initialized via setupPlayer.'), { code: 'player_already_initialized' }));
  const engine = new TrackPlayerEngine();
  await expect(engine.setup()).resolves.toBeUndefined();
  expect(mockRntp.updateOptions).toHaveBeenCalledTimes(1);
});

test('notification and lock-screen jumps are back 15 and forward 30, as the player buttons', async () => {
  await new TrackPlayerEngine().setup();
  expect(mockRntp.updateOptions).toHaveBeenCalledWith(expect.objectContaining({ forwardJumpInterval: 30, backwardJumpInterval: 15 }));
  mockListeners.clear(); // only the playback service's own handlers from here
  await playbackService();
  await mockListeners.get('remote-jump-forward')![0]({});
  await mockListeners.get('remote-jump-backward')![0]({});
  expect(mockRntp.seekBy.mock.calls).toEqual([[30], [-15]]);
});

test('attach reads back the running queue, the active track, the time, the state and the speed', async () => {
  mockRntp.getQueue.mockResolvedValueOnce([
    { id: 'gen-5', url: 'https://cdn/gen-5.mp3', title: 'Genesis 5', duration: 280, artwork: 'https://art/gen.png' },
    { id: 'gen-6', url: 'https://cdn/gen-6.mp3', title: 'Genesis 6', duration: 300 },
  ]);
  mockRntp.getActiveTrackIndex.mockResolvedValueOnce(1);
  mockRntp.getProgress.mockResolvedValueOnce({ position: 95.5, duration: 300, buffered: 120 });
  mockRntp.getPlaybackState.mockResolvedValueOnce({ state: 'playing' });
  mockRntp.getRate.mockResolvedValueOnce(1.5);
  const engine = new TrackPlayerEngine();
  const session = await engine.attach();
  expect(session).toMatchObject({ index: 1, positionSeconds: 95.5, durationSeconds: 300, playing: true, rate: 1.5 });
  expect(session!.tracks.map((t: { id: string; title: string; durationSeconds: number }) => [t.id, t.title, t.durationSeconds])).toEqual([['gen-5', 'Genesis 5', 280], ['gen-6', 'Genesis 6', 300]]);
  expect(session!.tracks[0].artworkUrl).toBe('https://art/gen.png');
  expect(engine.state()).toMatchObject({ index: 1, positionSeconds: 95.5, playing: true });
  // Listeners are attached to the service: its progress reaches this engine.
  const seen: number[] = [];
  engine.on('progress', (p: { positionSeconds: number }) => seen.push(p.positionSeconds));
  mockListeners.get('progress')![0]({ position: 97, duration: 300, track: 1 });
  expect(seen).toEqual([97]);
});

test('attach with an empty service queue is null (nothing to re-attach to)', async () => {
  await expect(new TrackPlayerEngine().attach()).resolves.toBeNull();
});

test('native playback retains the authorized media headers when the host provides them', async () => {
  const headers = { Authorization: 'Bearer test-fixture' };
  await new TrackPlayerEngine().load([{
    id: 'chapter', index: 0, title: 'Chapter 1', source: { kind: 'url', url: 'https://media.example.test/chapter.mp3', headers },
    durationSeconds: 30, backMatter: false,
  }], 0, 0);
  expect(mockRntp.add).toHaveBeenCalledWith([expect.objectContaining({ id: 'chapter', headers })]);
});

test('a restored track and a manual next are not natural ends even when Android reports adjacent queue indices', async () => {
  const engine = new TrackPlayerEngine();
  await engine.setup();
  engine.setAutoAdvance(false);
  const ended = jest.fn();
  const changed = jest.fn();
  engine.on('trackEnded', ended);
  engine.on('trackChanged', changed);
  const active = mockListeners.get('active')![0];
  active({ index: 23, lastIndex: 22, automatic: false });
  active({ index: 24, lastIndex: 23, automatic: false });
  expect(ended).not.toHaveBeenCalled();
  expect(mockRntp.pause).not.toHaveBeenCalled();
  expect(changed.mock.calls).toEqual([[{ index: 23, automatic: false }], [{ index: 24, automatic: false }]]);
  active({ index: 25, lastIndex: 24, automatic: true });
  expect(ended).toHaveBeenCalledTimes(1);
  expect(ended).toHaveBeenCalledWith({ index: 24 });
  expect(mockRntp.pause).toHaveBeenCalledTimes(1);
  expect(changed).toHaveBeenLastCalledWith({ index: 25, automatic: true });
});
