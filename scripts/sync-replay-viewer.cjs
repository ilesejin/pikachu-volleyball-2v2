'use strict';
// Refresh the standalone viewer from the sibling online repository. No network access.
const fs = require('node:fs'),
  path = require('node:path');
const project = path.resolve(__dirname, '..');
const source = path.resolve(
  process.env.PIKA_ONLINE_SOURCE ||
    path.join(project, '../pikachu-volleyball-2v2-online')
);
const destination = path.join(project, 'src/resources/js/replay/shared');
const seen = new Set(),
  styles = new Map();
function visit(relative) {
  relative = relative.replace(/\\/g, '/');
  if (seen.has(relative)) return;
  seen.add(relative);
  const input = path.resolve(source, relative),
    output = path.resolve(destination, relative);
  if (
    !input.startsWith(source + path.sep) ||
    !output.startsWith(destination + path.sep)
  )
    throw Error('Viewer dependency escapes project.');
  let bytes = fs.readFileSync(input);
  if (relative.includes('/offline_2v2/')) {
    const local = path.join(
      project,
      'src/resources/js',
      relative.split('/offline_2v2/')[1]
    );
    const specifier = path
      .relative(path.dirname(output), local)
      .replace(/\\/g, '/');
    bytes = Buffer.from(
      "// Use the live local engine; do not maintain a second physics copy.\nexport * from '" +
        specifier +
        "';\n"
    );
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, bytes);
    return;
  }
  if (relative.endsWith('.css')) {
    styles.set(relative, bytes.toString('utf8'));
    return;
  }
  if (relative.endsWith('.js')) {
    let text = bytes.toString('utf8');
    const imports = require('acorn')
      .parse(text, { ecmaVersion: 'latest', sourceType: 'module' })
      .body.filter(
        (node) =>
          [
            'ImportDeclaration',
            'ExportNamedDeclaration',
            'ExportAllDeclaration',
          ].includes(node.type) && node.source
      )
      .map((node) => node.source.value);
    // CSS is linked by the standalone page instead of a bundler-specific loader.
    text = text.replace(/^import\s+['"][^'"]+\.css['"];?\r?\n/gm, '');
    for (const specifier of imports)
      if (specifier.startsWith('.'))
        visit(
          path.relative(source, path.resolve(path.dirname(input), specifier))
        );
    bytes = Buffer.from(text);
  }
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, bytes);
}
visit('src/resources/js/replay/main_replay.js');
visit('src/ko/ko.js');
fs.writeFileSync(
  path.join(project, 'src/resources/replay.css'),
  [...styles.values()].join('\n')
);
for (const language of ['en', 'ko', 'zh']) {
  let html = fs.readFileSync(
    path.join(source, 'src', language, 'replay/index.html'),
    'utf8'
  );
  html = html.replace(
    '</head>',
    '<link rel="stylesheet" href="../../resources/replay.css" />\n</head>'
  );
  fs.writeFileSync(
    path.join(project, 'src', language, 'replay/index.html'),
    html
  );
}
fs.writeFileSync(
  path.join(destination, 'NOTICE.md'),
  'This standalone viewer is copied from the sibling pikachu-volleyball-2v2-online project.\nRefresh with npm run sync:replay. Runtime playback is local and does not import networking or Firebase.\nOriginal copyrights and license notices are retained in the source files.\n'
);
console.log(
  'Synchronized standalone replay viewer (' + seen.size + ' dependencies).'
);
