'use strict';
const $=id=>document.getElementById(id);
let me,active='',photo='',timer,revision=0,busy=false,lastList='',latest=0;
function notice(text){
  clearTimeout(timer);
  $('notice').textContent=text;
  timer=setTimeout(()=>$('notice').textContent='',4500);
}
async function api(action,fields={}){
  const response=await fetch('/api/friends',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...fields})});
  if(response.status===401)location.replace('/login');
  const result=await response.json();
  if(!response.ok)throw Error(result.error||'Please try again.');
  return result;
}
function task(fn){
  return async event=>{
    event?.preventDefault();
    if(busy)return;
    busy=true;
    revision++;
    try{await fn()}catch(e){notice(e.message)}finally{busy=false}
  };
}
function node(tag,text,cls){
  const el=document.createElement(tag);
  el.textContent=text;
  if(cls)el.className=cls;
  return el;
}
function button(text,fn,cls){
  const el=node('button',text,cls);
  el.onclick=task(fn);
  return el;
}
function person(p){
  const image=node('img','','pic');
  image.alt='';
  image.src=p.photo||'/static/medaur.svg';
  return [image,node('strong',p.nickname)];
}
function edit(){
  $('space').hidden=true;
  $('editor').hidden=false;
  $('nickname').value=me?.nickname||'';
  photo=me?.photo||'';
  $('preview').src=photo||'/static/medaur.svg';
  $('cancel').hidden=$('erase').hidden=!me;
}
function select(link){
  active=link;
  lastList='';
  latest=0;
  $('message').value='';
  $('messages').replaceChildren();
  $('older').hidden=true;
  $('thread').hidden=!active;
  $('empty').hidden=!!active;
  $('space').classList.toggle('chatting',!!active);
}
function draw(links){
  $('identity').replaceChildren(...person(me),button('Edit',edit));
  $('code').textContent=me.code;
  const list=$('contacts');
  list.replaceChildren();
  if(!links.length)list.textContent='Your friends and requests will appear here.';
  for(const p of links){
    const link=p.link;
    const remove=async()=>{
      if(p.accepted&&!confirm('Remove this friend and delete the chat for both people?'))return;
      await api('remove',{link});
      await refresh();
    };
    if(p.accepted){
      const item=button('',async()=>{select(link);await refresh()},'row'+(link===active?' current':''));
      item.append(...person(p));
      list.append(item);
      if(link===active)$('partner').replaceChildren(button('←',async()=>{select('');await refresh()},'back'),...person(p),button('Remove',remove,'danger'));
    }else{
      const card=node('div','');
      const row=node('div','','row');
      row.append(...person(p));
      card.append(row,node('p',p.incoming?'Friend request':'Request sent'));
      if(p.incoming)card.append(button('Accept',async()=>{await api('accept',{link});select(link);await refresh()},'primary'));
      card.append(button(p.incoming?'Decline':'Cancel request',remove));
      list.append(card);
    }
  }
}
function showMessages(messages,prepend=false){
  const box=$('messages'),scroll=$('scroll');
  const bottom=scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<70;
  const previous=scroll.scrollHeight;
  const fragment=document.createDocumentFragment();
  for(const m of messages){
    const bubble=node('div',m.body,'bubble'+(m.mine?' mine':''));
    bubble.dataset.id=m.id;
    bubble.append(node('time',new Date(m.sent).toLocaleString([],{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})));
    fragment.append(bubble);
  }
  if(prepend||!latest)$('older').hidden=messages.length<100;
  if(prepend){
    box.prepend(fragment);
    scroll.scrollTop+=scroll.scrollHeight-previous;
  }else{
    box.append(fragment);
    if(!latest||bottom||messages.at(-1)?.mine)scroll.scrollTop=scroll.scrollHeight;
    latest=messages.at(-1)?.id||latest;
  }
}
async function refresh(){
  const version=++revision;
  const data=await api('list');
  if(version!==revision)return;
  me=data.profile;
  if(!me){select('');edit();return}
  $('editor').hidden=true;
  $('space').hidden=false;
  const current=data.links.find(p=>p.link===active&&p.accepted);
  if(active&&!current)select('');
  const key=JSON.stringify(data);
  if(lastList!==key){draw(data.links);lastList=key}
  if(current&&current.latest>latest){
    const {messages}=await api('read',{link:active});
    if(version!==revision)return;
    if(latest&&messages.length===100&&messages[0].id>latest){
      $('messages').replaceChildren();latest=0;
    }
    showMessages(messages.filter(m=>m.id>latest));
  }
}
$('choose').onclick=()=>$('photo').click();
$('resetPic').onclick=task(()=>{photo='';$('preview').src='/static/medaur.svg'});
$('photo').onchange=task(async()=>{
  const file=$('photo').files[0];
  $('photo').value='';
  if(!file)return;
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>8000000)throw Error('Choose a JPEG, PNG or WebP under 8 MB.');
  const img=await createImageBitmap(file);
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=144;
  const size=Math.min(img.width,img.height);
  canvas.getContext('2d').drawImage(img,(img.width-size)/2,(img.height-size)/2,size,size,0,0,144,144);
  img.close();
  photo=canvas.toDataURL('image/jpeg',.76);
  $('preview').src=photo;
});
$('profile').onsubmit=task(async()=>{
  await api('save',{nickname:$('nickname').value,photo});
  await refresh();notice('Profile saved');
});
$('cancel').onclick=task(refresh);
$('erase').onclick=task(async()=>{
  if(confirm('Delete your social profile, requests and all chats for both participants? Analysis history stays on your device.')){
    await api('erase');await refresh();notice('Social profile deleted');
  }
});
$('copy').onclick=task(async()=>{await navigator.clipboard.writeText(me.code);notice('Friend code copied')});
$('rotate').onclick=task(async()=>{
  if(confirm('Disable your old code? Existing friends and requests stay in place.')){
    await api('rotate');await refresh();
  }
});
$('invite').onsubmit=task(async()=>{
  await api('invite',{code:$('friendCode').value.trim().toLowerCase()});
  $('friendCode').value='';await refresh();notice('Request sent');
});
$('older').onclick=task(async()=>{
  const before=Number($('messages').firstElementChild.dataset.id);
  showMessages((await api('read',{link:active,before})).messages,true);
});
$('compose').onsubmit=task(async()=>{
  const body=$('message').value;
  if(!body.trim())return;
  await api('send',{link:active,body});
  if($('message').value===body)$('message').value='';
  $('message').focus();await refresh();
});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
task(async()=>{await refresh();notice('')})();
setInterval(()=>{
  if(!busy&&!document.hidden&&$('editor').hidden)refresh().catch(e=>notice(e.message));
},5000);

// A restored tab must reauthorize before displaying a previous conversation.
window.addEventListener('pagehide',()=>{document.body.hidden=true});
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()});
