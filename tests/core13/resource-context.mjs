import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { assignAsset, activatePlan, approveReport } from './workflow-helpers.mjs';

const root = process.env.HTQLHDK_TEST_ROOT, base = process.env.HTQLHDK_TEST_URL;
assert(root && base && process.env.HTQLHDK_DB_NAME === 'htqlhdk_core_test_local', 'Use the isolated test database.');
const passwords = new Map((await readFile(join(root, '.codex_tmp/local-accounts.txt'), 'utf8')).trim().split(/\r?\n/).map(line => line.split('\t')));
class Client {
  cookies = new Map(); token;
  async call(path, method = 'GET', body, version, expected = 200) {
    const headers = { Cookie: [...this.cookies].map(([k,v]) => `${k}=${v}`).join('; ') };
    if (method !== 'GET') headers['X-CSRF-Token'] = this.token;
    if (version !== undefined) headers['If-Match'] = `"${version}"`;
    if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${base}/api/v1/${path}`, { method, headers, body: body ? body instanceof FormData ? body : JSON.stringify(body) : undefined });
    for (const cookie of response.headers.getSetCookie()) { const [key, ...value] = cookie.split(';')[0].split('='); this.cookies.set(key, value.join('=')); }
    const content = await response.text();
    assert.equal(response.status, expected, `${method} ${path}: ${content.slice(0,300)}`);
    return response.headers.get('content-type')?.includes('json') ? JSON.parse(content) : content;
  }
  async login(name, password = passwords.get(name)) {
    this.token = (await this.call('auth/csrf')).token;
    await this.call('auth/login', 'POST', { username: name, password });
    this.token = (await this.call('auth/csrf')).token; return this;
  }
  async all(path) {
    const items = []; let after = 0;
    while (true) { const batch = (await this.call(`${path}?page[size]=200&page[after]=${after}`)).items; items.push(...batch); if (batch.length < 200) return items; assert(batch.at(-1).id > after); after = batch.at(-1).id; }
  }
}
const [admin, owner, owner2, security, operator, remediator] = await Promise.all(['admin','owner','owner2','security','operator','remediator'].map(name => new Client().login(name)));
const users = (await admin.call('users')).items, uid = name => users.find(user => user.username === name).id;
const suffix = randomUUID().slice(0,8), results = [];
const mark = name => { results.push({ name, passed: true }); console.log('PASS: ' + name); };
async function assetFixture(label, assetOwner = owner, ownerName = 'owner') {
  const url = new URL(`https://context-${suffix}-${label}.example.invalid/`).href;
  let asset = await assetOwner.call('assets', 'POST', { code: `CTX-${suffix}-${label}`, name: 'Same website name', baseUrl: url, environment: 'Test', ownerId: uid(ownerName), criticality: 'Low' });
  return { ...await assignAsset(admin, asset, users), url };
}
async function scopeFixture(asset, author = owner, from = new Date(Date.now()-3600000).toISOString()) {
  let scope = await author.call(`assets/${asset.id}/scopes`, 'POST', { changeReason: 'Isolated context revision', rules: [{ effect: 'Include', targetType: 'URL', targetValue: asset.url, matchMode: 'Prefix' }], windows: Array.from({ length: 7 }, (_, i) => ({ weekdayIso: i+1, startTime:'00:00',endTime:'00:00',endsNextDay:true,timezone:'Asia/Bangkok' })) });
  scope = await author.call(`assets/${asset.id}/scopes/${scope.id}/confirm`, 'POST', { reason: 'Confirm isolated scope' }, scope.version);
  return security.call(`assets/${asset.id}/scopes/${scope.id}/decision`, 'POST', { decision:'Approved', effectiveFrom: from, reason:'Approve scope independently' }, scope.version);
}
const asset = await assetFixture('A');
const scope1 = await scopeFixture(asset);
let profile = await operator.call('profiles', 'POST', { code:`CTX-${suffix}`,name:'Shared context configuration',spiderKind:'Traditional',passiveScanEnabled:true,activeScanEnabled:false,maxDurationMinutes:1,requestDelayMs:250,threadPerHost:2,authKind:'None',reportFormat:'JSON',serviceUserId:uid('svc-zap') });
profile = await operator.call(`profiles/${profile.id}/submit`, 'POST', { reason: 'Submit fixture' }, profile.version);
profile = await security.call(`profiles/${profile.id}/decision`, 'POST', { decision:'Approved',reason:'Approve fixture' }, profile.version);
async function scanFixture(scope, label, scanAsset = asset) {
  const when = new Date(Math.max(Date.now()-10000,new Date(scope.effectiveFrom).getTime()+50)).toISOString();
  let plan = await operator.call('plans', 'POST', { code:`CTX-${suffix}-${label}`,name:`Context plan ${label}`,scopeId:scope.id,zapProfileId:profile.id,operatorId:uid('operator'),recurrenceRule:'FREQ=DAILY',timezone:'Asia/Bangkok',effectiveFrom:when });
  plan = await activatePlan(operator, security, plan);
  let run = await operator.call(`plans/${plan.id}/runs`, 'POST', { scheduledFor:when });
  const delay = new Date(when).getTime() - Date.now() + 50;
  if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
  run = await operator.call(`runs/${run.id}/record-result`, 'POST', { scanStatus:'Completed',startedAt:when,finishedAt:new Date().toISOString(),reason:'Simulated context test, no scanner' }, run.version);
  const report = { '@version':'2.17.0',site:[{ '@name':scanAsset.url,alerts:[{pluginid:'10020',name:'Context fixture finding',riskcode:'2',confidence:'2',desc:'Controlled fixture',solution:'Controlled fix',instances:[{uri:scanAsset.url,method:'GET',param:''}]}]}] };
  const body = new FormData(); body.append('format','JSON'); body.append('file',new Blob([JSON.stringify(report)]),'context.json');
  await operator.call(`runs/${run.id}/report`,'POST',body,run.version);
  const analysis = await approveReport(operator, security, 'Analysis', {runId:run.id});
  return { plan, run, analysis };
}
const first = await scanFixture(scope1, 'V1');
const boundary = new Date(Date.now()+2000).toISOString();
await security.call(`assets/${asset.id}/scopes/${scope1.id}/end-effect`,'POST',{effectiveUntil:boundary,reason:'Transition to the next approved revision'},scope1.version);
const scope2 = await scopeFixture(asset, owner, boundary);
const second = await scanFixture(scope2, 'V2');
const assertSource = (source, fixture, scope) => {
  assert.equal(source.assetId,asset.id); assert.equal(source.assetCode,asset.code); assert.equal(source.assetName,'Same website name'); assert.equal(source.assetUrl,asset.url);
  assert.equal(source.scopeId,scope.id); assert.equal(source.scopeVersionNo,scope.versionNo);
  assert.equal(source.planId,fixture.plan.id); assert.equal(source.planCode,fixture.plan.code);
  assert.equal(source.profileCode,profile.code); assert.equal(source.profileVersionNo,profile.versionNo);
  if (source.runId) assert.equal(source.runId,fixture.run.id);
};
for (const [fixture, scope] of [[first,scope1],[second,scope2]]) {
  const plan = (await operator.all('plans')).find(row => row.id===fixture.plan.id);
  assertSource(plan.scanSources[0],fixture,scope);
  const run = await operator.call(`runs/${fixture.run.id}`);
  assertSource(run.scanSources[0],fixture,scope);
  const listedRun = (await operator.all('runs')).find(row => row.id===fixture.run.id);
  assert.deepEqual(listedRun.scanSources,run.scanSources);
  const analysis = await security.call(`workflow-reports/${fixture.analysis.id}`);
  assertSource(analysis.scanSources[0],fixture,scope);
  assert.equal(analysis.scanSources.length,1); assertSource(analysis.sourceRun.scanSources[0],fixture,scope);
}
mark('Lists, run details and analysis reports retain the exact scope used, even after a newer revision exists');
const finding = (await security.all('findings')).find(row => row.assetId===asset.id);
assert.equal(finding.scanSources.length,2);
assert.deepEqual(new Set(finding.scanSources.map(source => source.scopeId)),new Set([scope1.id,scope2.id]));
const findingDetail = await security.call(`findings/${finding.id}`);
assert.deepEqual(findingDetail.scanSources,finding.scanSources);
mark('A finding recorded across two scope revisions preserves both run histories without selecting an invented asset version');
const assessed = await security.call(`findings/${finding.id}/assess`,'POST',{finalSeverity:'Medium',reason:'Reviewed fixture'},finding.version);
let ticket = await security.call(`findings/${finding.id}/tickets`,'POST',{assigneeId:uid('remediator'),dueAt:new Date(Date.now()+86400000).toISOString(),reason:'Controlled fixture assignment'},assessed.version);
ticket = await remediator.call(`tickets/${ticket.id}`);
assert.equal(ticket.assetCode,asset.code); assert.equal(ticket.findingCode,finding.code); assert.equal(ticket.scanSources.length,2);
const ticketList = (await remediator.all('tickets')).find(row => row.id===ticket.id);
assert.deepEqual(ticketList.scanSources,ticket.scanSources);
const remediation = await approveReport(remediator,security,'RemediationPlan',{ticketId:ticket.id});
const remediationDetail = await security.call(`workflow-reports/${remediation.id}`);
assert.equal(remediationDetail.ticketCode,ticket.code); assert.equal(remediationDetail.findingCode,finding.code);
assert.equal(remediationDetail.scanSources.length,2); assert.equal(remediationDetail.sourceTicket.assetCode,asset.code);
const listedRemediation = (await security.all('workflow-reports')).find(row=>row.id===remediation.id);
assert.deepEqual(listedRemediation.scanSources,remediationDetail.scanSources);
mark('Remediation tickets and approval reports identify their asset, finding, ticket and all recorded scope revisions');
const privateAsset = await assetFixture('B',owner2,'owner2');
const privateScope = await scopeFixture(privateAsset, owner2);
await scanFixture(privateScope, 'OTHER-ASSET', privateAsset);
const forbidden = await owner2.call(`assets/${asset.id}`,'GET',undefined,undefined,404); assert(forbidden);
const profileView = (await operator.call('profiles')).items.find(row=>row.id===profile.id);
assert.equal(profileView.scanSources.length,3); assert.deepEqual(new Set(profileView.scanSources.map(source=>source.assetId)),new Set([asset.id,privateAsset.id]));
const observerName = `context-${suffix}`, observerPassword = randomUUID()+'Aa1!';
const observerUser = await admin.call('users','POST',{username:observerName,displayName:'Unassigned context observer',accountKind:'Human',password:observerPassword});
const observer = await new Client().login(observerName,observerPassword);
await observer.call('profiles','GET',undefined,undefined,403);
await admin.call('access-grants','POST',{userId:observerUser.id,roleCode:'SCAN_OPERATOR'});
const profileForUnassigned = (await observer.call('profiles')).items.find(row=>row.id===profile.id);
assert.deepEqual(profileForUnassigned.scanSources,[]);
assert(!(await observer.all('runs')).some(row=>row.assetId===asset.id));
assert.notEqual(privateAsset.id,asset.id);
mark('Shared profile use is visible only within authorized assets; identical website names do not merge asset identities');
const csv = await security.call('reports/export');
assert(csv.includes('Tên tài sản,URL tài sản,Phạm vi và nguồn quét')); assert(csv.includes(asset.code)); assert(csv.includes(first.run.code)); assert(csv.includes(second.run.code)); assert(csv.includes('Phạm vi v1')); assert(csv.includes('Phạm vi v2'));
assert(!(await owner2.call('reports/export')).includes(asset.code));
mark('CSV exports identify the asset and each original scan revision without exposing another owner asset');
await writeFile(join(root,'resource-context-results.json'),JSON.stringify(results,null,2));
