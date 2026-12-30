import w from '../dist/server/index.js';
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
 const login=await w.fetch(new Request(origin+'/login?return_to=https://outside.invalid',{headers}),{});
 assert.equal(login.status,200);
 assert.match(login.headers.get('cache-control'),/no-store/);
 const content=await login.text();
 assert(!content.includes('test-owner-id')&&!content.includes('guest@example.invalid')&&!content.includes('outside.invalid'));
 assert(!content.includes('<input'));
 assert(content.includes('href="/signin-with-chatgpt?return_to=%2Flogin" target="_top"'));
 assert(content.includes('href="/signout-with-chatgpt?return_to=%2F" target="_top"'));
 assert.equal(content.includes('<section hidden>\n    <h1>Sign in to chat'),member);
 const page=await (await w.fetch(new Request(origin,{headers}),{})).text();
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
 const password=randomUUID();
 const env={CARE_OWNER_ID:hash('care-groq-setup-v1/owner').slice(0,24),CARE_ADMIN_DIGEST:hash(password),
   DB:{prepare(sql){
     const stmt=database.prepare(sql);
     function bound(...args){return {bind:bound,first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})}}
     return bound();
   }}};
 const call=(path,user,data,from=origin)=>w.fetch(new Request(origin+path,{
   method:data?'POST':'GET',headers:{origin:from,'content-type':'application/json',...(user?{'oai-authenticated-user-id':user,'oai-authenticated-user-email':user+'@example.invalid'}:{})},
   body:data?JSON.stringify(data):undefined}),env);
 assert.equal((await call('/admin')).status,302);
 assert.equal((await call('/admin.html','owner')).status,404);
 assert.equal((await call('/admin','visitor')).status,403);
 assert.equal((await call('/admin','owner')).status,200);
 for(const user of ['one','two','one'])await call('/',user);
 assert.equal((await call('/admin/unlock','one',{password})).status,403);
 assert.equal((await call('/admin/unlock','owner',{password},'https://other.invalid')).status,403);
 assert.equal((await call('/admin/unlock','owner',{password:'wrong'})).status,403);
 const {token}=await (await call('/admin/unlock','owner',{password})).json();
 assert(token);
 const report={action:'share',summary:{heart_rate:73,alpha:24,file_name:'omit',message:'omit'},member:1};
 assert.equal((await call('/sharing','one',report)).status,400);
 report.consent=true;
 const shared=await (await call('/sharing','one',report)).json();
 assert.equal(shared.items.length,1);
 assert.equal((await call('/sharing','two',report)).status,400);
 const remove={action:'remove',key:shared.items[0].digest};
 await call('/sharing','two',remove);
 assert.equal((await call('/admin/data','two',{token})).status,403);
 const result=await (await call('/admin/data','owner',{token})).json();
 assert.deepEqual(result.totals,{members:2,shared:1});
 assert.equal(result.items.find(r=>r.id===1).shares,1);
 const history=await (await call('/admin/data','owner',{action:'history',member:1,token})).json();
 assert.deepEqual(JSON.parse(history.items[0].summary),{heart_rate:73,alpha:24});
 assert.equal((await (await call('/sharing','one',remove)).json()).items.length,0);
 await call('/admin/data','owner',{action:'lock',token});
 assert.equal((await call('/admin/data','owner',{token})).status,403);
 for(let i=0;i<5;i++)await call('/admin/unlock','owner',{password:'wrong'});
 assert.equal((await call('/admin/unlock','owner',{password})).status,429);
 database.close();
 console.log('Owner checks, lockout, sharing consent, data minimization and withdrawal verified');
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
