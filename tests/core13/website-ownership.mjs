import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.env.HTQLHDK_TEST_ROOT;
const base = process.env.HTQLHDK_TEST_URL;
const port = Number(process.env.HTQLHDK_OWNERSHIP_TEST_PORT || 5088);
assert(root && base && new URL(base).hostname === '127.0.0.1');
assert.equal(process.env.HTQLHDK_DB_NAME, 'htqlhdk_core_test_local');
const origin = `http://127.0.0.1:${port}`;
const passwords = new Map((await readFile(join(root, '.codex_tmp/local-accounts.txt'), 'utf8')).trim().split(/\r?\n/).map(row => row.split('\t')));
const clients = [];
class Client {
  cookies = new Map(); token;
  async call(path, method = 'GET', body, version, expected = 200) {
    const headers = { Cookie: [...this.cookies].map(([k,v]) => k+'='+v).join('; ') };
    if (method !== 'GET') headers['X-CSRF-Token'] = this.token;
    if (body) headers['Content-Type'] = 'application/json';
    if (version !== undefined) headers['If-Match'] = '"'+version+'"';
    const response = await fetch(base+'/api/v1/'+path,{method,headers,body:body?JSON.stringify(body):undefined});
    for (const cookie of response.headers.getSetCookie()) { const [k,...v] = cookie.split(';')[0].split('='); this.cookies.set(k,v.join('=')); }
    const result = response.status === 204 ? {} : await response.json();
    if(Array.isArray(expected)) assert.ok(expected.includes(response.status),method+' '+path+': '+JSON.stringify(result));
    else assert.equal(response.status,expected,method+' '+path+': '+JSON.stringify(result));
    return result;
  }
  async login(name) { this.token=(await this.call('auth/csrf')).token; await this.call('auth/login','POST',{username:name,password:passwords.get(name)}); this.token=(await this.call('auth/csrf')).token; clients.push(this); return this; }
}
const results=[];
const mark=name=>{results.push({name,passed:true});console.log('PASS: '+name);};
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const files=new Map();let hold=false,held;
const server=http.createServer((req,res)=>{
  const value=files.get(req.url);
  if (!value) {res.writeHead(404);res.end('missing');return;}
  const send=()=>{res.writeHead(200,{'Content-Type':'text/plain'});res.end(value);};
  if(hold) held=send; else send();
});
await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));
try {
  const admin=await new Client().login('admin'),owner=await new Client().login('owner'),other=await new Client().login('owner2'),security=await new Client().login('security'),operator=await new Client().login('operator');
  const users=(await admin.call('users')).items,uid=name=>users.find(user=>user.username===name).id;
  const suffix=Date.now().toString(36);
  const asset=await owner.call('assets','POST',{code:'OWN-'+suffix,name:'Owned HTTP proof fixture',baseUrl:origin+'/area',environment:'Test',ownerId:uid('owner'),criticality:'Low'});
  for(const [name,role] of [['security','SECURITY'],['operator','SCAN_OPERATOR'],['remediator','REMEDIATOR']])await admin.call('access-grants','POST',{userId:uid(name),roleCode:role,assetId:asset.id});
  let access=(await admin.call('access-assets')).items.find(a=>a.id===asset.id);
  await admin.call(`assets/${asset.id}/assignment`,'POST',{securityOfficerId:uid('security'),operatorId:uid('operator'),remediatorId:uid('remediator'),reason:'Owned verification fixture'},access.version);
  const route=`assets/${asset.id}/ownership`;
  let proof=await owner.call(route);assert.equal(proof.status,'Unverified');
  await other.call(route,'GET',undefined,undefined,404);
  await owner.call(route+'/challenge','POST',{method:'File',status:'Verified'},proof.version,422);
  proof=await owner.call(route+'/challenge','POST',{method:'File'},proof.version);
  assert.match(proof.value,/^htqlhdk-verification=[a-f0-9]{64}$/);
  const publicView=await security.call(route);assert.equal(publicView.canManage,false);assert.equal(publicView.value,undefined);
  await security.call(route+'/challenge','POST',{method:'File'},publicView.version,403);
  await owner.call(route+'/check','POST',{status:'Verified'},proof.version,422);
  mark('Only the asset owner creates proof; neither staff nor browser-supplied state can approve it');

  let scope=await owner.call(`assets/${asset.id}/scopes`,'POST',{changeReason:'Owned fixture',rules:[{effect:'Include',targetType:'URL',targetValue:origin+'/',matchMode:'Prefix'}],windows:Array.from({length:7},(_,i)=>({weekdayIso:i+1,startTime:'00:00',endTime:'00:00',endsNextDay:true,timezone:'Asia/Bangkok'}))});
  scope=await owner.call(`assets/${asset.id}/scopes/${scope.id}/confirm`,'POST',{reason:'Owned fixture'},scope.version);
  scope=await security.call(`assets/${asset.id}/scopes/${scope.id}/decision`,'POST',{decision:'Approved',effectiveFrom:new Date(Date.now()-60000).toISOString(),effectiveUntil:new Date(Date.now()+3600000).toISOString(),reason:'Independent fixture scope'},scope.version);
  let profile=await operator.call('profiles','POST',{code:'OWN-'+suffix,name:'Ownership gate fixture',spiderKind:'Traditional',activeScanEnabled:false,maxDurationMinutes:1,requestDelayMs:250,threadPerHost:2,authKind:'None',reportFormat:'JSON',serviceUserId:uid('svc-zap')});
  profile=await operator.call(`profiles/${profile.id}/submit`,'POST',{reason:'Fixture'},profile.version);
  profile=await security.call(`profiles/${profile.id}/decision`,'POST',{decision:'Approved',reason:'Fixture'},profile.version);
  let plan=await operator.call('plans','POST',{code:'OWN-'+suffix,name:'Unverified plan',scopeId:scope.id,zapProfileId:profile.id,operatorId:uid('operator'),recurrenceRule:'FREQ=DAILY',timezone:'Asia/Bangkok',effectiveFrom:new Date(Date.now()+10*60000).toISOString()});
  const denied=await operator.call(`plans/${plan.id}/submit`,'POST',{reason:'Must be denied'},plan.version,409);assert.equal(denied.code,'OWNERSHIP_REQUIRED');
  mark('Approved scope and configuration still cannot submit a scan plan before ownership proof');

  proof=await owner.call(route);
  await owner.call(route+'/check','POST',{},proof.version);
  async function waitFor(expected,path=route) { for(let attempt=0;attempt<60;attempt++){const result=await owner.call(path);if(result.status===expected)return result;await delay(300);}throw new Error('Ownership state did not become '+expected); }
  proof=await waitFor('Failed');assert.equal(proof.verifiedAt,null);
  await owner.call(route+'/check','POST',{},proof.version,429);
  mark('Missing file does not verify the asset; repeat checks are rate limited');
  files.set(new URL(proof.fileUrl).pathname,proof.value+'\n');
  await delay(31000);proof=await owner.call(route);
  await owner.call(route+'/check','POST',{},proof.version);
  proof=await waitFor('Verified');assert.ok(new Date(proof.validUntil)>new Date());
  plan=await operator.call(`plans/${plan.id}/submit`,'POST',{reason:'Real file was verified'},plan.version);
  plan=await security.call(`plans/${plan.id}/decision`,'POST',{decision:'Approved',reason:'Verified control'},plan.version);assert.equal(plan.status,'Active');
  mark('Windows verification worker reads the real file; only then can the plan activate');
  await owner.call(`assets/${asset.id}/scopes`,'POST',{changeReason:'Must reject expansion',rules:[{effect:'Include',targetType:'URL',targetValue:origin+'/',matchMode:'Prefix'},{effect:'Include',targetType:'Domain',targetValue:'other.example.org',matchMode:'Exact'}],windows:[{weekdayIso:1,startTime:'00:00',endTime:'00:00',endsNextDay:true,timezone:'Asia/Bangkok'}]},undefined,422);
  mark('A verified asset cannot expand its include rules to an unrelated website');

  const originalAsset=await owner.call('assets/'+asset.id);
  await owner.call('assets/'+asset.id,'PATCH',{baseUrl:origin+'/changed'},originalAsset.version,409);
  proof=await owner.call(route);
  proof=await owner.call(route+'/challenge','POST',{method:'File'},proof.version);
  assert.equal((await operator.call('plans')).items.find(p=>p.id===plan.id).status,'Paused');
  const draft=await owner.call('assets','POST',{code:'RACE-'+suffix,name:'Ownership race fixture',baseUrl:origin+'/draft',environment:'Test',ownerId:uid('owner'),criticality:'Low'});
  const draftRoute=`assets/${draft.id}/ownership`;
  let raceProof=await owner.call(draftRoute);raceProof=await owner.call(draftRoute+'/challenge','POST',{method:'File'},raceProof.version);
  files.set(new URL(raceProof.fileUrl).pathname,raceProof.value);hold=true;
  await owner.call(draftRoute+'/check','POST',{},raceProof.version);await waitFor('Checking',draftRoute);
  for(let i=0;i<40&&!held;i++)await delay(100);assert(held);
  const currentAsset=await owner.call('assets/'+draft.id);
  await owner.call('assets/'+draft.id,'PATCH',{baseUrl:origin+'/changed'},currentAsset.version);
  hold=false;held();await delay(1500);raceProof=await owner.call(draftRoute);assert.equal(raceProof.status,'Unverified');
  mark('Approved asset edits remain blocked; new challenges pause plans and draft URL changes defeat an in-flight proof race');

  const sql=`UPDATE htqlhdk.asset SET ownership=jsonb_set(ownership,'{expiresAt}',to_jsonb(now()-interval '1 minute')) WHERE id=${asset.id};`;
  const container=process.env.HTQLHDK_OWNERSHIP_TEST_CONTAINER;
  const dbResult=container?(assert.match(container,/^htqlhdk-ownership-test-[a-f0-9]+$/),spawnSync('docker',['exec','-i',container,'psql','-U','postgres','-d','htqlhdk_core_test_local','-v','ON_ERROR_STOP=1'],{input:sql,encoding:'utf8'})):spawnSync('psql',['-v','ON_ERROR_STOP=1'],{input:sql,encoding:'utf8'});
  assert.equal(dbResult.status,0,'Isolated expiry fixture failed');
  proof=await owner.call(route);assert.equal(proof.status,'Expired');await owner.call(route+'/check','POST',{},proof.version,409);
  mark('Expired challenges cannot be reused');
  const dnsAsset=await owner.call('assets','POST',{code:'DNS-'+suffix,name:'Non-matching public DNS proof',baseUrl:'https://ownership-fixture.example.org/',environment:'Test',ownerId:uid('owner'),criticality:'Low'});
  const dnsRoute=`assets/${dnsAsset.id}/ownership`;
  let dns=await owner.call(dnsRoute);dns=await owner.call(dnsRoute+'/challenge','POST',{method:'DnsTxt'},dns.version);
  assert.equal(dns.dnsName,'_htqlhdk-verification.ownership-fixture.example.org');
  await owner.call(dnsRoute+'/check','POST',{},dns.version);dns=await waitFor('Failed',dnsRoute);assert.notEqual(dns.status,'Verified');
  mark('Public DNS TXT verification does not accept a domain without the issued token');
  let limited=false;
  for(let index=0;index<6;index++){
    const item=await owner.call('assets','POST',{code:`RATE-${suffix}-${index}`,name:'Ownership rate fixture',baseUrl:origin+'/rate-'+index,environment:'Test',ownerId:uid('owner'),criticality:'Low'});
    const path=`assets/${item.id}/ownership`;
    let challenge=await owner.call(path);challenge=await owner.call(path+'/challenge','POST',{method:'File'},challenge.version);
    const result=await owner.call(path+'/check','POST',{},challenge.version,[200,429]);
    if(result.code==='OWNERSHIP_RATE_LIMIT'){limited=true;break;}
  }
  assert(limited,'Owner-wide verification request limit must survive creation of new assets');
  mark('Owner-wide request limits cannot be bypassed by creating fresh assets');
  await writeFile(join(root,'ownership-results.json'),JSON.stringify({passed:results.length,results},null,2));
} finally {
  if(held&&hold)held();
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  for(const client of clients){try{await client.call('auth/logout','POST');}catch{}}
}
