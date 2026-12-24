// Display only board metadata before the Python parser validates the entire TXT.
// Device addresses, names and comments never appear in this preview.
function boardInfo(text,layout,rate){
  const lines=text.replace(/^\uFEFF/,'').trim().split(/\r\n?|\n/);
  const json=lines.find(s=>/^\s*#\s*\{/.test(s));
  const manual={a123:{A1:'ECG',A2:'EDA',A3:'EEG'},eeg3:{A3:'EEG'},ecg1:{A1:'ECG'},eda2:{A2:'EDA'}};
  const map=manual[layout];
  const info={title:'BITalino',chips:[],bare:false};
  if(!json){
    if(!lines[0]||!/^\s*\d/.test(lines[0]))return {...info,warning:'Choose a BITalino TXT export with the original header or numeric rows.'};
    info.bare=true;
    info.title='BITalino raw rows';
    info.rate=rate;
    const n=lines[0].trim().split(/\s+/).length;
    if(n===1&&(!map||layout==='a123'))info.warning='Choose one input for this single column.';
    else if(![1,3,8,11].includes(n))info.warning='Expected 1, 3, 8 or 11 columns. See the BITalino format guide.';
    else info.chips=Object.entries(map||manual.a123).map(([a,k])=>a+' · '+k+' · 10-bit');
    info.note=n+(n===1?' column · ':' columns · ')+(n>3?'Counter and digital pins skipped · ':'')+'Uses selected layout or A1–A3 preset';
    return info;
  }
  let head;
  try{head=JSON.parse(json.replace(/^\s*#\s*/,''))}catch{return {...info,warning:'Check the OpenSignals JSON header.'}}
  const devices=Object.values(head);
  if(devices.length!==1)return {...info,warning:'Use one board per file.'};
  const meta=devices[0],model=String(meta.device||'').trim().toLowerCase();
  if(model&&!model.startsWith('bitalino'))return {title:'Other device',chips:[],warning:'Use the raw BITalino export from OpenSignals.'};
  info.title=model==='bitalino_rev'?'BITalino Revolution':model?'BITalino':'OpenSignals';
  info.rate=meta['sampling rate'];
  const cols=meta.column||[],analog=cols.filter(c=>/^A[1-6]$/.test(c));
  const labels=meta.label?.length?meta.label:analog;
  const bits=meta.resolution||[];
  labels.forEach((label,i)=>{
    const input=meta.channels?.[i]?'A'+meta.channels[i]:label;
    const col=[input,label,analog[i]].find(c=>cols.includes(c));
    if(!col)return;
    const pin=meta.channels?.[i]?input:col;
    const sensor=String(meta.sensor?.[i]||'RAW').toUpperCase();
    const key=map?map[pin]:(sensor==='RAW'||!sensor?String(label).trim().match(/^(EEG|ECG|EDA|GSR)$/i):sensor.replace(/[ _-]/g,'').match(/EEG|ECG|EDA|GSR/i))?.[0]?.toUpperCase();
    if(!key)return;
    const bit=bits.length===cols.length?bits[cols.indexOf(col)]:bits[i];
    const resolution=bit||(model?(['A5','A6'].includes(pin)?6:10):null);
    info.chips.push(pin+' · '+(key==='GSR'?'EDA':key)+(resolution?' · '+resolution+'-bit':''));
  });
  info.note=cols.length+' columns · '+(map?'Manual layout':'From file header');
  if(!info.chips.length)info.warning='No mapped sensors. Check the layout or view the raw inputs.';
  return info;
}
if(typeof module!=='undefined')module.exports={boardInfo};
if(typeof document!=='undefined'){
  const bitImport=(()=>{
    const $=name=>document.getElementById(name);
    const text=$('biText'),name=$('biName'),preview=$('biPreview'),rate=$('biRate'),layout=$('uploadLayout');
    let revision=0;
    function alertUser(message){
      $('biAlert').textContent=message;
      $('biAlert').hidden=!message;
    }
    function mode(paste){
      $('dropZone').hidden=paste;
      $('biEditor').hidden=!paste;
      $('biFile').setAttribute('aria-pressed',String(!paste));
      $('biPaste').setAttribute('aria-pressed',String(paste));
      if(paste)text.focus();
      alertUser('');
    }
    function add(){
      const value=text.value.trim();
      if(!value){alertUser('Paste the contents of your BITalino TXT first.');text.focus();return false}
      const stem=name.value.trim().replace(/\.txt$/i,'')||('capture-'+Date.now()+'_session');
      if(!/^[\p{L}\p{N}_ .-]+$/u.test(stem)||/^synthetic_/i.test(stem)){
        alertUser('Use a short recording name with letters, numbers, spaces, hyphens or underscores.');return false;
      }
      const filename=stem+'.txt';
      if(selectedFiles.some(f=>f.name===filename)){alertUser('That name is already in the list. Give this recording a different name.');return false}
      addFiles([new File([value+'\n'],filename,{type:'text/plain'})]);
      name.value='';text.value='';mode(false);
      return true;
    }
    const heads=new WeakMap();
    async function refresh(){
      const id=++revision;
      preview.replaceChildren();preview.hidden=true;
      const result=await Promise.all(selectedFiles.map(async f=>{
        try{
          if(!heads.has(f))heads.set(f,f.slice(0,65536).text());
          return boardInfo(await heads.get(f),layout.value,rate.value);
        }catch{return {title:'TXT',warning:'Could not read this header. Check the export.',chips:[]}}
      }));
      if(id!==revision)return;
      const bare=result.some(x=>x.bare);
      $('biRaw').hidden=!bare;
      if(!bare)rate.value='';
      result.forEach((item,i)=>{
        const row=document.createElement('article');
        const part=(tag,value,style='')=>{
          const node=document.createElement(tag);
          node.textContent=value;node.className=style;row.append(node);
        };
        if(result.length>1)part('span',selectedFiles[i].name);
        part('strong',item.title+(item.rate?' · '+item.rate+' Hz':''));
        if(item.note)part('span',item.note);
        item.chips.forEach(label=>part('span',label,'bi-chip'));
        if(item.warning)part('span',item.warning,'bi-warn');
        preview.append(row);
      });
      preview.hidden=!result.length;
    }
    $('biFile').onclick=()=>mode(false);
    $('biPaste').onclick=()=>mode(true);
    $('biAdd').onclick=add;
    rate.onchange=layout.onchange=()=>{alertUser('');refresh()};
    $('dropZone').addEventListener('paste',e=>{
      if(e.clipboardData.files.length){e.preventDefault();addFiles(e.clipboardData.files);return}
      const value=e.clipboardData.getData('text/plain');
      if(value&&!text.value){e.preventDefault();mode(true);text.value=value}
    });
    return {refresh,alertUser};
  })();
  window.bitImport=bitImport;
}
