'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
module.exports = function updateReplayEngineManifest() {
  const project = path.resolve(__dirname, '..');
  const source = path.join(project, 'src/resources/js');
  const files = new Map();
  function visit(name) {
    if (files.has(name)) return;
    const file = path.resolve(source, name);
    if (!file.startsWith(source + path.sep))
      throw Error('Engine import escapes source.');
    const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    files.set(name, crypto.createHash('sha256').update(text).digest('hex'));
    for (const match of text.matchAll(
      /^import\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"];?/gm
    )) {
      if (match[1].startsWith('.'))
        visit(
          path
            .relative(source, path.resolve(path.dirname(file), match[1]))
            .replace(/\\/g, '/')
        );
    }
  }
  visit('pikavolley.js');
  const manifest = {
    schema: 1,
    sourceProject: 'pikachu-volleyball-2v2',
    files: Object.fromEntries(
      [...files].sort(([a], [b]) => a.localeCompare(b, 'en'))
    ),
  };
  const target = path.join(
    source,
    'replay/shared/offline-engine.manifest.json'
  );
  const text = JSON.stringify(manifest, null, 2) + '\n';
  if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== text)
    fs.writeFileSync(target, text);
};
