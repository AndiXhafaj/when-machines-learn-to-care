const el=id=>document.getElementById(id);
let science,nextRequest=0;
const pending=new Map();
function progress(msg){
  el('engineState').textContent=msg;
  el('engineState').hidden=!msg;
}
function runLocal(request,files){
  if(!science){
    science=new Worker('/static/science.js');
    science.onmessage=({data})=>{
      if(data.message){progress(data.message);return}
      if(data.storageWarning){el('storageIssue').hidden=false;return}
      const callback=pending.get(data.id);
      pending.delete(data.id);
      if(!pending.size)progress('');
      if(callback)callback(data.result||{status:400,value:{ok:false,error:data.error}});
    };
    science.onerror=()=>{
      for(const cb of pending.values())cb({status:500,value:{ok:false,error:'The analysis worker stopped. Please reload and try a smaller recording.'}});
      science.terminate();science=null;pending.clear();progress('');
    };
  }
  const id=++nextRequest;
  return new Promise(resolve=>{
    pending.set(id,resolve);
    science.postMessage({request,files,id});
  });
}
async function localAPI(url,options={}){
  const u=new URL(url,location.origin),method=options.method||'GET';
  const request={path:u.pathname,args:Object.fromEntries(u.searchParams),method,form:{}},files=[];
  if(options.body instanceof FormData){
    for(const [k,v] of options.body){
      if(v instanceof File)files.push(v);else request.form[k]=v;
    }
  }else if(options.body)request.json=JSON.parse(options.body);
  if(files.reduce((a,f)=>a+f.size,0)>50*1024*1024)throw Error('Choose up to 50 MB at a time for local analysis.');
  if(!science&&method==='GET'&&['/goals','/history'].includes(request.path)&&!hasHistory())
    return Response.json({ok:true,history:[],goals:[]});
  const {value,status}=await runLocal(request,files);
  if(status===200&&method!=='GET'&&request.path!=='/experiment')try{localStorage.setItem('careSaved','1')}catch{}
  return Response.json(value,{status});
}
function hasHistory(){try{return !!localStorage.getItem('careSaved')}catch{return false}}
async function clearLocal(){
  if(!confirm('Delete all local results, profile names, goals and baselines for this site in this browser?'))return;
  science?.terminate();
  try{localStorage.removeItem('careSaved');localStorage.removeItem('physioPatternProfiles')}catch{}
  const del=indexedDB.deleteDatabase('care-signals');
  del.onsuccess=()=>location.reload();
  del.onblocked=()=>progress('Close other tabs of this website to finish clearing data.');
  del.onerror=()=>progress('Unable to clear saved data. Clear site data from browser settings.');
}
async function runSample(){
  if(selectedFiles.length&&!confirm('Replace the selected files with four synthetic samples?'))return;
  const btn=el('trainSample');btn.disabled=true;
  try{
    progress('Opening the synthetic recordings…');
    const response=await fetch('/static/training.gz');
    const stream=response.body.pipeThrough(new DecompressionStream('gzip'));
    const data=await new Response(stream).json();
    el('uploadLayout').value='auto';selectedFiles=[];addFiles(Object.entries(data).map(([name,contents])=>new File([contents],name)));
    el('uploadActivity').value='rest';el('uploadAge').value='25';
    el('uploadSport').value='';el('uploadGender').value='';
    el('uploadBtn').click();
  }catch{progress('Could not load the sample. Try the instant demo or choose your own recording.')}
  finally{btn.disabled=false}
}
function downloadMedicalReport(){
  if(!latestAnalysisData?.reports?.length)return;
  const current=latestAnalysisData;
  const area=el('printArea');
  area.innerHTML='<h1>When Machines Learn to Care</h1><p>Exploratory signal comparison. This report cannot establish a medical condition or emotional state.</p>'+
   current.reports.map(r=>{
     const e=r.analysis.ecg,s=r.analysis.eda,b=r.analysis.eeg?.relative_power_percent;
     const raw=Object.entries(r.recording_summary?.channels||{}).map(([k,v])=>
       '<p>'+esc(k)+' · '+esc(v.label)+' · '+esc(v.title)+' · '+esc(v.note)+(v.finite?' Range '+v.low+'–'+v.high+' ADC. Median '+v.median+' ADC.':'')+'</p>').join('');
     return '<section><h2>'+esc(r.file)+'</h2>'+raw+'<strong>'+esc(r.dashboard.title)+'</strong><p>'+esc(r.dashboard.explanation)+'</p><p>'+
      [e?'Heart rate '+Number(e.heart_rate_bpm).toFixed(1)+' bpm · RMSSD '+Number(e.rmssd_ms).toFixed(1)+' ms':'',
       s?'Mean EDA '+Number(s.eda_mean_raw).toFixed(1)+' ADC · Responses '+Number(s.scr_per_min).toFixed(1)+'/min':'',
       b?'EEG · '+Object.entries(b).map(([k,v])=>esc(k)+' '+Number(v).toFixed(1)+'%').join(' · '):''].filter(Boolean).join('<br>')+'</p></section>';
   }).join('');
  window.print();
}
function addChatTurn(question,answer){
  const log=el('chatLog');
  const turn=document.createElement('section');
  const prompt=document.createElement('div');
  prompt.className='careQuestion';
  prompt.textContent=question;
  const response=document.createElement('div');
  response.className='careAnswer';
  const badge=document.createElement('small');
  badge.textContent='Kreshnik';
  response.append(badge);
  let list;
  for(const raw of answer.split(/\r?\n/)){
    const line=raw.trim().replace(/^#{1,6}\s+/,'');
    if(!line)continue;
    const bullet=/^([-*•]|\d+[.)])\s+/.exec(line);
    if(bullet){
      const kind=/^\d/.test(bullet[1])?'ol':'ul';
      if(!list||list.localName!==kind){
        list=document.createElement(kind);
        response.append(list);
      }
    }else list=null;
    const block=document.createElement(list?'li':'p');
    const content=bullet?line.slice(bullet[0].length):line;
    for(const part of content.split(/(\*\*[^*]+\*\*)/g)){
      if(part.startsWith('**')&&part.length>4&&part.endsWith('**')){
        const strong=document.createElement('strong');
        strong.textContent=part.slice(2,-2);
        block.append(strong);
      }else block.append(part);
    }
    (list||response).append(block);
  }
  turn.append(prompt,response);
  el('chatIntro').hidden=true;
  el('careHelp').open=false;
  log.append(turn);
  log.scrollTop=turn.offsetTop;
}
el('chatTopics').onclick=event=>{
  const topic=event.target.closest('button');
  const box=el('chatText');
  if(!topic||box.disabled)return;
  box.value=topic.dataset.question;
  box.focus();
};
async function openChatbot(){
  el('chatWindow').showModal();
  el('chatTopics').hidden=el('ask').hidden=el('signin').hidden=true;
  el('chatState').textContent='Checking availability…';
  try{
    const status=await fetch('/chat/status',{cache:'no-store'});
    if(!status.ok)throw new Error('Status unavailable');
    const {configured,signedIn,owner}=await status.json();
    el('chatTopics').hidden=el('ask').hidden=!configured||!signedIn;
    el('signin').hidden=!configured||signedIn;
    el('chatState').textContent=!configured?'Groq chat is awaiting setup by the site owner. Try Quick answers above.':signedIn?(el('chatIntro').hidden?'':'Choose a topic or type your own question.'):'Sign in to use AI chat. Signal analysis is open to everyone.';
    if(!configured&&owner){
      const link=document.createElement('a');
      link.href='/setup';link.target='_top';link.style.color='inherit';
      link.textContent='Open Groq setup';
      el('chatState').replaceChildren('No key is saved yet. ',link,' and choose Verify and activate. Look for Connected before returning here.');
    }
  }catch{el('chatState').textContent='Chat is temporarily unavailable.'}
}
el('ask').onsubmit=async event=>{
  event.preventDefault();
  const box=el('chatText'),msg=box.value.trim();
  if(/\bgsk_[a-z0-9_-]+/i.test(msg)){
    box.value='';
    el('chatState').textContent='That looks like an API key. It was removed and was not sent.';
    return;
  }
  if(!msg||box.disabled||!confirm('Send this message to Groq? Do not include identifying or sensitive details.'))return;
  box.disabled=true;
  el('chatState').textContent='Kreshnik is typing…';
  try{
    const r=await fetch('/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:msg,consent_to_external_processing:true})});
    const data=await r.json();
    if(!data.ok){el('chatState').textContent=data.error;return}
    box.value='';el('chatState').textContent='';
    addChatTurn(msg,data.bot_response);
  }catch{el('chatState').textContent='No reply received. Please try again.'}
  finally{box.disabled=false;box.focus()}
};
