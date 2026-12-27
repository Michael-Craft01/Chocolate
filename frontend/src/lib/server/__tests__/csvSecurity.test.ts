import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePositiveIntParam, sanitizeCsvCell } from '../csvSecurity';

test('sanitizeCsvCell neutralizes spreadsheet formula injection prefixes', () => {
  assert.equal(sanitizeCsvCell('=CMD|\' /C calc\'!A0'), "'=CMD|' /C calc'!A0");
  assert.equal(sanitizeCsvCell('+263771234567'), "'+263771234567");
  assert.equal(sanitizeCsvCell('-1+1'), "'-1+1");
  assert.equal(sanitizeCsvCell('@SUM(A1:A5)'), "'@SUM(A1:A5)");
  assert.equal(sanitizeCsvCell('\t=HYPERLINK("http://evil")'), "'\t=HYPERLINK(\"http://evil\")");
  assert.equal(sanitizeCsvCell('   =IMPORTXML("http://evil")'), "'   =IMPORTXML(\"http://evil\")");
});

test('sanitizeCsvCell preserves safe strings, numbers, and nullish values', () => {
  assert.equal(sanitizeCsvCell('Pabloz Restaurant & Grill'), 'Pabloz Restaurant & Grill');
  assert.equal(sanitizeCsvCell('info@pabloz.co.zw'), 'info@pabloz.co.zw');
  assert.equal(sanitizeCsvCell(85), '85');
  assert.equal(sanitizeCsvCell(null), '');
  assert.equal(sanitizeCsvCell(undefined), '');
});

test('parsePositiveIntParam clamps valid integers and safely falls back on invalid inputs', () => {
  const opts = { fallback: 50, min: 1, max: 100 };
  assert.equal(parsePositiveIntParam('25', opts), 25);
  assert.equal(parsePositiveIntParam('999999', opts), 100);
  assert.equal(parsePositiveIntParam('0', opts), 50);
  assert.equal(parsePositiveIntParam('-5', opts), 50);
  assert.equal(parsePositiveIntParam('abc', opts), 50);
  assert.equal(parsePositiveIntParam('10.5', opts), 50);
  assert.equal(parsePositiveIntParam(null, opts), 50);
});
