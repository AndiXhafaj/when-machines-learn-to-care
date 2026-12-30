(()=>{
  const dialog=document.createElement('dialog');
  dialog.id='analysisLibrary';
  dialog.setAttribute('aria-labelledby','libraryTitle');
  dialog.innerHTML=`
    <div class="libHead"><div><small class="dh-kicker">BITalino · This browser</small>
    <h2 id="libraryTitle">Analysis library</h2></div><button data-close aria-label="Close library">×</button></div>
    <div class="libMode"><span></span><button data-settings>Storage settings</button></div>
    <button data-keep hidden>Save this session in this browser</button>
    <button data-compare hidden>Compare recordings ⇄</button>
    <div class="libTools"><input type="search" placeholder="Search name, file or date" aria-label="Search name, file or date" autocomplete="off">
    <select aria-label="Filter by signal"><option value="">All signals</option><option>EEG</option><option>ECG</option><option>EDA</option></select>
    <select aria-label="Sort by date"><option>Newest first</option><option>Oldest first</option></select></div>
    <p role="status"></p><div class="libRows"></div><button data-more hidden>Show more</button>`;
  document.body.append(dialog);
  const find=s=>dialog.querySelector(s),list=find('.libRows'),status=find('[role=status]');
  const [signal,order]=dialog.querySelectorAll('select'),search=find('input'),more=find('[data-more]');
  let rows=[],limit=20,version=0;
  find('[data-compare]').onclick=()=>reviewTools.open([],0,rows);
  find('[data-close]').onclick=()=>dialog.close();
  dialog.onclose=()=>{version++;rows=[];list.replaceChildren();search.value=''};
  find('[data-settings]').onclick=()=>el('privacySecurityDialog').showModal();
  const keep=find('[data-keep]');
  keep.onclick=async()=>{
    if(carePrivacy.persist||carePrivacy.stale||pending.size||document.querySelector('.guiding,#lvStop:not([hidden])')){
      status.textContent='Finish active recordings and analyses first.';return;
    }
    if(!confirm('Save this tab’s analyses, filenames, names, goals and baselines in this browser and remember future sessions? Anyone using this browser profile can view them. This reloads the page and closes open files and chat.'))return;
    keep.disabled=true;
    try{
      if(localStorage.getItem('careRetention')==='device'||localStorage.getItem('careSaved'))throw Error();
      const result=await runLocal({path:'/library/keep',method:'POST',confirmed:true},[]);
      if(!result.value.ok){status.textContent=result.value.error;return}
      localStorage.setItem('careSaved','1');
      localStorage.setItem('careRetention','device');
      location.reload();
    }catch{status.textContent='Check browser storage permissions before continuing.'}
    finally{keep.disabled=false}
  };
  function storage(){
    find('[data-compare]').hidden=rows.filter(r=>r.available).length<2;
    keep.hidden=true;
    try{keep.hidden=carePrivacy.persist||!rows.length||!!localStorage.getItem('careSaved')}catch{}
    find('.libMode span').textContent=!el('storageIssue').hidden?'Storage issue. Changes may only be available in this tab.':
      carePrivacy.persist?'History on · New analyses are saved in this browser. Anyone using this browser profile can see them.':
      'Session only · Results disappear on reload. Turn on Remember my sessions before analyzing to keep them.';
  }
  const channels=r=>r.channels??[r.heart_rate!=null?'ECG':'',r.mean_eda!=null?'EDA':''].filter(Boolean).join(' ');
  function render(){
    const query=search.value.trim().toLowerCase();
    const filtered=rows.filter(r=>[r.person,r.file_name,r.timestamp,r.activity,r.sport].join(' ').toLowerCase().includes(query)
      &&channels(r).includes(signal.value));
    if(order.selectedIndex)filtered.reverse();
    list.replaceChildren();
    more.hidden=filtered.length<=limit;
    status.textContent=!rows.length?'No analyses here yet. Run Analyze files to add your first recording.':
      !filtered.length?'No matches. Try another name, date or signal.':filtered.length+' recording'+(filtered.length===1?'':'s');
    for(const row of filtered.slice(0,limit)){
      const card=document.createElement('article');
      const stats=[['Heart rate',row.heart_rate,'bpm'],['Skin level',row.mean_eda,'ADC'],['RMSSD',row.rmssd,'ms'],['Responses',row.scr_per_min,'/min']]
        .filter(([,v])=>Number.isFinite(v)).map(([k,v,u])=>k+' '+Number(v.toFixed(2))+' '+u);
      card.innerHTML=`<div><small>${esc(row.timestamp.slice(0,16).replace('T',' '))} · ${esc(channels(row)||'Signal details unavailable')}</small>
        <h3>${esc(row.person)} · ${esc(row.file_name)}</h3>
        <p>${esc([row.activity,row.sport,row.duration!=null?Math.round(row.duration)+' s':''].filter(Boolean).join(' · '))}</p></div>
        ${row.available?'<button>Open dashboard ↗</button>':''}
        <details><summary>${row.available?'Quick summary':'Earlier analysis · Summary only'}</summary>
        <p>${esc(stats.join(' · '))}</p><p>${esc(row.interpretation||row.status||'No additional measurements saved.')}</p></details>`;
      const button=card.querySelector('button');
      if(button)button.onclick=async()=>{
        const v=version;
        button.disabled=true;
        try{
          const result=await (await localAPI('/library?id='+row.id)).json();
          if(v!==version||!dialog.open)return;
          if(!result.ok)throw Error();
          if(document.body.classList.contains('landing'))el('launch').querySelector('[data-mode="analyze"]').click();
          else switchSection('analyze');
          result.report.libraryId=row.id;sessionDashboard.show([result.report],false,true);
          dialog.close();
          el('sessionDashboard').scrollIntoView({block:'start'});
        }catch{status.textContent='Unable to reopen this analysis. Try again.'}
        finally{button.disabled=false}
      };
      list.append(card);
    }
  }
  search.oninput=signal.onchange=order.onchange=()=>{limit=20;render()};
  more.onclick=()=>{limit+=20;render()};
  window.openLibrary=async()=>{
    const v=++version;
    search.value=signal.value='';order.selectedIndex=0;limit=20;
    storage();more.hidden=true;status.textContent='Loading local history…';
    dialog.showModal();
    try{
      const result=await (await localAPI('/library')).json();
      if(v!==version||!dialog.open)return;
      if(!result.ok)throw Error();
      rows=result.items;storage();render();
    }catch{status.textContent='Unable to load this browser’s library. Check your connection and reopen the library.'}
  };
  document.querySelectorAll('[data-library]').forEach(b=>b.onclick=openLibrary);
})();
