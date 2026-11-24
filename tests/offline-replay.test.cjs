const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
function load(file, names, bindings = {}) {
  const source = fs
    .readFileSync(
      path.join(__dirname, '../src/resources/js/replay', file),
      'utf8'
    )
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\r?\n/gm, '')
    .replace(/export /g, '');
  const context = vm.createContext({ TextEncoder, ...bindings });
  vm.runInContext(source + '\nthis.result={' + names.join(',') + '};', context);
  return context.result;
}
const f = load('format.js', [
  'VERSION',
  'MAX_BYTES',
  'encode',
  'decode',
  'checksum',
  'vectorLength',
  'differences',
  'patch',
  'timeline',
  'frameAt',
  'packedInputs',
  'unpackedInputs',
]);
const plain = (value) => JSON.parse(JSON.stringify(value));
const settings = {
  width: 680,
  fps: 30,
  serveMode: 'rotate-ball',
  practice: false,
};
const vector = () => Array(f.vectorLength(680)).fill(0);
const pack = () => ({
  version: f.VERSION,
  createdAt: new Date(0).toISOString(),
  segments: [
    { settings, frames: [{ dt: 1000 / 30, key: vector(), sounds: [] }] },
  ],
});
test('offline replay roundtrip, checksum, and bounded frame patches reject damaged files', () => {
  const data = pack();
  assert.deepEqual(plain(f.decode(f.encode(data))), data);
  const changed = JSON.parse(f.encode(data));
  changed.pack.events[0].settings.width = 768;
  assert.throws(() => f.decode(JSON.stringify(changed)), /damaged/);
  for (const delta of [[-1, 5], [f.vectorLength(680), 5], [0, 1, 0, 2], [1]]) {
    const data = pack();
    data.segments[0].frames.push({ dt: 40, delta, sounds: [] });
    assert.throws(() => f.decode(f.encode(data)), /replay/i);
  }
  const data2 = pack();
  data2.segments[0].frames[0].sounds = [['untrusted', 0]];
  assert.throws(() => f.decode(f.encode(data2)), /sound/);
});
test('delta reconstruction and seeking preserve exact values across keyframes and width changes', () => {
  const first = vector(),
    second = first.slice();
  second[12] = -1;
  second[20] = 33.125;
  assert.deepEqual(
    plain(f.patch(first.slice(), f.differences(first, second))),
    second
  );
  const data = pack();
  for (let i = 1; i < 301; i++)
    data.segments[0].frames.push({
      dt: 40,
      ...(i % 150 === 0 ? { key: second.slice() } : { delta: [20, i] }),
      sounds: [],
    });
  data.segments.push({
    settings: { ...settings, width: 768, fps: 20 },
    frames: [{ dt: 50, key: Array(f.vectorLength(768)).fill(0), sounds: [] }],
  });
  const result = f.decode(f.encode(data)),
    index = f.timeline(result);
  assert.equal(index.frames[149].key, 0);
  assert.equal(index.frames[150].key, 150);
  assert.equal(index.frames[300].key, 300);
  assert.equal(f.frameAt(index.frames, index.frames[301].at), 301);
  assert.equal(f.frameAt(index.frames, index.duration), 301);
});
test('four keypads preserve left/right/up/down/hit including AI decisions', () => {
  const inputs = [
    { xDirection: -1, yDirection: -1, powerHit: 1 },
    { xDirection: 1, yDirection: 1, powerHit: 0 },
    { xDirection: 0, yDirection: 0, powerHit: 1 },
    { xDirection: 1, yDirection: -1, powerHit: 0 },
  ];
  assert.deepEqual(
    plain(f.unpackedInputs(f.packedInputs(inputs))),
    inputs.map((i) => ({ x: i.xDirection, y: i.yDirection, hit: !!i.powerHit }))
  );
});
test('recorder does not consume randomness, skips paused/1v1/menu time, and retains rematches', () => {
  const notifications = [];
  let randomCalls = 0,
    advances = 0,
    soundCalls = 0;
  const sounds = Object.fromEntries(
    [
      'pipikachu',
      'pika',
      'chu',
      'pi',
      'pikachu',
      'powerHit',
      'ballTouchesGround',
    ].map((name) => [
      name,
      {
        play() {
          soundCalls++;
        },
      },
    ])
  );
  const game = {
    normalFPS: 30,
    paused: false,
    isDoubles: true,
    doublesHumanSlots: [0],
    doublesServeMode: 'rotate-ball',
    isPracticeMode: false,
    audio: { sounds },
    view: { game: { visible: true, width: 680 } },
    capture: vector(),
  };
  const { OfflineRecorder } = load('recorder.js', ['OfflineRecorder'], {
    capture: (g) => g.capture.slice(),
    VERSION: f.VERSION,
    MAX_BYTES: f.MAX_BYTES,
    SOUND_NAMES: Object.keys(sounds),
    differences: f.differences,
    encode: f.encode,
    Math: {
      abs: Math.abs,
      random() {
        randomCalls++;
        return 0.5;
      },
    },
  });
  const recorder = new OfflineRecorder(game, (...args) =>
    notifications.push(args)
  );
  const advance = () => {
    advances++;
    game.capture[10]++;
  };
  recorder.frame(() => {
    advance();
    game.audio.sounds.powerHit.play(-1);
  });
  assert.equal(soundCalls, 1);
  assert.equal(recorder.count, 1);
  assert.deepEqual(plain(recorder.active.frames[0].sounds), [['powerHit', -1]]);
  game.paused = true;
  recorder.frame(advance);
  assert.equal(recorder.count, 1);
  game.paused = false;
  game.isDoubles = false;
  recorder.frame(advance);
  assert.equal(recorder.count, 1);
  game.isDoubles = true;
  game.view.game = { visible: true, width: 768 };
  game.capture = Array(f.vectorLength(768)).fill(0);
  recorder.frame(advance);
  game.view.game.visible = false;
  recorder.frame(advance);
  assert.equal(recorder.count, 2);
  game.view.game.visible = true;
  recorder.frame(advance);
  assert.equal(recorder.count, 3);
  assert.equal(recorder.pack.segments.length, 3);
  assert.equal(randomCalls, 0);
  assert.equal(advances, 6);
  assert.equal(f.decode(recorder.text()).segments.length, 3);
  game.capture[5] = NaN;
  game.view.game = { visible: true, width: 768 };
  recorder.frame(advance);
  assert.equal(recorder.failed, true);
  assert.equal(f.decode(recorder.text()).segments.length, 3);
  recorder.frame(advance);
  assert.equal(advances, 8);
  assert.ok(notifications.length > 0);
});

test('recording size limits preserve the captured portion and keep advancing the game', () => {
  const sounds = Object.fromEntries(
    [
      'pipikachu',
      'pika',
      'chu',
      'pi',
      'pikachu',
      'powerHit',
      'ballTouchesGround',
    ].map((n) => [n, { play() {} }])
  );
  const game = {
    normalFPS: 30,
    isDoubles: true,
    doublesHumanSlots: [0],
    doublesServeMode: 'fixed',
    audio: { sounds },
    view: { game: { visible: true, width: 680 } },
  };
  const { OfflineRecorder } = load('recorder.js', ['OfflineRecorder'], {
    capture: vector,
    VERSION: f.VERSION,
    MAX_BYTES: f.MAX_BYTES,
    SOUND_NAMES: Object.keys(sounds),
    differences: f.differences,
    encode: f.encode,
  });
  const recorder = new OfflineRecorder(game);
  let advances = 0;
  recorder.frame(() => advances++);
  recorder.bytes = f.MAX_BYTES;
  recorder.frame(() => advances++);
  assert.equal(recorder.failed, true);
  assert.equal(advances, 2);
  assert.equal(f.decode(recorder.text()).segments[0].frames.length, 1);
});

test('exports the shared online container without room identity, names, chat or IPs, and still reads the previous offline format', () => {
  const data = pack(),
    text = f.encode(data),
    exported = JSON.parse(text).pack;
  assert.equal(exported.version, 'pikavolley-2v2-room-replay-v1');
  assert.equal(exported.events[0].type, 'visual');
  for (const key of [
    'roomId',
    'members',
    'nicknames',
    'chats',
    'partialPublicIPs',
  ])
    assert.equal(exported[key], undefined);
  const legacy = JSON.stringify({
    pack: data,
    checksum: f.checksum(JSON.stringify(data)),
  });
  assert.deepEqual(plain(f.decode(legacy)), data);
});
