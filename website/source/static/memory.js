// Load account memory only when requested. The server owns the allowed choices and exact preview.
const medaurMemory=(()=>{
  const by=id=>document.getElementById(id);
  const modal=document.createElement('dialog');
  modal.id='memoryDialog';
  modal.setAttribute('aria-labelledby','memoryTitle');
  document.body.append(modal);
  let ticket=0,attachment=null;
  function detach(){
    attachment=null;
    by('memoryChip').hidden=true;
  }
  function node(parent,tag,text){
    const n=document.createElement(tag);n.textContent=text;parent.append(n);return n;
  }
  function button(parent,text,fn){
    const b=node(parent,'button',text);b.type='button';b.onclick=fn;return b;
  }
  function select(parent,label,options,value,blank=true){
    const holder=node(parent,'label',label),field=node(holder,'select','');
    if(blank)field.add(new Option('No preference',''));
    for(const item of options)field.add(new Option(item,item));
    field.value=value;
    return field;
  }
  async function request(body,version){
    const res=await fetch('/api/memory',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','X-Care-Form':'1'},body:JSON.stringify(body)});
    if(version!==ticket||!modal.open)return;
    if(res.status===401){
      modal.replaceChildren();
      node(modal,'h2','Sign in to use memory').id='memoryTitle';
      node(modal,'p','Your memory belongs to your account. Signing in will leave this page.');
      node(modal,'a','Go to login').href='/login';
      button(modal,'Close',()=>modal.close());
      return;
    }
    const data=await res.json();
    if(!res.ok||!data.ok)throw Error(data.error||'Could not load memory.');
    return data;
  }
  function draw(data,attach,activity,notice=''){
    const {options,revision,preview}=data;
    const memory=data.memory||{style:'',interest:'',favorite:'',experiments:[]};
    modal.replaceChildren();
    const top=node(modal,'div','');top.className='memRow';
    node(top,'h2','Medaur memory').id='memoryTitle';
    button(top,'Close',()=>modal.close());
    const status=node(modal,'p',notice||'Only choices you save are kept in your account. Nothing goes to AI until you attach memory and confirm a question.');
    status.setAttribute('role','status');
    if(preview){
      node(modal,'strong','Saved memory');
      node(modal,'pre',preview);
      if(attach)button(modal,'Use saved memory for one question',()=>{
        attachment={revision,preview};
        by('memoryChip').hidden=false;
        modal.close();
      }).className='memPrimary';
    }else node(modal,'strong','Nothing saved yet');
    const form=node(modal,'div','');
    const style=select(form,'Reply style',options.style,memory.style);
    const interest=select(form,'Main interest',options.interest,memory.interest);
    const favorite=select(form,'Favorite activity',options.favorite,memory.favorite);
    const rows=[];
    if(activity){
      node(form,'strong','Add this experiment');
      node(form,'p','Only its title and your feedback will be saved. The five newest entries are kept.');
      rows.push({activity,rating:select(form,activity,options.feedback,'Neutral',false)});
    }
    if(memory.experiments.length)node(form,'strong','Edit saved feedback');
    for(const item of memory.experiments){
      const line=node(form,'div','');line.className='memRow';
      const row={activity:item.activity,rating:select(line,item.activity,options.feedback,item.rating,false)};
      rows.push(row);
      button(line,'Remove',()=>{row.removed=true;line.remove();status.textContent='Choose Save changes to confirm removal.'});
    }
    const actions=node(modal,'div','');actions.className='memRow';
    let busy=false;
    async function write(forget){
      if(busy)return;
      const experiments=rows.filter(r=>!r.removed).map(r=>({activity:r.activity,rating:r.rating.value}));
      const next={style:style.value,interest:interest.value,favorite:favorite.value,experiments:experiments.slice(0,5)};
      if(!forget&&!next.style&&!next.interest&&!next.favorite&&!next.experiments.length){
        if(!preview){status.textContent='Choose a preference first.';return}
        forget=true;
      }
      if(!confirm(forget?'Delete all saved Medaur memory for this account?':'Save these preferences and feedback to your account until you delete them?'+(experiments.length>5?' The oldest entry will be replaced.':'')))return;
      busy=true;
      const version=++ticket;
      try{
        const saved=await request(forget?{action:'forget',revision}:{action:'save',memory:next,consent:true,revision},version);
        if(saved&&version===ticket&&modal.open){
          detach();draw(saved,attach,null,forget?'Memory deleted.':'Memory saved.');modal.scrollTop=0;
        }
      }catch(e){if(version===ticket)status.textContent='Could not confirm the change. Reopen memory to check.'}
      finally{busy=false}
    }
    button(actions,activity?'Save experiment':'Save changes',()=>write(false)).className='memPrimary';
    if(preview)button(actions,'Forget all',()=>write(true));
  }
  async function open(attach=false,activity=null){
    const version=++ticket;
    modal.replaceChildren();
    node(modal,'h2','Loading memory…').id='memoryTitle';
    button(modal,'Close',()=>modal.close());
    modal.showModal();
    try{
      const data=await request({action:'read'},version);
      if(data&&version===ticket&&modal.open)draw(data,attach,activity);
    }catch{if(version===ticket)by('memoryTitle').textContent='Memory unavailable. Please try again.'}
  }
  modal.onclose=()=>{ticket++;modal.replaceChildren()};
  by('memoryOpen').onclick=()=>open(true);
  by('memoryManage').onclick=()=>open();
  by('memoryChip').onclick=detach;
  window.addEventListener('pagehide',()=>{detach();if(modal.open)modal.close()});
  return {open,detach,selected:()=>attachment};
})();
