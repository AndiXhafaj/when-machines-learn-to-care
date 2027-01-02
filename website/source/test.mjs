import worker from '../dist/server/index.js';
// The original endpoint tests use partial mock databases from before enrollment.
const w={fetch:(request,env)=>worker.fetch(request,{...env,DB:{
 ...env.DB,prepare(sql){
   if(sql==='SELECT id FROM care_members WHERE is_admin=1')return {first:()=>null};
   if(sql.startsWith('INSERT INTO care_limits'))return {bind:()=>({first:()=>({attempts:1})})};
   if(!env.DB&&sql.startsWith('SELECT sealed'))return {first:()=>null};
   return env.DB.prepare(sql);
 }
}})};
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const origin='https://unit.example';
const read=async path=>w.fetch(new Request(origin+path),{});
const html=await (await read('/')).text();
for(const path of html.matchAll(/(?:src|href)="(\/static\/[^"]+)"/g))assert.equal((await read(path[1])).status,200);
for(const name of ['sectionLab','sectionAnalyze','sectionPatterns','sectionSports','uploadBtn','historyBtn','trainSample','labStart'])assert(html.includes('id="'+name+'"'));
assert.equal((await read('/static/physio_history.db')).status,404);
assert.equal((await read('/source/worker.js')).status,404);
const token=randomUUID(),env={OPENAI_API_KEY:token};
const post=(msg,consent=true,config=env,signed=true)=>w.fetch(new Request(origin+'/chat',{method:'POST',headers:{origin,'content-type':'application/json',...(signed?{'oai-authenticated-user-id':'test'}:{})},body:JSON.stringify({message:msg,person:'private',consent_to_external_processing:consent})}),config);
const responseBody=text=>({status:'completed',output:[
 {type:'reasoning'},{type:'message',role:'assistant',content:[{type:'output_text',text}]}
]});
let calls=0;
globalThis.fetch=async(url,options)=>{
 calls++;
 assert.equal(url,'https://api.openai.com/v1/responses');
 const {input:messages,model,store,reasoning,text}=JSON.parse(options.body);
 assert.equal(model,'gpt-6-luna');
 assert.equal(store,false);
 assert.deepEqual(reasoning,{effort:'low'});
 assert.deepEqual(text,{verbosity:'low'});
 assert.equal(messages.length,2);
 assert.match(messages[0].content,/Medaur, the BITalino assistant/);
 assert.equal(messages[1].role,'user');
 assert(options.headers.Authorization==='Bearer '+token);
 assert(!options.body.includes('private')&&!options.body.includes(token));
 return Response.json(responseBody('Hello!'));
};
assert.equal((await post('Hi',true,{})).status,503);
assert.equal((await post('Hi',false)).status,400);
assert.equal((await post('Hi',true,env,false)).status,401);
assert.equal((await post('My ECG?')).status,200);
assert.equal(calls,0);
assert.equal((await (await post('Hello')).json()).bot_response,'Hello!');
assert.equal(calls,1);
assert.equal((await (await post('How do I import my ECG file?')).json()).bot_response,'Hello!');
assert.equal(calls,2);
assert.equal((await post('gsk_'+randomUUID())).status,400);
assert.equal((await post(token)).status,400);
assert.equal((await post('Explain my EEG readings')).status,200);
assert.equal(calls,2);
const topics=Array.from(html.matchAll(/data-question="([^"]+)"/g),m=>m[1]);
assert.equal(topics.length,3);
for(const q of topics)assert.equal((await (await post(q)).json()).bot_response,'Hello!');
assert.equal(calls,5);
await post('How does my ECG compare with 92 bpm?');
assert.equal(calls,5);
const status=await w.fetch(new Request(origin+'/chat/status'),env);
assert.deepEqual(await status.json(),{configured:true,signedIn:false});
assert.equal(status.headers.get('cache-control'),'no-store');
assert.equal((await (await read('/chat/status')).json()).configured,false);
assert(html.includes('Open Medaur, your BITalino assistant')&&html.includes('Which channel is my EEG?'));
globalThis.fetch=async()=>Response.json(responseBody(token));
assert.equal((await post('Hello')).status,503);
globalThis.fetch=async()=>Response.json({...responseBody('Partial'),status:'incomplete'});
assert.equal((await post('Hello')).status,503);
globalThis.fetch=async()=>new Response(null,{status:429});
assert.equal((await post('Hello')).status,429);
globalThis.fetch=async()=>{throw Error(token)};
const err=await post('Hi');
assert.equal(err.status,503);assert(!(await err.text()).includes(token));
console.log('Site assets, navigation, privacy, OpenAI auth, consent and failure tests passed.');
assert(html.includes('id="viewFingerprint"'));
assert(html.indexOf('/static/insights.js') < html.indexOf('/static/dashboard.js'));
const sample=(await (await read('/static/session-demo.json')).json())[0].dashboard;
assert.equal(sample.adaptive.heart.n,3);
assert.equal(sample.adaptive.heart.typical,71.173);
assert.deepEqual(sample.change_points.points.map(p=>p.start),[15,25,30,45]);
assert.equal(sample.change_points.points[1].changes[0].metric,'heart');
assert.equal(sample.synchronization.overlap_seconds,25);
assert.deepEqual(sample.synchronization.first,{alpha:15,beta:15,heart:25,skin:30});
assert.equal(sample.synchronization.curves.alpha_heart.at(-1).lag,10);
assert.equal(sample.synchronization.curves.alpha_heart.at(-1).r,-.812);
for(const sensor of ['eeg','ecg','eda'])assert.equal(sample.fingerprint.channels[sensor].n,3);
assert.equal((await read('/static/fingerprint.py')).status,200);
console.log('Timing and fingerprint assets verified');
for(const route of ['personal-baseline','physiological-trends']){
 assert(!html.includes('fetch(`/'+route+'?'));
 assert(html.includes('localAPI(`/'+route+'?'));
}
for(const name of ['sectionLive','sectionLivePanel','lvStart','lvSim','lvStop','lvAnalyze','lvDownload'])assert(html.includes('id="'+name+'"'));
assert(html.indexOf('/static/bitalino.js')<html.indexOf('/static/live.js'));
const bridge=await read('/static/BITalino-Bridge.zip');
assert.equal(bridge.headers.get('Content-Type'),'application/zip');
assert.equal(new DataView(await bridge.arrayBuffer()).getUint32(0),0x504b0304);
console.log('Live monitor controls and bridge package verified');
assert(html.includes('id="uploadLayout"'));
assert(html.includes('value="eeg3"'));
assert(!html.includes('so heart rate can be judged intelligently'));
assert(html.includes("form.append('layout'"));
const recordingJS=await (await read('/static/dashboard.js')).text();
assert(recordingJS.includes('recording_summary'));
assert(recordingJS.includes('Raw only'));
console.log('Single-file analysis controls verified');
import {runInNewContext} from 'node:vm';
for(const name of ['biRaw','biText','biAdd','biRate','biFile','biPaste','biPreview','uploadLayout','fileInput','fileList']){
 assert.equal(html.split('id="'+name+'"').length,2,name);
}
assert(html.includes("form.append('raw_rate'"));
const board=runInNewContext((await (await read('/static/bit-import.js')).text())+'\nboardInfo');
const meta={device:'bitalino_rev','sampling rate':100,column:'nSeq I1 I2 O1 O2 A1 A2 A3 A4 A5 A6'.split(' '),
 channels:[1,2,3,4,5,6],sensor:['ECGBIT','EDABITREV','EEGBITREV','RAW','RAW','RAW'],
 resolution:[4,1,1,1,1,10,10,10,10,6,6]};
const txt='\ufeff# OpenSignals Text File Format. Version 1\r\n# '+JSON.stringify({'hidden-id':meta})+'\r\n# EndOfHeader\r\n';
const boardTest=board(txt,'auto','');
assert.equal(boardTest.title,'BITalino Revolution');
assert.equal(boardTest.rate,100);
assert(!JSON.stringify(boardTest).includes('hidden-id'));
assert.deepEqual([...boardTest.chips],['A1 · ECG · 10-bit','A2 · EDA · 10-bit','A3 · EEG · 10-bit']);
assert.equal(board(txt,'eeg3','').chips.length,1);
assert(board('500','auto','').warning);
assert(board('512 420 521','auto','100').bare);
assert.equal(board('0 1 1 0 0 512 420 521 0 1 1','auto','100').chips.length,3);
console.log('BITalino TXT preview and paste controls verified');
assert.equal((await post('sk-'+randomUUID())).status,400);
assert.equal((await w.fetch(new Request(origin+'/setup',{method:'POST'}),env)).status,405);
globalThis.fetch=async(url,options)=>{
 assert.equal(JSON.parse(options.body).model,'custom-model');
 return Response.json(responseBody('OK'));
};
assert.equal((await (await post('Help',true,{...env,OPENAI_MODEL:'custom-model'})).json()).bot_response,'OK');
const localSource=await (await read('/static/local.js')).text();
const makeNode=localName=>({localName,children:[],append(...nodes){this.children.push(...nodes)}});
const nodes={chatLog:makeNode('div'),chatIntro:{},careHelp:{open:true}};
const renderTurn=runInNewContext(localSource.slice(localSource.indexOf('function addChatTurn('),localSource.indexOf("el('chatTopics').onclick"))+'\naddChatTurn',{document:{createElement:makeNode},el:name=>nodes[name]});
renderTurn('What does EEG do?', 'A quick guide\n- **EEG** picks up tiny electrical signals.\n- <img src=x>\n\n1. Check the label.');
const [question,answer]=nodes.chatLog.children[0].children;
assert.equal(question.textContent,'What does EEG do?');
assert.equal(answer.children[2].localName,'ul');
assert.equal(answer.children[2].children[0].children[1].textContent,'EEG');
assert.equal(answer.children[2].children[1].children[0],'<img src=x>');
assert.equal(answer.children[3].localName,'ol');
assert(nodes.chatIntro.hidden&&!nodes.careHelp.open);
console.log('Chat topics, personal measurement handling and formatted replies passed');

assert.equal(answer.children[0].textContent,'Medaur');
assert(html.includes('id="assistantTitle">Medaur</h2>'));
assert.equal(html.split('src="/static/medaur.svg"').length,4);
const logo=await read('/static/medaur.svg');
assert.match(logo.headers.get('content-type'),/^image\/svg\+xml/);
assert((await logo.text()).includes('Medaur'));
console.log('Medaur identity and logo verified');
assert(html.includes('Inspired by the Illyrian guardian Medaurus'));
assert.match(html,/id="uploadPerson"[^>]+required/);
assert(html.includes("form.append('person',person)"));
assert(html.includes('nameField.focus()'));
assert((await (await read('/static/local.js')).text()).includes('demoRecordings.add(file)'));
assert.equal(html.match(/data-mode="/g).length,5);
for(const mode of ['analyze','live','lab','sports','patterns'])assert(html.includes('data-mode="'+mode+'"'));
assert(html.includes('id="launchDrop"') && html.includes('id="launchBack"'));
assert.equal((await read('/static/phone.webp')).status,404);
assert(html.includes('class="ribbon"'));
const tourModes=Array.from(html.matchAll(/data-open="(\w+)"/g),match=>match[1]);
assert.deepEqual(tourModes,['analyze','live','lab','sports','patterns']);
assert(html.includes('id="exploreDown"'));
assert.equal((await read('/static/tour.js')).status,200);

// Run the shipped browser code with a stub analysis runtime and no real visitor data.
const privacySource=await (await read('/static/privacy.js')).text();
const scienceSource=await (await read('/static/science.js')).text();
for(const [setting,legacy,enabled] of [[null,false,false],[null,true,true],['session',true,false],['device',false,true]]){
 const storage=new Map([['careRetention',setting],['careChat','off'],['physioPatternProfiles','old']]);
 if(legacy)storage.set('careSaved','1');
 const privacy=runInNewContext(privacySource+'\ncarePrivacy',{
   localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)},
   document:{getElementById:()=>({})},window:{addEventListener(){}}
 });
 assert.equal(privacy.persist,enabled);
 assert.equal(privacy.chat,false);
 assert.equal(privacy.profiles.getItem('physioPatternProfiles'),enabled?'old':undefined);
 privacy.profiles.setItem('physioPatternProfiles','new');
 assert.equal(storage.get('physioPatternProfiles'),enabled?'new':'old');
 let opened=0;
 const messages=[];
 const analyze=runInNewContext(scienceSource+'\n(event)=>{onmessage(event);return queue}',{
   indexedDB:{open(){opened++;throw Error('storage unavailable')}},
   postMessage:msg=>messages.push(msg),importScripts(){},
   fetch:async()=>new Response(''),
   loadPyodide:async()=>({FS:{writeFile(){}},loadPackage:async()=>{},runPython:()=>()=>'{"status":200,"value":{"ok":true}}'})
 });
 await analyze({data:{id:1,request:{path:'/upload',method:'POST'},files:[],persist:privacy.persist}});
 assert.equal(opened,enabled?1:0);
 assert.equal(messages.at(-1).result.value.ok,true);
}
console.log('Session isolation, profile retention and storage fallback verified');

assert(html.includes('class="siteAccount" href="/login"'));
for(const member of [false,true]){
 const headers=member?{'oai-authenticated-user-id':'test-owner-id','oai-authenticated-user-email':'guest@example.invalid'}:{};
 const login=await w.fetch(new Request(origin+'/login?previous=1&return_to=https://outside.invalid',{headers}),{});
 assert.equal(login.status,200);
 assert.match(login.headers.get('cache-control'),/no-store/);
 const content=await login.text();
 assert(!content.includes('test-owner-id')&&!content.includes('guest@example.invalid')&&!content.includes('outside.invalid'));
 assert(!content.includes('<input'));
 assert(content.includes('href="/signin-with-chatgpt?return_to=%2Flogin" target="_top"'));
 assert(content.includes('href="/signout-with-chatgpt?return_to=%2F" target="_top"'));
 assert.equal(content.includes('<section hidden>\n    <h1>Sign in to chat'),member);
 const page=await (await w.fetch(new Request(origin,{headers}),{})).text();
 assert.equal(page.includes('href="/signup"'),!member);
 assert(page.includes(member?'<span>Account</span>':'<span>Log in</span>'));
}
assert.equal((await w.fetch(new Request(origin+'/login',{method:'POST'}),{})).status,405);
console.log('Hosted login, guest access and signed-in view verified');

// In-memory equivalent of the hosted D1 binding, with synthetic identities only.
{
 const {DatabaseSync}=await import('node:sqlite');
 const {readFileSync}=await import('node:fs');
 const {createHash}=await import('node:crypto');
 const hash=value=>createHash('sha256').update(value).digest('hex');
 const database=new DatabaseSync(':memory:');
 database.exec(readFileSync('drizzle/0001_admin.sql','utf8'));
 database.exec(readFileSync('drizzle/0003_activity.sql','utf8'));
 database.exec(readFileSync('drizzle/0004_accounts.sql','utf8'));
 const env={CARE_OWNER_ID:hash('care-groq-setup-v1/owner').slice(0,24),
   DB:{batch:async statements=>Promise.all(statements.map(s=>s.run())),prepare(sql){
     const stmt=database.prepare(sql);
     function bound(...args){return {bind:bound,first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})}}
     return bound();
   }}};
 const call=(path,user,data,from=origin)=>w.fetch(new Request(origin+path,{
   method:data?'POST':'GET',headers:{origin:from,'content-type':'application/json',...(user?{'oai-authenticated-user-id':user,'oai-authenticated-user-email':user+'@example.invalid'}:{})},
   body:data?JSON.stringify(data):undefined}),env);
 for(const who of [undefined,'visitor'])for(const path of ['/admin','/admin/','/admin/data','/admin/unlock','/admin.html','/static/admin-ui.js','/static/admin.css']){
   for(const data of [null,{}]){
     const denied=await call(path,who,data);
     assert.equal(denied.status,403);
     assert.equal(await denied.text(),'Not authorized');
     assert.match(denied.headers.get('cache-control'),/no-store/);
   }
 }
 assert.equal((await call('/admin.html','owner')).status,404);
 assert.equal((await call('/admin/unlock','owner',{})).status,404);
 assert.equal((await call('/admin/data','owner',{},'https://other.invalid')).status,403);
 for(const path of ['/admin','/static/admin-ui.js','/static/admin.css']){
   const response=await call(path,'owner');
   assert.equal(response.status,200);
   assert(!/password|unlock/i.test(await response.text()));
 }
 const load=async(filter={})=>{
   const res=await call('/admin/data','owner',filter);
   assert.equal(res.status,200);return res.json();
 };
 const empty=await load();
 assert.equal(empty.totals.users,0);assert.equal(empty.funnel,null);assert.equal(empty.guestVisits,null);assert.equal(empty.installs,0);assert.equal(empty.firstOpens,0);
 assert.equal(empty.series.length,30);
 assert(empty.series.every(x=>x.active===null&&x.fresh===null));
 for(const user of ['one','two','one',undefined])await call('/',user);
 const report={action:'share',summary:{heart_rate:73,alpha:24,file_name:'omit',message:'omit'},member:1};
 assert.equal((await call('/sharing','one',report)).status,400);
 report.consent=true;
 const shared=await (await call('/sharing','one',report)).json();
 assert.equal(shared.items.length,1);
 assert.deepEqual(JSON.parse(shared.items[0].summary),{heart_rate:73,alpha:24});
 assert.equal((await call('/sharing','two',report)).status,400);
 const remove={action:'remove',key:shared.items[0].digest};
 await call('/sharing','two',remove);
 const result=await load();
 assert.equal(result.totals.users,2);assert.equal(result.totals.shared,1);
 assert.equal(result.series.at(-1).active,2);assert.equal(result.series.at(-1).fresh,2);
 assert.equal(result.series.at(-2).active,null);assert.equal(result.funnel.visit,4);
 assert.equal(result.guestVisits,1);
 assert.equal(result.guestSince,Math.floor(Date.now()/86400000));
 assert.deepEqual(Object.keys(result.items[0]),['id','username','legacy','signup','last_login','status']);
 assert(!JSON.stringify(result).includes('heart_rate'));
 for(const invalid of [{action:'history',member:1},{sort:'invalid'},{dir:'other'},{page:-1}]){
   assert.equal((await call('/admin/data','owner',invalid)).status,400);
 }
 assert.equal((await (await call('/sharing','one',remove)).json()).items.length,0);
 assert.equal((await load()).totals.shared,0);
 const day=86400000,midnight=Math.floor(Date.now()/day)*day;
 const insert=database.prepare('INSERT INTO care_members(identity,email,first_seen,last_seen) VALUES(?,?,?,?)');
 for(let i=0;i<22;i++)insert.run('id'+i,'person'+i+'@example.invalid',midnight-8*day,midnight-7*day);
 insert.run('edge','edge@example.invalid',midnight-6*day,midnight-6*day);
 const old=await load({sort:'signup',dir:'asc'});
 assert.equal(old.totals.returning_users,22);assert.equal(old.totals.active,3);assert.equal(old.totals.fresh,3);
 assert.equal(old.items.length,20);assert.equal(old.pages,2);
 assert.equal((await load({page:2})).items.length,5);
 assert.equal((await load({q:'PERSON'})).totals.matches,22);
 assert.equal((await load({q:'%'})).totals.matches,0);
 assert.equal((await load({sort:'username',dir:'asc'})).items[0].legacy,'edge@example.invalid');
 const send=(body,from=origin)=>w.fetch(new Request(origin+'/events',{method:'POST',headers:{origin:from,'content-type':'text/plain'},body}),env);
 for(const event of ['analysis','demo','demo','unreadable'])assert.equal((await send(event)).status,204);
 for(const event of ['visit','guest_visit','unexpected',JSON.stringify({email:'omit'})])assert.equal((await send(event)).status,400);
 assert.equal((await send('demo','https://other.invalid')).status,400);
 for(const kind of ['app_install','app_open_first','app_open_first'])assert.equal((await send(kind)).status,204);
 assert.equal((await send('app_install','https://other.invalid')).status,400);
 const appReport=await load();
 assert.equal(appReport.installs,1);assert.equal(appReport.firstOpens,2);
 assert(!('app_install' in appReport.funnel));
 const counts=appReport.funnel;
 assert.equal(counts.demo,2);assert.equal(counts.analysis,1);assert.equal(counts.unreadable,1);
 assert.deepEqual(database.prepare('PRAGMA table_info(care_counters)').all().map(r=>r.name),['event','started_day','total']);
 const posts=[];
 const track=runInNewContext(await (await read('/static/events.js')).text()+'\nanalyzeUpload',{
   document:{addEventListener(){}},fetch:async(url,opts)=>posts.push(opts),
   localAPI:async()=>Response.json({ok:true,skipped:[{file:'private',error:'details'}]})
 });
 await track({},false);await track({},true);
 assert.deepEqual(posts.map(p=>p.body),['analysis','unreadable']);
 assert(posts.every(p=>p.credentials==='omit'&&p.referrerPolicy==='no-referrer'));
 // Exercise the dashboard with actual worker responses and a minimal DOM.
 const nodes=new Map();
 function element(){
   return {children:[],value:'29',clientWidth:320,classList:{toggle(){}},
    setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]},
    append(...xs){this.children.push(...xs)},replaceChildren(...xs){this.children=xs}};
 }
 function get(k){if(!nodes.has(k))nodes.set(k,element());return nodes.get(k)}
 const ui=await (await call('/static/admin-ui.js','owner')).text();
 const makeClock=runInNewContext(ui.slice(ui.indexOf('function localClock'),ui.indexOf('const clock=localClock'))+'\nlocalClock');
 const tirana=makeClock('en-US','Europe/Tirane');
 assert.equal(tirana.full(Date.parse('2027-01-01T12:56:40Z')).replace(/\s/g,' '),'1:56:40 PM');
 assert.equal(tirana.full(Date.parse('2027-07-01T12:56:40Z')).replace(/\s/g,' '),'2:56:40 PM');
 const yearBoundary=Date.parse('2026-12-31T23:30:00Z');
 assert.equal(tirana.day(yearBoundary),'Jan 1, 2027');
 assert.equal(makeClock('en-GB','America/New_York').short(yearBoundary),'18:30');
 let who='owner',tick,onVisibility,requests=0,offline=false;
 const doc={getElementById:get,querySelectorAll:()=>[],createElement:element,createElementNS:element,
   addEventListener(name,fn){if(name==='visibilitychange')onVisibility=fn}};
 const ready=runInNewContext(ui,{
   document:doc,window:{addEventListener(){}},
   setTimeout(fn,delay){assert.equal(delay,30000);tick=fn;return 1},
   clearTimeout(){tick=null},
   fetch(url,opts){requests++;if(offline)throw Error();return call(url,who,JSON.parse(opts.body))}
 });
 await ready;
 assert.equal(get('report').hidden,false);
 assert.equal(get('cards').children.length,8);assert.equal(get('cards').children[5].children[0].textContent,'1');assert.equal(get('cards').children[6].children[0].textContent,'2');assert.match(get('guestCoverage').textContent,/Refreshes/);
 assert.equal(get('people').children.length,20);
 assert.equal(get('daily').children.length,30);
 assert.equal(get('funnel').children.length,8);
 assert.equal(get('graph').children.length,1);
 assert.match(get('message').textContent,/local time · Auto-refresh/);
 await tick();
 assert.equal(requests,2);
 doc.hidden=true;onVisibility();assert.equal(tick,null);
 doc.hidden=false;await onVisibility();assert.equal(requests,3);
 offline=true;await tick();assert.equal(get('report').hidden,false);
 assert.match(get('message').textContent,/Retrying/);
 offline=false;await get('refresh').onclick();
 assert.equal(requests,5);
 who='other';
 await tick();assert.equal(tick,null);
 assert.equal(get('report').hidden,true);
 assert.equal(get('message').textContent,'Not authorized');
 database.close();
 console.log('Owner-only admin, daily counts, dates, search, paging, sharing and anonymous events passed');

}

{
  const classify=runInNewContext(recordingJS.split('const sessionDashboard =')[0]+'\nrecordingPattern');
  const metrics=Object.fromEntries(['heart','skin','alpha','beta'].map(k=>[k,{threshold:10,comparable:true}]));
  const row={heart:70,skin:100,alpha:20,beta:25};
  const label=(events,excluded=[],windows=[row,row,row,row])=>classify({dashboard:{metrics,events,windows,excluded}})?.label;
  const shift=(metric,delta=12,start=0)=>({metric,delta,start,end:start+10});
  assert.equal(label([]),'Calm');
  assert.equal(label([shift('heart')]),'Active');
  assert.equal(label([shift('heart'),shift('skin')]),'Stress');
  assert.equal(label([shift('heart'),shift('skin',12,10)]),'Active');
  assert.equal(label([shift('alpha'),shift('beta')]),'Active');
  assert.equal(label([shift('beta',-20)]),'Possible risk');
  assert.equal(label([shift('skin',30)]),'High risk');
  assert.equal(label([shift('skin',30)],['EDA']),'Calm');
  assert.equal(label([],['EDA','ECG','EEG']),undefined);
  assert.equal(label([],[],[row,{},row]),undefined);
  assert(html.includes('patternMarkup(pattern)'));
}

// Isolate the social graph from both measurements and the assistant.
{
 const {DatabaseSync}=await import('node:sqlite');
 const {readFileSync}=await import('node:fs');
 const database=new DatabaseSync(':memory:');
 database.exec(readFileSync('drizzle/0002_friends.sql','utf8'));
 const env={DB:{prepare(sql){
   const stmt=database.prepare(sql);
   function bound(...args){return {bind:bound,first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})}}
   return bound();
 }}};
 const call=async(user,action,params={},status=200,from=origin)=>{
   const res=await w.fetch(new Request(origin+'/api/friends',{method:'POST',headers:{origin:from,'content-type':'application/json','oai-authenticated-user-id':user},body:JSON.stringify({action,...params})}),env);
   assert.equal(res.status,status,action+' '+user);
   return res.json();
 };
 assert.equal((await read('/friends')).status,302);
 await call('','list',{},401);
 await call('alice','list',{},403,'https://other.invalid');
 await call('alice','save',{nickname:'<script>',photo:''},400);
 await call('alice','save',{nickname:'Test',photo:'https://example.org'},400);
 for(const user of ['alice','bob','eve'])await call(user,'save',{nickname:user+' Ç',photo:''});
 const code=(await call('bob','list')).profile.code;
 await call('bob','invite',{code},400);
 await call('alice','invite',{code});
 await call('alice','invite',{code},400);
 const {links}=await call('bob','list');
 const link=links[0].link;
 assert.equal(links[0].incoming,1);
 assert.deepEqual(Object.keys(links[0]).sort(),['accepted','incoming','latest','link','nickname','photo']);
 await call('alice','accept',{link},403);
 await call('alice','send',{link,body:'test'},403);
 await call('bob','accept',{link});
 for(const action of ['send','read','remove','accept'])await call('eve',action,{link,body:'spy'},403);
 await call('bob','send',{link,body:'   '},400);
 await call('alice','send',{link,body:'hello'});
 assert.equal((await call('bob','read',{link})).messages[0].mine,0);
 assert.equal((await call('alice','read',{link})).messages[0].mine,1);
 await call('alice','remove',{link});
 await call('bob','read',{link},403);
 assert.equal(database.prepare('SELECT count(*) AS n FROM social_messages').get().n,0);
 await call('bob','rotate');
 await call('eve','invite',{code},400);
 await call('alice','invite',{code:(await call('bob','list')).profile.code});
 await call('bob','erase');
 assert.equal((await call('alice','list')).links.length,0);
 console.log('Friend invitations, message privacy, deletion and code rotation passed.');
}

{
 const js=await (await read('/static/dashboard.js')).text();
 assert(js.includes('taskModels(r)'));
 const demo=await (await read('/static/task-demo.json')).json();
 for(const r of await (await read('/static/session-demo.json')).json()){
   const score=demo[r.file];
   assert(score.used>0&&score.used<=score.total);
   assert([score.cnn,score.linear].every(v=>v>=0&&v<=1));
 }
 assert((await (await read('/static/eegmat.py')).text()).includes('def compare_task'));
 const weights=await read('/static/weights.npz');
 assert.equal(weights.status,200);
 assert.equal(weights.headers.get('content-type'),'application/octet-stream');
 assert.equal(Buffer.from(await weights.arrayBuffer()).subarray(0,2).toString(),'PK');
 console.log('Browser task model assets and demo scores verified');
}
{
 const formatter=await (await read('/static/summary.js')).text();
 const dash=await (await read('/static/dashboard.js')).text();
 const files=await (await read('/static/session-demo.json')).json();
 const r=files[0];
 r.task_models=(await (await read('/static/task-demo.json')).json())[r.file];
 r.person='private';r.file='private.txt';
 const state={reports:files,current:0,isDemo:true,root:{getClientRects:()=>[1]}};
 const getSummary=runInNewContext(formatter+'\n'+dash.slice(0,dash.indexOf('function patternMarkup'))+
   dash.slice(dash.indexOf('function chatSummary()'),dash.indexOf('return {show,chatSummary}'))+'\nchatSummary',state);
 const data=getSummary();
 assert.equal(data['CNN arithmetic %'],17.5);
 assert(!JSON.stringify(data).includes('private'));
 state.current=1;
 assert.notDeepEqual(getSummary(),data);
 state.root.hidden=true;
 assert.equal(getSummary(),null);
 const elements={},el=id=>elements[id]??={value:'',focus(){},showModal(){this.open=true},addEventListener(){}};
 const sent=[],received=[];
 globalThis.fetch=async(url,opts)=>{
   received.push(JSON.parse(opts.body).input);
   return Response.json(responseBody('Summary explained'));
 };
 const request=body=>w.fetch(new Request(origin+'/chat',{method:'POST',headers:{origin,'content-type':'application/json','oai-authenticated-user-id':'test'},body:JSON.stringify(body)}),env);
 let chosen=data;
 const open=runInNewContext(formatter+'\n'+localSource.slice(localSource.indexOf('function resetReport()'))+'\nopenChatbot',{
   el,carePrivacy:{chat:true,generation:1},sessionDashboard:{chatSummary:()=>chosen},
   confirm:()=>true,addChatTurn(){},fetch:async(url,opts)=>{
     if(url==='/chat/status')return Response.json({configured:true,signedIn:true});
     sent.push(JSON.parse(opts.body));return request(sent.at(-1));
   }
 });
 await open(true);
 assert.equal(el('includeReport').checked,false);
 assert(el('reportText').textContent.includes('CNN arithmetic %'));
 const send=()=>el('ask').onsubmit({preventDefault(){}});
 el('includeReport').checked=true;
 el('chatText').value='Explain my EEG analysis';
 await send();
 assert.equal(el('includeReport').checked,false);
 assert(received[0][0].content.includes(el('reportText').textContent));
 assert(!JSON.stringify(received).includes('private'));
 el('chatText').value='Another question';
 await send();
 assert(!('analysis' in sent[1]));
 assert(!received[1][0].content.includes('CNN arithmetic %'));
 el('includeReport').checked=true;
 el('chatText').value='Explain';
 chosen=null;
 await send();
 assert.equal(sent.length,2);
 for(const extra of [{share_analysis:false},{analysis:{...data,file:'private'}},{analysis:{...data,EEG:'custom'}}])
   assert.equal((await request({...sent[0],...extra})).status,400);
 await request({...sent[0],message:'Diagnose my ECG'});
 assert.equal(received.length,2);
 console.log('Selected analysis, one-time consent, stale selection and worker filtering passed');
}
{
 const lib=await (await read('/static/library.js')).text();
 const rows=Array.from({length:61},(_,id)=>({id,person:'Person '+id,file_name:'test.txt',timestamp:'2026-01-01T12:00',channels:id%2?'EEG':'ECG',available:1}));
 const ui={},selects=[{value:''},{selectedIndex:0}];
 const querySelector=id=>ui[id]??={value:'',children:[],replaceChildren(){this.children=[]},append(a){this.children.push(a)}};
 const dialog={setAttribute(){},querySelector,querySelectorAll:()=>selects,showModal(){this.open=true},close(){this.open=false}};
 const window={};
 const document={createElement:name=>name==='dialog'?dialog:{querySelector:()=>({})},body:{append(){}},querySelectorAll:()=>[]};
 runInNewContext(lib,{window,document,el:()=>({hidden:true}),carePrivacy:{persist:false},localStorage:{getItem:()=>null},esc:String,localAPI:async()=>Response.json({ok:true,items:rows})});
 await window.openLibrary();
 const cards=ui['.libRows'];
 assert.equal(cards.children.length,20);
 assert.equal(ui['[data-keep]'].hidden,false);
 ui['[data-more]'].onclick();
 assert.equal(cards.children.length,40);
 ui.input.value='Person 60';ui.input.oninput();
 assert.equal(cards.children.length,1);
 selects[0].value='EEG';selects[0].onchange();
 assert.equal(cards.children.length,0);
 ui.input.value='';selects[1].selectedIndex=1;selects[1].onchange();
 assert(cards.children[0].innerHTML.includes('Person 59'));
 let writes=0;
 const messages=[];
 const setup=async existing=>{
   const env={postMessage:m=>messages.push(m),importScripts(){},fetch:async()=>new Response(''),
     loadPyodide:async()=>({FS:{writeFile(){},readFile(){return []}},loadPackage:async()=>{},runPython:()=>()=>{}})};
   const run=runInNewContext(scienceSource+'\n(event)=>{onmessage(event);return queue}',env);
   env.openStore=async()=>({close(){}});
   env.readStore=async()=>existing;
   env.saveStore=async()=>{writes++};
   await run({data:{id:1,request:{method:'POST',path:'/library/keep',confirmed:true},files:[],persist:false}});
 };
 await setup({revision:2});assert.equal(writes,0);
 await setup(null);assert.equal(writes,1);
 console.log('Library search, filters, pagination and explicit first save verified');
}
{
 const js=async name=>await (await read('/static/'+name)).text();
 const tools=runInNewContext((await js('dashboard.js')).split('function patternMarkup')[0]+await js('compare.js')+'\nreviewTools',{esc:String});
 const demo=JSON.parse(await js('session-demo.json')),scores=JSON.parse(await js('task-demo.json'));
 for(const r of demo){
   r.task_models=scores[r.file];
   assert.match(tools.explain(r),/Shapley/);
   for(const key of ['cnn','linear']){
     const a=r.task_models.attribution[key];
     assert(Math.abs(r.task_models[key]-a.base-a.EEG-a.ECG)<1e-5);
   }
 }
 assert.match(tools.explain(demo[0]),/replace one measurement/);
 assert.equal(tools.change(12,15,'bpm'),'+25%');
 assert.equal(tools.change(15,12,'bpm'),'-20%');
 assert.equal(tools.change(0,4,'ADC'),'+4 ADC');
 assert.equal(tools.change(30,25,'%'),'-5 pp');
 assert.equal(tools.change(null,25,'%'),'—');
 const pair=tools.compare(demo[0],demo[1]);
 assert.equal((pair.html.match(/<svg /g)||[]).length,4);
 const report=(rows,excluded=[])=>({analysis:{ecg:{heart_rate_bpm:65}},dashboard:{windows:rows,excluded}});
 const a=report([{start:0,heart:65},{start:5},{start:10,heart:72}]);
 const b=report([{start:0,heart:71}]);
 const view=tools.compare(a,b);
 assert(!view.html.includes('NaN'));
 const stub=()=>({style:{},setAttribute(k,v){this[k]=v}});
 const elements={input:{value:'0'}},node={querySelector:k=>elements[k]??=stub(),querySelectorAll:()=>[node]};
 view.bind(node);elements.input.value='10';elements.input.oninput();
 assert.equal(elements.output.textContent,'10–15 s');
 assert.match(elements['[data-values]'].innerHTML,/B —/);
 assert.match(elements['[data-values]'].innerHTML,/A 72/);
 assert(!tools.compare(a,report(b.dashboard.windows,['ECG'])).html.includes('<svg'));
 console.log('XAI, sensor exclusions, percentage changes, missing segments and synchronized cursors passed');
}
await import('./accounts.test.mjs');

// Exercise the actual dashboard activities with a controllable monotonic clock.
{
 let now=0,tick,visibility,modal,compared=false;
 const nodes={};
 function element(){
   return {children:[],style:{setProperty(){}},setAttribute(k,v){this[k]=v},
     focus(){},scrollIntoView(){},append(child){this.children.push(child)},replaceChildren(){this.children=[]},
     get firstElementChild(){return this.children[0]},click(){this.onclick()},
     querySelector(k){return nodes[k]??=element()},showModal(){},close(){this.onclose()},remove(){}};
 }
 const document={hidden:false,body:{append(m){modal=m}},createElement:element,
   addEventListener(_,fn){visibility=fn},removeEventListener(){visibility=null}};
 const {challengeFor,challengeCard,runChallenge,recordingPattern}=runInNewContext(
   recordingJS.split('const sessionDashboard =')[0]+'\n({challengeFor,challengeCard,runChallenge,recordingPattern})',
   {document,performance:{now:()=>now},setInterval(fn){tick=fn;return 1},clearInterval(){tick=null}});
 assert.doesNotMatch(challengeCard(null),/startChallenge/);
 assert(recordingJS.includes('${challengeCard(pattern)}'));
 const demo=await (await read('/static/session-demo.json')).json();
 assert(demo.some(r=>challengeCard(recordingPattern(r)).includes('startChallenge')));
 for(const [label,duration] of [['Active',30],['Stress',40],['Possible risk',35],['High risk',60]]){
   const pattern={label};
   assert.equal(challengeFor(pattern).steps.reduce((sum,[s])=>sum+s,0),duration);
   let completions=0;
   runChallenge(pattern,()=>{compared=true},()=>{completions++});
   assert.equal(completions,0);
   const play=nodes['.cx-music button'],player=nodes['.cx-player'];
   assert.equal(player.children.length,0);
   play.click();
   assert.match(player.firstElementChild.src,/^https:\/\/www\.youtube-nocookie\.com\/embed\/BUvKU0xqEHs\?/);
   assert.equal(player.firstElementChild.referrerPolicy,'strict-origin');
   assert.equal(player.children[1].href,'https://www.youtube.com/watch?v=BUvKU0xqEHs');
   play.click();assert.equal(player.children.length,0);
   play.click();
   document.hidden=true;visibility();assert.equal(tick,null);
   assert.equal(player.children.length,0);
   now+=60000;document.hidden=false;nodes['.cx-actions'].firstElementChild.click();
   play.click();assert.equal(nodes.b.textContent,duration+'s');
   now+=4000;tick();
   if(label==='Stress')assert.equal(nodes.h3.textContent,'Breathe out softly');
   now+=(duration-4)*1000;tick();
   assert.equal(player.children.length,0);assert.equal(tick,null);assert.equal(nodes.h3.textContent,'Challenge complete');
   assert.equal(completions,1);nodes['.cx-actions'].children[2].click();assert(compared);assert.equal(visibility,null);
 }
 nodes['.cx-actions'].replaceChildren();
 runChallenge({label:'Calm'},()=>{});assert.doesNotMatch(modal.innerHTML,/cx-music/);
 for(let i=0;i<8;i++)nodes['.cx-actions'].children.find(b=>(b.textContent===nodes.b.textContent)===(i!==0)).click();
 assert.equal(nodes.h3.textContent,'7 of 8 correct.');
 modal.close();
 runChallenge({label:'Active'},()=>{},()=>assert.fail('Closing early should not start follow-up'));nodes['.cx-music button'].click();modal.close();assert.equal(tick,null);assert.equal(nodes['.cx-player'].children.length,0);
 console.log('All five challenges, sample selection, insufficient signal, pause, cleanup, scoring and comparison passed');
}

{
 const manifestResponse=await read('/static/app.webmanifest');
 assert.match(manifestResponse.headers.get('content-type'),/^application\/manifest\+json/);
 const manifest=await manifestResponse.json();
 assert.deepEqual([manifest.start_url,manifest.scope,manifest.display],['/','/','standalone']);
 assert(html.includes('rel="manifest" href="/static/app.webmanifest"'));
 for(const size of [180,192,512]){
   const url='/static/app-'+size+'.png';
   if(size===180)assert(html.includes('rel="apple-touch-icon" href="'+url+'"'));
   else assert(manifest.icons.some(icon=>icon.src===url&&icon.sizes===size+'x'+size));
   const bytes=Buffer.from(await (await read(url)).arrayBuffer());
   assert.equal(bytes.readUInt32BE(16),size);assert.equal(bytes.readUInt32BE(20),size);
 }
 const handlers={},nodes={},node=id=>nodes[id]??={hidden:true};
 const panel=node('appGuide');
 panel.showModal=()=>panel.open=true;panel.close=()=>panel.open=false;
 let registered,asked=0;
 const mobile=await (await read('/static/mobile.js')).text();
 runInNewContext(mobile,{
   document:{getElementById:node},location:{hostname:'localhost'},
   navigator:{serviceWorker:{register:async path=>{registered=path}}},
   window:{isSecureContext:true,addEventListener:(name,fn)=>handlers[name]=fn},
   matchMedia:()=>({matches:false})
 });
 assert.equal(registered,'/sw.js');
 node('getApp').onclick();assert(panel.open);assert(node('appInstall').hidden);
 handlers.beforeinstallprompt({preventDefault(){},prompt:async()=>asked++,userChoice:Promise.resolve({outcome:'accepted'})});
 assert.equal(asked,0);assert(!node('appInstall').hidden);
 await node('appInstall').onclick();assert.equal(asked,1);assert(!panel.open);
 handlers.appinstalled();assert(node('getApp').hidden);
 const reports=[],flags=new Map();
 function phone(userAgent,standalone=false){

   panel.open=false;
   runInNewContext(mobile,{
     document:{getElementById:node},location:{hostname:'localhost'},
     navigator:{userAgent,standalone},
     localStorage:{getItem:k=>flags.get(k),setItem:(k,v)=>flags.set(k,v),removeItem:k=>flags.delete(k)},
     fetch:async (url,opts)=>{reports.push([url,opts.body,opts.credentials]);return {status:204}},
     window:{addEventListener:(name,fn)=>handlers[name]=fn},
     matchMedia:()=>({matches:false})
   });
 }
 phone('iPhone');
 await node('getApp').onclick();
 assert(panel.open&&!node('iosSteps').hidden&&node('androidSteps').hidden);
 phone('Android');
 handlers.beforeinstallprompt({preventDefault(){},prompt:async()=>asked++,userChoice:Promise.resolve({outcome:'dismissed'})});
 assert.equal(asked,1);
 await node('getApp').onclick();
 assert.equal(asked,2);
 assert(panel.open&&node('iosSteps').hidden&&!node('androidSteps').hidden);
 assert.match(node('appStatus').textContent,/cancelled/);
 await node('getApp').onclick();assert.equal(asked,2);
 handlers.beforeinstallprompt({preventDefault(){},prompt:async()=>asked++,userChoice:Promise.resolve({outcome:'accepted'})});
 node('appDismiss').onclick();
 await node('getApp').onclick();assert.equal(asked,3);assert(!panel.open);
 assert.deepEqual(reports,[]); // Button clicks and prompt acceptance alone don't count.
 handlers.appinstalled();handlers.appinstalled();
 phone('iPhone',true);assert(node('getApp').hidden);
 phone('iPhone',true);
 assert.deepEqual(reports,[['/events','app_install','omit'],['/events','app_open_first','omit']]);

 const sw=await read('/sw.js');
 assert.match(sw.headers.get('content-type'),/^application\/javascript/);
 let intercept;
 runInNewContext(await sw.text(),{URL,Response,fetch:async()=>{throw Error('Offline')},
   self:{location:{origin},addEventListener:(name,fn)=>{if(name==='fetch')intercept=fn}}});
 for(const path of ['/admin','/api/friends','/login','/chat','/sharing','/account']){
   intercept({request:{url:origin+path,mode:'navigate',method:'GET'},respondWith:()=>assert.fail('Private page intercepted')});
 }
 let fallback;
 intercept({request:{url:origin+'/',mode:'navigate',method:'GET'},respondWith:r=>fallback=r});
 assert.equal((await fallback).status,503);
 assert.match(await (await fallback).text(),/Try again/);
 console.log('Mobile manifest, icons, user-initiated install, offline landing and private route exclusions passed');
}

{
 const coachJS=await (await read('/static/followup.js')).text();
 assert(html.includes('/static/followup.js'));
 const element=()=>({children:[],setAttribute(){},append(n){this.children.push(n)},replaceChildren(){this.children=[]}});
 const env={document:{createElement:element},confirm:()=>true};
 const coach=runInNewContext(recordingJS.split('const sessionDashboard =')[0]+coachJS+'\nexperimentCoach',env);
 const sample=(key,values,events=[])=>({file:key+'.txt',person:'Test',sampling_rate_hz:100,
   dashboard:{metrics:{[key]:{comparable:true,threshold:8}},events,windows:values.map((n,i)=>({start:5*i,[key]:n}))}});
 const match=coach.evaluate;
 const flat=sample('heart',[71,71,71,71]);
 const varied=sample('heart',[64,80,64,80]);
 const steady=sample('heart',[70,72,70,72]);
 assert.equal(match(varied,steady,'Active').trend,'steadier');
 assert.equal(match(flat,varied,'Calm').next,'High risk');
 assert.equal(match(flat,steady,'Calm').next,'Active');
 assert.equal(match(varied,steady,'Active').rows[0].delta,-1);
 const large=sample('heart',[68,69,70,71],[{metric:'heart',delta:28,start:0,end:10}]);
 assert.equal(match(varied,large,'Active').next,'High risk');
 for(const key of ['skin','alpha','beta']){
   const r=match(sample(key,[1,2,3,4]),sample(key,[3,4,5,6,100]),'Calm');
   assert.equal(r.rows[0].delta,2);assert.equal(r.rows[0].count,4);
   assert.equal(r.rows[0].unit,key==='skin'?'ADC':'pp');
 }
 for(const invalid of [flat,structuredClone(flat),{...steady,person:'Other'},
    {...steady,sampling_rate_hz:1000},{...steady,recording_summary:{continuous:false}},
    {...steady,quality_assessment:{channels:{ECG:{usable:false}}}},
    sample('skin',[0,1,2,3]),sample('heart',[60,61,null,65])])assert(match(flat,invalid,'Calm').error);
 const withBits=(r,bits)=>({...r,recording_summary:{channels:{ECG:{bits}}}});
 assert(match(withBits(flat,10),withBits(steady,6),'Calm').error);
 const host=element();host.nextElementSibling={};
 const tree=n=>[n,...n.children.flatMap(tree)];
 const click=prefix=>tree(host).find(n=>n.textContent?.startsWith(prefix)).onclick();
 let next;
 const launch=(source,plan,demo)=>{next={source,plan,demo}};
 coach.complete(flat,{label:'Calm'},false);
 coach.mount(host,flat,[flat],false,launch);
 assert(!tree(host).some(n=>n.textContent?.startsWith('Use heart.txt')));
 coach.mount(host,steady,[steady],false,launch);
 env.confirm=()=>false;
 click('Use heart.txt');
 assert(!tree(host).some(n=>n.textContent?.startsWith('Next ·')));
 env.confirm=()=>true;
 click('Use heart.txt');click('Next ·');
 assert.equal(next.source,steady);assert.equal(next.plan.label,'Active');assert(!next.demo);
 click('Change after');click('Clear experiment');assert(!coach.active());assert(!host.nextElementSibling.hidden);
 const files=await (await read('/static/session-demo.json')).json();
 coach.complete(files[0],{label:'High risk'},true);
 coach.mount(host,files[0],files,true,launch);
 click('Preview sample 2');click('Next ·');
 assert(next.demo);assert.equal(next.source,files[1]);assert.equal(next.plan.label,'Calm');
 assert(tree(host).some(n=>n.textContent?.includes('Synthetic example only')));
 console.log('Matched-window comparison, single sensors, invalid pairs, synthetic preview and adaptive next round passed');
}

{
 const elements={},make=(tag)=>({tag,setAttribute(){},children:[],append(child){this.children.push(child)},add(child){this.append(child)},
   replaceChildren(){this.children=[]},showModal(){this.open=true},close(){this.open=false;this.onclose()}});
 const get=id=>elements[id]??=make(id);
 const body=make('body'),calls=[];
 const options={style:['Keep it short'],interest:['EDA'],favorite:['A quiet minute'],feedback:['Neutral','Helpful']};
 let saved=null,agree=true;
 const memory=runInNewContext((await (await read('/static/memory.js')).text())+'\nmedaurMemory',{
   document:{getElementById:get,createElement:make,body},window:{addEventListener(){}},
   Option:class {},confirm:()=>agree,fetch:async(path,opts)=>{
     assert.equal(path,'/api/memory');
     const request=JSON.parse(opts.body);calls.push(request.action);
     if(request.action==='save')saved=request.memory;
     if(request.action==='forget')saved=null;
     return Response.json({ok:true,options,memory:saved,preview:saved?'Reviewed feedback':'',revision:'revision'});
   }
 });
 const walk=n=>[n,...(n.children||[]).flatMap(walk)];
 const click=text=>walk(body).find(n=>n.textContent===text).onclick();
 assert.equal(calls.length,0);
 await memory.open(false,'A quiet minute');
 agree=false;await click('Save experiment');assert.equal(saved,null);
 agree=true;await click('Save experiment');
 assert.equal(saved.experiments[0].activity,'A quiet minute');
 assert.equal(memory.selected(),null);
 click('Close');
 await get('memoryOpen').onclick();click('Use saved memory for one question');
 assert.equal(memory.selected().preview,'Reviewed feedback');
 get('memoryChip').onclick();assert.equal(memory.selected(),null);
 await get('memoryManage').onclick();await click('Forget all');assert.equal(saved,null);
 console.log('Memory dialog, voluntary saving, attachment removal and privacy settings passed');
}
