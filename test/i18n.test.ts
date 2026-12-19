import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STRINGS, t } from '../src/lib/i18n.ts';
import { JUDGE_STEPS } from '../src/lib/judge.ts';

test('EN and ID have identical keys, none empty', () => {
  assert.deepEqual(Object.keys(STRINGS.id).sort(), Object.keys(STRINGS.en).sort());
  for (const lang of ['en', 'id'] as const) {
    for (const [key, value] of Object.entries(STRINGS[lang])) {
      assert.ok(value.trim().length > 0, `${lang}.${key} is empty`);
    }
  }
});

test('placeholders match between EN and ID for every key', () => {
  const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const key of Object.keys(STRINGS.en) as Array<keyof typeof STRINGS.en>) {
    assert.deepEqual(placeholders(STRINGS.id[key]), placeholders(STRINGS.en[key]), key);
  }
});

test('t() substitutes variables', () => {
  assert.equal(t('en', 'splitHint', { n: 4, amount: '10 XLM' }), '4 participants × 10 XLM each');
  assert.ok(t('id', 'judgeDone', { s: 58 }).includes('58'));
});

test('every judge step has copy in both languages and steps are unique', () => {
  assert.equal(new Set(JUDGE_STEPS).size, JUDGE_STEPS.length);
  for (const step of JUDGE_STEPS) {
    assert.ok(STRINGS.en[step].length > 0, step);
    assert.ok(STRINGS.id[step].length > 0, step);
  }
});
