import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

const root = process.env.HTQLHDK_TEST_ROOT;
const base = process.env.HTQLHDK_TEST_URL;
assert(root && base && process.env.HTQLHDK_DB_NAME === 'htqlhdk_core_test_local', 'Use the isolated test database.');
const passwords = new Map((await readFile(join(root, '.codex_tmp/local-accounts.txt'), 'utf8')).trim().split(/\r?\n/).map(line => line.split('\t')));
class Client {
  cookies = new Map(); token;
  async call(path, method = 'GET', body, version, expected = 200) {
    const headers = { Cookie: [...this.cookies].map(([k,v])=>k+'='+v).join('; ') };
    if (this.token && method !== 'GET') headers['X-CSRF-Token'] = this.token;
    if (body) headers['Content-Type'] = 'application/json';
    if (version !== undefined) headers['If-Match'] = '"'+version+'"';
    const response = await fetch(base+'/api/v1/'+path,{method,headers,body:body?JSON.stringify(body):undefined});
    for (const cookie of response.headers.getSetCookie()) { const [k,...v] = cookie.split(';')[0].split('='); this.cookies.set(k,v.join('=')); }
    const content = await response.text();
    assert.equal(response.status,expected,method+' '+path+': '+content.slice(0,500));
    return response.headers.get('content-type')?.includes('json') ? JSON.parse(content) : content;
  }
  async csrf() { this.token = (await this.call('auth/csrf')).token; }
  async login(username,password=passwords.get(username)) { await this.csrf(); await this.call('auth/login','POST',{username,password}); await this.csrf(); return this; }
}
const results = [];
const mark = name => { results.push({name,passed:true}); console.log('PASS: '+name); };
const admin = await new Client().login('admin');
const directory = (await admin.call('users')).items;
const uid = name => directory.find(user=>user.username===name).id;
const username = 'customer-'+Date.now().toString(36);
const password = ' '+randomUUID()+'Aa1! ';
const body = {username,displayName:'Khách hàng kiểm thử',password};
const registration = new Client();
// Every registration POST, including a failed CSRF check, counts against the IP limit.
await registration.call('auth/register','POST',body,undefined,400);
await registration.csrf();
await registration.call('auth/register','POST',{...body,roleCode:'ADMIN',accountKind:'Service'},undefined,422);
await registration.call('auth/register','POST',{...body,password:'short'},undefined,422);
const registered = await registration.call('auth/register','POST',body);
assert.equal(registered.username,username);
assert(!JSON.stringify(registered).includes(password));
await registration.call('context','GET',undefined,undefined,401);
await registration.call('auth/register','POST',{...body,username:username.toUpperCase()},undefined,409);
await registration.call('auth/register','POST',{...body,username:username+'-extra'},undefined,429);
mark('Registration enforces CSRF, owner-only fields, password validation, unique normalized username and request limits');

const owner = await new Client().login(username,password);
let context = await owner.call('context');
assert.equal(context.isAdmin,false); assert.equal(context.grants.length,0); assert.equal(context.assets.items.length,0);
await owner.call('users','POST',{username:'must-not-create',displayName:'No',password},undefined,403);
await owner.call('access-grants','POST',{userId:registered.id,roleCode:'SECURITY'},undefined,403);
await owner.call('profiles','POST',{},undefined,403);
const listed = (await owner.call('users')).items;
assert(listed.some(user=>user.id===registered.id));
assert(!listed.some(user=>user.id===uid('security')));
assert(!listed.some(user=>user.id===uid('admin') || user.id===uid('owner2')));
assert(!JSON.stringify(listed).includes('passwordHash'));
mark('New accounts have no privileged grants and cannot browse other customers or create staff permissions');

const asset = await owner.call('assets','POST',{code:'CUSTOMER-'+Date.now().toString(36),name:'Website của khách hàng mới',baseUrl:'https://new-customer.example.invalid/',environment:'Test',ownerId:registered.id,criticality:'Medium'});
const ownAsset = await owner.call('assets/'+asset.id);
assert.equal(ownAsset.ownerId,registered.id); assert.equal(ownAsset.status,'Draft');
context = await owner.call('context'); assert.equal(context.assets.items.length,1);
const otherAsset = (await admin.call('access-assets')).items.find(item=>item.code==='SHOP-DEMO');
await owner.call('assets/'+otherAsset.id,'GET',undefined,undefined,404);
await owner.call('assets/'+asset.id+'/transitions','POST',{toStatus:'Active',reason:'Cannot self approve'},ownAsset.version,403);
await owner.call('assets','POST',{code:'WRONG-'+Date.now().toString(36),name:'Other',baseUrl:'https://other.example.invalid/',environment:'Test',ownerId:uid('owner2'),criticality:'Low'},undefined,403);
mark('Registered owner can declare their own draft asset but cannot see another asset, impersonate another owner or self-approve scans');

const grants = (await admin.call('access-grants')).items;
assert(!grants.some(grant=>grant.userId===registered.id));
const audits = [];
let auditCursor = 0;
for (let pageIndex=0;pageIndex<100;pageIndex++) {
  const batch = (await admin.call('audit-logs?page[size]=200&page[after]='+auditCursor)).items;
  audits.push(...batch);
  if (batch.some(log=>log.action==='auth.register-owner' && log.objectId===String(registered.id))) break;
  if (!batch.length) break;
  auditCursor = batch.at(-1).id;
}
assert(audits.some(log=>log.action==='auth.register-owner' && log.objectId===String(registered.id) && log.outcome==='Success'));
assert(!JSON.stringify(audits).includes(password));
const stored = (await admin.call('users')).items.find(user=>user.id===registered.id);
assert.equal(stored.accountKind,'Human');
await owner.call('auth/logout','POST',undefined,undefined,204);
await owner.call('context','GET',undefined,undefined,401);
const security = await new Client().login('security');
assert((await security.call('context')).grants.some(grant=>grant.role==='SECURITY'));
mark('Registration is audited without passwords, logout invalidates access and staff use the same login');
await writeFile(join(root,'public-entry-results.json'),JSON.stringify({passed:results.length,results},null,2));
console.log('PASS: '+results.length+' public entry and owner-registration integration groups.');
