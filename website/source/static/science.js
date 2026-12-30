// Analysis runs in an isolated browser worker. The only writes are to its virtual
// filesystem and a per-origin IndexedDB copy of derived history.
const base='https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
const dbFile='/home/pyodide/history.db';
let active,stored,revision=0;
const note=message=>postMessage({message});
async function openStore(){
  return new Promise((yes,no)=>{
    const req=indexedDB.open('care-signals',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('local');
    req.onsuccess=()=>yes(req.result);
    req.onerror=()=>no(req.error);
  });
}
function readStore(){
  return new Promise((yes,no)=>{
    const r=stored.transaction('local').objectStore('local').get('db');
    r.onsuccess=()=>yes(r.result);r.onerror=()=>no(r.error);
  });
}
function saveStore(bytes){
  return new Promise((yes,no)=>{
    const tx=stored.transaction('local','readwrite'),store=tx.objectStore('local');
    const prior=store.get('db');
    prior.onsuccess=()=>{
      if((prior.result?.revision||0)!==revision){tx.abort();return}
      store.put({revision:revision+1,bytes},'db');
    };
    tx.oncomplete=()=>{revision++;yes()};
    tx.onabort=()=>no(Error('Could not save history. Reload before editing in multiple tabs.'));
  });
}
async function start(persist){
  note('Loading Python and signal tools · First use downloads about 42 MB');
  importScripts(base+'pyodide.js');
  const py=await loadPyodide({indexURL:base});
  const code=['eeg_agent.py','coordinator.py','fingerprint.py','signals.py'];
  await Promise.all([py.loadPackage(['scikit-learn','scipy','sqlite3']),...code.map(async name=>{
    const r=await fetch('/static/'+name);
    if(!r.ok)throw Error('Missing analysis resources.');
    py.FS.writeFile(name,await r.text());
  })]);
  // Keep existing analysis available even if the optional models cannot load.
  try {
    await Promise.all(['eegmat.py','weights.npz'].map(async name=>{
      const r=await fetch('/static/'+name);
      if(!r.ok)throw Error('Model unavailable');
      py.FS.writeFile(name,new Uint8Array(await r.arrayBuffer()));
    }));
  } catch { /* signals.py supplies a per-report fallback */ }
  note('Starting the Python analysis engine…');
  if(persist)try{
    stored=await openStore();
    stored.onversionchange=()=>{stored.close();stored=null;postMessage({storageWarning:true})};
    const saved=await readStore();
    if(saved){py.FS.writeFile(dbFile,saved.bytes);revision=saved.revision}
  }catch{stored=null;postMessage({storageWarning:true})}
  const run=py.runPython('from signals import analyze_request\nanalyze_request');
  return {py,run};
}
let queue=Promise.resolve();
onmessage=({data})=>{queue=queue.then(async()=>{
  const {id,request,files}=data;
  let runtime;
  try{
    active??=start(data.persist===true);
    runtime=await active;
  }catch{
    active=null;
    postMessage({id,error:'Analysis could not start. Check your connection to cdn.jsdelivr.net and allow WebAssembly, then retry.'});return;
  }
  const {py,run}=runtime;
  // An explicit first save can promote the in-memory session without overwriting prior history.
  if(request.path==='/library/keep'){
    let db;
    try{
      if(data.persist||request.method!=='POST'||request.confirmed!==true||stored)throw Error();
      db=await openStore();
      stored=db;
      if(await readStore())throw Error();
      revision=0;
      await saveStore(py.FS.readFile(dbFile));
      postMessage({id,result:{status:200,value:{ok:true}}});
    }catch{
      postMessage({id,error:'Could not save. Check storage or open existing history in Storage settings. This tab is still available.'});
    }finally{if(db){db.close();stored=null}}
    return;
  }
  request.files=[];
  try{
    note(files.length?'Processing signals on this device…':'Checking local history…');
    for(const file of files){
      const path='/tmp/input'+request.files.length;
      py.FS.writeFile(path,new Uint8Array(await file.arrayBuffer()));
      request.files.push({path,name:file.name});
    }
    const result=JSON.parse(run(JSON.stringify(request)));
    if(result.status===200&&request.method!=='GET'&&request.path!=='/experiment'){
      if(data.persist===true&&stored)try{await saveStore(py.FS.readFile(dbFile))}catch{postMessage({storageWarning:true})}
    }
    postMessage({id,result});
  }catch{postMessage({id,error:'Could not process the data. Check the recording format and available memory.'})}
  finally{for(const file of request.files)py.FS.unlink(file.path)}
})};
