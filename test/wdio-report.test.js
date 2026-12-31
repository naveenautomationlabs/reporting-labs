'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const { default: Reporter, reportingLabsComplete } = require('reporting-labs/wdio');

test('opens the clicked WebdriverIO test when workers reuse a test UID', async t => {
  const outputFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-wdio-'));
  t.after(() => fs.rmSync(outputFolder, { recursive: true, force: true }));

  const uid = 'test-00-0';
  const uniqueUid = 'test-00-0-2';
  const fixtures = [
    ['catalog', 'Lists products', uid, 10, 'pass'],
    ['checkout', 'Places an order', uid, 20, 'fail'],
    ['account', 'Updates a profile', uid, 30, 'fail'],
    ['search', 'Finds matching products', uniqueUid, 40, 'pass'],
  ];
  for (const [index, [spec, title, id, duration, status]] of fixtures.entries()) {
    const reporter = new Reporter({ outputFolder, screenshot: 'off' });
    const file = path.join(outputFolder, spec + '.spec.js');
    const payload = { uid: id, title, file, duration };
    reporter.emit('runner:start', { cid: '0-' + index, specs: [file] });
    reporter.emit('suite:start', { title: spec });
    reporter.emit('test:start', payload);
    reporter.emit('test:' + status, status === 'fail' ? { ...payload, error: new Error(title + ' failed') } : payload);
    reporter.emit('suite:end');
    reporter.emit('runner:end');
  }

  const htmlFile = await reportingLabsComplete({
    outputFolder, pdf: false, history: { enabled: false }, announce: false,
  });
  const html = fs.readFileSync(htmlFile, 'utf8');
  const open = (hash = '') => {
    const dom = new JSDOM(html, {
      runScripts: 'dangerously',
      url: 'https://report.example/index.html' + hash,
      beforeParse(window) { window.scrollTo = () => {}; },
    });
    t.after(() => dom.window.close());
    return dom.window;
  };
  const window = open();
  const doc = window.document;

  doc.querySelector('.nav button[data-view="failures"]').click();
  const rows = [...doc.querySelectorAll('.view[data-view="failures"] .apitbl tbody tr')];
  assert.match(rows[0].textContent, /Updates a profile/);
  rows.find(row => row.textContent.includes('Places an order')).click();
  assert.equal(doc.querySelector('#detail h3').textContent, 'Places an order');
  assert.equal(doc.querySelector('#detail .badge').textContent, 'Failed');
  assert.equal(open(window.location.hash).document.querySelector('#detail h3').textContent, 'Places an order');

  const status = doc.querySelector('#statussel');
  status.value = 'failed';
  status.dispatchEvent(new window.Event('change'));
  doc.querySelector('[data-g="flat"]').click();
  const failureItems = [...doc.querySelectorAll('#items .item')];
  assert.equal(failureItems.length, 2);
  failureItems.find(item => item.textContent.includes('Updates a profile')).click();
  assert.equal(doc.querySelector('#detail h3').textContent, 'Updates a profile');
  assert.equal(doc.querySelectorAll('#items [aria-current="true"]').length, 1);

  const report = JSON.parse(fs.readFileSync(path.join(outputFolder, 'report.json'), 'utf8'));
  assert.equal(new Set(report.tests.map(result => result.id)).size, fixtures.length);
  assert.equal(report.tests.find(result => result.title === 'Finds matching products').id, uniqueUid);
  assert.equal(open('#t=' + uniqueUid).document.querySelector('#detail h3').textContent, 'Finds matching products');
});
