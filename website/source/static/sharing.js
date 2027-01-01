(()=>{
 const fields={alpha:'EEG alpha (%)',beta:'EEG beta (%)',theta:'EEG theta (%)',delta:'EEG delta (%)',gamma:'EEG gamma (%)',heart_rate:'Heart rate (bpm)',rmssd:'RMSSD (ms)',sdnn:'SDNN (ms)',mean_eda:'Mean EDA (counts)',scr_per_min:'Skin responses/min',recording_duration_seconds:'Duration (s)',ecg_score:'ECG score',eda_score:'EDA score'};
 function summaryOf(item){
   return Object.fromEntries(Object.keys(fields).filter(k=>Number.isFinite(item[k])).map(k=>[k,item[k]]));
 }
 const describe=item=>Object.entries(item).map(([k,v])=>fields[k]+' · '+v).join('\n');
 async function request(data){
   const r=await fetch('/sharing',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
   const result=await r.json();
   if(!r.ok)throw Error(result.error);
   return result;
 }
 window.enableReportSharing=(section,history)=>{
   section.querySelectorAll('.history-card').forEach((card,index)=>{
     const summary=summaryOf({...history[index],...history[index].eeg_bands});
     if(!Object.keys(summary).length)return;
     const button=document.createElement('button');
     button.type='button';button.className='joke-another';button.textContent='Review & share summary';
     card.append(button);
     button.onclick=async()=>{
       button.disabled=true;
       try{
         const {member}=await request({action:'list'});
         if(!confirm('Share these readings as '+(member.email||'Account '+member.id)+' with the site? The owner dashboard counts shared results. Only share data you have permission to disclose. A server copy stays until withdrawn in Privacy & data.\n\n'+describe(summary)))return;
         await request({action:'share',member:member.id,consent:true,summary});
         alert('Shared. You can withdraw the server copy in Privacy & data.');
       }catch(e){alert(e.message)}
       finally{button.disabled=false}
     };
   });
 };
 const list=document.getElementById('myShares');
 const manage=document.getElementById('manageShares');
 function render(data){
   list.replaceChildren();
   if(!data.items.length)list.textContent='No shared results for this account.';
   for(const item of data.items){
     const row=document.createElement('details'),title=document.createElement('summary');
     title.textContent='Shared '+new Date(item.created).toLocaleString();
     const values=document.createElement('p');values.style.whiteSpace='pre-line';
     values.textContent=describe(JSON.parse(item.summary));
     const remove=document.createElement('button');remove.textContent='Withdraw result';
     remove.onclick=async()=>{
       if(!confirm('Remove this result from the server? This cannot recall copies already seen.'))return;
       try{render(await request({action:'remove',key:item.digest}))}catch(e){alert(e.message)}
     };
     row.append(title,values,remove);list.append(row);
   }
 }
 manage.onclick=async()=>{
   try{render(await request({action:'list'}))}catch(e){list.textContent=e.message}
 };
 document.getElementById('privacySecurityDialog').addEventListener('close',()=>list.replaceChildren());
})();
