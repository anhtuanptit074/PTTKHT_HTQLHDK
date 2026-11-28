import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const root = process.env.HTQLHDK_TEST_ROOT;
const base = process.env.HTQLHDK_TEST_URL;
assert(root && base && process.env.HTQLHDK_DB_NAME === 'htqlhdk_core_test_local',
  'Run only against the isolated database using scripts/test-core13.ps1.');
const passwords = new Map((await readFile(join(root, '.codex_tmp/local-accounts.txt'), 'utf8'))
  .trim().split(/\r?\n/).map(line => line.split('\t')));
const results = [];
const mark = name => { results.push({ name, passed: true }); console.log('PASS: ' + name); };
class Client {
  cookies = new Map(); token;
  async call(path, method = 'GET', body, version, expected = 200) {
    const headers = { Cookie: [...this.cookies].map(([k, v]) => k + '=' + v).join('; ') };
    if (method !== 'GET') headers['X-CSRF-Token'] = this.token;
    if (version !== undefined) headers['If-Match'] = '"' + version + '"';
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + '/api/v1/' + path,
      { method, headers, body: body ? JSON.stringify(body) : undefined });
    for (const cookie of response.headers.getSetCookie()) {
      const [key, ...value] = cookie.split(';')[0].split('='); this.cookies.set(key, value.join('='));
    }
    const text = await response.text();
    assert.equal(response.status, expected, method + ' ' + path + ': ' + text.slice(0, 500));
    return text ? JSON.parse(text) : null;
  }
  async login(username, password = passwords.get(username)) {
    this.token = (await this.call('auth/csrf')).token;
    await this.call('auth/login', 'POST', { username, password });
    this.token = (await this.call('auth/csrf')).token;
    return this;
  }
}
const admin = await new Client().login('admin');
const owner = await new Client().login('owner');
const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
const directory = (await admin.call('users')).items;
const ownerId = directory.find(u => u.username === 'owner').id;
const adminId = directory.find(u => u.username === 'admin').id;
const assets = [];
for (const n of [1, 2]) assets.push(await owner.call('assets', 'POST', {
  code: `ACL-${suffix}-${n}`, name: 'Isolated permission fixture ' + n,
  baseUrl: `https://acl-${suffix}-${n}.example.invalid/`, environment: 'Test', ownerId, criticality: 'Low',
}));
const username = 'acl-' + suffix, password = randomUUID() + 'Aa1!';
const user = await admin.call('users', 'POST', { username, displayName: 'Permission fixture', accountKind: 'Human', password });
const reader = await new Client().login(username, password);
const old = await admin.call('access-grants', 'POST', { userId: user.id, roleCode: 'AUDITOR', assetId: assets[0].id });
const grant = async id => (await admin.call('access-grants')).items.find(g => g.id === id);
let current = await grant(old.id);
assert.equal(current.username, username); assert.equal(typeof current.version, 'number');
await reader.call('assets/' + assets[0].id);
mark('Grant details include account identity and version; scoped permission works');
const update = { roleCode: 'AUDITOR', assetId: assets[1].id, reason: 'Reassign isolated permission fixture' };
await reader.call(`access-grants/${old.id}`, 'PUT', update, current.version, 403);
await admin.call(`access-grants/${old.id}`, 'PUT', update, undefined, 428);
await admin.call(`access-grants/${old.id}`, 'PUT', update, current.version + 1, 412);
assert.equal((await grant(old.id)).revokedAt, null);
mark('Only ADMIN can replace grants; missing and stale versions are rejected');
await admin.call(`access-grants/${old.id}`, 'PUT', { ...update, userId: ownerId }, current.version, 422);
await admin.call(`access-grants/${old.id}`, 'PUT', { ...update, roleCode: 'INVALID' }, current.version, 422);
await admin.call(`access-grants/${old.id}`, 'PUT', { ...update, roleCode: 'ADMIN' }, current.version, 422);
await admin.call(`access-grants/${old.id}`, 'PUT', { ...update, reason: '' }, current.version, 422);
await admin.call(`access-grants/${old.id}`, 'PUT', { ...update, assetId: assets[0].id }, current.version, 422);
assert.equal((await grant(old.id)).revokedAt, null);
mark('Reject account substitution, invalid role/scope, missing reason and unchanged grant');
const duplicate = await admin.call('access-grants', 'POST', { userId: user.id, roleCode: 'SECURITY', assetId: assets[1].id });
await admin.call(`access-grants/${old.id}`, 'PUT', { ...update, roleCode: 'SECURITY' }, current.version, 409);
assert.equal((await grant(old.id)).revokedAt, null);
assert.equal((await grant(duplicate.id)).revokedAt, null);
await reader.call('assets/' + assets[0].id);
mark('Duplicate replacement rolls back completely and preserves current access');
const changed = await admin.call(`access-grants/${old.id}`, 'PUT', update, current.version);
assert.notEqual(changed.id, old.id); assert.equal(changed.userId, user.id);
assert.equal(changed.assetId, assets[1].id); assert.equal(changed.roleCode, 'AUDITOR');
assert((await grant(old.id)).revokedAt); assert.equal((await grant(changed.id)).revokedAt, null);
await reader.call('assets/' + assets[0].id, 'GET', undefined, undefined, 404);
await reader.call('assets/' + assets[1].id);
mark('Successful replacement preserves history and immediately changes asset access');
current = await grant(old.id);
await admin.call(`access-grants/${old.id}`, 'PUT', update, current.version, 409);
const restored = await admin.call('access-grants', 'POST', { userId: user.id, roleCode: old.roleCode, assetId: old.assetId, reason: 'Regrant isolated permission fixture' });
assert.notEqual(restored.id, old.id); assert((await grant(old.id)).revokedAt);
await reader.call('assets/' + assets[0].id);
mark('Revoked history stays immutable; regrant creates a new effective record');
const ownAdmin = (await admin.call('access-grants')).items.find(g => g.userId === adminId && g.roleCode === 'ADMIN' && !g.revokedAt);
await admin.call(`access-grants/${ownAdmin.id}`, 'PUT', { roleCode: 'AUDITOR', assetId: assets[0].id, reason: 'Must not remove current ADMIN' }, ownAdmin.version, 422);
assert.equal((await grant(ownAdmin.id)).revokedAt, null);
mark('Current ADMIN cannot replace its own administrative grant');
let log, cursor = 0;
while (!log) {
  const logs = (await admin.call(`audit-logs?page[size]=200&page[after]=${cursor}`)).items;
  log = logs.find(l => l.action === 'access.reassign' && l.objectId === String(changed.id));
  if (logs.length < 200) break;
  cursor = logs.at(-1).id;
}
assert(log); assert.equal(log.beforeMasked.id, old.id); assert.equal(log.afterMasked.id, changed.id);
assert.equal(log.beforeMasked.assetId, assets[0].id); assert.equal(log.afterMasked.assetId, assets[1].id);
assert.equal(log.reasonMasked, update.reason);
mark('Permission audit records old/new grants, scopes and reason in the same transaction');
await writeFile(join(root, 'access-management-results.json'), JSON.stringify(results, null, 2));
console.log(`Completed ${results.length} permission-management checks.`);
