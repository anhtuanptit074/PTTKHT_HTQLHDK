import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { assignAsset, activatePlan } from './workflow-helpers.mjs';

const root = process.env.HTQLHDK_TEST_ROOT;
const base = process.env.HTQLHDK_TEST_URL;
assert(root && base && process.env.HTQLHDK_DB_NAME === 'htqlhdk_core_test_local',
  'Use scripts/test-core13.ps1 with the isolated test database.');
const passwords = new Map((await readFile(join(root, '.codex_tmp/local-accounts.txt'), 'utf8'))
  .trim().split(/\r?\n/).map(line => line.split('\t')));
const results = [];
const mark = name => { results.push({ name, passed: true }); console.log('PASS: ' + name); };

class Client {
  cookies = new Map(); token;
  async request(path, method = 'GET', body, version, expected = 200, extra = {}) {
    const headers = { Cookie: [...this.cookies].map(([k, v]) => k + '=' + v).join('; '), ...extra };
    if (method !== 'GET') headers['X-CSRF-Token'] = this.token;
    if (version !== undefined) headers['If-Match'] = '"' + version + '"';
    if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
    const response = await fetch(base + '/api/v1/' + path, {
      method, headers, body: body ? body instanceof FormData ? body : JSON.stringify(body) : undefined,
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [key, ...value] = cookie.split(';')[0].split('='); this.cookies.set(key, value.join('='));
    }
    if (response.status !== expected) {
      assert.fail(`${method} ${path}: expected ${expected}, got ${response.status}: ${(await response.text()).slice(0, 500)}`);
    }
    return response;
  }
  async call(...args) { return (await this.request(...args)).json(); }
  async login(name, password = passwords.get(name)) {
    this.token = (await this.call('auth/csrf')).token;
    await this.call('auth/login', 'POST', { username: name, password });
    this.token = (await this.call('auth/csrf')).token;
    return this;
  }
  async source(id, expected = 200, reason = 'Analyze assigned source fixture') {
    return this.request(`runs/${id}/raw-report`, 'GET', undefined, undefined, expected,
      reason === null ? {} : { 'X-Access-Reason': reason });
  }
}

const admin = await new Client().login('admin');
const owner = await new Client().login('owner');
const security = await new Client().login('security');
const operator = await new Client().login('operator');
const remediator = await new Client().login('remediator');
const auditor = await new Client().login('auditor');
let users = (await admin.call('users')).items;
const uid = name => users.find(user => user.username === name).id;
const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
const url = `https://raw-${suffix}.example.invalid/`;
let asset = await owner.call('assets', 'POST', {
  code: 'RAW-' + suffix, name: 'Raw report permission fixture', baseUrl: url,
  environment: 'Test', ownerId: uid('owner'), criticality: 'Low',
});
asset = await assignAsset(admin, asset, users);
let scope = await owner.call(`assets/${asset.id}/scopes`, 'POST', {
  changeReason: 'Isolated raw report permission test',
  rules: [{ effect: 'Include', targetType: 'URL', targetValue: url, matchMode: 'Prefix' }],
  windows: Array.from({ length: 7 }, (_, i) => ({ weekdayIso: i + 1, startTime: '00:00', endTime: '00:00', endsNextDay: true, timezone: 'Asia/Bangkok' })),
});
scope = await owner.call(`assets/${asset.id}/scopes/${scope.id}/confirm`, 'POST', { reason: 'Confirm controlled test asset' }, scope.version);
scope = await security.call(`assets/${asset.id}/scopes/${scope.id}/decision`, 'POST', {
  decision: 'Approved', effectiveFrom: new Date(Date.now() - 120000).toISOString(), reason: 'Approve isolated test scope',
}, scope.version);
let profile = await operator.call('profiles', 'POST', {
  code: 'RAW-' + suffix, name: 'Raw permission fixture configuration', spiderKind: 'Traditional',
  activeScanEnabled: false, passiveScanEnabled: true, maxDurationMinutes: 1,
  requestDelayMs: 250, threadPerHost: 2, authKind: 'None', reportFormat: 'JSON', serviceUserId: uid('svc-zap'),
});
profile = await operator.call(`profiles/${profile.id}/submit`, 'POST', { reason: 'Submit fixture configuration' }, profile.version);
profile = await security.call(`profiles/${profile.id}/decision`, 'POST', { decision: 'Approved', reason: 'Approve independently' }, profile.version);

async function newRun(label) {
  const when = new Date(Date.now() - 10000).toISOString();
  let plan = await operator.call('plans', 'POST', {
    code: `RAW-${suffix}-${label}`, name: 'Raw source fixture ' + label, scopeId: scope.id,
    zapProfileId: profile.id, operatorId: uid('operator'), recurrenceRule: 'FREQ=DAILY',
    timezone: 'Asia/Bangkok', effectiveFrom: when,
  });
  plan = await activatePlan(operator, security, plan);
  return { plan, when, run: await operator.call(`plans/${plan.id}/runs`, 'POST', { scheduledFor: when }) };
}
async function importSource(fixture, format, bytes) {
  let run = await operator.call(`runs/${fixture.run.id}`);
  run = await operator.call(`runs/${run.id}/record-result`, 'POST', {
    scanStatus: 'Completed', startedAt: fixture.when, finishedAt: new Date().toISOString(),
    reason: 'Simulated external scan; permission tests only',
  }, run.version);
  const body = new FormData(); body.append('format', format);
  body.append('file', new Blob([bytes]), 'fixture.' + format.toLowerCase());
  return operator.call(`runs/${run.id}/report`, 'POST', body, run.version);
}

const jsonFixture = await newRun('JSON');
await operator.source(jsonFixture.run.id, 409);
await security.source(jsonFixture.run.id, 409);
mark('Assigned Operator and Security cannot download a report before successful processing');
const jsonBytes = Buffer.from(JSON.stringify({ '@version': '2.17.0', site: [{ '@name': url, alerts: [{
  pluginid: '10020', name: 'Controlled raw fixture', riskcode: '2', confidence: '2',
  desc: 'Controlled test token=source-only-fixture', solution: 'Review fixture response headers',
  instances: [{ uri: url + '?token=source-only-fixture', method: 'GET', param: '' }],
}] }] }));
const run = await importSource(jsonFixture, 'JSON', jsonBytes);
assert.equal(run.reportStatus, 'Processed');
const operatorResponse = await operator.source(run.id);
assert.deepEqual(Buffer.from(await operatorResponse.arrayBuffer()), jsonBytes);
assert(operatorResponse.headers.get('content-type').includes('application/json'));
assert(operatorResponse.headers.get('content-disposition').includes('zap-report.json'));
const securityResponse = await security.source(run.id);
assert.deepEqual(Buffer.from(await securityResponse.arrayBuffer()), jsonBytes);
mark('Assigned current Operator and responsible Security receive the unchanged original JSON');

const unicodeReason = 'Phân tích báo cáo gốc Mộc Studio — đối chiếu bằng chứng';
const unicodeResponse = await operator.request(`runs/${run.id}/raw-report`, 'GET', undefined, undefined, 200, {
  'X-Access-Reason': encodeURIComponent(unicodeReason), 'X-Access-Reason-Encoding': 'uri-component',
});
assert.deepEqual(Buffer.from(await unicodeResponse.arrayBuffer()), jsonBytes);
await operator.request(`runs/${run.id}/raw-report`, 'GET', undefined, undefined, 422, {
  'X-Access-Reason': encodeURIComponent('á'), 'X-Access-Reason-Encoding': 'uri-component',
});

await operator.source(run.id, 422, null);
await operator.source(run.id, 422, 'ab');
await security.source(run.id, 422, null);
await owner.source(run.id, 403);
await remediator.source(run.id, 403);
await admin.source(run.id, 404);
await admin.call('access-grants', 'POST', { userId: uid('auditor'), roleCode: 'AUDITOR', assetId: asset.id });
await auditor.source(run.id, 403);
mark('A reason remains required; Owner, Remediator, Auditor and ADMIN get no additional raw access');

const xmlFixture = await newRun('XML');
const xmlBytes = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><OWASPZAPReport version="2.17.0"><site name="${url}"><alerts><alertitem><pluginid>10020</pluginid><alert>Controlled XML fixture</alert><riskcode>2</riskcode><confidence>2</confidence><desc>Controlled XML source</desc><solution>Review fixture headers</solution><instances><instance><uri>${url}xml</uri><method>GET</method><param></param></instance></instances></alertitem></alerts></site></OWASPZAPReport>`);
const xmlRun = await importSource(xmlFixture, 'XML', xmlBytes);
const xmlResponse = await operator.source(xmlRun.id);
assert.deepEqual(Buffer.from(await xmlResponse.arrayBuffer()), xmlBytes);
assert(xmlResponse.headers.get('content-type').includes('application/xml'));
assert(xmlResponse.headers.get('content-disposition').includes('zap-report.xml'));
mark('The XML source is also returned unchanged with its original format');

const finding = run.findings.items[0];
await operator.call(`findings/${finding.id}/assess`, 'POST', { finalSeverity: 'High', reason: 'Operator must not assess' }, finding.version, 403);
await security.call(`findings/${finding.id}/assess`, 'POST', { finalSeverity: 'Medium', reason: 'Analysis is still required' }, finding.version, 409);
await operator.call(`plans/${jsonFixture.plan.id}/decision`, 'POST', { decision: 'Approved', reason: 'Operator cannot review' }, jsonFixture.plan.version, 403);
mark('Raw access does not grant severity/approval rights or bypass analysis review');

const grants = (await admin.call('access-grants')).items;
const operatorGrant = grants.find(g => g.userId === uid('operator') && g.assetId === asset.id && g.roleCode === 'SCAN_OPERATOR' && !g.revokedAt);
await admin.call(`access-grants/${operatorGrant.id}/revoke`, 'POST', { reason: 'Test immediate raw permission revocation' });
await operator.source(run.id, 404);
await admin.call('access-grants', 'POST', { userId: uid('operator'), roleCode: 'SCAN_OPERATOR', assetId: asset.id });
await operator.source(run.id);
mark('Revoking the scoped Operator grant immediately blocks download; regrant restores it');

const replacementName = 'raw-op-' + suffix, replacementPassword = randomUUID() + 'Aa1!';
const replacement = await admin.call('users', 'POST', { username: replacementName, displayName: 'Replacement operator fixture', accountKind: 'Human', password: replacementPassword });
await admin.call('access-grants', 'POST', { userId: replacement.id, roleCode: 'SCAN_OPERATOR' });
await admin.call('access-grants', 'POST', { userId: replacement.id, roleCode: 'AUDITOR', assetId: asset.id });
const otherOperator = await new Client().login(replacementName, replacementPassword);
await otherOperator.call('runs/' + run.id);
await otherOperator.source(run.id, 403);
await admin.call('access-grants', 'POST', { userId: replacement.id, roleCode: 'SCAN_OPERATOR', assetId: asset.id });
await otherOperator.source(run.id, 403);
mark('Role eligibility or a scoped role alone does not expose another Operator source');

users = (await admin.call('users')).items;
await assignAsset(admin, asset, users, replacementName);
await operator.source(run.id, 404);
await otherOperator.call('runs/' + run.id);
await otherOperator.source(run.id, 403);
await security.source(run.id);
mark('Handover blocks the old Operator; the replacement cannot download runs assigned to someone else');

let cursor = 0, downloadLog, unicodeLog;
while (!downloadLog || !unicodeLog) {
  const logs = (await security.call(`audit-logs?page[size]=200&page[after]=${cursor}`)).items;
  downloadLog ||= logs.find(l => l.action === 'runs.raw-report' && l.objectId === String(run.id) && l.actorId === uid('operator') && l.outcome === 'Success' && l.reasonMasked === 'Analyze assigned source fixture');
  unicodeLog ||= logs.find(l => l.action === 'runs.raw-report' && l.objectId === String(run.id) && l.actorId === uid('operator') && l.outcome === 'Success' && l.reasonMasked === unicodeReason);
  if (logs.length < 200) break;
  cursor = logs.at(-1).id;
}
assert(downloadLog); assert.equal(downloadLog.reasonMasked, 'Analyze assigned source fixture');
assert(downloadLog.occurredAt); assert(downloadLog.correlationId);
mark('The successful Operator download is audited with actor, run, time and access reason');
assert(unicodeLog);
mark('Vietnamese download reasons pass through the browser-compatible header and remain readable in audit');
await writeFile(join(root, 'raw-report-access-results.json'), JSON.stringify(results, null, 2));
console.log(`Completed ${results.length} raw-report permission checks; all fixtures stayed in the isolated database.`);
