(() => {
  const root=document.getElementById('sectionLivePanel');
  const $=id=>document.getElementById('lv'+id);
  const api=BITalinoStream, standalone=!document.getElementById('sectionAnalyzePanel');
  const defs={ECG:['Heart','heart',1],EDA:['Skin','skin',2],EEG:['Forehead','brain',3]};
  let capture, session, monitor, body, saved=false;
  const list=Object.keys(defs);
  $('Map').innerHTML=list.map(k=>'<label>'+k+'<select id="lv'+k+'">'+
    ['Off','A1','A2','A3','A4'].map((v,i)=>'<option value="'+i+'" '+(defs[k][2]===i?'selected':'')+'>'+v+'</option>').join('')+'</select></label>').join('');
  $('Traces').innerHTML=['EEG','ECG','EDA'].map(k=>'<section data-zone="'+defs[k][1]+'" class="lv-trace lv-box" id="lvTrace'+k+'">'+
    '<div class="lv-line"><b>'+k+'</b><small id="lvLabel'+k+'"></small><output id="lvValue'+k+'">—</output></div>'+
    '<canvas aria-label="'+k+' raw waveform"></canvas><small id="lvQuality'+k+'"></small></section>').join('');
  const config=[...root.querySelectorAll('.lv-control select,.lv-control input')];
  const pins=[...root.querySelectorAll('.lab-pin')];
  const colors={EEG:'#cc9cff',ECG:'#ff7996',EDA:'#49edcd'};
  const canvas=Object.fromEntries(list.map(k=>[k,$('Trace'+k).querySelector('canvas')]));
  const channels=()=>Object.fromEntries(list.filter(k=>+$(k).value).map(k=>[k,+$(k).value]));
  const status=(text,error=false)=>{$('Status').textContent=text;$('Status').classList.toggle('lv-error',error)};
  const badge=(label,state='')=>{$('Badge').textContent=label;$('Badge').dataset.state=state};
  const clock=t=>[Math.floor(t/60),Math.floor(t%60)].map(n=>String(n).padStart(2,'0')).join(':')+'.'+Math.floor(10*t%10);
  function setup(){
    const bridge=$('Method').value==='bridge';
    $('Auth').hidden=!bridge;
    $('Start').textContent=bridge?'Connect bridge':'Connect board';
    $('Start').disabled=!bridge&&!navigator.serial;
    if(!session){
      status(bridge?'Start the local Python helper, then enter its pairing code.':
        !navigator.serial?'Direct serial needs desktop Chrome or Edge. Try the Python bridge or simulator.':
        'Pair in Bluetooth settings and close OpenSignals. Set unused sensors to Off. Connect only to your BITalino.');
    }
    if(!capture)resetTraces();
    else if(!session)status('Settings apply to your next recording. The plots show the last capture.');
  }
  function resetTraces(){
    const map=capture?.channels||channels();
    for(const k of list){
      $('Trace'+k).dataset.off=String(!map[k]);
      $('Label'+k).textContent=defs[k][0]+' · '+(map[k]?'A'+map[k]:'Off');
      $('Value'+k).textContent='—';
      $('Quality'+k).className='';
      $('Quality'+k).textContent=map[k]?'Waiting for samples':'Channel disabled';
      canvas[k].getContext('2d').clearRect(0,0,canvas[k].width,canvas[k].height);
    }
    for(const pin of pins){pin.classList.add('off');pin.style.setProperty('--power',1)}
    $('Clock').textContent='00:00.0';$('Count').textContent='0 samples';
  }
  function draw(k){
    const c=canvas[k],rate=capture.rate,n=capture.count;
    const ratio=Math.min(window.devicePixelRatio||1,2);
    const w=Math.round(c.clientWidth*ratio),h=Math.round(c.clientHeight*ratio);
    if(!w||!h||!n)return;
    if(c.width!==w||c.height!==h){c.width=w;c.height=h}
    const ctx=c.getContext('2d'), data=capture.data[k],start=Math.max(0,n-rate*5);
    let low=1024,high=0,edge=0;
    for(let j=start;j<n;j++){
      const v=data[j];low=Math.min(low,v);high=Math.max(high,v);
      if(v<=1||v>=1022)edge++;
    }
    const span=Math.max(high-low,12),mid=(low+high)/2;
    const y=v=>h*(.5-.83*(v-mid)/span);
    ctx.clearRect(0,0,w,h);ctx.lineWidth=1.5*ratio;ctx.strokeStyle=colors[k];ctx.beginPath();
    for(let i=start;i<n;i++)ctx.lineTo(w*(1-(n-i)/(5*rate)),y(data[i]));
    ctx.stroke();
    ctx.fillStyle=colors[k];ctx.beginPath();ctx.arc(w-3*ratio,y(data[n-1]),3*ratio,0,2*Math.PI);ctx.fill();
    $('Value'+k).textContent=data[n-1]+' ADC';
    const warning=n>=rate&&(edge/(n-start)>.1?'Clipping · Check contact':high-low<=1?'Flat trace · Check leads':'');
    $('Quality'+k).textContent=warning||('Range '+low+'–'+high+' ADC');
    $('Quality'+k).className=warning?'lv-warn':'';
    let amp=0;
    for(let i=Math.max(start,n-Math.ceil(rate/12));i<n;i++)amp=Math.max(amp,Math.abs(data[i]-mid)/span);
    for(const pin of pins)if(pin.dataset.kind===k){
      pin.classList.toggle('off',!!warning);
      pin.style.setProperty('--power',String(.65+amp*1.65));
    }
  }
  function refresh(){
    if(!capture||!capture.count||!root.offsetWidth)return;
    $('Clock').textContent=clock(capture.count/capture.rate);
    $('Count').textContent=capture.count.toLocaleString()+' samples · '+capture.rate+' Hz';
    capture.keys.forEach(draw);
  }
  function stop(message='',error=false){
    if(!session||session.abort.signal.aborted)return;
    session.reason=message;session.error=error;
    session.abort.abort();
    $('Stop').disabled=true;
    status('Closing stream…');
  }
  function finish(s){
    clearInterval(monitor);
    session=null;
    config.forEach(e=>e.disabled=false);
    $('Start').hidden=$('Sim').hidden=false;
    $('Stop').hidden=true;$('Stop').disabled=false;
    $('Code').value='';
    if(!capture.count){
      capture=null;setup();badge('Offline',s.error?'error':'');
      if(s.reason)status(s.reason,s.error);
      return;
    }
    refresh();
    const demo=capture.simulation,seconds=capture.count/capture.rate;
    badge(demo?'Simulated · stopped':'Stopped',s.error?'error':demo?'demo':'');
    $('Save').hidden=false;
    $('Title').textContent=(demo?'Simulated recording':'Recording ready')+' · '+seconds.toFixed(1)+' s';
    $('Alias').disabled=$('Tag').disabled=demo;
    if(demo){$('Alias').value='synthetic';$('Tag').value='live'}
    $('Analyze').disabled=seconds<10;
    $('SaveNote').textContent=(seconds<10?'For analysis record at least 10 seconds. Aim for a full minute. ':
      standalone?'Download the TXT and choose it in Analyze Sessions. ': 'Send to analysis adds the TXT to your file list. Choose age and activity there, then analyze. ')+
      (demo?'Simulations use a separate synthetic label.':'Choose a unique anonymous person label before saving.');
    status((s.reason||'Recording stopped.')+' Your capture is ready below.',s.error);
    if(root.offsetWidth)$('Save').scrollIntoView({block:'nearest'});
  }
  function discard(){
    if(capture?.count&&!saved&&!confirm('Discard this unsaved recording?'))return false;
    if(capture?.simulation)$('Alias').value='subject1';
    capture=null;saved=false;$('Save').hidden=true;
    resetTraces();badge('Offline');setup();return true;
  }
  async function start(sim){
    if(session)return;
    const rate=+$('Rate').value,method=$('Method').value,key=$('Code').value.trim();
    let next;
    try{next=new api.Capture(rate,channels(),sim)}catch(e){status(e.message,true);return}
    if(!sim&&method==='bridge'&&!key){status('Enter the pairing code shown in the bridge terminal.',true);$('Code').focus();return}
    if(!discard())return;
    if(!sim)$('Tag').value='live';
    const s=session={abort:new AbortController(),error:false,ready:false};
    const signal=s.abort.signal;
    capture=next;resetTraces();
    config.forEach(e=>e.disabled=true);$('Help').open=false;
    $('Start').hidden=$('Sim').hidden=true;$('Stop').hidden=false;
    badge(sim?'Simulator':'Connecting',sim?'demo':'');
    status(sim?'Synthetic signals only. No board connected.':'Waiting for BITalino identification and valid samples…');
    const decoder=new api.Decoder((seq,row)=>capture.add(seq,row));
    let last,begin,previous=0;
    try{
      let port;
      if(!sim&&method==='serial')port=await navigator.serial.requestPort();
      signal.throwIfAborted();
      last=begin=performance.now();
      monitor=setInterval(()=>{
        if(signal.aborted)return;
        const now=performance.now();
        if(sim){
          const end=Math.min(capture.max,Math.floor((now-begin)*rate/1000));
          for(let i=capture.count;i<end;i++)capture.add(i&15,api.synthetic(i,rate,capture.channels));
        }
        if(capture.count!==previous){
          if(!s.ready){
            s.ready=true;
            if(!sim){badge('Recording','live');status('Receiving BITalino samples. Keep this tab in front. Stop after a minute for a timing comparison.')}
          }
          previous=capture.count;last=now;refresh();
          if(capture.count===capture.max)stop('Ten-minute limit reached.');
        }else if(now-last>(s.ready?4500:12000))stop('No samples received. Check the port, pairing and board power.',true);
      },80);
      if(sim)await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
      else if(method==='serial')await api.serial(port,rate,data=>decoder.push(data),signal);
      else await api.bridge(key,rate,data=>decoder.push(data),signal);
    }catch(e){
      if(!signal.aborted){
        s.error=e.name!=='NotFoundError';
        s.reason=!s.error?'Port selection canceled.':
          e.name==='Error'?e.message:'Connection interrupted. Close OpenSignals, check the paired serial port or try the Python bridge.';
      }
    }finally{finish(s)}
  }
  function save(queue){
    try{
      if(session||!capture)return;
      const file=capture.export($('Alias').value.trim(),$('Tag').value==='calm');
      if(queue){
        if(selectedFiles.some(f=>f.name.startsWith('synthetic_')!==capture.simulation)){
          if(!confirm('The file list contains a different source. Replace that list to keep simulated and real recordings separate?'))return;
          selectedFiles=[];
        }
        if(capture.simulation)demoRecordings.add(file);
        if(!selectedFiles.some(f=>f.name===file.name))addFiles([file]);
        document.getElementById('uploadLayout').value='auto';
        switchSection('analyze');
        if(typeof switchMode==='function')switchMode('upload');
        document.getElementById('panelUpload').scrollIntoView({block:'center'});
        $('SaveNote').textContent=file.name+' is in Analyze Sessions.';
      }else{
        const a=document.createElement('a');
        a.href=URL.createObjectURL(file);a.download=file.name;
        a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
        $('SaveNote').textContent='Download requested for '+file.name;
      }
      saved=true;
    }catch(e){$('SaveNote').textContent=e.message}
  }
  function activate(){
    if(typeof SensorBody==='function')body??=new SensorBody(root.querySelector('.lab-stage'));
    else root.querySelector('.lab-drag').textContent='Refresh to load the 3D model.';
    requestAnimationFrame(refresh);
  }
  $('Start').onclick=()=>start(false);$('Sim').onclick=()=>start(true);
  $('Stop').onclick=()=>stop();$('Clear').onclick=discard;
  $('Download').onclick=()=>save(false);$('Analyze').onclick=()=>save(true);
  for(const e of config)if(e.tagName==='SELECT')e.onchange=setup;
  window.addEventListener('sectionchange',e=>{
    if(e.detail==='live')activate();else stop('Stopped when leaving the live monitor.');
  });
  window.addEventListener('pagehide',()=>stop());
  window.addEventListener('resize',()=>{if(!session)refresh()});
  if(standalone){
    $('Method').value='bridge';$('Analyze').hidden=true;$('Help').hidden=true;
    activate();
  }
  setup();
  if(!standalone&&location.hash==='#live')switchSection('live');
})();
