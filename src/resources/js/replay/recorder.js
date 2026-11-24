import { capture } from './visual.js';
import {
  VERSION,
  MAX_BYTES,
  SOUND_NAMES,
  differences,
  encode,
} from './format.js';
export class OfflineRecorder {
  constructor(game, notify = () => {}) {
    this.game = game;
    this.notify = notify;
    this.pack = {
      version: VERSION,
      createdAt: new Date().toISOString(),
      segments: [],
    };
    this.count = 0;
    this.bytes = 4096;
    this.duration = 0;
    this.active = null;
    this.failed = false;
    this.capturing = false;
    this.sounds = [];
    SOUND_NAMES.forEach((name) => {
      const sound = game.audio.sounds[name];
      const original = sound.play;
      const recorder = this;
      sound.play = function (...args) {
        if (recorder.capturing)
          recorder.sounds.push([
            name,
            args[0] === -1 ? -1 : args[0] === 1 ? 1 : 0,
          ]);
        return original.apply(this, args);
      };
    });
  }
  frame(advance) {
    const game = this.game,
      paused = game.paused,
      fps = game.normalFPS;
    this.capturing =
      !this.failed &&
      game.isDoubles &&
      !paused &&
      Array.isArray(game.doublesHumanSlots);
    this.sounds = [];
    try {
      advance();
    } finally {
      this.capturing = false;
    }
    if (this.failed || paused) return;
    if (
      !game.isDoubles ||
      !game.view.game.visible ||
      !Array.isArray(game.doublesHumanSlots)
    ) {
      this.active = null;
      return;
    }
    try {
      const settings = {
        width: game.view.game.width,
        fps,
        serveMode: game.doublesServeMode,
        practice: !!game.isPracticeMode,
      };
      if (
        !Number.isInteger(settings.width) ||
        settings.width < 432 ||
        settings.width > 20000 ||
        settings.width % 2 ||
        ![20, 25, 30].includes(fps)
      )
        throw Error('Recording geometry or speed is unsupported.');
      const signature = JSON.stringify(settings);
      const fresh =
        !this.active ||
        this.view !== game.view.game ||
        this.signature !== signature;
      const vector = capture(game);
      if (
        !vector.every(
          (value) => Number.isFinite(value) && Math.abs(value) <= 1e9
        )
      )
        throw Error('Invalid visual frame.');
      const segment = fresh ? { settings, frames: [] } : this.active;
      const frames = segment.frames;
      const delta =
        !fresh && this.previous ? differences(this.previous, vector) : null;
      const dt = 1000 / fps;
      const merge =
        delta &&
        !delta.length &&
        !this.sounds.length &&
        frames.length &&
        frames[frames.length - 1].dt + dt < 3600000;
      const frame = { dt, sounds: this.sounds.slice() };
      if (frames.length % 150 === 0) frame.key = vector.slice();
      else frame.delta = delta;
      // Conservative ASCII JSON accounting keeps the captured portion downloadable.
      const bytes =
        (merge ? 32 : JSON.stringify(frame).length + 64) +
        (fresh ? JSON.stringify(settings).length + 64 : 0);
      if (
        this.bytes + bytes > MAX_BYTES ||
        this.count >= 1000000 ||
        (fresh && this.pack.segments.length >= 10000)
      )
        throw Error('Recording limit reached.');
      if (fresh) {
        this.active = segment;
        this.pack.segments.push(segment);
        this.view = game.view.game;
        this.signature = signature;
      }
      if (merge) frames[frames.length - 1].dt += dt;
      else {
        frames.push(frame);
        this.count++;
      }
      this.bytes += bytes;
      this.duration += dt;
      this.previous = vector;
      if (this.count === 1 || this.count % 30 === 0) this.notify(this);
    } catch (error) {
      // Recording errors must never interrupt the game.
      this.failed = true;
      this.notify(this, error);
    }
  }
  text() {
    if (!this.count) throw Error('No 2v2 frames have been recorded yet.');
    return encode(this.pack);
  }
}
