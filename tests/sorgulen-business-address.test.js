const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const address = 'Håvågen 16, 6905 Florø';
const surfaces = ['assets/tjenester/tjenestekort-endringer/index.html', 'index.html', 'kalkyle/offer-studio.js', 'kontakt.html', 'llms.txt', 'site-consistency.js', 'tjenester/broyting/tjenester_broyting-pris-info.html', 'tjenester/diverse-pris-info.html', 'tjenester/dunkvask-pris-info.html', 'tjenester/plenklipp-pris-info.html', 'tjenester/smajobber-floro.html', 'tjenester/takrennevask-pris-info.html', 'tjenester/takvask-pris-info.html', 'tjenester/trefelling-pris-info.html'];
test('company address is consistent across customer-facing website and generated quotes', () => {
  for (const name of surfaces) {
    const source = read(name);
    assert.ok(source.includes(address), name + ' lacks the current address');
    assert.doesNotMatch(decodeURIComponent(source.replace(/%(?![0-9a-f]{2})/gi, '%25').replace(/&nbsp;/gi, ' ')), /Kleiva\s+91\s*B/i, name);
  }
});
test('map and structured address agree with the company address', () => {
  for (const name of ['index.html', 'assets/tjenester/tjenestekort-endringer/index.html']) {
    const map = read(name).match(/src="(https:\/\/maps\.google\.com\/maps\?[^"]+)"/);
    assert.ok(map, name);
    assert.equal(new URL(map[1]).searchParams.get('q'), address);
  }
  const source = read('tjenester/smajobber-floro.html');
  assert.match(source, /"streetAddress": "Håvågen 16"/);
  assert.match(source, /"postalCode": "6905"/);
});

test('the static website must not serve legacy booking files', () => {
  const firstRule = read('_redirects').split(/\r?\n/).find(line => line.trim() && !line.startsWith('#'));
  assert.equal(firstRule, '/admin/data/* /404.html 404!');
  assert.match(read('404.html'), /<title>Sida finst ikkje/);
});
