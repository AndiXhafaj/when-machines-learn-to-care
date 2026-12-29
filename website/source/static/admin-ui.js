(()=>{
 const $=id=>document.getElementById(id);
 let token='',offset=0,timer,sequence=0;
 const labels={alpha:'EEG alpha (%)',beta:'EEG beta (%)',theta:'EEG theta (%)',delta:'EEG delta (%)',gamma:'EEG gamma (%)',heart_rate:'Heart rate (bpm)',rmssd:'RMSSD (ms)',sdnn:'SDNN (ms)',mean_eda:'Mean EDA (counts)',scr_per_min:'Skin responses/min',recording_duration_seconds:'Duration (s)',ecg_score:'ECG score',eda_score:'EDA score'};
 const time=value=>new Date(value).toLocaleString();
 async function send(action,params={}){
   const response=await fetch(action==='unlock'?'/admin/unlock':'/admin/data',{
     method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,token,...params})
   });
   const data=await response.json();
   if(!response.ok)throw Error(data.error||'Request failed.');
   return data;
 }
 function lock(){
   ++sequence;clearTimeout(timer);
   if(token)send('lock').catch(()=>{});
   token='';offset=0;
   $('detail').close();
   for(const id of ['records','people','counts','who','message','page'])$(id).replaceChildren();
   $('pass').value='';$('gate').hidden=false;$('directory').hidden=$('lock').hidden=true;
 }
 function add(parent,tag,text){
   const n=document.createElement(tag);n.textContent=text;parent.append(n);return n;
 }
 async function load(action,params){
   const current=++sequence;
   $('message').textContent='Loading…';
   try{
     const data=await send(action,params);
     if(current!==sequence)return;
     $('message').textContent='';
     return data;
   }catch(e){if(current===sequence){lock();$('message').textContent=e.message}}
 }
 async function list(){
   const data=await load('list',{offset});
   if(!data)return;
   $('directory').hidden=$('lock').hidden=false;
   $('gate').hidden=true;
   $('counts').textContent=data.totals.members+' accounts   ·   '+data.totals.shared+' shared results';
   $('people').replaceChildren();
   for(const user of data.items){
     const label=user.email||'Account '+user.id;
     const row=add($('people'),'button',label);
     add(row,'span','First visit '+time(user.first_seen)+' · Last visit '+time(user.last_seen));
     add(row,'b',user.shares+' shared ›');
     row.onclick=async()=>{
       const records=await load('history',{member:user.id});
       if(!records)return;
       $('who').textContent=label;$('records').replaceChildren();
       if(!records.items.length)add($('records'),'p','No results shared.');
       for(const item of records.items){
         const box=add($('records'),'article','Shared '+time(item.created));
         for(const [key,value] of Object.entries(JSON.parse(item.summary)))add(box,'span',labels[key]+' · '+value);
       }
       $('detail').showModal();
     };
   }
   $('prev').disabled=offset===0;$('next').disabled=offset+25>=data.totals.members;
   $('page').textContent='Page '+(offset/25+1);
 }
 $('gate').onsubmit=async e=>{
   e.preventDefault();
   const password=$('pass').value;$('pass').value='';
   const data=await load('unlock',{password});
   if(data){token=data.token;timer=setTimeout(lock,600000);list()}
 };
 $('prev').onclick=()=>{offset-=25;list()};
 $('next').onclick=()=>{offset+=25;list()};
 $('closeDetail').onclick=()=>$('detail').close();
 $('detail').onclose=()=>{$('records').replaceChildren();$('who').textContent=''};
 $('lock').onclick=lock;
 window.addEventListener('pagehide',lock);
})();
