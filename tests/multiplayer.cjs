// Local PeerServer + real WebRTC data channels. No public rooms or Internet required.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PeerServer } = require('peer');
const { chromium } = require('playwright');

async function run() {
  const loopback = process.env.LOOPBACK === '1';
  // A local-only STUN endpoint keeps the Node WebRTC adapter entirely offline.
  const stun =
    loopback &&
    new (require('node-turn'))({
      listeningIps: ['127.0.0.1'],
      relayIps: ['127.0.0.1'],
      listeningPort: 3481,
      authMech: 'long-term',
      credentials: {},
    });
  if (loopback) stun.start();
  const server = await new Promise((resolve) => PeerServer({ host: '127.0.0.1', port: 0 }, resolve));
  const port = server.address().port;

  const script = path.join(path.dirname(require.resolve('peerjs')), 'peerjs.min.js');
  const html = fs
    .readFileSync(path.join(__dirname, '../index.html'), 'utf8')
    .replace(
      'const options = {config:{...defaults,iceServers}};',
      `
      ${loopback ? 'enableRTC();' : ''}
      const options = {host:'127.0.0.1', port:${port}, secure:false, config:{localTest:${loopback},iceServers:[]}};`,
    )
    .replace(
      'try { conn.send(message); }',
      `try {
      if (window.delay && message.type === 'input') {
        setTimeout(() => { if (conn.open) conn.send(message) }, window.delay);
      } else conn.send(message);
    }`,
    )
    .replace(
      '  const urlRoom =',
      `
      window.game = {
        get players() { return actors }, get phase() { return gameState },
        get mySlot() { return mySlotIdx }, get match() { return matchId },
        get connected() { return clientConns.size },
        get ready() { return roomReady },
        drop() { hostConn.close() },
        win() { koScores.green = TEAM_KO_GOAL }
      };
      const urlRoom =`,
    );
  assert(html.includes("host:'127.0.0.1'"), 'Test must select the local signal server');
  const site = require('node:http').createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(html);
  });
  await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + site.address().port + '/game';
  const browser = await chromium.launch({
    args: ['--allow-loopback-in-peer-connection'],
    executablePath: process.env.CHROMIUM || undefined,
  });
  const errors = [];
  const pages = [];
  async function open(link = url) {
    const page = await browser.newPage({ viewport: { width: 740, height: 360 } });
    pages.push(page);
    page.setDefaultTimeout(9000);
    if (loopback) await require('./loopback.cjs')(page);
    page.on('pageerror', (error) => {
      errors.push(error);
      console.error(error);
    });
    await page.route('**/*', (route) => {
      const target = route.request().url();
      if (target.startsWith(url)) return route.continue();
      if (target.endsWith('/peerjs.min.js'))
        return route.fulfill({
          path: script,
          contentType: 'application/javascript',
          headers: { 'Access-Control-Allow-Origin': '*' },
        });
      if (target.startsWith(serverOrigin)) return route.continue();
      return route.abort();
    });
    await page.goto(link);
    return page;
  }
  const serverOrigin = 'http://127.0.0.1:' + port;
  try {
    const host = await open();
    await host.click('[data-mode="2v2"]');
    await host.click('#btn-mp-open');
    await host.fill('#mp-name', 'Host');
    await host.click('#btn-mp-host');
    await host.waitForSelector('#mp-code-display');
    const code = await host.textContent('#mp-code-display');
    assert.match(code, /^[A-Z0-9]{4}$/);
    const link = url + '?room=' + code;
    await host.uncheck('#mp-fill-bots');
    assert(await host.isDisabled('#btn-mp-start'));
    const guest = await open();
    await guest.click('#btn-mp-open');
    await guest.fill('#mp-join-input', '!');
    await guest.click('#btn-mp-join');
    assert.match(await guest.textContent('#mp-status'), /four-character/);
    await guest.fill('#mp-join-input', code.toLowerCase());
    await guest.press('#mp-join-input', 'Enter');
    await guest.waitForSelector('#mp-code-display');
    assert(!(await guest.isVisible('#btn-mp-start')));
    await guest.fill('#mp-name', 'Ace');
    await guest.selectOption('#mp-hero', '3');
    await host.waitForFunction(() => document.querySelector('#mp-slots').innerText.includes('Micro'));
    const third = await open(link);
    await third.waitForFunction(() => game.mySlot === 2);
    await third.selectOption('#mp-hero', '5');
    await third.fill('#mp-name', 'Spray');
    const fourth = await open();
    await fourth.click('#btn-mp-open');
    await fourth.fill('#mp-join-input', link);
    await fourth.click('#btn-mp-join');
    await fourth.waitForFunction(() => game.mySlot === 3);
    await host.waitForFunction(() => game.connected === 3);
    await guest.waitForFunction(() => document.querySelector('#mp-slots').innerText.includes('Spray'));
    const extra = await open(link);
    await extra.waitForFunction(() => document.querySelector('#mp-status').innerText.includes('full'));
    await extra.close();
    console.log('Four seats, live profiles, code, link, room capacity OK');

    await host.click('#btn-mp-start');
    for (const page of [guest, third, fourth]) {
      await page.waitForFunction(() => game.phase === 'playing' && game.players.length === 4);
    }
    await fourth.keyboard.down('a');
    await guest.waitForFunction(() => game.players[3].vx < -100);
    await fourth.keyboard.up('a');
    await host.click('#btn-pause');
    await host.click('#btn-lobby');
    for (const page of [guest, third, fourth]) await page.waitForFunction(() => game.phase === 'menu');
    console.log('Four-player movement and return to lobby OK');
    await guest.click('#btn-mp-close');
    await fourth.click('#btn-mp-close');
    await host.waitForFunction(() => game.connected === 1);
    await host.click('#btn-mp-start');
    await third.waitForFunction(() => game.phase === 'playing');
    assert.equal(await third.textContent('#s1-lbl'), 'Double Spritz');
    assert.deepEqual(await third.evaluate(() => game.players.map((a) => [a.slot, a.team])), [
      [0, 0],
      [2, 1],
    ]);
    const start = await third.evaluate(() => game.players[1].x);
    await third.evaluate(() => {
      window.delay = 110;
    });
    await third.keyboard.down('a');
    // Jump takes effect in the same task, before a delayed host response is possible.
    assert(
      await third.evaluate(() => {
        dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
        dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));
        return game.players[1].vy < 0;
      }),
    );
    await third.keyboard.press('j');
    await host.waitForFunction((x) => game.players[1].x < x - 18 && !game.players[1].grounded, start);
    await third.keyboard.up('a');
    await third.waitForFunction(() => game.players[1].cds[0] > 0);
    await third.evaluate(() => {
      window.delay = 0;
    });
    await host.click('#btn-pause');
    await third.waitForFunction(() => game.phase === 'paused');
    assert(!(await third.isVisible('#btn-resume')));
    await host.click('#btn-resume');
    await third.waitForFunction(() => game.phase === 'playing');
    console.log('Sparse slots, team assignment, input, pause and resume OK');

    await third.evaluate(() => game.drop());
    await third.waitForFunction(() => game.ready && game.phase === 'playing' && game.mySlot === 2);
    await host.waitForFunction(() => game.connected === 1 && !game.players[1].bot);
    await host.evaluate(() => game.win());
    await third.waitForFunction(() => game.phase === 'victory' || game.phase === 'defeat');
    assert(!(await third.isVisible('#btn-resume')));
    await host.click('#btn-resume');
    await third.waitForFunction(() => game.match === 3 && game.phase === 'playing');
    await host.click('#btn-pause');
    await host.click('#btn-lobby');
    await third.waitForFunction(() => game.phase === 'menu');
    await third.selectOption('#mp-hero', '7');
    await host.waitForFunction(() => document.querySelector('#mp-slots').innerText.includes('Retina'));
    await host.click('#btn-mp-start');
    await third.waitForFunction(() => game.match === 4 && game.phase === 'playing');
    assert.equal(await third.textContent('#s1-lbl'), 'Tape Hook');
    await host.click('#btn-pause');
    await host.click('#btn-roster');
    await third.waitForFunction(() => game.phase === 'menu', null, { timeout: 16000 });
    console.log('Reconnection, results, rematch, room shutdown OK');

    await host.click('[data-mode="coop"]');
    await host.click('#btn-mp-open');
    await host.click('#btn-mp-host');
    await host.waitForSelector('#mp-code-display');
    const coopCode = await host.textContent('#mp-code-display');
    await fourth.click('#btn-mp-open');
    await fourth.fill('#mp-join-input', coopCode);
    await fourth.click('#btn-mp-join');
    await fourth.waitForFunction(() => game.ready);
    await host.click('#btn-mp-start');
    await fourth.waitForFunction(() => game.phase === 'playing');
    await host.evaluate(() => {
      game.players[0].alive = false;
    });
    await fourth.waitForFunction(() => !game.players[0].alive);
    assert.equal(await fourth.evaluate(() => game.phase), 'playing');
    await host.evaluate(() => {
      game.players[1].alive = false;
    });
    await fourth.waitForFunction(() => game.phase === 'defeat');
    console.log('Co-op survives host KO, ends on team KO');
    await guest.click('#btn-play');
    await guest.waitForFunction(() => game.phase === 'playing');
    assert.equal(await guest.evaluate(() => game.players.length), 4);
    assert.deepEqual(errors, []);
    console.log('Local play OK');
  } catch (err) {
    for (const p of pages)
      if (!p.isClosed())
        console.error(
          await p.evaluate(() => [window.game?.phase, document.querySelector('#mp-status')?.innerText]),
        );
    throw err;
  } finally {
    await browser.close();
    site.close();
    if (loopback) stun.stop();
    server.close();
  }
}

run().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
