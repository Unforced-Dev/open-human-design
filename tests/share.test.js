import { test } from 'node:test';
import assert from 'node:assert/strict';
import { birthToParams, paramsToBirth } from '../src/lib/share.js';

const full = {
  name: 'Alex',
  birthDate: '1990-06-15',
  birthTime: '14:30',
  timeUnknown: false,
  timezone: -6,
  location: {
    lat: 39.7392,
    lon: -104.9847,
    timezone: -6,
    iana: 'America/Denver',
    name: 'Denver, Colorado, United States'
  }
};

test('round-trips full birth data', () => {
  const out = paramsToBirth(birthToParams(full).toString());
  assert.deepEqual(out, full);
});

test('minimal: date only', () => {
  const out = paramsToBirth('d=1990-06-15');
  assert.equal(out.birthDate, '1990-06-15');
  assert.equal(out.birthTime, '12:00');
  assert.equal(out.timezone, 0);
  assert.equal(out.location, null);
  assert.equal(out.name, null);
});

test('rejects malformed dates', () => {
  assert.equal(paramsToBirth('d=junk'), null);
  assert.equal(paramsToBirth('t=14:30'), null);
  assert.equal(paramsToBirth(''), null);
});

test('ignores malformed time/tz, keeps date', () => {
  const out = paramsToBirth('d=1990-06-15&t=banana&tz=soup');
  assert.equal(out.birthTime, '12:00');
  assert.equal(out.timezone, 0);
});

test('fractional timezone offsets survive', () => {
  const out = paramsToBirth('d=1985-03-20&t=08:00&tz=5.5');
  assert.equal(out.timezone, 5.5);
});

test('timeUnknown round-trips', () => {
  const out = paramsToBirth(birthToParams({ ...full, timeUnknown: true }).toString());
  assert.equal(out.timeUnknown, true);
  assert.equal(paramsToBirth('d=1990-06-15').timeUnknown, false);
});

test('the stand-in name "Me" never goes into a link', () => {
  const p = birthToParams({ ...full, name: 'Me' });
  assert.equal(p.has('n'), false);
  assert.equal(birthToParams({ ...full, name: 'Meg' }).get('n'), 'Meg');
});

// --- &lens= (multi-lens links) ------------------------------------------
import { lensFromParams } from '../src/lib/share.js';

test('a lens rides along in the link and reads back', () => {
  for (const lens of ['woven', 'gene_keys', 'tropical', 'sidereal', 'astrocartography']) {
    const p = birthToParams(full, { lens });
    assert.equal(p.get('lens'), lens);
    assert.equal(lensFromParams(p.toString()), lens);
    assert.deepEqual(paramsToBirth(p.toString()), full, 'the lens never leaks into birth data');
  }
});

test('Human Design is the default and never written; unknown lenses are ignored', () => {
  assert.equal(birthToParams(full, { lens: 'human_design' }).has('lens'), false);
  assert.equal(birthToParams(full).has('lens'), false);
  assert.equal(birthToParams(full, { lens: '<script>' }).has('lens'), false);
  assert.equal(lensFromParams('d=1990-06-15&lens=tarot'), null);
  assert.equal(lensFromParams('d=1990-06-15&lens=human_design'), null);
});

test('older links (no lens) keep their exact shape and open on Human Design', () => {
  const legacy = 'd=1990-06-15&t=14%3A30&tz=-6&n=Alex&place=Denver%2C+Colorado%2C+United+States&lat=39.7392&lon=-104.9847&iana=America%2FDenver';
  assert.equal(birthToParams(paramsToBirth(legacy)).toString(), legacy);
  assert.equal(lensFromParams(legacy), null);
  assert.equal(paramsToBirth(legacy + '&lens=sidereal').name, 'Alex');
});
