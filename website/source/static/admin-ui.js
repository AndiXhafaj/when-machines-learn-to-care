'use strict';
const el=id=>document.getElementById(id);
const node=(tag,value)=>{const e=document.createElement(tag);e.textContent=value;return e};
const number=n=>n==null?'Unavailable':n.toLocaleString();
const dayLabel=day=>new Date(day*86400000).toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
const state={page:1,sort:'last_login',dir:'desc',q:''};
const headings={username:'Username',signup:'Signup',last_login:'Last login',status:'Status'};
const issues={format:'Unsupported file',duplicate:'Duplicate name',rate:'Missing sample rate',size:'Size limit',unreadable:'Unreadable recording',engine:'Analysis engine',processing:'Processing error',mixed:'Sample mixed with upload'};
const sorts=document.querySelectorAll('[data-sort]');
let rows=[],generation=0;
function row(parent,values){
 const tr=document.createElement('tr');
 for(const v of values){const td=document.createElement('td');td.append(v);tr.append(td)}
 parent.append(tr);
}
// Exact instants follow the device clock. Day-only analytics stay in their original UTC buckets.
function localClock(locale,timeZone){
 const format=options=>new Intl.DateTimeFormat(locale,{timeZone,...options});
 const day=format({day:'numeric',month:'short',year:'numeric'});
 const short=format({hour:'numeric',minute:'2-digit'});
 const full=format({hour:'numeric',minute:'2-digit',second:'2-digit'});
 return {day:day.format,short:short.format,full:full.format};
}
const clock=localClock();
function timestamp(ms){
 const time=node('time',clock.day(ms));
 time.dateTime=new Date(ms).toISOString();
 time.append(node('span',' '+clock.short(ms)));
 return time;
}
function inspect(){
 if(!rows.length)return;
 const i=Number(el('day').value),r=rows[i];
 el('reading').textContent=dayLabel(r.day)+'  ·  New '+number(r.fresh)+'  ·  Active '+number(r.active);
 el('day').setAttribute('aria-valuetext',el('reading').textContent);
 el('cursor').setAttribute('x',40+i*20);
}
function plot(){
 const max=Math.max(1,...rows.flatMap(r=>[r.fresh||0,r.active||0]));
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 const compact=el('graph').clientWidth<480;
 svg.setAttribute('viewBox','0 0 650 200');svg.setAttribute('preserveAspectRatio','none');
 svg.setAttribute('aria-hidden','true');
 function add(tag,attrs,label){
   const n=document.createElementNS(svg.namespaceURI,tag);
   for(const [key,v] of Object.entries(attrs))n.setAttribute(key,v);
   if(label!==undefined)n.textContent=label;
   svg.append(n);
 }
 add('rect',{id:'cursor',y:3,width:20,height:171,fill:'#25445a',rx:4});
 for(const value of new Set([0,Math.floor(max/2),max])){
   const y=170-154*value/max;
   add('line',{x1:40,x2:640,y1:y,y2:y,stroke:'#355067'});
   add('text',{x:0,y:y+4},value);
 }
 rows.forEach((r,i)=>{
   const x=40+i*20;
   [r.fresh,r.active].forEach((value,j)=>{
     const h=value==null?4:154*value/max;
     add('rect',{x:x+2+j*8,y:170-h,width:7,height:h,rx:2,fill:value==null?'#597082':j?'#78b6ff':'#57ead1'});
   });
   if([0,7,14,21,29].includes(i))add('text',{x:x+10,y:194,'text-anchor':i===29?'end':'middle'},dayLabel(r.day));
 });
 svg.onclick=e=>{
   const rect=svg.getBoundingClientRect();
   el('day').value=Math.floor(((e.clientX-rect.left)/rect.width*650-40)/20);inspect();
 };
 el('graph').replaceChildren(svg);
 el('graph').classList.toggle('compact',compact);
 inspect();
}
function render(data){
 const {totals:t,funnel:f,since}=data;
 rows=data.series;
 el('cards').replaceChildren();
 for(const [label,n] of [['Total users',t.users],['New · 7 days',t.fresh],['Active · 7 days',t.active],['Returning · All time',t.returning_users],['Guest visits',data.guestVisits],['App installs',data.installs],['First app opens',data.firstOpens],['Shared results',t.shared]]){
   const card=node('article',label);card.append(node('b',number(n)));el('cards').append(card);
 }
 el('guestCoverage').textContent=data.guestSince==null?'Guest visits will appear after the first homepage load.':
   'Guest visits count signed-out homepage loads since '+new Date(data.guestSince*86400000).toISOString().slice(0,10)+' UTC. Refreshes count again. These visits are included in the funnel.';
 el('daily').replaceChildren();
 for(const r of [...rows].reverse())row(el('daily'),[dayLabel(r.day),number(r.fresh),number(r.active)]);
 el('coverage').textContent=(t.users?'':'No signed-in users yet. ')+
   (rows.some(r=>r.active===null||r.fresh===null)?'Gray marks mean unavailable. Daily activity starts with tracking and its first day may be partial. New counts use recorded first visits. ':'')+
   'Today is in progress. Shared results exclude withdrawals.';
 plot();
 el('since').textContent=since==null?'Tracking has not started yet.':'Since '+new Date(since*86400000).toISOString().slice(0,10)+' UTC · First day may be partial.';
 el('funnel').replaceChildren();el('breakdown').replaceChildren();el('errors').hidden=!f;
 if(f){
   const failures=Object.keys(issues).reduce((sum,key)=>sum+f[key],0);
   const steps=[['Visits · Homepage loads',f.visit],['Demo clicks',f.demo],['Successful analyses',f.analysis],['Failed uploads & issues',failures]];
   for(const [name,value] of steps){
     const line=node('div',name);line.className='row';line.append(node('b',number(value)));
     const bar=document.createElement('meter');bar.max=Math.max(1,...steps.map(s=>s[1]));bar.value=value;bar.setAttribute('aria-label',name);
     el('funnel').append(line,bar);
   }
   for(const [key,name] of Object.entries(issues)){
     const line=node('div',name);line.className='row';line.append(node('b',number(f[key])));el('breakdown').append(line);
   }
 }
 state.page=data.page;
 el('people').replaceChildren();
 for(const item of data.items){
   const label=item.username||item.legacy||'Account #'+item.id;
   const actions=node('div','');
   if(data.management&&item.status!=='Admin'){
     const disabled=item.status==='Disabled';
     for(const [action,title] of [[disabled?'enable':'disable',disabled?'Enable':'Disable'],...disabled?[]:[['issue',item.username?'Reset code':'Link code']]]){
       const button=node('button',title);
       button.onclick=()=>manage(item.id,label,action,title);
       actions.append(button);
     }
   }else actions.textContent=item.status==='Admin'?'You':'Pending setup';
   row(el('people'),[label,item.signup?timestamp(item.signup):'—',item.last_login?timestamp(item.last_login):'—',item.status,actions]);
 }
 el('empty').textContent=data.items.length?'':t.users?'No matching accounts. Try a shorter search.':'No signed-in users yet.';
 el('matches').textContent=number(t.matches)+' of '+number(t.users)+' users · Local time';
 el('page').textContent=data.page+' / '+data.pages;
 el('prev').disabled=data.page===1;el('next').disabled=data.page===data.pages;
 for(const b of sorts){
   const key=b.dataset.sort,selected=key===state.sort;
   b.textContent=headings[key]+(selected?(state.dir==='asc'?' ↑':' ↓'):'');
   if(selected)b.parentElement.setAttribute('aria-sort',state.dir==='asc'?'ascending':'descending');
   else b.parentElement.removeAttribute('aria-sort');
 }
}
async function manage(id,label,action,title){
 if(!confirm(title+' · '+label+'?'+(action==='issue'?' Verify identity first. This replaces any previous code.':'')))return;
 try{
   const r=await fetch('/admin/accounts',{method:'POST',headers:{'Content-Type':'application/json','X-Care-Form':'1'},body:JSON.stringify({id,action})});
   if(!r.ok)throw Error();
   const result=await r.json();
   if(result.code){
     el('resultTitle').textContent=title+' · '+label;
     el('resultText').textContent='Share privately. This code works once within 15 minutes at /login. Closing hides it.';
     el('resultCode').textContent=result.code;
     el('result').onclose=()=>{el('resultCode').textContent=''};
     el('result').showModal();
   }else await load();
 }catch{el('message').textContent='Could not confirm this change. Refresh and try again.';el('message').scrollIntoView()}
}
let timer,loading=false,denied=false,lastUpdate='';
function schedule(){
 clearTimeout(timer);
 if(!document.hidden&&!denied&&!loading)timer=setTimeout(()=>load(true),30000);
}
document.addEventListener('visibilitychange',()=>{
 clearTimeout(timer);
 if(!document.hidden&&!denied&&!loading)return load(true);
});
async function load(background=false){
 clearTimeout(timer);
 loading=true;
 const version=++generation,msg=el('message');
 if(!background){
   msg.setAttribute('role','status');msg.textContent='Loading site activity…';
   el('report').setAttribute('aria-busy','true');
 }
 try{
   const res=await fetch('/admin/data',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(state)});
   if(version!==generation)return;
   if(!res.ok)throw new Error([401,403].includes(res.status)?'Not authorized':'Could not load activity. Select Refresh to retry.');
   const data=await res.json();
   if(version!==generation)return;
   el('report').hidden=false;render(data);
   denied=false;
   lastUpdate='Updated '+clock.full(Date.now())+' local time';
   msg.setAttribute('role','status');
   msg.textContent=lastUpdate+' · Auto-refresh every 30s';
 }catch(e){
   if(version!==generation)return;
   denied=e.message==='Not authorized';
   if(!denied&&background&&lastUpdate&&!el('report').hidden){
     msg.textContent=lastUpdate+' · Refresh failed. Retrying in 30s.';
     return;
   }
   el('resultCode').textContent='';
   if(el('result').open)el('result').close();
   rows=[];el('report').hidden=true;el('people').replaceChildren();
   msg.setAttribute('role','alert');msg.textContent=e.message==='Not authorized'?e.message:'Could not load activity. Select Refresh to retry.';
 }finally{if(version===generation){loading=false;el('report').removeAttribute('aria-busy');schedule()}}
}
el('day').oninput=inspect;
el('refresh').onclick=()=>load();
el('prev').onclick=()=>{state.page=Math.max(1,state.page-1);load()};
el('next').onclick=()=>{state.page++;load()};
el('search').onsubmit=e=>{e.preventDefault();state.q=el('query').value.trim();state.page=1;load()};
for(const b of sorts)b.onclick=()=>{
 state.dir=state.sort===b.dataset.sort&&state.dir==='asc'?'desc':'asc';
 state.sort=b.dataset.sort;state.page=1;load();
};
window.addEventListener('pagehide',()=>{clearTimeout(timer);denied=true;el('resultCode').textContent='';generation++;el('report').hidden=true;el('people').replaceChildren()});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
load();
