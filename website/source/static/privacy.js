// Keep preference flags separate from profile data. A storage failure defaults to memory only.
const carePrivacy=(()=>{
  const byId=id=>document.getElementById(id);
  const read=key=>{try{return localStorage.getItem(key)}catch{return null}};
  const saved=read('careRetention');
  const persist=saved==='device'||(saved===null&&!!read('careSaved'));
  let stale=false;
  const memory=new Map();
  const profiles={
    getItem(key){return persist?read(key):memory.get(key)},
    setItem(key,value){
      if(stale)return;
      if(!persist){memory.set(key,value);return}
      try{localStorage.setItem(key,value)}catch{byId('storageIssue').hidden=false}
    }
  };
  let chat=read('careChat')!=='off', generation=0;
  const say=msg=>{byId('privacyStatus').textContent=msg};
  function reflect(){
    byId('keepSessions').checked=persist;
    byId('allowChat').checked=chat;
    byId('privacyMode').textContent=persist?'History on · Saved in this browser.':'Session only · Results disappear on reload.';
    byId('retentionHint').textContent=persist?'History is on for this browser. Turn it off for a fresh session without deleting saved data.':'Session only. Reloading clears new results. Turn this on before analysis for comparisons across visits.';
    byId('chatHint').textContent=chat?'After sign-in and confirmation, OpenAI receives your question, assistant instructions and any analysis summary or saved memory you choose to include for that question. Leave out names, readings and API keys.':'Only built-in answers are available. Medaur will not contact the AI service.';
    if(!chat&&typeof resetReport==='function')resetReport();
    byId('chatNote').hidden=!chat;
  }
  function canRestart(){
    if(document.querySelector('.guiding,#lvStop:not([hidden])')||pending.size){
      say('Finish the active recording, experiment or analysis first.');return false;
    }
    return true;
  }
  function clearChat(){
    resetReport();
    generation++;
    byId('chatLog').replaceChildren();
    byId('chatText').value='';
    byId('chatIntro').hidden=false;
    byId('chatState').textContent='';
    say('Chat and draft cleared from this tab.');
  }
  byId('eraseChat').onclick=clearChat;
  byId('allowChat').onchange=e=>{
    chat=e.target.checked;
    generation++;
    reflect();
    try{localStorage.setItem('careChat',chat?'on':'off');say(chat?'AI chat enabled. Each message still needs confirmation.':'AI chat off. Built-in answers still work.')}
    catch{say('Preference applies to this tab only.')}
  };
  byId('keepSessions').onchange=e=>{
    const next=e.target.checked;
    reflect();
    if(!canRestart()||!confirm((next?'Enable saved history for future analyses?':'Switch to session only? Saved history will stay on this device.')+' The page will reload. Current files, unsaved results and chat will close.'))return;
    try{localStorage.setItem('careRetention',next?'device':'session');location.reload()}
    catch{say('Browser storage is unavailable. The mode was not changed.')}
  };
  byId('eraseData').onclick=()=>{
    if(!canRestart()||!confirm('Permanently delete all saved analyses, profiles, goals and baselines in this browser and reload? This cannot be undone.'))return;
    byId('eraseData').disabled=true;
    science?.terminate();
    science=null;
    const failed=()=>{say('Could not finish deleting data. Clear this site’s data in your browser settings.');byId('eraseData').disabled=false};
    try{
      const request=indexedDB.deleteDatabase('care-signals');
      request.onblocked=()=>say('Close other tabs of this website to finish deleting data.');
      request.onerror=failed;
      request.onsuccess=()=>{
        try{
          localStorage.removeItem('careSaved');
          localStorage.removeItem('physioPatternProfiles');
          localStorage.setItem('careRetention','session');
          localStorage.setItem('careCleared',String(Date.now()));
          location.reload();
        }catch{failed()}
      };
    }catch{failed()}
  };
  window.addEventListener('storage',event=>{
    if(event.key==='careChat'){chat=event.newValue!=='off';generation++;reflect()}
    if(event.key==='careCleared'||event.key===null||
       (persist&&event.key==='careRetention'&&event.newValue==='session')){
      // Stop new writes immediately, even if a live recording prevents a reload.
      science?.terminate();
      science=null;
      for(const resolve of pending.values())resolve({status:409,value:{ok:false,error:'Privacy settings changed. Reload to continue.'}});
      pending.clear();
      if(document.querySelector('.guiding,#lvStop:not([hidden])')){
        stale=true;
        byId('storageIssue').hidden=false;
        byId('storageIssue').textContent='Privacy settings changed in another tab. Finish this recording and reload before analysis.';
      }else location.reload();
    }
  });
  reflect();
  return {persist,profiles,get stale(){return stale},get chat(){return chat},get generation(){return generation}};
})();
