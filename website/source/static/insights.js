// The live dashboard and the instant demo share this renderer.
const signalInsights=(()=>{
  const number=n=>n==null?'—':String(+n.toFixed(1));
  const safe=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const side={alpha:'Alpha',beta:'Beta',heart:'Heart rate',skin:'Skin level'};
  const fields={
    eeg:[['delta','Delta','%'],['theta','Theta','%'],['alpha','Alpha','%'],['beta','Beta','%'],['gamma','Gamma','%']],
    ecg:[['heart','Heart rate',' bpm'],['rmssd','HRV · RMSSD',' ms'],['return_s','Pulse return',' s']],
    eda:[['skin','Skin level',' ADC'],['responses','Skin responses',' / min']]
  };
  const stories={
    steady:['Steady together','Neither side shows a sustained shift.'],
    brain:['Brain takes the solo','Only EEG shows a sustained shift.'],
    body:['Body takes the solo','Only the heart or skin signal shows a sustained shift.'],
    both:['Playing a duet','EEG and at least one body signal are shifting together.'],
    return:['Back in range','Two intervals are back inside the comparison bands.'],
    gap:['Missing a beat','Too few aligned readings for this comparison.']
  };
  const context=p=>safe(p.context.replace('|sport:', ' · ').replaceAll('_',' '))+' · '+p.hz+' Hz';
  function fingerprint(p,person,saved=false){
    if(!p||!Object.keys(p.channels).length)return '<p>No usable profile measurements. Check the person label, sensor contact and sample continuity.</p>';
    const keys=Object.keys(fields).filter(k=>p.channels[k]);
    return '<div class="si-id">'+safe(person)+' · '+context(p)+'</div>'+
      '<div class="si-tabs" role="group" aria-label="Profile signal">'+keys.map((k,i)=>
        '<button type="button" data-channel="'+k+'" aria-pressed="'+(i===0)+'">'+k.toUpperCase()+' · '+p.channels[k].n+'</button>').join('')+'</div>'+
      keys.map((k,i)=>channel(p.channels[k],k,saved,i)).join('')+
      '<details><summary>How the fingerprint learns</summary><p>Use a consistent filename prefix, such as alex in alex_test.txt. Each channel uses up to 30 distinct, usable recordings with the same person label, activity, sport and sampling rate. Keep electrode placement consistent. Repeated signals count once.</p>'+
      (saved?'':'<p>The selected file is held out. Other files marked “calm” in this batch and previous analyses provide the comparison. New measurements join your saved profile after analysis.</p>')+
      '<p>From three readings, the band spans three scaled median absolute deviations on each side of the median, with minimum widths to avoid flagging tiny changes. Amber marks a reading outside that band. From eight complete, varied examples, a separate Isolation Forest checks the combined features of each sensor.</p>'+
      '<p>Pulse return measures the duration of a sustained heart-rate rise followed by two five-second intervals within the session band. Only completed returns contribute. These are exploratory comparisons, never health or identity tests.</p></details>';
  }
  function channel(ch,k,saved,i){
    const headline=ch.n<3?'Building a reference · '+ch.n+' of 3':ch.n+' reference recording'+(ch.n===1?'':'s');
    const model=ch.training<8?'Isolation Forest needs '+(8-ch.training)+' more eligible recording'+(ch.training===7?'':'s')+'.':
      saved?'Enough examples for a future model comparison if features vary.':
      ch.flag==null?'No model comparison for this channel.':ch.flag?'Isolation Forest flagged this combination.':'Isolation Forest found no broad change.';
    const rows=fields[k].map(([key,title,u])=>{
      const m=ch.metrics[key];
      if(!m)return '';
      const unit=n=>n==null?'—':number(n)+u;
      const band=m.low==null?'':number(m.low)+'–'+number(m.high)+u;
      const higher=m.outside?(m.now>m.high?'Above':'Below'):'';
      const delta=m.now!=null&&m.median!=null?m.now-m.median:null;
      const diff=delta==null?'':(delta>=.05?'+':'')+number(delta)+(u==='%'?' pp':u);
      return '<div class="si-metric'+(m.outside?' si-out':'')+'"><div><strong>'+title+'</strong><small>'+ (saved?'Median':m.n?'Median '+unit(m.median):'No reference yet')+(!saved&&key==='return_s'&&m.n?' · n='+m.n:'')+'</small></div>'+
        '<div class="si-number"><b>'+unit(saved?m.median:m.now)+'</b><small>'+(saved?m.n+(m.n===1?' recording':' recordings'):diff)+'</small></div>'+
        (band?'<div class="si-band"><span>'+band+'</span><span>'+(saved?'Reference band':m.now==null?'No reading':higher||'Within')+'</span></div>':'')+'</div>';
    }).join('');
    return '<div class="si-data" data-content="'+k+'" '+(i?'hidden':'')+'><div class="si-sub">'+headline+'</div>'+rows+
      '<p>'+model+'</p>'+(k==='eeg'&&!saved?'<small>pp = percentage points. Deltas compare this file with the median.</small>':'')+'</div>';
  }
  function bindProfile(root){
    const tabs=root.querySelectorAll('[data-channel]');
    tabs.forEach(t=>t.onclick=()=>{
      tabs.forEach(b=>b.setAttribute('aria-pressed',String(b===t)));
      root.querySelectorAll('[data-content]').forEach(panel=>panel.hidden=panel.dataset.content!==t.dataset.channel);
    });
  }
  function syncPanel(s){
    if(!s||s.reason)return '<p>'+safe(s?.reason||'Timing is unavailable.')+'</p><p>Aim for at least a minute with both sensors recording continuously.</p>';
    const first=Math.min(...[s.first.alpha,s.first.beta].filter(Number.isFinite));
    const points=[['EEG',first],['ECG',s.first.heart],['EDA',s.first.skin]].filter(x=>Number.isFinite(x[1])).sort((a,b)=>a[1]-b[1]);
    const title=points.length?'<p>First shifts in shared intervals · Select a time</p><div class="si-tabs">'+points.map(([k,t])=>'<button data-jump="'+t+'">'+k+' '+t+'s</button>').join('')+'</div>':'<p>No sustained shifts were detected in the usable intervals.</p>';
    const pairs=Object.keys(s.curves).sort().map(k=>'<option value="'+k+'">'+k.split('_').map(x=>side[x]).join(' × ')+'</option>').join('');
    return '<div class="si-count"><strong>'+s.overlap_seconds+'s</strong> of '+s.paired_seconds+'s with overlapping shifts</div>'+
      '<div class="si-strip'+(s.states.length>100?' si-dense':'')+'" aria-hidden="true">'+s.states.map(k=>'<i class="si-'+k+'"></i>').join('')+'</div>'+
      '<div class="si-story"><small>Illustrative replay</small><b></b><span></span></div>'+title+
      '<div class="si-line"><strong>Cross-correlation</strong><select aria-label="Signals for cross-correlation">'+pairs+'</select></div>'+
      '<div class="si-curve"></div><p class="si-lag"></p>'+
      '<details><summary>How to read the timing</summary><p>Purple means an EEG shift, cyan a body shift and mint an overlap. Dark intervals have no sustained shift. Hatched gaps are excluded. A return needs two intervals back in range. The labels describe signal patterns only.</p>'+
      '<p>Each offset compares changes between adjacent five-second windows. Positive offsets put the body later. Positive r means similar directions, negative r means opposite directions. Each value needs at least 8 pairs, 70% coverage and variation in both signals.</p>'+
      '<p>First sustained shifts and the strongest correlation can occur at different times. Short series, artifacts and testing multiple offsets can produce chance matches. Timing does not show cause or mental state.</p></details>';
  }
  function plot(root,s){
    const key=root.querySelector('select').value,curve=s.curves[key],valid=curve.filter(v=>v.r!=null).sort((a,b)=>Math.abs(b.r)-Math.abs(a.r));
    const best=valid[0],clear=valid.length>1&&Math.abs(best.r)>=.4&&(!valid[1]||Math.abs(best.r)-Math.abs(valid[1].r)>=.1);
    root.querySelector('.si-curve').innerHTML=curve.map(v=>{
      const value=v.r==null?'—':v.r.toFixed(2);
      return '<div class="'+(clear&&v===best?'si-peak':'')+'"><small>r '+value+'</small><div class="si-track"><i style="height:'+Math.abs(v.r)*50+'%;'+(v.r<0?'top:50%;background:#c5a7ff':'bottom:50%')+'"></i></div><span>'+(v.lag>0?'+':'')+v.lag+'s</span></div>';
    }).join('');
    let text='Need more paired changes or more variation. Try a continuous minute.';
    if(valid.length>1){
      text='No distinct timing peak across the tested offsets.';
      if(clear){
        const [brain,body]=key.split('_').map(k=>side[k]);
        text='Strongest match · '+(best.lag===0?'same interval':(best.lag>0?brain:body)+' changes '+Math.abs(best.lag)+'s earlier')+
          ' · '+(best.r>0?'same':'opposite')+' direction · '+best.n+' pairs.';
      }
    }
    root.querySelector('.si-lag').textContent=text;
  }
  function markup(r){
    return '<div class="si-grid"><section class="si-card si-sync"><h3>Brain–Body Synchronization</h3>'+syncPanel(r.dashboard.synchronization)+'</section>'+
      '<section class="si-card si-profile"><h3>Personal Physiological Fingerprint</h3>'+fingerprint(r.dashboard.fingerprint,r.person)+'</section></div>';
  }
  function bind(root,r,select){
    bindProfile(root);
    const panel=root.querySelector('.si-sync'),s=r.dashboard.synchronization;
    if(!s?.states)return;
    panel.querySelectorAll('[data-jump]').forEach(btn=>btn.onclick=()=>select(+btn.dataset.jump/5));
    const pick=panel.querySelector('select');
    pick.onchange=()=>plot(panel,s);
    plot(panel,s);
  }
  function update(root,s,i){
    if(!s?.states)return;
    const wrap=root.querySelector('.si-story'),[heading,body]=stories[s.states[i]];
    wrap.querySelector('b').textContent=heading+' · '+i*5+'–'+(i+1)*5+'s';
    wrap.querySelector('span').textContent=body;
    root.querySelector('.si-strip .selected')?.classList.remove('selected');
    root.querySelector('.si-strip').children[i]?.classList.add('selected');
  }
  function savedProfiles(){
    const btn=document.getElementById('viewFingerprint');
    if(!btn)return;
    const box=document.getElementById('savedFingerprint'),input=document.getElementById('historyPerson');
    btn.onclick=async()=>{
      const person=input.value.trim();
      box.hidden=false;
      if(!person){box.textContent='Enter a person label above, such as alex for alex_test.txt.';input.focus();return}
      btn.disabled=true;
      box.textContent='Reading saved profiles…';
      try{
        const path='/fingerprint?person='+encodeURIComponent(person);
        const res=await (typeof localAPI==='function'?localAPI(path):fetch(path));
        const data=await res.json();
        if(!data.profiles?.length){box.textContent='No fingerprint for this label yet. Analyze a recording with the new dashboard first.';return}
        box.innerHTML='<div class="si-line"><h3>Saved fingerprint</h3><select aria-label="Activity and sampling rate">'+data.profiles.map((p,i)=>'<option value="'+i+'">'+context(p)+'</option>').join('')+'</select></div><div class="si-saved"></div>';
        const pick=box.querySelector('select');
        pick.onchange=()=>{
          box.querySelector('.si-saved').innerHTML=fingerprint(data.profiles[+pick.value],data.person,true);
          bindProfile(box);
        };
        pick.onchange();
      }catch{box.textContent='Unable to load this fingerprint.'}
      finally{btn.disabled=false}
    };
    input.addEventListener('input',()=>box.hidden=true);
  }
  savedProfiles();
  return {markup,bind,update};
})();
