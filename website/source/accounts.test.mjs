import worker from '../dist/server/index.js';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
const db=new DatabaseSync(':memory:');
const migrate=n=>db.exec(readFileSync('drizzle/'+n+'.sql','utf8'));
for(const n of ['0001_admin','0002_friends','0003_activity'])migrate(n);
db.exec(`INSERT INTO care_members VALUES(1,'old-owner','owner@example.invalid',1,2),(2,'old-user','prior@example.invalid',1,2);
INSERT INTO care_shares VALUES(2,'demo',3,'{}');
INSERT INTO social_profiles VALUES(1,'old-owner','Owner','','a'),(2,'old-user','Prior','','b');
INSERT INTO social_links VALUES('friends',1,2,1);`);
migrate('0004_accounts');
migrate('0005_memory');
const env={CARE_OWNER_ID:createHash('sha256').update('care-groq-setup-v1/old-owner').digest('hex').slice(0,24),
 DB:{batch:async list=>Promise.all(list.map(s=>s.run())),prepare(q){
   const stmt=db.prepare(q);
   function bind(...a){return {bind,run:()=>({meta:stmt.run(...a)}),first:()=>stmt.get(...a),all:()=>({results:stmt.all(...a)})}}
   return bind();
 }}};
const origin='https://unit.example';
function call(path,cookie='',data,extra={}){
 return worker.fetch(new Request(origin+path,{method:data?'POST':'GET',headers:{
   origin,cookie,'content-type':'application/json','x-care-form':'1',...extra
 },body:data?JSON.stringify(data):undefined}),env);
}
function ticket(r){
 assert.equal(r.status,200);
 const value=r.headers.get('set-cookie');
 assert.match(value,/; Path=\/; HttpOnly; Secure; SameSite=Lax;/);
 return value.split(';')[0];
}
const setup='/owner-setup',api='/account',manage='/admin/accounts';
const auth={username:'Example',password:randomUUID(),action:'signup',is_admin:1,identity:'old-owner'};
const ownerForm={username:'Private',password:randomUUID()};
// Exercise direct access on a fresh visit before any owner setup or analysis.
db.exec('SAVEPOINT public_signup');
for(const mode of ['signup','login']){
 const page=await call('/'+mode);
 assert.equal(page.status,200);
 assert((await page.text()).includes('data-mode="'+mode+'"'));
}
const first=ticket(await call(api,'',auth));
assert.equal((await call('/admin',first)).status,403);
assert.equal((await call(manage,first,{action:'issue',id:2})).status,403);
assert.equal((await call('/owner-setup',first)).status,403);
assert.equal((await call('/sharing',first,{action:'list'})).status,200);
assert.equal((await call(api,first,{action:'logout'})).status,200);
const again=ticket(await call(api,'',{...auth,action:'login'}));
assert.match(await (await call('/login',again)).text(),/data-mode="member"/);
assert.equal(db.prepare('SELECT count(*) n FROM care_members WHERE is_admin=1').get().n,0);
db.exec('ROLLBACK TO public_signup; RELEASE public_signup');
const r=await call(setup),pair=ticket(r);
const id=(await r.text()).match(/<code>([a-f0-9]{64})<\/code>/)[1];
assert.equal((await call(setup,pair,ownerForm)).status,403);
env.CARE_BOOTSTRAP_ID=id;
assert.equal((await call(setup,'',ownerForm)).status,403);
assert.equal((await call(setup,pair,ownerForm,{origin:'https://other.invalid'})).status,403);
const owner=ticket(await call(setup,pair,ownerForm));
assert.equal((await call(setup,pair,ownerForm)).status,403);
assert.equal((await call('/admin',owner)).status,200);
await call('/',owner);
const report=async()=> (await call('/admin/data',owner,{})).json();
assert.equal((await report()).guestVisits,0);
assert.equal((await call('/')).status,200);
await call('/index.html');
await call('/login');
await worker.fetch(new Request(origin+'/',{method:'HEAD'}),env);
assert.equal((await report()).guestVisits,2);
assert.equal((await report()).funnel.visit,3);
assert.equal((await report()).totals.users,2);
assert.doesNotMatch(await (await call('/login')).text(),/chatgpt|google/i);
assert.equal((await call(api,'',{...auth,password:'x'.repeat(11)})).status,400);
assert.equal((await call(api,'',{...auth,password:'x'.repeat(73)})).status,400);
assert.equal((await call(api,'',auth,{'x-care-form':''})).status,403);
const normal=ticket(await call(api,'',auth));
assert.equal((await call(api,'',{...auth,username:'example'})).status,409);
assert.equal(db.prepare('SELECT count(*) n FROM care_members WHERE is_admin=1').get().n,1);
assert.match(db.prepare('SELECT passhash FROM care_members WHERE id=3').get().passhash,/^\$2[aby]\$10\$/);
for(const session of ['',normal])for(const path of ['/admin','/admin/','/admin.html','/static/admin-ui.js','/static/admin.css','/admin/data',manage,'/setup']){
 for(const data of [null,{action:'disable',id:2}]){
   const res=await call(path,session,data,{'oai-authenticated-user-id':'old-owner'});
   assert.equal(res.status,403,path);
   assert.equal(await res.text(),'Not authorized');
 }
}
console.log('Anonymous and ordinary sessions denied admin HTML, assets, data and actions, including forged identity headers.');
assert.equal((await call(manage,owner,{action:'disable',id:1})).status,409);
assert.equal((await call(manage,owner,{action:'issue',id:2},{origin:'null'})).status,403);
const issue=async id=>(await (await call(manage,owner,{action:'issue',id})).json()).code;
const link={action:'redeem',username:'Former',code:await issue(2),password:randomUUID()};
const former=ticket(await call(api,'',link));
assert.equal((await call(api,'',link)).status,400);
const friends=await (await call('/api/friends',former,{action:'list'})).json();
assert.equal(friends.profile.nickname,'Prior');
assert.equal(friends.links.length,1);
const shared=await (await call('/sharing',former,{action:'list'})).json();
assert.equal(shared.member.id,2);assert.equal(shared.items.length,1);
const view=await (await call('/admin/data',owner,{q:'form',sort:'status'})).json();
assert.equal(view.items.length,1);assert.equal(view.items[0].username,'Former');
assert.equal(view.totals.shared,1);
assert.doesNotMatch(JSON.stringify(view),/passhash|code_hash|old-user|prior@example|\$2b/);
const login={...auth,action:'login'};
const reset={...login,action:'redeem',password:randomUUID(),code:await issue(3)};
db.exec('UPDATE care_members SET code_until=1 WHERE id=3');
assert.equal((await call(api,'',reset)).status,400);
reset.code=await issue(3);
const session=ticket(await call(api,'',reset));
assert.equal((await call(api,'',reset)).status,400);
assert.equal((await call('/sharing',normal,{action:'list'})).status,401);
assert.equal((await call(api,'',login)).status,401);
const change={action:'change',current:reset.password,password:randomUUID()};
assert.equal((await call(api,session,change)).status,200);
assert.equal((await call('/sharing',session,{action:'list'})).status,401);
login.password=change.password;
const valid=ticket(await call(api,'',login));
for(const action of ['disable','enable']){
 assert.equal((await call(manage,owner,{action,id:3})).status,200);
 assert.equal((await call('/sharing',valid,{action:'list'})).status,401);
 if(action==='disable')assert.equal((await call(api,'',login)).status,401);
}
// Revocation affects only the requesting username, including already open devices.
const deviceA=ticket(await call(api,'',login)),deviceB=ticket(await call(api,'',login));
assert.equal((await call(api,deviceA,{action:'logoutAll'},{origin:'null'})).status,403);
for(const url of ['/friends','/static/friends.html']){
 const page=await call(url,deviceB);
 assert.equal(page.status,200);
 assert.match(page.headers.get('cache-control'),/no-store/);
 assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
}
assert.equal((await call(api,deviceA,{action:'logoutAll'})).status,200);
for(const cookie of [deviceA,deviceB]){
 assert.equal((await call('/api/friends',cookie,{action:'list'})).status,401);
 assert.equal((await call('/static/friends.html',cookie)).status,302);
}
assert.equal((await call('/admin',owner)).status,200);
assert.equal((await call('/sharing',former,{action:'list'})).status,200);
const last=ticket(await call(api,'',login));
const anotherDevice=ticket(await call(api,'',login));
const originalFetch=globalThis.fetch;
let external=0,outgoing;
globalThis.fetch=async(url,opts)=>{
 const payload=JSON.parse(opts.body);
 outgoing=(payload.messages||payload.input)[0].content;
 external++;return Response.json({status:'completed',
 output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'OK'}]}],
 choices:[{message:{content:'OK'}}]})};
try{
 env.GROQ_API_KEY=env.OPENAI_API_KEY=randomUUID();
 const question={message:'How do I upload a recording?',consent_to_external_processing:true};
 const memoryPath='/api/memory';
 const readMem=async cookie=>(await call(memoryPath,cookie,{action:'read'})).json();
 assert.equal((await call(memoryPath,'',{action:'read'})).status,401);
 assert.equal((await call(memoryPath,last,{action:'read'},{origin:'null'})).status,403);
 const empty=await readMem(last);
 assert.equal(empty.memory,null);
 const memory={style:'Keep it short',interest:'EEG',favorite:'Follow the tide',experiments:[{activity:'A quiet minute',rating:'Helpful'}]};
 const save={action:'save',revision:empty.revision,consent:true,memory};
 assert.equal((await call(memoryPath,last,{...save,consent:false})).status,400);
 for(const invalid of [{text:'unwanted'},{style:'unlisted'},{experiments:Array(6).fill(memory.experiments[0])},{experiments:[{...memory.experiments[0],heart:90}]}])
   assert.equal((await call(memoryPath,last,{...save,memory:{...memory,...invalid}})).status,400);
 assert.equal((await call(memoryPath,former,save)).status,409);
 const saved=await (await call(memoryPath,last,save)).json();
 assert.deepEqual(saved.memory,memory);
 assert.equal((await readMem(anotherDevice)).preview,saved.preview);
 assert.equal((await readMem(former)).memory,null);
 assert.equal((await readMem(owner)).memory,null);
 const directory=await (await call('/admin/data',owner,{})).text();
 assert(!directory.includes('Helpful')&&!directory.includes('assistant_memory'));
 const attachment={...question,memory_revision:saved.revision,share_memory:true};
 assert.equal((await call('/chat',last,{...attachment,share_memory:false})).status,400);
 assert.equal((await call('/chat',former,attachment)).status,409);
 assert.equal((await call('/chat',last,attachment)).status,200);
 assert(outgoing.includes(saved.preview));
 assert(!outgoing.includes(saved.revision));
 assert.equal((await call('/chat',last,question)).status,200);
 assert(!outgoing.includes(saved.preview));
 const updated=await (await call(memoryPath,last,{...save,revision:saved.revision,memory:{...memory,experiments:[]}})).json();
 assert(!updated.preview.includes('Helpful'));
 assert.equal((await call('/chat',last,attachment)).status,409);
 assert.equal((await call(memoryPath,last,{action:'forget',revision:saved.revision})).status,409);
 assert.equal((await call(memoryPath,last,{action:'forget',revision:updated.revision})).status,200);
 assert.equal((await readMem(anotherDevice)).memory,null);
 assert.equal((await call('/chat',last,{...attachment,memory_revision:updated.revision})).status,409);
 console.log('Memory defaults, consent, session isolation, cross-device edits, stale attachments, private forwarding and deletion passed.');
 for(let i=3;i<=20;i++)assert.equal((await call('/chat',last,question)).status,200);
 assert.equal((await call('/chat',last,question)).status,429);
 assert.equal(external,20);
 assert.equal((await call('/chat',former,question)).status,200);
 assert.equal(external,21);
 assert.equal((await call('/chat',last,{...question,message:'a'.repeat(9000)})).status,413);
 assert.equal((await call('/sharing',last,{action:'list',pad:'€'.repeat(800)})).status,413);
 assert.equal((await call('/api/friends',last,{action:'list',pad:'a'.repeat(33000)})).status,413);
 assert.equal((await call(api,last,{action:'logoutAll',pad:'a'.repeat(2100)})).status,403);
 assert.equal((await call('/admin/data',owner,{q:'x'.repeat(1050)})).status,400);
}finally{globalThis.fetch=originalFetch;delete env.GROQ_API_KEY;delete env.OPENAI_API_KEY}
console.log('Multi-device revocation, private page policies, per-account AI quota and request byte limits passed.');

assert.equal((await call(api,last,{action:'logout'})).status,200);
assert.equal((await call('/sharing',last,{action:'list'})).status,401);
for(let i=0;i<9;i++)assert.equal((await call(api,'',{...login,password:randomUUID()})).status,i===8?429:401);
console.log('Private enrollment, preserved relationships and shares, CSRF, expiry, reuse, logout, password changes, suspension and rate limits passed.');
db.close();
