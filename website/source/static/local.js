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
    science.postMessage({request,files,id,persist:carePrivacy.persist});
  });
}
async function localAPI(url,options={}){
  if(carePrivacy.stale)return Response.json({ok:false,error:'Reload to apply updated privacy settings.'},{status:409});
  const u=new URL(url,location.origin),method=options.method||'GET';
  const request={path:u.pathname,args:Object.fromEntries(u.searchParams),method,form:{}},files=[];
  if(options.body instanceof FormData){
    for(const [k,v] of options.body){
      if(v instanceof File)files.push(v);else request.form[k]=v;
    }
  }else if(options.body)request.json=JSON.parse(options.body);
  if(files.reduce((a,f)=>a+f.size,0)>50*1024*1024)throw Error('Choose up to 50 MB at a time for local analysis.');
  if(!science&&method==='GET'&&['/goals','/history','/library'].includes(request.path)&&!hasHistory())
    return Response.json({ok:true,history:[],goals:[],items:[]});
  const {value,status}=await runLocal(request,files);
  if(carePrivacy.persist&&status===200&&method!=='GET'&&request.path!=='/experiment')try{localStorage.setItem('careSaved','1')}catch{}
  return Response.json(value,{status});
}
function hasHistory(){try{return carePrivacy.persist&&!!localStorage.getItem('careSaved')}catch{return false}}
async function runSample(){
  if(selectedFiles.length&&!confirm('Replace the selected files with four synthetic samples?'))return;
  const btn=el('trainSample');btn.disabled=true;
  try{
    progress('Opening the synthetic recordings…');
    const response=await fetch('/static/training.gz');
    const stream=response.body.pipeThrough(new DecompressionStream('gzip'));
    const data=await new Response(stream).json();
    el('uploadLayout').value='auto';selectedFiles=[];
    const samples=Object.entries(data).map(([name,contents])=>new File([contents],name));
    samples.forEach(file=>demoRecordings.add(file));addFiles(samples);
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
  badge.textContent='Medaur';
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
function resetReport(){
  if(typeof medaurMemory!=='undefined')medaurMemory.detach();
  el('includeReport').checked=false;
  el('reportDetails').open=false;
  el('reportShare').hidden=true;
  el('reportText').textContent='';
}
el('chatWindow').addEventListener('close',resetReport);
async function openChatbot(explain=false){
  resetReport();
  el('chatWindow').showModal();
  el('chatTopics').hidden=el('ask').hidden=el('signin').hidden=true;
  if(!carePrivacy.chat){
    el('chatState').textContent='AI chat is off in Privacy & data. You can still use Quick answers.';
    return;
  }
  const version=carePrivacy.generation;
  el('chatState').textContent='Checking availability…';
  try{
    const status=await fetch('/chat/status',{cache:'no-store'});
    if(!status.ok)throw new Error('Status unavailable');
    const {configured,signedIn}=await status.json();
    if(version!==carePrivacy.generation)return;
    el('chatTopics').hidden=el('ask').hidden=!configured||!signedIn;
    el('signin').hidden=!configured||signedIn;
    if(configured&&signedIn&&el('chatWindow').open){
      const preview=describeAnalysis(sessionDashboard.chatSummary());
      if(preview){
        el('reportText').textContent=preview;
        el('reportShare').hidden=false;
        if(explain===true){
          el('reportDetails').open=true;
          if(!el('chatText').value)el('chatText').value='Explain this analysis in simple terms. What stands out and what should I check?';
          el('includeReport').focus();
        }
      }
    }
    el('chatState').textContent=!configured?'OpenAI chat is awaiting setup by the site owner. Try Quick answers above.':signedIn?(el('chatIntro').hidden?'':'Choose a topic or type your own question.'):'Sign in to use AI chat. Signal analysis is open to everyone.';
  }catch{if(version===carePrivacy.generation)el('chatState').textContent='Chat is temporarily unavailable.'}
}
el('ask').onsubmit=async event=>{
  event.preventDefault();
  if(!carePrivacy.chat)return;
  const version=carePrivacy.generation;
  const box=el('chatText'),msg=box.value.trim();
  if(/(?:sk-|gsk_)[a-z0-9_-]{12,}/i.test(msg)){
    box.value='';
    el('chatState').textContent='That looks like an API key. It was removed and was not sent.';
    return;
  }
  if(!msg||box.disabled)return;
  const share=!el('reportShare').hidden&&el('includeReport').checked;
  const analysis=share?sessionDashboard.chatSummary():null;
  const preview=describeAnalysis(analysis);
  if(share&&(!preview||preview!==el('reportText').textContent)){
    resetReport();
    el('chatState').textContent='The recording changed. Reopen Medaur to review the new summary.';
    return;
  }
  const memory=typeof medaurMemory==='undefined'?null:medaurMemory.selected();
  const extras=[share?preview:'',memory?.preview].filter(Boolean).join('\n\n');
  const prompt=extras?'Send your question and the following information to OpenAI? Only share with permission.\n\n'+extras:'Send only your question to OpenAI? Leave out personal details and readings.';
  if(!confirm(prompt))return;
  if(memory)medaurMemory.detach();
  el('includeReport').checked=false;
  el('reportDetails').open=false;
  box.disabled=true;
  el('chatState').textContent='Medaur is typing…';
  try{
    const r=await fetch('/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:msg,consent_to_external_processing:true,...(memory?{share_memory:true,memory_revision:memory.revision}:{}),...(share?{analysis,share_analysis:true}:{})})});
    const data=await r.json();
    if(version!==carePrivacy.generation)return;
    if(!data.ok){el('chatState').textContent=data.error;return}
    box.value='';el('chatState').textContent='';
    addChatTurn((memory?'Memory included · ':'')+(share?'Summary included · ':'')+msg,data.bot_response);
  }catch{if(version===carePrivacy.generation)el('chatState').textContent='No reply received. Please try again.'}
  finally{box.disabled=false;box.focus()}
};
