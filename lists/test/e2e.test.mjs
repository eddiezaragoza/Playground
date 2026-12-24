// Run `npm run dev` first (with .dev.vars copied from .dev.vars.example), then `npm run test:e2e`.
import test from 'node:test';
import assert from 'node:assert/strict';

const ORIGIN = process.env.LISTS_ORIGIN || 'http://127.0.0.1:8787';
const PASSWORD = process.env.LISTS_PASSWORD || 'test-owner-password';
const post = (path, body, headers = {}) => fetch(ORIGIN + path, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...headers }, body: JSON.stringify(body),
});
const id = () => crypto.randomUUID().replace(/-/g, '');
async function make(items = [{ text: 'Coats', section: 'Snow' }, { text: 'Snacks', section: 'Car' }]) {
  const res = await post('/lists/api/new', { password: PASSWORD, title: 'Test', items });
  assert.equal(res.status, 200);
  return `/lists/api/l/${(await res.json()).key}`;
}
const read = async (path) => (await fetch(ORIGIN + path)).json();

test('a new list keeps its items, order and sections', async () => {
  const list = await read(await make());
  assert.deepEqual(list.items.map((i) => [i.text, i.section, i.done]), [['Coats', 'Snow', false], ['Snacks', 'Car', false]]);
});

test('two people changing the list at the same moment both keep their changes', async () => {
  const path = await make();
  const [a, b] = (await read(path)).items;
  await Promise.all([
    post(path, { ops: [{ op: 'check', id: a.id, done: true }] }),
    post(path, { ops: [{ op: 'check', id: b.id, done: true }] }),
    post(path, { ops: [{ op: 'edit', id: a.id, text: 'Warm coats', who: 'Papa' }] }),
    post(path, { ops: [{ op: 'add', id: id(), text: 'Sled', section: 'Snow', who: 'Mama' }] }),
  ]);
  const { items } = await read(path);
  assert.deepEqual(items.map((i) => [i.text, i.who, i.done]), [['Warm coats', 'Papa', true], ['Snacks', '', true], ['Sled', 'Mama', false]]);
});

test('resending an add does not duplicate it or bring back a deleted item', async () => {
  const path = await make([]);
  const op = { op: 'add', id: id(), text: 'Sled', section: '' };
  await post(path, { ops: [op] });
  await post(path, { ops: [op] });
  assert.equal((await read(path)).items.length, 1);
  await post(path, { ops: [{ op: 'del', id: op.id }] });
  await post(path, { ops: [op] });
  assert.equal((await read(path)).items.length, 0);
});

test('lists are separate, and unknown keys are 404', async () => {
  const [one, two] = [await make(), await make()];
  await post(one, { ops: [{ op: 'del', id: (await read(one)).items[0].id }] });
  assert.equal((await read(two)).items.length, 2);
  assert.equal((await fetch(`${ORIGIN}/lists/api/l/${id()}`)).status, 404);
  assert.equal((await post(`/lists/api/l/${id()}`, { ops: [{ op: 'add', id: id(), text: 'x' }] })).status, 404);
});

test('long text is trimmed, bad ops are skipped, 300 items is the cap', async () => {
  const path = await make([]);
  await post(path, { ops: [{ op: 'add', id: id(), text: 'x'.repeat(900) }, { op: 'add', id: 'nope', text: 'bad id' }, null, { op: 'add', id: id(), text: '  ' }] });
  const { items } = await read(path);
  assert.deepEqual(items.map((i) => i.text.length), [500]);
  for (let n = 0; n < 2; n++) await post(path, { ops: Array.from({ length: 200 }, () => ({ op: 'add', id: id(), text: 'y' })) });
  assert.equal((await read(path)).items.length, 300);
});

test('changes from other sites, bad JSON and wrong passwords are refused', async () => {
  const path = await make();
  assert.equal((await post(path, { ops: [] })).status, 400);
  assert.equal((await post(path, { ops: [{ op: 'del', id: id() }] }, { Origin: 'https://example.com' })).status, 403);
  assert.equal((await post('/lists/api/new', { password: 'wrong', title: 'x' })).status, 401);
});
