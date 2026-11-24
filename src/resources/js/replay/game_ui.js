import { OfflineRecorder } from './recorder.js';
import { strings, clock } from './ui_text.js';
export function setUpReplay(game) {
  const text = strings();
  const button = document.getElementById('download-offline-replay');
  const status = document.getElementById('offline-replay-status');
  const recorder = new OfflineRecorder(game, (recording, error) => {
    button.disabled = !recording.count;
    status.textContent = error
      ? text.failed
      : text.recorded + ': ' + clock(recording.duration);
  });
  recorder.pack.language = document.documentElement.lang;
  button.addEventListener('click', () => {
    try {
      const blob = new Blob([recorder.text()], {
        type: 'text/plain;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download =
        'pikavolley-offline-2v2_' +
        new Date().toISOString().replace(/[:.]/g, '-') +
        '.txt';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (error) {
      status.textContent = text.saveError + ' ' + error.message;
    }
    button.blur();
  });
  return recorder;
}
