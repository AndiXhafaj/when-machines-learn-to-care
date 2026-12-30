// All comparison and explanation data stays in the current browser.
const reviewTools=(()=>{
  const finite=Number.isFinite;
  const fmt=(x,n=1)=>finite(x)?Number(x.toFixed(n)).toString():'—';
  const sign=(x,n=1)=>Math.abs(x)<0.5*10**(-n)?'0':(x>0?'+':'')+fmt(x,n);
  const models=[['cnn','1D CNN'],['linear','Logistic regression']];
  function explain(r){
    const m=r.task_models,body=r.body_result||r.result,eeg=r.eeg_result;
    const sections=[];
    if(m?.attribution){
      const groups=models.map(([key,label])=>{
        const a=m.attribution[key];
        if(!a||![a.base,a.EEG,a.ECG,m[key]].every(finite))return '';
        const bars=['EEG','ECG'].map(sensor=>{
          const x=a[sensor]*100;
          return `<div class="rxBar"><strong>${sensor}</strong><i><b style="width:${Math.min(50,Math.abs(x)/2)}%;${x<0?'right:50%;background:#bcabff':'left:50%;background:#66efda'}"></b></i><span>${sign(x)} pp</span></div>`;
        }).join('');
        const top=Math.abs(a.EEG)>=Math.abs(a.ECG)?'EEG':'ECG';
        const note=Math.abs(a[top])<.0005?'Both signals had little effect.':
          top+' had the larger effect, moving the score toward '+(a[top]<0?'rest.':'arithmetic.');
        return `<article><strong>${label}</strong><p>${note}</p>${bars}<small>Reference ${fmt(a.base*100)}% → Final ${fmt(m[key]*100)}%</small></article>`;
      }).join('');
      sections.push(`<div class="rxGrid">${groups}</div><p>Left moves toward rest. Right moves toward arithmetic. Each bar shows a change in percentage points (pp).</p>
      <details><summary>How we calculated the bars</summary><p>We start with both signals set to the model’s average training features. We add EEG and ECG in both possible orders and average each signal’s effect across orders and usable 10-second windows. These are two-group Shapley values. Rounding can change the sum slightly. They describe the model’s output only.</p></details>`);
    }else if(finite(m?.cnn))sections.push('<p>This saved score predates signal explanations. Analyze the original file again to see them.</p>');
    if(body?.sensitivity){
      const {cutoff,changes}=body.sensitivity;
      const hits=changes.filter(c=>c.change!==0);
      sections.push(`<article><strong>Body · ${body.comparison_method==='two_reference_range'?'Two-recording range':'Isolation Forest'}</strong>
        <p>Score ${fmt(body.decision_score,5)} · A score below ${cutoff} flags a change. Here’s what happens if we replace one measurement at a time with its reference mean.</p>
        ${hits.map(c=>`<p><b>${esc(c.label)}</b> · ${fmt(c.value,3)} → ${fmt(c.reference,3)}<br>Score becomes ${fmt(c.score,5)} (${sign(c.change,5)})</p>`).join('')||'<p>No single replacement moved the score at the displayed precision.</p>'}
        <small>Largest individual effects shown. These changes can overlap and should not be added.</small></article>`);
    }
    if(finite(eeg?.median_score))sections.push(`<article><strong>EEG · Isolation Forest</strong><p>${eeg.flagged_windows} of ${r.analysis.eeg?.usable_windows??'—'} usable windows scored below zero against ${eeg.reference_count} reference recordings. The median was ${fmt(eeg.median_score,5)}. A negative median flags a change.</p></article>`);
    const pattern=recordingPattern(r);
    if(pattern){
      const events=(r.dashboard.events||[]).filter(e=>finite(e.delta)&&r.dashboard.metrics[e.metric]?.comparable);
      sections.push(`<article><strong>Signal demo · ${esc(pattern.label)}</strong><p>${esc(pattern.reason)} ${events.slice(0,2).map(e=>esc(e.start+'–'+e.end+'s · '+e.description)).join(' ')}</p><small>These labels use sustained shifts across five-second windows. They cannot measure stress or risk.</small></article>`);
    }
    return `<details class="rxWhy"><summary>Why did I get these results?</summary>${sections.join('')||'<p>No scored comparison available. Check signal quality and reference requirements below.</p>'}</details>`;
  }
  const metrics=[
    ['heart','Heart rate','bpm','ECG',a=>a.ecg?.heart_rate_bpm],
    ['skin','Mean skin level','ADC','EDA',a=>a.eda?.eda_mean_raw],
    ['alpha','Alpha share','%','EEG',a=>a.eeg?.relative_power_percent?.alpha],
    ['beta','Beta share','%','EEG',a=>a.eeg?.relative_power_percent?.beta],
    ['rmssd','Heart rate variability','ms','ECG',a=>a.ecg?.rmssd_ms],
    ['scr','Skin responses','/min','EDA',a=>a.eda?.scr_per_min],
    ...models.map(([k,label])=>[k,label+' · arithmetic','%',null,(_,r)=>finite(r.task_models?.[k])?100*r.task_models[k]:null])
  ];
  const valid=(r,ch)=>!ch||!r.dashboard?.excluded?.includes(ch)&&r.quality_assessment?.channels?.[ch]?.usable!==false;
  function change(a,b,unit){
    if(!finite(a)||!finite(b))return '—';
    if(unit==='%')return sign(b-a)+' pp';
    return a===0?(b===0?'0':sign(b-a)+' '+unit):sign(100*(b-a)/Math.abs(a))+'%';
  }
  function compare(a,b){
    const table=metrics.map(([,name,unit,ch,read])=>{
      const [x,y]=[a,b].map(r=>valid(r,ch)?read(r.analysis,r):null);
      if(!finite(x)&&!finite(y))return '';
      return `<tr><th>${name}<small> ${unit}</small></th><td>${fmt(x,2)}</td><td>${fmt(y,2)}</td><td>${change(x,y,unit)}</td></tr>`;
    }).join('');
    const warnings=[];
    if(a.person!==b.person)warnings.push('Different participant names. Avoid treating this as a personal trend.');
    if(a.sampling_rate_hz!==b.sampling_rate_hz)warnings.push('Sampling rates differ.');
    if([a,b].some(r=>r.recording_summary?.continuous===false))warnings.push('Sample gaps make timing approximate.');
    const charts=metrics.slice(0,4).filter(([key,,,ch])=>[a,b].every(r=>valid(r,ch)&&r.dashboard?.windows?.some(w=>finite(w[key]))));
    const windows=[a,b].map(r=>new Map((r.dashboard?.windows||[]).map(w=>[w.start,w])));
    const last=Math.max(0,...[a,b].map(r=>r.dashboard?.windows?.at(-1)?.start||0));
    const x=t=>12+576*t/(last||5);
    function plot([key,name,unit]){
      let lo=Infinity,hi=-Infinity;
      for(const map of windows)for(const w of map.values())if(finite(w[key])){lo=Math.min(lo,w[key]);hi=Math.max(hi,w[key])}
      const y=v=>hi===lo?50:87-74*(v-lo)/(hi-lo);
      const lines=windows.map((map,i)=>{
        let d='',prev=-10,dots='';
        for(const [start,row] of map){
          const v=row[key];if(!finite(v))continue;
          d+=(prev===start-5?'L':'M')+x(start).toFixed(2)+' '+y(v).toFixed(2);
          if(!finite(map.get(start-5)?.[key])&&!finite(map.get(start+5)?.[key]))dots+=`<circle cx="${x(start)}" cy="${y(v)}" r="3" fill="currentColor"/>`;
          prev=start;
        }
        return `<g class="rx${i}"><path fill="none" stroke="currentColor" stroke-width="2.6" ${i?'stroke-dasharray="7 4"':''} d="${d}"/>${dots}<circle data-dot="${i}" fill="currentColor" r="5"/></g>`;
      }).join('');
      return {key,y,html:`<section><div class="rxLine"><strong>${name} · ${unit}</strong><span data-values></span></div>
        <svg viewBox="0 0 600 100" aria-label="${name} over elapsed time" role="img"><path d="M12 13H588 M12 50H588 M12 87H588" stroke="#244460"/>${lines}<path data-cursor d="M0 3V97" stroke="#c0d4e9"/></svg>
        <small>Scale ${fmt(lo,2)} – ${fmt(hi,2)} ${unit}</small></section>`};
    }
    const plots=charts.map(plot);
    const html=`<p>${warnings.join(' ')}</p>${table?`<table><thead><tr><th>Measurement</th><th class="rx0">A</th><th class="rx1">B</th><th>A → B</th></tr></thead><tbody>${table}</tbody></table><p>Changes use A as the reference. Percentage scores use percentage points (pp). A zero reference uses the absolute difference. A dash means unavailable.</p>`:'<p>No comparable measurements available.</p>'}
      ${plots.length?`<h3>Shared timeline</h3><p>Aligned by time from each start. Each point covers five seconds. Gaps mean unavailable data.</p>
      <div class="rxTime"><div class="rxLine"><span class="rx0">A · Solid</span><output></output><span class="rx1">B · Dashed</span></div>
      <input aria-label="Elapsed seconds" type="range" min="0" max="${last}" step="5" value="0"></div>${plots.map(p=>p.html).join('')}`:'<p>A timeline needs at least one usable signal in common.</p>'}`;
    function bind(root){
      if(!plots.length)return;
      const slider=root.querySelector('input');
      const panels=root.querySelectorAll('section');
      const sync=()=>{
        const t=+slider.value;
        root.querySelector('output').textContent=t+'–'+(t+5)+' s';
        plots.forEach(({key,y},i)=>{
          const panel=panels[i];
          panel.querySelector('[data-cursor]').setAttribute('transform','translate('+x(t)+' 0)');
          panel.querySelector('[data-values]').innerHTML=windows.map((map,j)=>{
            const v=map.get(t)?.[key],dot=panel.querySelector('[data-dot="'+j+'"]');
            dot.style.display=finite(v)?'':'none';
            if(finite(v)){dot.setAttribute('cx',x(t));dot.setAttribute('cy',y(v))}
            return `<b class="rx${j}">${j?'B':'A'} ${fmt(v,2)}</b>`;
          }).join(' · ');
        });
      };
      slider.oninput=sync;
      panels.forEach(panel=>panel.querySelector('svg').onclick=e=>{
        const box=e.currentTarget.getBoundingClientRect();
        slider.value=5*Math.round(((e.clientX-box.left)*600/box.width-12)/576*last/5);sync();
      });
      sync();
    }
    return {html,bind};
  }
  function open(reports=[],selected=0,library=null){
    const modal=document.createElement('dialog');
    modal.id='rxCompare';
    modal.setAttribute('aria-label','Compare recordings');
    modal.innerHTML=`<div class="rxLine"><span class="dh-kicker">Analysis library · On device</span><button aria-label="Close comparison">Close ×</button></div>
      <h2>Compare recordings</h2>
      <div class="rxGrid"><label class="rx0">A · Reference<select></select></label><label class="rx1">B · Comparison<select></select></label></div>
      <div class="rxLine"><button data-swap>⇄ Swap A and B</button><span data-note role="status"></span></div><div data-result></div>`;
    document.body.append(modal);
    let token=0;
    modal.querySelector('button').onclick=()=>modal.close();
    modal.onclose=()=>{token++;modal.remove()};
    const [left,right]=modal.querySelectorAll('select'),swap=modal.querySelector('[data-swap]'),content=modal.querySelector('[data-result]'),note=modal.querySelector('[data-note]');
    const choices=[];
    function add(name,get){
      const id=choices.push(get)-1;
      for(const field of [left,right])field.add(new Option(name,id));
    }
    reports.forEach((r,i)=>add((i+1)+' · '+r.file,()=>r));
    left.selectedIndex=selected;
    right.selectedIndex=selected===0?1:0;
    async function render(){
      const n=++token;
      content.replaceChildren();
      swap.disabled=choices.length<2;
      if(swap.disabled){
        content.textContent='Run Analyze files on two recordings or open Instant demo. Earlier summary-only entries have no saved timeline.';return;
      }
      if(left.value===right.value){content.textContent='Choose two different recordings.';return}
      content.textContent='Loading dashboards…';
      try{
        const pair=await Promise.all([left,right].map(f=>choices[f.selectedIndex]()));
        if(n!==token)return;
        const view=compare(...pair);
        content.innerHTML=view.html;view.bind(content);
      }catch{if(n===token)content.textContent='Could not open this pair. Try another recording.'}
    }
    left.onchange=right.onchange=render;
    swap.onclick=()=>{const a=left.value;left.value=right.value;right.value=a;render()};
    modal.showModal();
    render();
    async function includeSaved(){
      try{
        note.textContent='Checking saved dashboards…';
        const items=library??(await (await localAPI('/library')).json()).items;
        if(!modal.open)return;
        const before=choices.length;
        const batch=typeof latestAnalysisData!=="undefined"&&latestAnalysisData?.reports===reports?latestAnalysisData.session_id:null;
        const saved=items.filter(r=>r.available&&(!batch||r.session_id!==batch)&&r.id!==reports[0]?.libraryId);
        for(const row of saved)add(row.timestamp.slice(0,16).replace('T',' ')+' · '+row.person+' · '+row.file_name,async()=>{
          const result=await (await localAPI('/library?id='+row.id)).json();
          if(!result.ok)throw Error();
          return result.report;
        });
        note.textContent=choices.length+' available';
        if(before<2){left.selectedIndex=0;right.selectedIndex=choices.length>1?1:0;render()}
      }catch{note.textContent='Local history unavailable'}
    }
    includeSaved();
  }
  return {open,explain,compare,change};
})();
