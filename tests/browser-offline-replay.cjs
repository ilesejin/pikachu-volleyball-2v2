'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  http = require('node:http'),
  assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '../dist');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pikavolley-offline-'));
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const connections = [],
  errors = [];
let chrome;
const server = http.createServer((req, res) => {
  const selectedRoot = req.url.startsWith('/online/')
    ? path.resolve(__dirname, '../../pikachu-volleyball-2v2-online/dist')
    : root;
  const pathname = req.url.startsWith('/online/')
    ? req.url.slice('/online'.length)
    : req.url;
  let file = path.resolve(
    selectedRoot,
    '.' + decodeURIComponent(pathname.split('?')[0])
  );
  if (!file.startsWith(selectedRoot + path.sep)) {
    res.writeHead(403);
    res.end();
    return;
  }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory())
    file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.setHeader(
    'content-type',
    {
      '.html': 'text/html',
      '.js': 'text/javascript',
      '.json': 'application/json',
      '.css': 'text/css',
      '.png': 'image/png',
      '.mp3': 'audio/mpeg',
      '.wav': 'audio/wav',
    }[path.extname(file)] || 'application/octet-stream'
  );
  fs.createReadStream(file).pipe(res);
});
async function cdp(url) {
  const socket = new WebSocket(url);
  connections.push(socket);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let serial = 0;
  const pending = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const callback = pending.get(message.id);
      pending.delete(message.id);
      if (callback) callback(message);
    }
    if (message.method === 'Runtime.exceptionThrown')
      errors.push(message.params.exceptionDetails);
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++serial;
      const timer = setTimeout(
        () => reject(Error('CDP timeout ' + method)),
        20000
      );
      pending.set(id, (message) => {
        clearTimeout(timer);
        message.error
          ? reject(Error(JSON.stringify(message.error)))
          : resolve(message.result);
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
  const ev = async (expression) => {
    const result = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails)
      throw Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const until = async (expression) => {
    for (let i = 0; i < 200; i++) {
      if (await ev(expression)) return;
      await delay(60);
    }
    throw Error('Timed out: ' + expression);
  };
  return { send, ev, until };
}
async function key(page, code, type) {
  const values = {
    Enter: ['Enter', 13],
    Comma: [',', 188],
    ArrowUp: ['ArrowUp', 38],
    ArrowDown: ['ArrowDown', 40],
    ArrowLeft: ['ArrowLeft', 37],
    ArrowRight: ['ArrowRight', 39],
  };
  const [value, number] = values[code] || [
    code.slice(3).toLowerCase(),
    code.charCodeAt(3),
  ];
  await page.send('Input.dispatchKeyEvent', {
    type,
    code,
    key: value,
    windowsVirtualKeyCode: number,
  });
}
async function tap(page, code) {
  await key(page, code, 'keyDown');
  await delay(110);
  await key(page, code, 'keyUp');
  await delay(70);
}
async function selectMode(page, index, code) {
  await page.ev(
    '__volley.game.setMode(true);__volley.game.paused=false;__volley.game.frameCounter=72;__volley.game.selectedWithWho=' +
      index +
      ';__volley.game.view.menu.selectWithWho(' +
      index +
      ');'
  );
  await tap(page, code);
  await page.until('__volley.game.doublesHumanSlots!==null');
  await page.ev('__volley.game.paused=true');
}
async function input(page, slot, code) {
  await key(page, code, 'keyDown');
  const value = await page.ev(
    '(()=>{const k=__volley.game.keyboardArray[' +
      slot +
      '];k.getInput();return [k.xDirection,k.yDirection,k.powerHit];})()'
  );
  await key(page, code, 'keyUp');
  await page.ev('__volley.game.keyboardArray[' + slot + '].getInput()');
  return value;
}
(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const executable =
    process.env.PIKA_CHROME ||
    'C:/Program Files/Google/Chrome/Application/chrome.exe';
  chrome = spawn(
    executable,
    [
      '--headless=new',
      '--mute-audio',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--autoplay-policy=no-user-gesture-required',
      '--remote-debugging-port=0',
      '--window-size=1280,1000',
      '--user-data-dir=' + profile,
      'about:blank',
    ],
    { stdio: 'ignore', windowsHide: true }
  );
  const active = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 150 && !fs.existsSync(active); i++) await delay(100);
  assert.ok(
    fs.existsSync(active),
    'Chrome must be installed or PIKA_CHROME set'
  );
  const port = fs.readFileSync(active, 'utf8').split('\n')[0];
  const version = await (
    await fetch('http://127.0.0.1:' + port + '/json/version')
  ).json();
  const browser = await cdp(version.webSocketDebuggerUrl);
  const { targetId } = await browser.send('Target.createTarget', {
    url: 'about:blank',
  });
  const targets = await (
    await fetch('http://127.0.0.1:' + port + '/json/list')
  ).json();
  const target = targets.find((item) => item.id === targetId);
  const page = await cdp(target.webSocketDebuggerUrl);
  await page.send('Runtime.enable');
  await page.send('Page.navigate', {
    url: 'http://127.0.0.1:' + server.address().port + '/en/',
  });
  await page.until('!!document.getElementById("game-canvas")');
  await page.ev('document.getElementById("close-about-btn").click()');
  await page.until(
    '!!window.__volley && !!document.getElementById("doubles-fv-mode")'
  );

  const artifacts = path.join(
    __dirname,
    '../.test-artifacts',
    'replay-' + Date.now()
  );
  fs.mkdirSync(artifacts, { recursive: true });
  await browser.send('Browser.setDownloadBehavior', {
    behavior: 'allow',
    downloadPath: artifacts,
  });
  // Accelerated synchronous ticks must not outrun the original audio decoder.
  await page.ev(`(async()=>{
    __volley.ticker.stop();
    await Promise.all(Object.values(__volley.game.audio.sounds).flatMap(s => [s.left,s.right]).map(s => s.isLoaded ? Promise.resolve() : new Promise((resolve,reject) => s.media.load(e => e ? reject(e) : resolve()))));
  })()`);
  await page.ev(`(()=>{
    __volley.ticker.stop();
    const g=__volley.game;
    g.configureDoublesKeyboards([0]);g.players.forEach((p,i)=>p.isComputer=i!==0);
    g.state=g.startOfNewGame;g.frameCounter=0;g.paused=false;
    window.advanceReplay=(n)=>{for(let i=0;i<n;i++)__volley.replay.frame(()=>g.gameLoop());};
    window.captureReplay=()=>{__volley.renderer.render(g.stage);return {frame:__volley.replay.count-1,vector:__volley.replay.previous.slice(),png:__volley.renderer.view.toDataURL()};};
    advanceReplay(250);
  })()`);
  assert.equal(await page.ev('__volley.replay.failed'), false);
  assert.equal(
    await page.ev(
      'document.getElementById("download-offline-replay").disabled'
    ),
    false
  );
  const expected = [];
  expected.push(await page.ev('captureReplay()'));
  await page.ev(
    `(()=>{const g=__volley.game;g.physics.ball.x=20;g.physics.ball.y=300;g.physics.ball.xVelocity=0;g.physics.ball.yVelocity=4;advanceReplay(1);})()`
  );
  assert.ok(
    await page.ev('__volley.game.scores.reduce((a,b)=>a+b,0)>0'),
    'A recorded score must change'
  );
  expected.push(await page.ev('captureReplay()'));
  await page.ev('advanceReplay(37)');
  expected.push(await page.ev('captureReplay()'));
  await page.ev(
    '__volley.game.normalFPS=20;__volley.game.isPracticeMode=true;advanceReplay(30)'
  );
  expected.push(await page.ev('captureReplay()'));
  await page.ev('__volley.game.setCourtWidth(384);advanceReplay(160)');
  expected.push(await page.ev('captureReplay()'));
  await page.ev('__volley.game.setServeMode("fixed");advanceReplay(150)');
  expected.push(await page.ev('captureReplay()'));
  const beforePause = await page.ev('__volley.replay.duration');
  await page.ev('__volley.game.paused=true;advanceReplay(50)');
  assert.equal(
    await page.ev('__volley.replay.duration'),
    beforePause,
    'Pause time is omitted'
  );
  await page.ev(
    '__volley.game.setMode(false);__volley.game.paused=false;advanceReplay(200)'
  );
  assert.equal(
    await page.ev('__volley.replay.duration'),
    beforePause,
    '1v1 is never recorded'
  );
  await page.ev(
    `(()=>{const g=__volley.game;g.setMode(true);g.configureDoublesKeyboards([0,1,2,3]);g.players.forEach(p=>p.isComputer=false);g.state=g.startOfNewGame;g.frameCounter=0;g.paused=false;advanceReplay(170);})()`
  );
  expected.push(await page.ev('captureReplay()'));
  await page.send('Emulation.setDeviceMetricsOverride', {
    width: 1100,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const gameShot = await page.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(
    path.join(artifacts, 'game.png'),
    Buffer.from(gameShot.data, 'base64')
  );
  const text = await page.ev('__volley.replay.text()');
  fs.writeFileSync(path.join(artifacts, 'offline-session.txt'), text);
  const data = JSON.parse(text);
  assert.equal(data.pack.version, 'pikavolley-2v2-room-replay-v1');
  assert.equal(data.pack.source, 'offline');
  assert.equal(data.pack.roomId, undefined);
  assert.ok(data.pack.events.filter((e) => e.settings).length >= 5);
  assert.ok(data.pack.events.some((e) => e.settings?.practice));
  assert.ok(data.pack.events.some((e) => e.settings?.width === 768));
  assert.ok(data.pack.events.some((e) => e.settings?.fps === 20));
  const oldPack = await page.ev('JSON.stringify(__volley.replay.pack)');
  let hash = 2166136261;
  for (let i = 0; i < oldPack.length; i++)
    hash = Math.imul(hash ^ oldPack.charCodeAt(i), 16777619);
  const legacyText = JSON.stringify({
    pack: JSON.parse(oldPack),
    checksum: (hash >>> 0).toString(16),
  });
  await page.ev('document.getElementById("download-offline-replay").click()');
  let downloaded;
  for (let i = 0; i < 100; i++) {
    downloaded = fs
      .readdirSync(artifacts)
      .filter((n) => /^pikavolley-offline-2v2_.*\.txt$/.test(n))
      .sort()
      .at(-1);
    if (downloaded) break;
    await delay(100);
  }
  assert.ok(downloaded, 'Manual replay download creates a file');
  assert.equal(fs.readFileSync(path.join(artifacts, downloaded), 'utf8'), text);
  const { targetId: viewerId } = await browser.send('Target.createTarget', {
    url: 'about:blank',
  });
  const pages = await (
    await fetch('http://127.0.0.1:' + port + '/json/list')
  ).json();
  const viewer = await cdp(
    pages.find((p) => p.id === viewerId).webSocketDebuggerUrl
  );
  await viewer.send('Runtime.enable');
  async function openReplay(prefix, language, content) {
    await viewer.send('Page.navigate', {
      url:
        'http://127.0.0.1:' +
        server.address().port +
        prefix +
        '/' +
        language +
        '/replay/',
    });
    await viewer.until('!!window.__replayPlayer');
    await viewer.ev(
      `(()=>{const d=new DataTransfer();d.items.add(new File([${JSON.stringify(
        content
      )}],'session.txt'));const input=document.getElementById('file-input');input.files=d.files;input.dispatchEvent(new Event('change'));})()`
    );
    await viewer.until('!!window.__replay && !!__replay.doubles');
    await viewer.ev('__replay.ticker.stop();__replay.stopBGM()');
  }
  for (const prefix of process.env.PIKA_REPLAY_BOTH_SITES
    ? ['', '/online']
    : ['']) {
    for (const content of [text, legacyText]) {
      await openReplay(prefix, 'en', content);
      assert.equal(
        await viewer.ev('document.querySelectorAll(".replay-keypad").length'),
        4
      );
      assert.equal(
        await viewer.ev(
          'document.getElementById("show-chat-checkbox").disabled'
        ),
        true
      );
      for (const record of expected) {
        await viewer.ev(`__replay.seekFrame(${record.frame + 1})`);
        const actual = await viewer.ev('__replay.renderer.view.toDataURL()');
        assert.equal(
          actual,
          record.png,
          'Exact replay pixels in ' + prefix + ' frame ' + record.frame
        );
      }
    }
    await viewer.ev(
      '__replay.seekFrame(0);document.getElementById("play-pause-btn").click()'
    );
    await viewer.until('__replay.pikaVolley.timeCurrent>0.1');
    await viewer.ev(
      'document.getElementById("play-pause-btn").click();document.getElementById("speed-btn-2-times").click()'
    );
    assert.equal(await viewer.ev('__replay.playBackSpeedTimes'), 2);
    await viewer.ev(
      'document.getElementById("show-keyboard-checkbox").click()'
    );
    assert.equal(
      await viewer.ev(
        'document.getElementById("keyboard-container").classList.contains("hidden")'
      ),
      true
    );
  }
  const fixturesDirectory = process.env.PIKA_REPLAY_COMPAT_DIR;
  if (fixturesDirectory) {
    const fixtures = fs
      .readdirSync(fixturesDirectory)
      .filter((name) => name.endsWith('.json'));
    assert.ok(
      fixtures.length >= 2,
      'Online lockstep and snapshot fixtures must exist'
    );
    for (const name of fixtures) {
      const fixture = JSON.parse(
        fs.readFileSync(path.join(fixturesDirectory, name), 'utf8')
      );
      await openReplay('', 'en', fixture.text);
      await viewer.ev('__replay.seekFrame(__replay.doubles.events.length)');
      assert.equal(
        await viewer.ev(
          'JSON.stringify({players:__replay.pikaVolley.players,ball:__replay.pikaVolley.physics.ball,scores:__replay.pikaVolley.scores,state:__replay.pikaVolley.state.name,counter:__replay.pikaVolley.frameCounter,clouds:__replay.pikaVolley.view.game.cloudArray,wave:__replay.pikaVolley.view.game.wave,rng:__replay.doubles.rng?.state()||null})'
        ),
        fixture.state,
        'Offline viewer reproduces online fixture ' + name
      );
    }
    console.log(
      'Online recordings play exactly in offline viewer:',
      fixtures.length
    );
  }
  await viewer.send('Emulation.setDeviceMetricsOverride', {
    width: 1100,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const shot = await viewer.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
  });
  fs.writeFileSync(
    path.join(artifacts, 'viewer.png'),
    Buffer.from(shot.data, 'base64')
  );
  for (const language of ['en', 'ko', 'zh']) {
    await openReplay('', language, text);
    await viewer.ev(`__replay.seekFrame(${expected[0].frame + 1})`);
    assert.equal(
      await viewer.ev('__replay.renderer.view.toDataURL()'),
      expected[0].png,
      'Cross-language offline replay pixels'
    );
    await viewer.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    assert.equal(
      await viewer.ev('document.documentElement.scrollWidth<=innerWidth'),
      true,
      'Mobile layout ' + language
    );
    await viewer.send('Page.navigate', {
      url:
        'http://127.0.0.1:' +
        server.address().port +
        '/' +
        language +
        '/replay/',
    });
    await viewer.until('!!window.__replayPlayer');
    await viewer.ev(
      `(()=>{const d=new DataTransfer();d.items.add(new File(['{}'],'broken.txt'));const input=document.getElementById('file-input');input.files=d.files;input.dispatchEvent(new Event('change'));})()`
    );
    await viewer.until(
      '!document.getElementById("notice-file-open-error").classList.contains("hidden")'
    );
    assert.equal(
      await viewer.ev('document.getElementById("play-pause-btn").disabled'),
      true
    );
  }
  assert.equal(errors.length, 0, JSON.stringify(errors));
  console.log(
    'Offline replay browser checks passed: full-session downloads; exact frame pixels across points, slow motion, practice, FPS/width/serve changes and rematches; pause/1v1 exclusion; seeking, four keypads, playback controls, three languages, mobile, and invalid files.'
  );
})()
  .catch((error) => {
    console.error(error);
    if (errors.length)
      console.error('Browser exceptions:', JSON.stringify(errors));
    process.exitCode = 1;
  })
  .finally(async () => {
    connections.forEach((socket) => socket.close());
    if (chrome) chrome.kill();
    server.close();
    await delay(500);
    const resolved = path.resolve(profile);
    if (
      path.dirname(resolved) === path.resolve(os.tmpdir()) &&
      path.basename(resolved).startsWith('pikavolley-offline-')
    ) {
      try {
        fs.rmSync(resolved, { recursive: true, force: true });
      } catch {}
    }
  });
