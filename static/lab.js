(() => {
  const $=id=>document.getElementById('lab'+id);
  const lab=document.getElementById('sectionLabPanel');
  const layout=lab.querySelector('.lab-layout'), stage=lab.querySelector('.lab-stage');
  let figure, pendingImport=0;
  const modes={
    math:['Mental arithmetic','Rest','Calculate','Solve as many additions and subtractions as you can. Select the answer without speaking.'],
    eyes:['Eyes open vs. closed','Eyes open','Eyes closed','Sit still with eyes open. At the first tone close your eyes. Open them at the double tone. Turn on sound before starting.'],
    stroop:['Stroop color test','Rest','Name the ink','Select the color of the letters, ignoring the word itself.'],
    breathe:['Guided breathing','Natural breathing','Paced breathing','Breathe naturally first. Then follow the circle at a comfortable depth. Stop if uncomfortable.'],
    react:['Reaction time','Rest','React','Tap the target only when it says GO. Early taps count as false starts.'],
    music:['Music listening','Silence','Music','Choose an audio file with at least 30 seconds of music. Set a comfortable volume. Audio stays on your device.']
  };
  const mode=()=>modes[$('Mode').value];
  Object.entries(modes).forEach(([key,item])=>$('Mode').add(new Option(item[0],key)));
  const fmt=n=>n==null?'—':Number(n.toFixed(1)).toString();
  const clock=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(Math.floor(n%60)).padStart(2,'0');
  const mean=values=>values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
  const median=values=>{
    const x=[...values].sort((a,b)=>a-b);
    return x.length?(x[Math.floor((x.length-1)/2)]+x[Math.floor(x.length/2)])/2:null;
  };
  let rows=[],zone='brain',time=0,playing=false,last=0,frame=0,synthetic=true,loading=0;
  let running=false,started,phase,beat=0,timer,questionTimer,correct,total,reactions,early;
  let sound,audioBuffer,music,completed='';
  const metrics=[['alpha','EEG · Alpha','%'],['beta','EEG · Beta','%'],['heart','Heart rate',' bpm'],['skin','Skin level',' ADC'],['responses','Skin responses',' / 5s']];
  const pins=[...stage.querySelectorAll('.lab-pin')];
  const active=()=>rows[Math.min(rows.length-1, Math.floor(time/5))]||{};
  function highlight(){
    const row=active();
    for(const btn of $('Jumps').children)btn.setAttribute('aria-pressed',String(Number(btn.dataset.at)===(time<30?0:30)));
    const values={brain:row.alpha,heart:row.heart,skin:row.skin};
    for(const el of lab.querySelectorAll('[data-zone]')){
      const k=el.dataset.zone;
      el.setAttribute('aria-pressed',String(k===zone));
      el.classList.toggle('off',values[k]==null);
      const b=el.querySelector('b');
      if(b)b.textContent=values[k]==null?'—':fmt(values[k])+({brain:'%',heart:' bpm',skin:' ADC'})[k];
    }
    const text={
      brain:'Forehead EEG · Alpha '+fmt(row.alpha)+'%, beta '+fmt(row.beta)+'% of band power. The glow follows alpha share.',
      heart:'ECG · The pulse animation uses the average heart rate in this interval. It approximates the beat timing.',
      skin:'EDA · '+(row.responses??0)+' responses in this interval. Both hands show the same channel, scaled to this recording.'
    };
    $('Explain').textContent=running?'Recording guide only. Import your OpenSignals file after the session.':
      (values[zone]==null?'No usable '+({brain:'EEG',heart:'ECG',skin:'EDA'})[zone]+' in this interval.':
        text[zone])+(row.start!=null?'  ·  '+row.start+'–'+(row.start+5)+'s':'');

    for(const el of pins){
      const k=el.dataset.zone;
      const power=k==='skin'?((row.skin-min)/(max-min||1)):row.alpha/100;
      if(k!=='heart')el.style.setProperty('--power',values[k]==null ? .6 : .72+power*.9);
      if(k==='skin')el.style.color=row.skin==null?'':`hsl(${170-123*power},95%,65%)`;
    }
  }
  lab.querySelectorAll('[data-zone]').forEach(el=>el.onclick=()=>{zone=el.dataset.zone;highlight()});
  const heart=stage.querySelector('[data-anchor=heart]');
  function sync(){
    $('Clock').textContent=clock(time)+' / '+clock(rows.length*5);
    $('Seek').value=time;
    highlight();
  }
  function pause(){
    playing=false;cancelAnimationFrame(frame);$('Play').textContent='Play';heart.style.setProperty('--power',1);
  }
  function tick(now){
    if(!playing)return;
    const delta=Math.max(0,(now-last)/1000)*Number($('Speed').value);
    const old=Math.floor(time/5);
    last=now;
    time=Math.min(rows.length*5,time+delta);
    if(time>=rows.length*5){pause();sync();return}
    if(old!==Math.floor(time/5))highlight();
    $('Clock').textContent=clock(time)+' / '+clock(rows.length*5);
    $('Seek').value=time;
    const rate=active().heart;
    if(rate!=null && !matchMedia('(prefers-reduced-motion: reduce)').matches){
      beat=(beat+rate/60*delta)%1;
      heart.style.setProperty('--power',1+.34*Math.exp(-((beat-.15)**2)/.006));
    }else heart.style.setProperty('--power',.7);
    frame=requestAnimationFrame(tick);
  }
  function play(){
    if(!rows.length || running)return;
    if(time>=rows.length*5)time=0;
    sync();playing=true;last=performance.now();$('Play').textContent='Pause';frame=requestAnimationFrame(tick);
  }
  $('Play').onclick=()=>playing?pause():play();
  $('Seek').oninput=()=>{time=Number($('Seek').value);sync()};
  let min,max;
  function load(series,source,at=0){
    const skin=series.map(x=>x.skin).filter(Number.isFinite);
    min=skin.reduce((m,v)=>Math.min(m,v),Infinity);
    max=skin.reduce((m,v)=>Math.max(m,v),-Infinity);
    pause();rows=series;time=Math.min(series.length*5,at);
    $('Jumps').hidden=true;
    $('Source').textContent=source;
    $('Seek').max=rows.length*5;
    $('Seek').disabled=$('Play').disabled=!rows.length;
    zone=rows.some(r=>r.alpha!=null)?'brain':rows.some(r=>r.heart!=null)?'heart':rows.some(r=>r.skin!=null)?'skin':'brain';
    sync();
  }
  let demoComparison=false;
  function compare(label,first,second,source,excluded=[],demo=false,offset=0){
    demoComparison=demo;
    const output=$('Results');
    output.hidden=false;
    $('Jumps').hidden=false;
    $('Jumps').replaceChildren();
    for(const [at,name] of [[0,first],[30,second]]){
      const btn=document.createElement('button');
      btn.dataset.at=at;
      btn.textContent=clock(at)+' · '+name;
      btn.onclick=()=>{pause();time=at;sync()};
      $('Jumps').append(btn);
    }
    highlight();
    const lines=[],summary=[],csv=[['Metric','First 30s','Second 30s','Difference','First usable windows','Second usable windows']];
    for(const [key,title,unit] of metrics){
      const vals=part=>part.map(r=>r[key]).filter(Number.isFinite);
      const a=vals(rows.slice(0,6)),b=vals(rows.slice(6,12));
      if(!a.length&&!b.length)continue;
      const x=mean(a),y=mean(b),delta=(a.length>=3&&b.length>=3)?y-x:null;
      const change=delta==null?'—':(delta>=.05?'+':'')+fmt(delta)+(unit==='%'?' pp':unit);
      const cell=(n,v)=>n==null?'—':fmt(n)+unit+' · '+v.length+'/6';
      lines.push(`<tr><th>${title}</th><td data-label="${esc(first)}">${cell(x,a)}</td><td data-label="${esc(second)}">${cell(y,b)}</td><td data-label="Change">${change}</td></tr>`);
      csv.push([title+' ('+unit.trim()+')',fmt(x),fmt(y),fmt(delta),a.length,b.length]);
      if(delta!=null)summary.push([key,delta]);
    }
    const changes=summary.filter(([key])=>key==='heart'||key==='alpha'||key==='beta').map(([key,d])=>{
      const noun={heart:'Heart rate',alpha:'Alpha share',beta:'Beta share'}[key];
      return noun+(Math.abs(d)<.05?' stayed about the same.':(d>0?' rose by ':' fell by ')+fmt(Math.abs(d))+(key==='heart'?' bpm.':' percentage points.'));
    });
    output.innerHTML=`<div class="lab-line"><h3>${esc(label)}</h3><div class="lab-line"><button class="lab-btn" id="labReview">View in 3D ↑</button><button class="lab-btn" id="labExport">Save CSV</button></div></div>
      <p>${esc(source)} · 0–30s / 30–60s</p>
      <p>${esc(changes.join(' '))}</p>
      ${lines.length?`<div class="lab-table"><table><thead><tr><th>Phase averages</th><th>${esc(first)}</th><th>${esc(second)}</th><th>Change</th></tr></thead><tbody>${lines.join('')}</tbody></table></div>
        <p>Each fraction counts usable 5-second intervals. Changes require at least 3 per phase. “pp” means percentage points. These differences cannot establish a cause or mental state.</p>`:'<p>No usable intervals. Check the signal connections and record again.</p>'}
      ${excluded.length?`<p>Excluded after quality checks · ${esc(excluded.join(', '))}</p>`:''}`;
    $('Review').onclick=showModel;
    $('Export').disabled=!lines.length;
    $('Export').onclick=()=>{
      const content=[['Experiment',label],['First phase',first],['Second phase',second],['Source',synthetic?'Synthetic':'Recording'],['Delay (s)',offset],['Task score',demo?'':completed],...csv,[],['Start (s)',...metrics.map(m=>m[0])],...rows.map(r=>[r.start,...metrics.map(m=>r[m[0]]??'')])];
      const url=URL.createObjectURL(new Blob([content.map(r=>r.join(',')).join('\r\n')],{type:'text/csv'}));
      const link=document.createElement('a');link.href=url;link.download='experiment-comparison.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
    };
  }
  function showModel(){
    layout.classList.add('replaying');stage.parentElement.scrollIntoView({block:'start'});
  }
  async function example(auto){
    const id=++loading;
    $('Status').textContent='';
    try{
      const res=await fetch('/static/session-demo.json');
      const [report]=await res.json();
      if(id!==loading||running)return;
      synthetic=true;load(report.dashboard.windows,'Synthetic demo');
      compare('Synthetic phase comparison','First half','Second half','Simulated signals · No participant data',[],true);
      if(auto){showModel();play()}
    }catch{if(id===loading)$('Source').textContent='Demo unavailable'}
  }
  $('Demo').onclick=()=>example(true);
  window.experimentReplay=(r,demo,start)=>{
    if(running)finish(false);
    loading++;synthetic=demo||r.person==='synthetic';
    load(r.dashboard.windows,synthetic?'Synthetic demo':'Recording replay',start);
    $('Results').hidden=true;
    $('Status').textContent='Replay loaded · '+r.file;
    showModel();
  };
  $('Import').onclick=async()=>{
    const file=$('File').files[0], offset=Number($('Offset').value);
    if(!file||!$('Offset').reportValidity()){ $('Status').textContent='Choose a recording and enter a valid delay.';return }
    const id=++loading,labels=mode();
    pendingImport=id;
    $('Results').hidden=true;
    load([],'Checking file');
    $('Status').textContent='Checking the selected minute…';
    const form=new FormData();form.append('file',file);form.append('offset',offset);
    try{
      const res=await fetch('/experiment',{method:'POST',body:form});
      const data=await res.json();
      if(id!==loading)return;
      if(!res.ok)throw Error(data.error||'Could not read recording.');
      synthetic=file.name.startsWith('synthetic_');
      load(data.windows,synthetic?'Synthetic file':'Recorded session');
      compare(labels[0],labels[1],labels[2],file.name+' · Start +'+offset+'s'+(completed?' · '+completed:''),data.excluded,false,data.offset);
      $('Status').textContent='Comparison ready below. No analysis saved to history.';
      layout.classList.add('replaying');
      $('Results').scrollIntoView({block:'nearest'});
    }catch(e){
      if(id===loading){
        $('Source').textContent='Check file';
        $('Status').textContent=e.message;
      }
    }
    finally{if(pendingImport===id)pendingImport=0}
  };

  const progress=lab.querySelector('.lab-progress div');
  const task=()=>$('Mode').value;
  function configure(){
    completed='';
    const [,first,second,hint]=mode();
    $('Hint').textContent=hint;
    $('Music').hidden=task()!=='music';
    $('Before').textContent=first+' · 30s';
    $('After').textContent=second+' · 30s';
    $('Phase').textContent='Ready';
    $('Timer').textContent='01:00';
    progress.style.width='0';
    $('Prompt').textContent='Start with '+first.toLowerCase();
    $('Answers').replaceChildren();
    $('Score').textContent='';
    $('Status').textContent='';
  }
  function cue(delay=0){
    if(sound?.state!=='running')return;
    const osc=sound.createOscillator(),gain=sound.createGain(),t=sound.currentTime+delay;
    osc.frequency.value=640;
    gain.gain.setValueAtTime(0,t);
    gain.gain.linearRampToValueAtTime(.085,t+.012);
    gain.gain.linearRampToValueAtTime(0,t+.23);
    osc.connect(gain).connect(sound.destination);
    osc.start(t);osc.stop(t+.25);
  }
  function performanceText(){
    if(task()==='react')return (reactions.length?Math.round(median(reactions))+' ms median':'No valid taps')+' · '+early+' early';
    if(['math','stroop'].includes(task()))return correct+' of '+total+' correct';
    return '';
  }
  const random=n=>Math.floor(Math.random()*n);
  function answer(label,fn){
    const btn=document.createElement('button');
    btn.textContent=label;
    btn.onclick=()=>{
      if(!running||phase!==1)return;
      if(performance.now()-started>=60000){finish(true);return}
      fn();
    };
    $('Answers').append(btn);
    return btn;
  }
  function question(){
    const prompt=$('Prompt');
    $('Answers').replaceChildren();
    const check=ok=>{
      total++;if(ok)correct++;
      $('Score').textContent=(ok?'Correct · ':'Miss · ')+performanceText();
      question();
    };
    if(task()==='math'){
      const a=random(60)+30,b=random(25)+4,add=random(2);
      const value=add?a+b:a-b,position=random(3);
      prompt.textContent=a+(add?' + ':' − ')+b+' = ?';
      const options=[value-1-random(4),value+1+random(4)];
      if(random(2))options.reverse();
      options.splice(position,0,value);
      options.forEach(n=>answer(n,()=>check(n===value)));
    }else if(task()==='stroop'){
      const colors=['Red','Blue','Green'],ink=random(3);
      prompt.textContent=colors[random(3)].toUpperCase();
      prompt.style.color=['#ff6565','#69aaff','#62ec96'][ink];
      colors.forEach((name,i)=>answer(name,()=>check(i===ink)));
    }else if(task()==='react'){
      prompt.textContent='Tap only when you see GO';
      let go;
      const target=answer('Wait…',()=>{
        clearTimeout(questionTimer);
        if(go==null)early++;else reactions.push(performance.now()-go);
        $('Score').textContent=performanceText();
        question();
      });
      target.className='lab-target';
      questionTimer=setTimeout(()=>{
        target.textContent='GO';target.classList.add('go');
        go=performance.now();
      },900+random(2200));
    }
  }
  function beginTask(){
    phase=1;
    $('Phase').textContent=mode()[2];
    cue();
    switch(task()){
      case 'eyes':$('Prompt').textContent='Close your eyes until the double tone';break;
      case 'breathe':$('Prompt').innerHTML='<span class="breathe"></span><span id="labBreath"></span>';break;
      case 'music':
        $('Prompt').textContent='Listen to the music';
        music=sound.createBufferSource();
        music.buffer=audioBuffer;
        music.connect(sound.destination);
        music.start(0,0,30);
        break;
      default:question();
    }
  }
  function update(){
    const seconds=(performance.now()-started)/1000;
    if(seconds>=60){finish(true);return}
    $('Timer').textContent=clock(Math.ceil(60-seconds));
    progress.style.width=seconds/60*100+'%';
    if(seconds>=30){
      if(!phase)beginTask();
      if(task()==='breathe')$('Breath').textContent=seconds%10<4?'Breathe in':'Breathe out';
    }
  }
  function lock(state){
    running=state;
    layout.classList.toggle('guiding',state);
    for(const key of ['Mode','Song','Demo','Import','File','Offset'])$(key).disabled=state;
    $('Start').textContent=state?'Stop session':'Start guided session';
  }
  function finish(done){
    clearInterval(timer);clearTimeout(questionTimer);
    if(music){music.stop();music.disconnect();music=null}
    lock(false);
    $('Prompt').style.color='';
    $('Answers').replaceChildren();
    if(done){
      cue();cue(.34);
      completed=performanceText();
      $('Score').textContent=completed;
      progress.style.width='100%';
      $('Timer').textContent='00:00';
      $('Phase').textContent='Complete';
      $('Prompt').textContent=(task()==='eyes'?'Open your eyes. ':'')+'Stop recording and import your file below.';
    }else{
      configure();
      $('Phase').textContent='Stopped';
      $('Prompt').textContent='Restart for a complete minute.';
    }
    $('Source').textContent='Awaiting file';
    $('Explain').textContent='Load a recording or play the synthetic demo to see the sensor readings.';
  }
  function start(){
    if(running){finish(false);return}
    if(task()==='music'&&!audioBuffer){$('Prompt').textContent='Load a song of at least 30 seconds first.';return}
    loading++;
    configure();
    lock(true);
    layout.classList.remove('replaying');
    $('Results').hidden=true;
    load([],'Guide only');
    try{
      sound??=new AudioContext();
      const session=loading;
      sound.resume().catch(()=>{
        if(!running||session!==loading)return;
        if(['music','eyes'].includes(task())){
          finish(false);
          $('Prompt').textContent='Enable sound and try again.';
        }else $('Status').textContent='Sound unavailable. Follow the screen cues.';
      });
    }catch{
      if(['music','eyes'].includes(task())){finish(false);$('Prompt').textContent='Enable browser audio to use this task.';return}
    }
    phase=0;correct=total=early=0;reactions=[];
    $('Phase').textContent=mode()[1];
    $('Prompt').textContent=task()==='eyes'?'Keep your eyes open':'Sit still and breathe naturally';
    started=performance.now();
    timer=setInterval(update,50);
    $('Phase').closest('.lab-box').scrollIntoView({block:'nearest'});
  }
  let songId=0;
  $('Song').onchange=async()=>{
    const file=$('Song').files[0],id=++songId;
    audioBuffer=null;
    if(!file)return;
    $('Start').disabled=true;
    $('Prompt').textContent='Preparing music…';
    try{
      sound??=new AudioContext();
      const buffer=await sound.decodeAudioData(await file.arrayBuffer());
      if(id!==songId)return;
      if(buffer.duration<30){$('Prompt').textContent='Choose a longer track. At least 30 seconds are required.';return}
      audioBuffer=buffer;
      $('Prompt').textContent='Ready · Start in silence';
    }catch{if(id===songId)$('Prompt').textContent='Could not play this audio file. Try a different track.'}
    finally{if(id===songId)$('Start').disabled=false}
  };
  $('Mode').onchange=()=>{
    songId++;audioBuffer=null;$('Song').value='';$('Start').disabled=false;
    if(!demoComparison){
      $('Results').hidden=true;
      $('Jumps').hidden=true;
    }
    configure();
    if(pendingImport===loading && pendingImport)loading++;
  };
  $('Start').onclick=start;
  function leave(){
    if(running)finish(false);
    pause();
  }
  window.addEventListener('sectionchange',event=>{
    if(event.detail!=='lab'){leave();return}
    if(!figure){
      figure=new SensorBody(stage);
      example(false);
    }
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden)leave()});
  configure();
  if(location.hash==='#lab'){
    switchSection('lab');
    const reveal=()=>lab.scrollIntoView({block:'start'});
    if(consentDialog.open)consentDialog.addEventListener('close',reveal,{once:true});
    else reveal();
  }
})();
