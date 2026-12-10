import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCount } from '../../src/utils/finance';

test('formatCount renders Arabic counted nouns without reordered bare plurals', () => {
  const nouns = ['فاتورة واحدة', 'فاتورتان', 'فواتير', 'فاتورة'];
  assert.equal(formatCount(1, nouns[0], nouns[1], nouns[2], nouns[3]), 'فاتورة واحدة');
  assert.equal(formatCount(2, nouns[0], nouns[1], nouns[2], nouns[3]), 'فاتورتان');
  assert.equal(formatCount(3, nouns[0], nouns[1], nouns[2], nouns[3]), '3 فواتير');
  assert.equal(formatCount(10, nouns[0], nouns[1], nouns[2], nouns[3]), '10 فواتير');
  assert.equal(formatCount(11, nouns[0], nouns[1], nouns[2], nouns[3]), '11 فاتورة');

  assert.equal(formatCount(1, 'مصروف واحد', 'مصروفان', 'مصروفات', 'مصروف'), 'مصروف واحد');
  assert.equal(formatCount(2, 'مصروف واحد', 'مصروفان', 'مصروفات', 'مصروف'), 'مصروفان');
  assert.equal(formatCount(3, 'مصروف واحد', 'مصروفان', 'مصروفات', 'مصروف'), '3 مصروفات');
  assert.equal(formatCount(11, 'مصروف واحد', 'مصروفان', 'مصروفات', 'مصروف'), '11 مصروف');
});
