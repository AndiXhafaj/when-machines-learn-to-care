// Browser-only, rule-based experiment coach. Keep one completed round in this tab.
const experimentCoach=(()=>{
  const signals=[
    ['heart','ECG','Heart rate','bpm',8],['skin','EDA','Skin level','ADC',12],
    ['alpha','EEG','Alpha share','pp',8],['beta','EEG','Beta share','pp',8]
  ];
  const median=values=>{
    const sorted=[...values].sort((a,b)=>a-b),i=Math.floor(sorted.length/2);
    return (sorted[i]+sorted[sorted.length-1-i])/2;
  };
  const format=n=>String(Number(n.toFixed(2)));
  const sample=r=>r.person==='synthetic';
  function evaluate(a,b,previous){
    const error=message=>({error:message});
    if(!a?.dashboard||!b?.dashboard||a===b||a.libraryId!=null&&a.libraryId===b.libraryId)return error('Select a second recording.');
    if(!a.person||a.person!==b.person)return error('Choose the same participant and nickname for both recordings.');
    if(!Number.isFinite(a.sampling_rate_hz)||a.sampling_rate_hz!==b.sampling_rate_hz)return error('Use the same sampling rate for both recordings.');
    if([a,b].some(r=>r.recording_summary?.continuous===false))return error('A recording has sample gaps. Try a continuous recording.');
    const before=recordingPattern(a),after=recordingPattern(b);
    if(!before||!after)return error('Both recordings need a usable signal pattern. Check sensor contact and try again.');
    const right=new Map(b.dashboard.windows.map(w=>[w.start,w]));
    const rows=[];
    for(const [key,channel,name,unit,floor] of signals){
      const bits=r=>r.recording_summary?.channels?.[channel]?.bits;
      if(bits(a)&&bits(b)&&bits(a)!==bits(b))continue;
      if([a,b].some(r=>r.dashboard.excluded?.includes(channel)||
        r.quality_assessment?.channels?.[channel]?.usable===false||
        !r.dashboard.metrics?.[key]?.comparable))continue;
      const pairs=a.dashboard.windows.map(w=>[w[key],right.get(w.start)?.[key]]).filter(pair=>pair.every(Number.isFinite));
      if(pairs.length<4)continue;
      const x=pairs.map(p=>p[0]),y=pairs.map(p=>p[1]);
      const first=median(x),last=median(y);
      // Median absolute deviation describes spread within a recording, not health.
      const spread=(values,center)=>median(values.map(v=>Math.abs(v-center)));
      const pre=spread(x,first),post=spread(y,last);
      rows.push({name,unit,first,last,delta:last-first,pre,post,count:pairs.length,
        identical:pairs.every(([x,y])=>x===y),shift:(post-pre)/floor});
    }
    if(!rows.length)return error('Need at least four matching five-second windows on one usable channel. Try 30–60 seconds with the same sensors.');
    if(rows.every(r=>r.identical))return error('All matching values are identical. Check that you chose a new recording.');
    const lead=rows.reduce((a,b)=>Math.abs(b.shift)>Math.abs(a.shift)?b:a);
    const trend=lead.shift>=.25?'more variable':lead.shift<=-.25?'steadier':'similar in spread';
    let next=after.label,why;
    if(after.label==='High risk'||after.label==='Possible risk'){
      why='The follow-up shows a large shift, so the next option is a low-effort pause.';
    }else if(lead.shift>=.25){
      next=previous==='High risk'?'Possible risk':'High risk';
      why='Variation increased. Try a quieter activity before measuring again.';
    }else if(lead.shift<=-.25){
      next=after.label==='Calm'?'Calm':'Active';
      why=next==='Calm'?'The signal settled and the new pattern is Calm. Try a short focus task.':'Variation decreased. Try a gentle cooldown.';
    }else if(previous===next){
      next=previous==='Calm'?'Active':'Possible risk';
      why='The pattern stayed similar. Try a different activity to compare responses.';
    }else why='Variation changed little. The new signal pattern guides this suggestion.';
    return {before:before.label,after:after.label,rows,lead,trend,next,why};
  }

  let round=null;
  function clear(){round=null}
  function complete(before,activity,demo){
    round={before,activity,demo:demo||sample(before),after:null};
  }
  function mount(host,report,reports,demo,launch){
    host.replaceChildren();
    host.nextElementSibling.hidden=!!round;
    if(!round)return;
    const current=round,{before,activity}=current;
    const synthetic=demo||sample(report);
    const plan=challengeFor(activity);
    const add=(tag,text,parent=host)=>{
      const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;
    };
    const action=(label,fn,parent)=>{
      const btn=add('button',label,parent);btn.type='button';btn.onclick=fn;return btn;
    };
    const refresh=()=>mount(host,report,reports,demo,launch);
    const reset=()=>{clear();refresh()};
    const box=add('section','');box.className='fx-panel';
    if(before.person!==report.person||current.demo!==!!synthetic){
      add('p','An experiment is open for a different participant or demo. Return to that recording or clear it to start a new round.',box);
      action('Clear experiment',reset,box);
      return;
    }
    add('div',(current.demo?'SIMULATION · ':'')+'COMPLETED · '+plan.title,box).className='dh-kicker';
    add('h3','Before & after',box);
    add('p','Before · '+before.file,box);
    if(!current.demo&&typeof medaurMemory!=='undefined'){
      action('Remember this activity',()=>medaurMemory.open(false,plan.title),box);
    }
    const controls=()=>{const div=add('div','',box);div.className='fx-actions';return div};
    if(!current.after){
      const note=add('p',current.demo?'Select another synthetic recording to preview the comparison. These samples were not recorded during this challenge.':
        'Record a new 30–60 second sample now. Use the same person, nickname, sensor placement and sampling rate. Keep this tab open. You can also choose a second recording above or from the library.',box);
      note.setAttribute('role','status');
      const buttons=controls();
      function choose(other){
        if(round!==current)return;
        if(current.demo!==!!(demo||sample(other))){
          note.textContent='Keep synthetic examples and personal recordings separate.';return;
        }
        const result=evaluate(before,other,activity.label);
        if(result.error){note.textContent=result.error;return}
        if(!current.demo&&!confirm('Use “'+other.file+'” as the AFTER recording? Confirm it was recorded after this challenge with the same person, sensors and setup.'))return;
        current.after=other;current.result=result;refresh();
      }
      if(current.demo){
        if(!reports.some(r=>r!==before))action('Open instant demo',()=>document.getElementById('dashboardExample').click(),buttons);
        reports.forEach((r,i)=>{
          if(r!==before)action('Preview sample '+(i+1)+' · '+r.file,()=>choose(r),buttons);
        });
      }else{
        if(report!==before)action('Use '+report.file+' as after',()=>choose(report),buttons);
        action('Choose follow-up TXT',()=>{
          const picker=document.createElement('input');
          picker.type='file';picker.accept='.txt';
          picker.onchange=()=>{
            const file=picker.files?.[0];
            if(!file||round!==current||!host.isConnected)return;
            if(!/\.txt$/i.test(file.name)){note.textContent='Choose an OpenSignals TXT file.';return}
            if(selectedFiles.length&&!confirm('Replace the upload queue with this follow-up file? Your before result stays in this tab.'))return;
            selectedFiles.length=0;
            document.getElementById('biFile').click();
            addFiles([file]);
            document.getElementById('uploadPerson').value=before.person;
            document.getElementById('panelUpload').scrollIntoView({block:'start'});
            document.getElementById('uploadBtn').focus();
            note.textContent='Check the upload settings, choose Analyze files, then confirm the after result.';
          };
          picker.click();
        },buttons);
        action('Choose from library',()=>openLibrary(),buttons);
      }
      action('Clear experiment',reset,buttons);
      return;
    }
    const {after,result}=current;
    add('p','After · '+after.file,box);
    if(report!==after)add('small','The comparison uses the named pair. The dashboard below follows the recording selector.',box);
    add('strong','Recording labels · '+result.before+' → '+result.after,box);
    add('p','Matched five-second windows · Median values',box);
    const table=add('table','',box);
    const head=add('tr','',table);
    for(const label of ['Signal','Before','After','Change'])add('th',label,head);
    for(const r of result.rows){
      const tr=add('tr','',table);
      add('th',r.name+' · '+(r.unit==='pp'?'%':r.unit),tr);
      add('td',format(r.first),tr);add('td',format(r.last),tr);
      add('td',(Number(format(r.delta))>0?'+':'')+format(r.delta)+' '+r.unit,tr);
    }
    const lead=result.lead;
    add('p',lead.name+' was '+result.trend+'. Its spread went from '+format(lead.pre)+' to '+format(lead.post)+' '+lead.unit+'.',box);
    add('strong','Medaur suggests · '+challengeFor({label:result.next}).title,box);
    add('p',result.why,box);
    const details=add('details','',box);
    add('summary','How Medaur chose this activity',details);
    add('p','Only usable channels with at least four matching five-second windows are compared. Values are medians. EEG changes use percentage points (pp). '+result.rows.map(r=>r.name+' · '+r.count+' windows').join(' / ')+'.',details);
    add('p','Spread is the median absolute deviation. The largest change relative to a display threshold guides this rule-based suggestion. A change of 2 bpm, 3 ADC or 2 percentage points counts as a shift in spread. A large follow-up signal event takes priority.',details);
    add('small',current.demo?'Synthetic example only. The activity did not produce these samples.':'These observations cannot establish health risk or show that the challenge caused the change.',box);
    const buttons=controls();
    action('Next · '+challengeFor({label:result.next}).title,()=>launch(after,{label:result.next},current.demo),buttons);
    action('View paired charts',()=>reviewTools.open([before,after],0),buttons);
    action('Change after',()=>{current.after=current.result=null;refresh()},buttons);
    action('Clear experiment',reset,buttons);
  }
  return {mount,complete,evaluate,clear,active:()=>!!round};
})();
