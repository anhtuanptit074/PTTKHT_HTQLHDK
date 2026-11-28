import { assignAsset, activatePlan } from './workflow-helpers.mjs';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = process.env.HTQLHDK_TEST_ROOT;
const base = process.env.HTQLHDK_TEST_URL;
const target = process.env.HTQLHDK_TEST_ZAP_TARGET;
assert(root && base && target && process.env.HTQLHDK_DB_NAME === 'htqlhdk_core_test_local', 'Only the isolated test database is permitted.');
assert.equal(new URL(target).hostname, 'htqlhdk-zap-target');
const passwords = new Map((await readFile(join(root, '.codex_tmp/local-accounts.txt'), 'utf8')).trim().split(/\r?\n/).map(line => line.split('\t')));
class Client {
  cookies = new Map(); token;
  async call(path, method = 'GET', body, version) {
    const headers = { Cookie: [...this.cookies].map(([k,v])=>k+'='+v).join('; ') };
    if (method !== 'GET') headers['X-CSRF-Token'] = this.token;
    if (version !== undefined) headers['If-Match'] = '"'+version+'"';
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch(base+'/api/v1/'+path,{method,headers,body:body?JSON.stringify(body):undefined});
    for (const cookie of response.headers.getSetCookie()) { const [key,...parts] = cookie.split(';')[0].split('='); this.cookies.set(key,parts.join('=')); }
    const data = await response.json();
    assert.equal(response.status,200,method+' '+path+': '+JSON.stringify(data));
    return data;
  }
  async login(username) {
    this.token = (await this.call('auth/csrf')).token;
    await this.call('auth/login','POST',{username,password:passwords.get(username)});
    this.token = (await this.call('auth/csrf')).token;
    return this;
  }
}
const admin = await new Client().login('admin');
const owner = await new Client().login('owner');
const security = await new Client().login('security');
const operator = await new Client().login('operator');
const users = (await admin.call('users')).items;
const uid = name => users.find(user=>user.username===name).id;
const suffix = Date.now().toString(36);
// Disable other isolated test fixtures so only this owned local target is dispatched.
for (const plan of (await security.call('plans?page[size]=200')).items.filter(p=>p.status==='Active')) {
  await security.call('plans/'+plan.id+'/transitions','POST',{toStatus:'Paused',reason:'Isolate real Docker ZAP test'},plan.version);
}
const asset = await owner.call('assets','POST',{code:'ZLIVE-'+suffix,name:'Real ZAP local test',baseUrl:target,environment:'Test',ownerId:uid('owner'),criticality:'Low'});
for (const [username,roleCode] of [['security','SECURITY'],['operator','SCAN_OPERATOR']]) {
  await admin.call('access-grants','POST',{userId:uid(username),roleCode,assetId:asset.id});
}
await assignAsset(admin, asset, users);
let scope = await owner.call('assets/'+asset.id+'/scopes','POST',{changeReason:'Own isolated Docker HTTP target',rules:[{effect:'Include',targetType:'Domain',targetValue:new URL(target).hostname,matchMode:'Exact'}],windows:Array.from({length:7},(_,index)=>({weekdayIso:index+1,startTime:'00:00',endTime:'00:00',endsNextDay:true,timezone:'Asia/Bangkok'}))});
scope = await owner.call(`assets/${asset.id}/scopes/${scope.id}/confirm`,'POST',{reason:'Owned local test container'},scope.version);
scope = await security.call(`assets/${asset.id}/scopes/${scope.id}/decision`,'POST',{decision:'Approved',effectiveFrom:new Date(Date.now()-60000).toISOString(),effectiveUntil:new Date(Date.now()+3600000).toISOString(),reason:'Approve only local test target for one hour'},scope.version);
let profile = await operator.call('profiles','POST',{code:'ZLIVE-'+suffix,name:'Real passive Docker test',spiderKind:'Traditional',activeScanEnabled:false,passiveScanEnabled:true,maxDurationMinutes:5,requestDelayMs:250,threadPerHost:2,authKind:'None',reportFormat:'JSON',serviceUserId:uid('svc-zap')});
profile = await operator.call('profiles/'+profile.id+'/submit','POST',{reason:'Local scan'},profile.version);
profile = await security.call('profiles/'+profile.id+'/decision','POST',{decision:'Approved',reason:'Passive scan of owned fixture'},profile.version);
const scheduledFor = new Date(Date.now()+15000).toISOString();
let plan = await operator.call('plans','POST',{code:'ZLIVE-'+suffix,name:'Owned local real scan',scopeId:scope.id,zapProfileId:profile.id,operatorId:uid('operator'),recurrenceRule:'FREQ=DAILY',timezone:'Asia/Bangkok',effectiveFrom:scheduledFor,effectiveUntil:new Date(Date.now()+600000).toISOString()});
plan = await activatePlan(operator, security, plan);
const created = await operator.call('plans/'+plan.id+'/runs','POST',{scheduledFor});
await writeFile(join(root,'live-plan-ready.json'),JSON.stringify({planId:plan.id,runId:created.id}));
console.log('READY: independently approved local scope/profile/plan and queued run.');
let run;
let last = '';
try {
  for (let attempt=0;attempt<360;attempt++) {
    run = await operator.call('runs/'+created.id);
    const state = run.scanStatus+' / '+run.reportStatus;
    if (state !== last) { console.log('STATE: '+state); last = state; }
    if (run.reportStatus === 'Processed') break;
    assert(!['Failed','Timed Out','Cancelled'].includes(run.scanStatus),JSON.stringify(run));
    assert.notEqual(run.reportStatus,'Rejected',JSON.stringify(run));
    await new Promise(resolve=>setTimeout(resolve,1000));
  }
  assert.equal(run.scanStatus,'Completed');
  assert.equal(run.reportStatus,'Processed');
  assert(run.zapVersion && run.startedAt && run.finishedAt);
  assert(run.findings.items.length>0,'The real scanner should detect missing headers/cookie flags in the fixture.');
  const response = await fetch(base+'/api/v1/runs/'+run.id+'/raw-report',{headers:{Cookie:[...security.cookies].map(([k,v])=>k+'='+v).join('; '),'X-Access-Reason':'Verify locally generated real ZAP report'}});
  assert.equal(response.status,200);
  const raw = await response.json();
  assert(raw.site.some(site=>site['@name'].includes('htqlhdk-zap-target')));
  const result = {passed:true,target,activeScanEnabled:false,zapVersion:run.zapVersion,runId:run.id,scanStatus:run.scanStatus,reportStatus:run.reportStatus,findings:run.findings.items.length,startedAt:run.startedAt,finishedAt:run.finishedAt};
  await writeFile(join(root,'zap-live-results.json'),JSON.stringify(result,null,2));
  console.log('PASS: actual Docker ZAP scan, automatic encrypted import, findings and authorized raw-report retrieval.');
  console.log(JSON.stringify(result));
} finally {
  plan = (await security.call('plans')).items.find(p=>p.id===plan.id);
  if (plan?.status==='Active') await security.call('plans/'+plan.id+'/transitions','POST',{toStatus:'Paused',reason:'Completed isolated real scan check'},plan.version);
}
