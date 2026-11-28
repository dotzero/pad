const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const source = readFileSync(new URL('../static/js/application.js', `file://${__filename}`), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup({ preview = false } = {}) {
  const elements = {};
  for (const id of ['contents', 'printable_contents', 'toast', 'save_status', 'save_status_text', 'word_count', 'copy_button', 'copy_link_button']) {
    elements[id] = { value: '', textContent: '', hidden: false, dataset: {}, handlers: {},
      classList: { add() {}, remove() {} },
      addEventListener(type, fn) { this.handlers[type] = fn; } };
  }
  elements.contents.hidden = preview;
  const link = { href: '/md/test', handlers: {}, addEventListener(type, fn) { this.handlers[type] = fn; } };
  const requests = [], copied = [], destinations = [], intervals = [], windowHandlers = {};
  let now = 0;
  vm.runInNewContext(source, {
    document: { getElementById: id => elements[id], querySelectorAll: () => [link] },
    window: { location: { pathname: '/test', href: 'https://pad.test/test', assign: url => destinations.push(url) },
      isSecureContext: true, addEventListener: (type, fn) => { windowHandlers[type] = fn; } },
    navigator: { clipboard: { writeText: async text => { copied.push(text); } } },
    fetch: (url, options) => new Promise(resolve => requests.push({ url, text: options.body.get('t'), resolve })),
    setInterval: fn => intervals.push(fn), setTimeout: () => 1, clearTimeout() {},
    Date: { now: () => now }, URLSearchParams, Blob
  });
  return {
    elements, requests, copied, destinations, intervals,
    type(text) { elements.contents.value = text; elements.contents.handlers.input(); },
    tick() { intervals[0](); },
    advance(ms) { now += ms; },
    clickCopyLink() { return elements.copy_link_button.handlers.click(); },
    navigate() { const event = { button: 0, prevented: false, preventDefault() { this.prevented = true; } }; return { event, done: link.handlers.click(event) }; },
    async respond(index, ok = true) { requests[index].resolve({ ok }); await flush(); },
    unload() { const event = { prevented: false, preventDefault() { this.prevented = true; } }; windowHandlers.beforeunload(event); return event.prevented; }
  };
}

test('saves newer edits after an in-flight request, then shares the latest version', async () => {
  const app = setup();
  app.type('first draft');
  const copied = app.clickCopyLink();
  app.type('latest draft');
  assert.equal(app.requests.length, 1);
  await app.respond(0);
  assert.equal(app.requests[1].text, 'latest draft');
  assert.equal(app.copied.length, 0);
  await app.respond(1);
  await copied;
  assert.equal(app.elements.save_status.dataset.state, 'saved');
  assert.equal(app.copied[0], 'https://pad.test/test');
  assert.equal(app.unload(), false);
});

test('failed saves stay dirty, block navigation, and retry later', async () => {
  const app = setup();
  app.type('keep this text');
  const navigation = app.navigate();
  assert.equal(navigation.event.prevented, true);
  await app.respond(0, false);
  await navigation.done;
  assert.equal(app.elements.save_status.dataset.state, 'error');
  assert.equal(app.destinations.length, 0);
  assert.equal(app.unload(), true);
  app.tick();
  assert.equal(app.requests.length, 1);
  app.advance(5000);
  app.tick();
  assert.equal(app.requests[1].text, 'keep this text');
  await app.respond(1);
  assert.equal(app.elements.save_status.dataset.state, 'saved');
});

test('undo during a save is persisted before navigating away', async () => {
  const app = setup();
  app.type('temporary text');
  app.tick();
  app.type('');
  assert.equal(app.unload(), true);
  const navigation = app.navigate();
  assert.equal(navigation.event.prevented, true);
  await app.respond(0);
  assert.equal(app.requests.length, 2);
  assert.equal(app.requests[1].text, '');
  assert.equal(app.destinations.length, 0);
  await app.respond(1);
  await navigation.done;
  assert.deepEqual(app.destinations, ['/md/test']);
});

test('undo before a save restores saved status without a request', () => {
  const app = setup();
  app.type('temporary');
  app.type('');
  app.tick();
  assert.equal(app.elements.save_status.dataset.state, 'saved');
  assert.equal(app.requests.length, 0);
  assert.equal(app.unload(), false);
});

test('Markdown preview copies without starting a save timer', async () => {
  const app = setup({ preview: true });
  await app.clickCopyLink();
  assert.equal(app.intervals.length, 0);
  assert.equal(app.requests.length, 0);
  assert.equal(app.copied.length, 1);
});
