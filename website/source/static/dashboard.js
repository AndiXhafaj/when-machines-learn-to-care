// Illustrative display scale only. Keep the coordinator's measurements and model results intact.
function recordingPattern(report) {
  const d = report.dashboard;
  const channels = {heart:'ECG', skin:'EDA', alpha:'EEG', beta:'EEG'};
  const usable = Object.keys(channels).filter(key => {
    const stat = d?.metrics?.[key];
    return stat?.comparable && stat.threshold > 0 && !d.excluded?.includes(channels[key])
      && d.windows?.some((row,i) => Number.isFinite(row[key]) && Number.isFinite(d.windows[i-1]?.[key]));
  });
  if (!usable.length || !Array.isArray(d.events)) return null;

  // Coordinator events already require two consecutive five-second windows.
  const events = d.events.filter(e => usable.includes(e.metric) && Number.isFinite(e.delta));
  const strength = e => Math.abs(e.delta) / d.metrics[e.metric].threshold;
  const peak = events.reduce((best,e) => !best || strength(e)>strength(best) ? e : best, null);
  if (!peak) return {label:'Calm', tone:'green', reason:'No sustained shifts detected.'};
  const ratio = strength(peak);
  const reason = channels[peak.metric] + ' shifted by ' + ratio.toFixed(1) + '× its change threshold.';
  if (ratio >= 3) return {label:'High risk', tone:'red', reason};
  if (ratio >= 2) return {label:'Possible risk', tone:'amber', reason};
  for (const a of events) {
    const b = events.find(e => channels[e.metric] !== channels[a.metric] && e.start < a.end && a.start < e.end);
    if (b) return {label:'Stress', tone:'purple', reason:channels[a.metric]+' and '+channels[b.metric]+' shifted together.'};
  }
  return {label:'Active', tone:'cyan', reason};
}

function patternMarkup(pattern, compact=false) {
  if (!pattern && compact) return '';
  const {label,tone,reason} = pattern || {
    label:'Insufficient signal', tone:'gray', reason:'Check sensor contact and record a longer sample.'
  };
  return `<div class="signal-pattern ${compact?'compact':''}">
    <span class="pattern-caption">Signal demo</span>
    ${compact?'':'<div class="status-icon '+tone+'" aria-hidden="true">'+(pattern?'◉':'!')+'</div>'}
    <div class="status-word ${tone}">${label}</div>
    <span>${reason}</span>
    ${pattern?'<small>Signal changes only. This demo cannot assess stress or health risk.</small>':''}
  </div>`;
}

// Suggested activities are local to a report. They never update its measurements.
function challengeFor(pattern){
  switch(pattern?.label){
    case 'Calm':return {title:'Spot the twin',intro:'Find the matching symbol in each of eight rounds. Take your time.',rounds:8};
    case 'Active':return {title:'Unwind in three steps',intro:'Take a seated break and notice where you’re holding tension.',
      steps:[[10,'Let your hands rest'],[10,'Soften your shoulders'],[10,'Relax your jaw and breathe normally']]};
    case 'Stress':return {title:'Follow the tide',intro:'Try four gentle breaths. Follow your own pace if the timing feels uncomfortable.',
      steps:Array.from({length:4},()=>[[4,'Breathe in gently'],[6,'Breathe out softly']]).flat()};
    case 'Possible risk':return {title:'Find your surroundings',intro:'Take a moment to explore the room with three senses.',
      steps:[[15,'Notice three things you can see'],[10,'Listen for two sounds'],[10,'Notice one texture you can feel']]};
    case 'High risk':return {title:'A quiet minute',intro:'If you feel well, take a quiet seated pause. If you feel unwell, skip this and seek appropriate help.',
      steps:[[20,'Sit comfortably'],[20,'Let your breathing stay natural'],[20,'Rest your gaze on a still object']]};
    default:return null;
  }
}

function challengeCard(pattern){
  const plan=challengeFor(pattern);
  if(!plan)return '<p class="dh-kicker">Challenge unavailable · Check sensor contact and try a longer recording.</p>';
  const length=plan.rounds?plan.rounds+' rounds':plan.steps.reduce((n,[seconds])=>n+seconds,0)+' seconds';
  return `<section class="cx-card"><div><span class="dh-kicker">Experiment challenge · ${pattern.label} · ${length}</span>
    <h3>${plan.title}</h3><p>${plan.intro}</p></div>
    <button type="button" id="startChallenge">Start challenge <span aria-hidden="true">→</span></button></section>`;
}

function runChallenge(pattern,compare,onComplete,actualLabel=pattern.label){
  const plan=challengeFor(pattern);
  const modal=document.createElement('dialog');
  modal.className='cx-modal';
  modal.setAttribute('aria-labelledby','cx-title');
  modal.innerHTML=`<div class="cx-top"><span>Experiment · ${actualLabel}</span><button type="button" data-close>Close ×</button></div>
    <h2 id="cx-title">${plan.title}</h2><p>${plan.intro}</p>
    <div class="cx-dial" aria-hidden="true"><b></b></div>
    <h3 aria-live="polite"></h3><div class="cx-actions"></div>
    ${plan.steps?'<div class="cx-music"><button type="button" aria-pressed="false">♫ Play music</button><small>Optional · Loads the YouTube player</small><div class="cx-player"></div></div>':''}
    <small>Based on a demo label. This activity does not monitor you or assess health. Stop if uncomfortable.</small>`;
  document.body.append(modal);
  const get=s=>modal.querySelector(s),dial=get('.cx-dial'),value=get('b'),cue=get('h3'),actions=get('.cx-actions');
  let timer,paused=false,elapsed=0,started=0,done=false,round=0,score=0;
  function button(label,handler){
    const b=document.createElement('button');
    b.type='button';b.textContent=label;b.onclick=handler;actions.append(b);return b;
  }
  function progress(text,fraction){
    value.textContent=text;
    dial.style.setProperty('--turn',fraction*360+'deg');
  }
  // No requests to YouTube until a visitor chooses music.
  const music=plan.steps&&get('.cx-music'),play=music&&get('.cx-music button'),player=music&&get('.cx-player');
  function stopMusic(){
    if(!music)return;
    player.replaceChildren();
    play.textContent='♫ Play music';
    play.setAttribute('aria-pressed','false');
    music.hidden=true;
  }
  if(play)play.onclick=()=>{
    if(paused||done)return;
    if(player.firstElementChild){stopMusic();music.hidden=false;return}
    const frame=document.createElement('iframe');
    frame.title='Relaxation music on YouTube';
    frame.allow='autoplay; encrypted-media; picture-in-picture';
    // YouTube requires a referring origin. Never send the page path or query.
    frame.referrerPolicy='strict-origin';
    frame.src='https://www.youtube-nocookie.com/embed/BUvKU0xqEHs?autoplay=1&playsinline=1&rel=0';
    const link=document.createElement('a');
    link.href='https://www.youtube.com/watch?v=BUvKU0xqEHs';
    link.target='_blank';link.rel='noopener noreferrer';
    link.textContent='Playback blocked? Open on YouTube ↗';
    player.append(frame);player.append(link);
    play.textContent='Stop music';
    play.setAttribute('aria-pressed','true');
    frame.scrollIntoView({block:'nearest'});
  };
  const stop=()=>{clearInterval(timer);stopMusic()};
  function finish(){
    done=true;stop();
    onComplete?.();
    progress('✓',1);
    cue.textContent=plan.rounds?score+' of '+plan.rounds+' correct.':'Challenge complete';
    get('p').textContent='Curious what changed? Record another sample with the same sensors, then compare both recordings. This activity did not record a new signal.';
    actions.replaceChildren();
    button('Back to results',()=>modal.close()).focus();
    button('Try again',begin);
    button(onComplete?'Compare before & after':'Compare recordings',()=>{modal.close();compare()});
  }
  const symbols=[['●','Circle'],['▲','Triangle'],['◆','Diamond'],['★','Star']];
  function nextRound(){
    const target=Math.floor(Math.random()*symbols.length);
    progress(symbols[target][0],round/plan.rounds);
    cue.textContent='Round '+(round+1)+' of '+plan.rounds+' · Find the '+symbols[target][1].toLowerCase();
    const order=[0,1,2,3];
    for(let i=3;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      [order[i],order[j]]=[order[j],order[i]];
    }
    actions.replaceChildren();
    for(const i of order){
      const b=button(symbols[i][0],()=>{
        if(i===target)score++;
        if(++round===plan.rounds)finish();else nextRound();
      });
      b.className='cx-symbol';b.setAttribute('aria-label',symbols[i][1]);
    }
    actions.firstElementChild.focus();
  }
  function begin(){
    done=false;paused=false;elapsed=round=score=0;
    get('p').textContent=plan.intro;
    if(plan.rounds)return nextRound();
    actions.replaceChildren();
    const total=plan.steps.reduce((n,[s])=>n+s,0);
    function tick(){
      const seconds=(elapsed+performance.now()-started)/1000;
      if(seconds>=total)return finish();
      progress(Math.ceil(total-seconds)+'s',seconds/total);
      let end=0;
      for(const [duration,text] of plan.steps){
        end+=duration;
        if(seconds<end){
          if(cue.textContent!==text)cue.textContent=text;
          break;
        }
      }
    }
    const toggle=button('Pause',()=>{
      if(!paused){
        elapsed+=performance.now()-started;
        stop();paused=true;toggle.textContent='Resume';cue.textContent='Paused';
      }else{
        paused=false;toggle.textContent='Pause';startTimer();
      }
    });
    function startTimer(){music.hidden=false;started=performance.now();timer=setInterval(tick,100);tick()}
    startTimer();toggle.focus();
  }
  const visibility=()=>{
    if(document.hidden&&!done&&!paused&&plan.steps)actions.firstElementChild.click();
  };
  document.addEventListener('visibilitychange',visibility);
  get('[data-close]').onclick=()=>modal.close();
  modal.onclose=()=>{stop();document.removeEventListener('visibilitychange',visibility);modal.remove()};
  modal.showModal();begin();
}

// The same dashboard renders live analyses and the synthetic fixture.
const sessionDashboard = (() => {
  const root = document.getElementById('sessionDashboard');
  const preview = document.getElementById('dashboardExample');
  const tracks = {
    alpha:['Alpha share','%','#b99aff'], beta:['Beta share','%','#ddafff'],
    heart:['Heart rate',' bpm','#52ddff'], skin:['Skin level',' ADC','#59e6c4']
  };
  const icons = {
    brain:'M12 6a4 4 0 0 0-8 0 5 5 0 0 0-1 8 5 5 0 0 0 9 4V6a4 4 0 0 1 8 0 5 5 0 0 1 1 8 5 5 0 0 1-9 4M4 6q0 3 3 3M20 6q0 3-3 3M3 14q2-2 4 0M21 14q-2-2-4 0',
    body:'M3 10C0 3 8 0 12 6c4-6 12-3 9 4M2 13h5l2-4 4 8 3-4h6M6 16l6 6 6-6',
    merge:'M2 5h3c5 0 5 7 10 7h7M2 19h3c5 0 5-7 10-7M18 8l4 4-4 4'
  };
  const icon = key => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[key]}"/></svg>`;
  const fmt = n => n == null ? '—' : Number(n.toFixed(1)).toString();
  const range = (start,end) => `${start}–${end}s`;
  const empty = 'No usable channel. See signal quality below.';
  const fab = document.getElementById('chatbotFab');
  const home = document.createComment('chat position');
  fab.before(home);
  let reports=[], upload=[], archived=false, isDemo=false, current=0, generation=0;
  function taskModels(r){
    const m=r.task_models;
    const title='<h3>Deep learning analysis</h3>';
    if(!m || m.reason || ![m.cnn,m.linear].every(n=>Number.isFinite(n)&&n>=0&&n<=1)){
      return '<section class="tm-panel"><span class="dh-kicker">EEG + ECG · No score</span>'+title+
        '<p>'+esc(m?.reason||'Model unavailable. Try running a fresh analysis.')+'</p></section>';
    }
    const bar=(name,value,color)=>`<div class="tm-model" style="--tone:${color}">
      <div><strong>${name}</strong><b>${(100*value).toFixed(1)}%</b></div>
      <div class="tm-track"><i style="width:${value*100}%"></i></div>
      <div class="tm-key"><span>Rest</span><span>Arithmetic</span></div></div>`;
    const summary=(m.cnn>=.5)!==(m.linear>=.5)?'The models disagree.':
      m.cnn>=.5?'Both scores lean toward the arithmetic task.':'Both scores lean toward rest.';
    return `<section class="tm-panel">
      <div class="tm-head"><span class="dh-kicker">${isDemo||r.person==='synthetic'?'Synthetic demo':'Research preview'} · EEG + ECG</span>
        <span>${Number(m.used)} of ${Number(m.total)} windows used</span></div>
      ${title}<p>${summary} Higher scores mean a closer match to the mental arithmetic recordings.</p>
      <div class="tm-grid">${bar('1D CNN',m.cnn,'#c7a6ff')}${bar('Logistic regression',m.linear,'#66efda')}</div>
      <p>These scores cannot determine stress, thoughts or health risk. BITalino accuracy is unknown.</p>
      <details><summary>How the scores work</summary>
        <p>Each score averages the model’s temperature-scaled estimates across usable 10-second windows. The study compared rest with mental arithmetic in 36 people. Balanced accuracy on held-out participants was 61.8% for the CNN and 67.1% for logistic regression.</p>
        <p>We use the forehead EEG channel as an approximation of the study’s Fp1 minus Fp2 signal and resample both channels to 500 Hz. Sensor placement and movement can change results. These scores stay separate from the Isolation Forest comparison and demo labels.</p>
        <p>Source · <a href="https://physionet.org/content/eegmat/1.0.0/" target="_blank" rel="noopener noreferrer">PhysioNet EEGMAT · Zyma et al.</a></p>
      </details></section>`;
  }
  function recordingSummary(r){
    const report=r.recording_summary;
    if(!report)return '';
    const palette={EEG:'#c8adff',ECG:'#ff92af',EDA:'#65e4c5'};
    const cards=Object.entries(report.channels).map(([key,item])=>{
      const tone=palette[key]||'#79ddff';
      const span=item.high-item.low||1;
      const y=v=>item.high===item.low?24:44-40*(v-item.low)/span;
      const path=item.preview.map((point,i)=>{
        if(!point)return '';
        const x=(i+.5)*300/item.preview.length;
        return 'M'+x+' '+(y(point[1])-1)+'V'+(y(point[0])+1);
      }).join('');
      const name=(key===item.label?key:key+' · '+item.label)+(item.bits?' · '+item.bits+'-bit':'');
      const stats=item.finite?'<div class="rs-stats"><span>Range <b>'+item.low+'–'+item.high+'</b></span><span>Median <b>'+item.median+'</b></span></div>':'';
      const quality=item.usable?'Measured':'Raw only';
      const missing=item.samples-item.finite;
      return '<section class="rs-channel" style="--rs:'+tone+'">'+
        '<div class="dh-row"><strong>'+esc(name)+'</strong><small class="'+(item.usable?'':'rs-raw')+'">'+quality+'</small></div>'+
        '<h3>'+esc(item.title)+'</h3><p>'+esc(item.note)+'</p>'+
        (path?'<svg viewBox="0 0 300 48" preserveAspectRatio="none" aria-hidden="true"><path d="'+path+'"/></svg>':'')+
        stats+(missing?'<p>'+missing+' missing readings</p>':'')+'</section>';
    }).join('');
    return '<section class="rs-summary"><div class="dh-row"><h3>'+esc(report.headline)+'</h3><span class="dh-foot">'+
      report.samples.toLocaleString()+' samples per channel</span></div>'+
      '<div class="rs-channels">'+cards+'</div>'+
      '<p class="dh-foot">Each strip shows the raw range over time in device counts (ADC), scaled separately. '+ 
      'Raw-only channels stay out of model comparisons. These research measurements cannot determine mood or health.</p>'+
      (report.continuous?'':'<p class="rs-raw">Sample counter gaps detected. Timing and duration are approximate.</p>')+'</section>';
  }

  function panel(r, side) {
    const d=r.dashboard, {eeg,ecg,eda}=r.analysis;
    const brain=side==='brain', vote=d[side+'_vote'], count=d[side+'_count'];
    const channels=brain?['EEG']:['ECG','EDA'];
    const present=channels.some(k=>r.detected_channels[k]);
    const valid=brain?eeg:ecg||eda;
    const label=!present?'Not recorded':!valid?'Raw only':r.is_baseline?'Reference':
      vote==null?'Measurements only':vote?'Change flagged':'No broad change';
    let content='', foot=present?empty:'This file contains no '+channels.join(' or ')+' channel.';
    if(valid){
      foot=`${count} matching reference file${count===1?'':'s'}`;
      if(brain){
        const bands=['delta','theta','alpha','beta','gamma'].map(name=>[name,eeg.relative_power_percent[name]]);
        const peak=Math.max(...bands.map(b=>b[1]));
        content='<div>'+bands.map(([k,v])=>`<div class="dh-band"><span>${esc(k[0].toUpperCase()+k.slice(1))}</span>
          <i><em style="width:${Number(v)}%;opacity:${v===peak?1:.56}"></em></i><b>${fmt(v)}%</b></div>`).join('')+'</div>';
        foot+=` · ${eeg.usable_windows}/${eeg.total_windows} intervals used`;
      } else {
        const metrics=[['Heart rate',ecg?.heart_rate_bpm,'bpm'],['HRV · RMSSD',ecg?.rmssd_ms,'ms'],
          ['Skin responses',eda?.scr_per_min,'/min'],['Mean skin level',eda?.eda_mean_raw,'ADC']];
        content='<div class="dh-nums">'+metrics.map(([k,v,u])=>`<div><span class="dh-foot">${k}</span><b>${fmt(v)} <small>${v==null?'':u}</small></b></div>`).join('')+'</div>';
        foot+=' · '+[ecg?'ECG':'',eda?'EDA':''].filter(Boolean).join(' + ');
      }
    } else if(present) {
      foot=channels.flatMap(k=>r.quality_assessment.channels[k]?.issues||[]).join(' ')||empty;
    }
    return `<section class="dh-card dh-${side}"><div class="dh-row"><div class="dh-title">${icon(side)}<h3>${brain?'Brain':'Body'}</h3></div>
      <span class="dh-badge">${label}</span></div>${content}<div class="dh-foot">${esc(foot)}</div></section>`;
  }

  // Draw isolated runs so rejected intervals remain visible as gaps.
  function plot(key,d) {
    const [label,unit,color]=tracks[key], s=d.metrics[key], rows=d.windows;
    const values=rows.map(r=>r[key]).filter(v=>v!=null);
    const lo=values.reduce((v,n)=>Math.min(v,n),s.center), hi=values.reduce((v,n)=>Math.max(v,n),s.center);
    const y=v=>hi===lo?34:58-48*(v-lo)/(hi-lo);
    const width=1000/rows.length;
    let path='', dots='';
    rows.forEach((r,i)=>{
      if(r[key]==null)return;
      const x=width*(i+.5);
      path+=(rows[i-1]?.[key]==null?'M':'L')+x+','+y(r[key]);
      if(rows.length<150 || rows[i-1]?.[key]==null)
        dots+=`<circle cx="${x}" cy="${y(r[key])}" r="3" fill="${color}"/>`;
    });
    const spans=d.events.filter(e=>e.metric===key).map(e=>
      `<rect x="${e.start/5*width}" width="${(e.end-e.start)/5*width}" height="68" fill="${color}" opacity=".13"/>`).join('');
    return `<div class="dh-lane" style="--tone:${color}"><div>${label}<br><small class="dh-foot">${fmt(s.center)}${unit} · ${s.source}</small></div>
      <div class="dh-plot"><svg viewBox="0 0 1000 68" preserveAspectRatio="none" aria-hidden="true">
        ${spans}<path d="M0 ${y(s.center)}H1000" stroke="${color}" stroke-opacity=".5" stroke-dasharray="6 6"/>
        <path d="${path}" stroke="${color}" fill="none" stroke-width="2" vector-effect="non-scaling-stroke"/>${dots}
      </svg><i style="width:${width/10}%"></i></div><output data-value="${key}"></output></div>`;
  }

  const measures = {
    heart:['Heart rate',' bpm'], skin:['Skin level',' ADC'],
    alpha:['Alpha share','%'], beta:['Beta share','%'], theta:['Theta share','%'],
    delta:['Delta share','%'], gamma:['Gamma share','%'],
    responses:['Skin responses','/min'], rmssd:['HRV · RMSSD',' ms']
  };
  function personal(r){
    const {adaptive, fingerprint}=r.dashboard;
    if(!adaptive || !Object.keys(adaptive).length)return '';
    const context=fingerprint.context.replace('|sport:', ' · ').replaceAll('_',' ');
    const cards=Object.keys(measures).filter(k=>adaptive[k]).map(k=>{
      const [label,unit]=measures[k], m=adaptive[k];
      const diff=v=>(v>0?'+':'')+fmt(v)+(unit==='%'?' pp':unit);
      const history=m.typical==null
        ? `Learning · ${m.n}/3 prior recordings`
        : `Usual ${fmt(m.typical)}${unit} · ${diff(m.delta)}<br>Based on ${m.n} recordings`;
      return `<div><span>${label}</span><strong>${fmt(m.now)}${unit}</strong>
        <small>${history}</small>${m.trend==null?'':`<small>Recent trend ${diff(m.trend)}</small>`}</div>`;
    });
    return `<section class="dh-time dh-learn">
      <div class="dh-row"><h3>Personal baseline</h3><span class="dh-kicker">${esc(r.person)} · ${esc(context)} · ${fingerprint.hz} Hz</span></div>
      <p class="dh-foot">${isDemo?'Example with synthetic recordings. ':''}Use the same nickname, activity and sampling rate for each recording. Three earlier recordings unlock each comparison.</p>
      <div class="dh-measures">${cards.join('')}</div>
      <details><summary>How your baseline adapts</summary><p class="dh-foot">Up to 30 distinct, usable recordings count per signal. We use a weighted median in upload order. Weight halves every five readings. The current batch is excluded. Recent trend compares the last three prior readings with the previous three. Band changes use percentage points (pp). Sensor placement can affect comparisons.</p></details></section>`;
  }
  function moments(d){
    const c=d.change_points;
    if(!c)return '';
    const clock=s=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
    const list=c.points.map(p=>{
      const lines=p.changes.map(m=>{
        const [label,unit]=measures[m.metric];
        return `<span>${label} ${m.after>m.before?'↑':'↓'} · ${fmt(m.before)} → ${fmt(m.after)}${unit}</span>`;
      });
      return `<button type="button" data-start="${p.start}"><strong>${clock(p.start)}</strong><span>${lines.join('')}</span></button>`;
    });
    return `<section class="dh-time"><h3>Change points</h3>
      <p class="dh-foot">${esc(c.reason || (list.length?'Select a time to jump to the timeline.':'No clear step changes detected.'))}</p>
      ${list.length?`<div class="dh-steps">${list.join('')}</div>`:''}
      ${!c.reason?`<p class="dh-foot">Compared 15 seconds on each side, every 5 seconds. Checked ${c.checked.map(k=>measures[k][0].toLowerCase()).join(', ')}. Times are approximate. Movement can also cause changes.</p>`:''}</section>`;
  }
  function timeline(d){
    const keys=Object.keys(tracks).filter(k=>d.metrics[k]);
    if(!keys.length)return '';
    const end=d.windows.length*5;
    return `<section class="dh-time">
      <div class="dh-row"><h3>Signal timeline</h3><strong id="dhStamp"></strong></div>
      <p class="dh-foot">Select a 5-second interval. Dashed lines show medians. Shading marks sustained changes.</p>
      <div class="dh-readout" id="dhText"></div>
      ${keys.map(k=>plot(k,d)).join('')}
      <div class="dh-range"><span>0s</span><input aria-label="Recording interval" type="range" min="0" max="${d.windows.length-1}" step="1"><span>${end}s</span></div>
      <h3>Changes over time</h3>
      ${d.events.map(e=>`<button type="button" class="dh-event" data-start="${e.start}" style="--tone:${tracks[e.metric][2]}"><b>${range(e.start,e.end)}</b><span>${esc(e.description)}</span></button>`).join('') ||
         `<p class="dh-foot">${keys.some(k=>d.metrics[k].comparable)?'No sustained changes crossed the display thresholds.':'Too few intervals for a timing comparison.'}</p>`}
      <details class="dh-foot"><summary>How to read this timeline</summary>
      <p>Each row has its own scale. The values at right follow the slider. Gaps indicate unavailable measurements. Only complete five-second intervals appear. EEG shows relative band power, ECG uses beat intervals and EDA shows median skin level in raw device counts.</p>
      <p>Reference lines use matching calm files where available. Otherwise the median comes from this recording. Shifts require two adjacent intervals on the same side beyond 3 scaled median absolute deviations, using the smaller of overall and adjacent-step variability for session comparisons. Minimum shifts are 8 percentage points, 8 bpm or 12 ADC counts. These exploratory rules are separate from whole-file Isolation Forest results. Overlap does not establish cause or mental state.</p></details>
    </section>`;
  }

  function selectWindow(i){
    const d=reports[current].dashboard, r=d.windows[i];
    if(!r)return;
    const slider=root.querySelector('input');
    slider.value=i;
    signalInsights.update(root,d.synchronization,i);
    const stamp=range(r.start,r.start+5);
    slider.setAttribute('aria-valuetext',stamp);
    root.querySelector('#dhStamp').textContent=stamp;
    root.querySelectorAll('.dh-plot i').forEach(el=>el.style.left=(100*i/d.windows.length)+'%');
    root.querySelectorAll('[data-value]').forEach(el=>{
      const k=el.dataset.value;
      el.textContent=r[k]==null?'—':fmt(r[k])+tracks[k][1];
    });
    const notes=d.events.filter(e=>e.start<=r.start && r.start<e.end).map(e=>tracks[e.metric][0]+(e.delta>0?' ↑':' ↓'));
    if(r.eeg_flag!=null)notes.push(r.eeg_flag?'EEG window flagged':'EEG window unflagged');
    if(r.responses!=null)notes.push(r.responses+' skin response'+(r.responses===1?'':'s'));
    if(!Object.keys(d.metrics).some(k=>r[k]!=null))notes.push('No usable readings in this interval');
    root.querySelector('#dhText').textContent=notes.join('   ·   ')||'No sustained shift marked here';
  }

  function render(index){
    current=index;
    const pattern=recordingPattern(reports[index]);
    const r=reports[index], d=r.dashboard;
    const measured=Object.keys(r.analysis).length>0;
    const standalone=r.recording_summary && d.brain_vote==null && d.body_vote==null;
    const comparison=measured?`<div class="dh-grid">${panel(r,'brain')}${panel(r,'body')}</div>
      <section class="dh-note">${icon('merge')}<div><span class="dh-kicker">Central coordinator</span>
      <h3>${esc(d.title)}</h3><p>${esc(d.explanation)}</p></div></section>${signalInsights.markup(r)}`:'';
    root.hidden=false;
    root.innerHTML=`<div class="dh-row"><div><span class="dh-kicker">${isDemo?'Synthetic demo':r.person==='synthetic'?'Synthetic recording':esc(r.recording_summary?.format||'Recording')} · ${r.sampling_rate_hz} Hz · ${fmt(r.duration_seconds)}s</span>
      <h2>${r.recording_summary?'Your recording':'Brain &amp; body'}</h2></div>
      <div class="dh-picker"><select aria-label="Choose recording">${reports.map((f,i)=>`<option value="${i}" ${i===index?'selected':''}>${esc(f.file)}${f.is_baseline?' · Reference':''}</option>`).join('')}</select></div>
      <button type="button" id="labReplayCurrent" ${Object.keys(d.metrics).length?'':'hidden'}>3D replay</button>
      ${archived?'<button id="backLibrary" type="button">← Library</button><button id="exitSample" type="button">Close saved view</button>':isDemo?'<button id="exitSample" type="button">'+(upload.length?'Back to upload results':'Close demo')+'</button>':'<button type="button" id="dhMore">Recording details ↓</button>'}</div>
      ${archived?'<p class="dh-kicker">Saved dashboard · '+esc(r.person)+' · Upload details and PDF below apply to the current upload only.</p>':''}
      ${patternMarkup(pattern,true)}
      <div id="followUp"></div>
      <div id="singleChallenge">${challengeCard(pattern)}</div>
      <button type="button" id="explainReport">Ask Medaur about this recording ↗</button>
      <button id="compareReport" type="button">Compare recordings ⇄</button>
      ${reviewTools.explain(r)}
      ${taskModels(r)}
      ${recordingSummary(r)}
      ${personal(r)}
      ${standalone&&measured?`<details class="rs-more"><summary>Brain &amp; body details, timing and personal references</summary>${comparison}</details>`:comparison}
      ${moments(d)}
      ${timeline(d)}`;
    root.querySelector('.dh-row').appendChild(fab);
    root.querySelector('#explainReport').onclick=()=>openChatbot(true);
    const host=root.querySelector('#followUp');
    const mount=()=>experimentCoach.mount(host,r,reports,isDemo,launch);
    function launch(source,activity,sample){
      runChallenge(activity,()=>host.scrollIntoView({block:'center'}),()=>{
        if(!host.isConnected)return;
        experimentCoach.complete(source,activity,sample);
        mount();
      },recordingPattern(source).label);
    }
    mount();
    root.querySelector('#startChallenge')?.addEventListener('click',()=>launch(r,pattern,isDemo));
    root.querySelector('#compareReport').onclick=()=>reviewTools.open(reports,index);
    if(measured)signalInsights.bind(root,r,selectWindow);
    root.querySelector('select').onchange=e=>render(Number(e.target.value));
    root.querySelector('#labReplayCurrent').onclick=()=>{
      switchSection('lab');
      window.experimentReplay(r,isDemo,Number(root.querySelector('input')?.value || 0)*5);
    };
    root.querySelector('#dhMore')?.addEventListener('click',()=>document.getElementById('rc-'+index)?.scrollIntoView());
    root.querySelector('#backLibrary')?.addEventListener('click',()=>openLibrary());
    root.querySelector('#exitSample')?.addEventListener('click',()=>{show(upload);if(!upload.length)preview.focus()});
    const slider=root.querySelector('input');
    if(!slider)return;
    slider.oninput=()=>selectWindow(+slider.value);
    root.querySelectorAll('[data-start]').forEach(btn=>btn.onclick=()=>{selectWindow(+btn.dataset.start/5);slider.focus()});
    root.querySelectorAll('.dh-plot').forEach(el=>{
      el.onclick=e=>{
        const box=el.getBoundingClientRect();
        selectWindow(Math.min(d.windows.length-1,Math.floor((e.clientX-box.left)*d.windows.length/box.width)));
      };
    });
    selectWindow((d.change_points?.points[0]?.start??d.events[0]?.start??0)/5);
  }
  function show(files,sample=false,fromLibrary=false){
    archived=fromLibrary;
    generation++;
    if(!sample&&!archived)upload=files;
    reports=files;
    isDemo=sample;
    if(!reports.length){home.after(fab);root.hidden=true;root.replaceChildren();return}
    render(Math.max(0,reports.findIndex(f=>!f.is_baseline)));
  }
  preview.onclick=async()=>{
    const request=++generation;
    preview.disabled=true;
    try{
      const response=await fetch('/static/session-demo.json');
      if(!response.ok)throw Error();
      const files=await response.json();
      const models=await fetch('/static/task-demo.json').then(r=>r.json()).catch(()=>({}));
      for(const f of files)f.task_models=models[f.file];
      if(generation!==request)return;
      show(files,true);
      root.scrollIntoView();
    }catch {preview.textContent='Retry dashboard demo'}
    finally{preview.disabled=false}
  };
  function chatSummary(){
    const r=reports[current];
    if(!r||root.hidden||!root.getClientRects().length)return null;
    const out={Recording:isDemo||r.person==='synthetic'?'Synthetic demo':'Selected recording'};
    const add=(key,n)=>{if(Number.isFinite(n)&&n>=0)out[key]=Number(n.toFixed(1))};
    add('Seconds',r.duration_seconds);
    add('Hz',r.sampling_rate_hz);
    const d=r.dashboard;
    for(const name of ['EEG','ECG','EDA']){
      const signal=r.analysis[name.toLowerCase()];
      if(!signal&&!r.detected_channels?.[name]&&!r.recording_summary?.channels?.[name])continue;
      out[name]=d.excluded?.includes(name)?'Excluded':signal?'Measured':'Raw only';
      if(out[name]!=='Measured')continue;
      if(name==='EEG'){
        add('EEG alpha %',signal.relative_power_percent?.alpha);
        add('EEG beta %',signal.relative_power_percent?.beta);
      }else if(name==='ECG'){
        add('Heart rate bpm',signal.heart_rate_bpm);
        add('RMSSD ms',signal.rmssd_ms);
      }else{
        add('Skin level ADC',signal.eda_mean_raw);
        add('Skin responses/min',signal.scr_per_min);
      }
    }
    const pattern=recordingPattern(r);
    if(pattern)out['Signal demo']=pattern.label;
    for(const side of ['Brain','Body']){
      const vote=d[side.toLowerCase()+'_vote'];
      if(!r.is_baseline&&vote!=null)out[side+' comparison']=vote?'Change flagged':'No broad change';
    }
    const m=r.task_models;
    if(m&&!m.reason&&[m.cnn,m.linear].every(n=>Number.isFinite(n)&&n>=0&&n<=1)){
      add('CNN arithmetic %',100*m.cnn);
      add('Logistic arithmetic %',100*m.linear);
      add('Usable 10s windows',m.used);
      add('Total 10s windows',m.total);
    }
    return describeAnalysis(out)?out:null;
  }
  return {show,chatSummary};

})();
