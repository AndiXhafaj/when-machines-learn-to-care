'use strict';
const $=id=>document.getElementById(id);
const {mode,name}=document.querySelector('main').dataset;
const signed=['member','admin'].includes(mode);
const rules='Use 3–32 letters, numbers or underscores and at least 12 password characters (up to 72 bytes).';
const screens={
 pair:['Private setup','Send only this request ID to the site owner’s original Codex conversation. After approval, return in this browser within 24 hours.'],
 owner:['Set up admin','This links your existing owner account. '+rules],
 login:['Welcome back','Log in for friends, shared results and Medaur. No recording required.'],
 signup:['Create account',rules+' No recording required. Already have a profile? Use your previous account or a link code.'],
 redeem:['Use a private code','Ask the owner for a code. Enter your existing username for a reset or choose one when linking. '+rules],
 change:['Hi, '+name,'Change your password below. This signs you out everywhere.']
};
let action;
function render(next){
 action=next;
 const [title,hint]=screens[next];
 $('title').textContent=title;
 $('hint').textContent=hint;
 $('notice').textContent='';
 $('member').hidden=!signed;
 $('dashboard').hidden=mode!=='admin';
 $('pair').hidden=next!=='pair';
 $('credentials').hidden=next==='pair';
 $('choices').hidden=!['login','signup'].includes(mode);
 for(const b of $('choices').children)b.hidden=b.id===next;
 $('credentials').reset();
 for(const [field,show] of [['current',signed],['code',next==='redeem'],['username',!signed]]){
   $(field).disabled=!show;
   $(field).parentElement.hidden=!show;
 }
 $('label').textContent=next==='login'?'Password':'New password';
 $('password').autocomplete=next==='login'?'current-password':'new-password';
 $('submit').textContent={change:'Change password',owner:'Activate admin',redeem:'Save and log in',signup:'Create account',login:'Log in'}[next]||'';
}
async function submit(kind){
 $('notice').textContent='Working…';
 const payload={action:kind};
 if(!['logout','logoutAll'].includes(kind))for(const id of ['username','current','code','password'])if(!$(id).disabled)payload[id]=$(id).value;
 for(const b of document.querySelectorAll('button'))b.disabled=true;
 try{
   const res=await fetch(mode==='owner'?'/owner-setup':'/account',{method:'POST',headers:{'Content-Type':'application/json','X-Care-Form':'1'},body:JSON.stringify(payload)});
   const result=await res.json();
   if(!res.ok){$('notice').textContent=result.error||'Please try again.';return}
   location.replace(kind==='owner'?'/admin':'/login');
 }catch{$('notice').textContent='Unable to confirm. Reload the page and try again.'}
 finally{
   for(const id of ['current','password','code'])$(id).value='';
   for(const b of document.querySelectorAll('button'))b.disabled=false;
 }
}
$('credentials').onsubmit=e=>{e.preventDefault();submit(action)};
$('logout').onclick=()=>submit('logout');
$('logoutAll').onclick=()=>{
 if(confirm('End all sessions for this username, including this device? Local analysis history stays on each device.'))submit('logoutAll');
};
for(const b of $('choices').children)b.onclick=()=>render(b.id);
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
render(signed?'change':mode);
