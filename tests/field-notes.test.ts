import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { fieldNotesScript } from '../packages/contracts/field-notes.ts';
import { checkoutScript } from '../packages/contracts/place-picker.ts';
import { js as heycupieScript } from '../apps/heycupie/style.ts';

// Runs the script against the few page parts it touches and returns what it says about one box.
async function said(lang: string, field: Record<string, unknown>) {
  const heard: Record<string, (event: unknown) => void> = {}, words: unknown[] = [];
  const element = () => ({ style: { setProperty() {} }, classList: { toggle() {} }, setAttribute() {}, remove() {}, append(...parts: unknown[]) { words.push(...parts.filter(part => typeof part === 'string')); } });
  const box = { validity: {}, type: 'text', tagName: 'INPUT', title: '', min: '', max: '', step: '', setAttribute() {}, removeAttribute() {}, hasAttribute: () => false, closest: () => null,
    getBoundingClientRect: () => ({ top: 200, bottom: 240, left: 10 }), scrollIntoView() {}, focus() {}, after() {}, ...field };
  vm.runInNewContext(fieldNotesScript, { setTimeout, innerWidth: 400, innerHeight: 800, addEventListener() {},
    document: { documentElement: { lang }, head: { append() {} }, createElement: element, querySelectorAll: () => [], addEventListener: (name: string, act: (event: unknown) => void) => { heard[name] ??= act; } } });
  let stopped = false;
  heard.invalid!({ target: box, preventDefault() { stopped = true; } });
  await new Promise(done => setTimeout(done, 5));
  assert(stopped, "the browser's own bubble stays away");
  return words.join(' ');
}

test('a wrong box is explained in the language of the page', async () => {
  assert.equal(await said('vi', { validity: { valueMissing: true } }), 'Ô này còn trống, bạn điền giúp nhé.');
  assert.equal(await said('en', { validity: { valueMissing: true } }), 'This box is still empty.');
  assert.equal(await said('vi', { validity: { valueMissing: true }, tagName: 'SELECT', type: 'select-one' }), 'Bạn chọn một mục nhé.');
  assert.equal(await said('vi', { validity: { typeMismatch: true }, type: 'email' }), 'Email chưa đúng, ví dụ: ten@example.com.');
  assert.equal(await said('vi', { validity: { rangeOverflow: true }, type: 'number', min: '1', max: '20' }), 'Bạn nhập số từ 1 đến 20 nhé.');
  assert.equal(await said('en', { validity: { patternMismatch: true }, title: 'Six digits' }), 'Six digits');
});

test('the scripts of the order page and of HeyCupie parse', () => {
  for (const script of [checkoutScript, heycupieScript, fieldNotesScript]) assert.doesNotThrow(() => new vm.Script(script));
});
