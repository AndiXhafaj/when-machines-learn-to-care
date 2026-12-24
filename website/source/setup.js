// The public pairing ID conveys no authority. Only a site administrator can
// provision the approved ID and vault secret in Sites production settings.
const utf8=new TextEncoder();
async function setupID(user){
  const hash=await crypto.subtle.digest('SHA-256',utf8.encode('care-groq-setup-v1/'+user));
  return Array.from(new Uint8Array(hash).slice(0,12),n=>n.toString(16).padStart(2,'0')).join('');
}
async function vault(env,plain,sealed){
  const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const key=await crypto.subtle.importKey('raw',bytes(env.CARE_VAULT_KEY),'AES-GCM',false,['encrypt','decrypt']);
  const iv=sealed?bytes(sealed.split('.')[0]):crypto.getRandomValues(new Uint8Array(12));
  const params={name:'AES-GCM',iv,additionalData:utf8.encode('care-groq-v1/'+env.CARE_OWNER_ID)};
  if(sealed)return new TextDecoder().decode(await crypto.subtle.decrypt(params,key,bytes(sealed.split('.')[1])));
  const cipher=await crypto.subtle.encrypt(params,key,utf8.encode(plain));
  return btoa(String.fromCharCode(...iv))+'.'+btoa(String.fromCharCode(...new Uint8Array(cipher)));
}
async function storedKey(env,read){
  if(env.GROQ_API_KEY?.trim())return read?{key:env.GROQ_API_KEY.trim()}:true;
  if(!env.DB||!env.CARE_OWNER_ID||!env.CARE_VAULT_KEY)return null;
  const row=await env.DB.prepare('SELECT sealed FROM groq_config WHERE id=1').first();
  if(!row||!read)return !!row;
  const saved=await vault(env,null,row.sealed);
  return saved.startsWith('{')?JSON.parse(saved):{key:saved};
}
// A no-referrer policy forces Origin: null on HTML form POSTs. Keep the
// origin for same-site setup submissions and suppress it for external links.
function setupPage(body,status=200){
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Groq setup · When Machines Learn to Care</title>
<style>*{box-sizing:border-box}body{background:#060f1e;color:#ebf5ff;font:16px/1.55 system-ui;margin:0;padding:10vh 16px}main{max-width:530px;margin:auto;padding:clamp(18px,5vw,36px);background:#0c1d31;border:1px solid #25425e;border-radius:20px}h1{letter-spacing:-.04em;margin:10px 0}p{color:#b8cde0}small,a{color:#75ebdd}small{letter-spacing:.12em}code,input{display:block;width:100%;border:1px solid #3c627e;background:#061323;color:#beecff;padding:12px;border-radius:9px;margin:8px 0 16px;overflow-wrap:anywhere;font-size:16px}button,.go{display:inline-block;background:#62e6d4;color:#031b23;font:600 16px system-ui;border:0;border-radius:10px;padding:12px 18px;cursor:pointer;text-decoration:none}footer{margin-top:32px}</style>
<main><small>KRESHNIK · BITALINO ASSISTANT</small><h1>Groq setup</h1>${body}<footer><a href="/#analyze">Back to analysis</a></footer></main></html>`,{status,headers:{
    'Content-Type':'text/html;charset=UTF-8','Cache-Control':'private, no-store','Referrer-Policy':'same-origin',
    'X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
  }});
}
async function setup(req,env){
  const user=req.headers.get('oai-authenticated-user-id');
  const deny=()=>setupPage('<p>Only the approved owner account can change this setting.</p>',403);
  if(!user)return req.method==='GET'?setupPage('<p>Sign in with the ChatGPT account you use to manage this site.</p><a class="go" href="/signin-with-chatgpt?return_to=%2Fsetup" target="_top">Sign in with ChatGPT</a>'):deny();
  const id=await setupID(user);
  if(!env.CARE_OWNER_ID&&req.method==='GET')return setupPage('<p>To connect this account, send only this setup ID to Codex in the original site owner conversation.</p><strong>Setup ID</strong><code>'+id+'</code><p>This ID cannot unlock setup on its own. Keep your Groq API key private. After approval, open this page again.</p><a href="/setup">Check approval</a>');
  if(id!==env.CARE_OWNER_ID)return deny();
  if(env.GROQ_API_KEY?.trim())return setupPage('<p>Groq is managed by a production environment variable.</p>');
  if(!env.CARE_VAULT_KEY||!env.DB)return setupPage('<p>Secure storage is unavailable.</p>',503);
  if(req.method==='GET'){
    const active=await storedKey(env,false);
    return setupPage('<strong>'+(active?'Connected':'Ready to connect')+'</strong><p>Create a new key in the <a href="https://console.groq.com/keys" target="_blank" rel="noreferrer">Groq Console</a>. Verification sends a short test message to Groq and uses a few tokens. The server saves the key encrypted only after a reply. Signed-in visitors can use your Groq quota. Set provider limits first.</p><form method="post" action="/setup" autocomplete="off"><label>New Groq API key<input name="key" type="password" autocomplete="new-password" required maxlength="256" spellcheck="false"></label><button>Verify and '+(active?'replace':'activate')+'</button></form>'+(active?'<form action="/setup" method="post"><p>Disconnecting removes the saved key from this site. Revoke it separately in Groq.</p><button name="remove" value="yes">Disconnect Groq</button></form>':''));
  }
  if(req.method==='POST'&&req.headers.get('origin')==='null')return setupPage('<p>The browser hid the form origin, so this change was blocked. Reopen setup in a regular browser tab and try again.</p><a href="/setup">Reopen setup</a>',403);
  if(req.method!=='POST'||req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('content-type')?.split(';')[0]!=='application/x-www-form-urlencoded'||Number(req.headers.get('content-length'))>1024)return deny();
  const form=new URLSearchParams(await req.text());
  if(form.get('remove')==='yes'){
    await env.DB.prepare('DELETE FROM groq_config WHERE id=1').run();
  }else{
    const candidate=form.get('key')?.trim();
    const invalid=(reason,status=400)=>setupPage('<p>'+reason+'</p><p>Nothing was changed.</p><a href="/setup">Try again</a>',status);
    if(!candidate||!/^gsk_[a-zA-Z0-9_-]{20,240}$/.test(candidate))
      return invalid('Paste the complete Groq secret key from the creation screen, without quotes or a Bearer prefix.');
    let selected;
    try{
      const options=await availableChatModels(env,candidate);
      if(!options.models.length)return invalid('Groq listed no compatible chat models. Check the model permissions for this project in Groq Console.');
      const {result:check,model}=await groqRequest(env,candidate,[{role:'user',content:'Reply OK.'}],128,options.models);
      selected=model;
      if(!check.ok){
        const reason={
          401:'Groq rejected the credentials (401). Copy a new, active key from the Groq Console.',
          402:'Groq requires available credit (402). Check billing in the Groq Console.',
          403:'Access was denied (403). Check Groq project permissions and model access.',
          404:options.listed?'Groq listed models, but chat returned 404. Check chat access for this project.':'Both the model list and chat were unavailable. Chat returned 404. This may be a hosting or routing issue.',
          429:'Groq is rate limited (429). Check your quota or try again later.'
        }[check.status];
        return invalid(reason||'The chat test failed (HTTP '+check.status+'). Check Groq service availability.',check.status===429?429:400);
      }
      const answer=(await check.json())?.choices?.[0]?.message?.content;
      if(typeof answer!=='string'||!answer.trim())return invalid('Groq returned no text. Please retry.',502);
    }catch{return invalid('The server could not complete the Groq request. Please retry shortly.',502)}
    await env.DB.prepare('INSERT OR REPLACE INTO groq_config (id,sealed) VALUES (1,?)').bind(await vault(env,JSON.stringify({key:candidate,model:selected}))).run();
  }
  return new Response(null,{status:303,headers:{Location:'/setup','Cache-Control':'no-store'}});
}

const preferred=['llama-3.3-70b-versatile','llama-3.1-8b-instant','openai/gpt-oss-20b','openai/gpt-oss-120b','qwen/qwen3-32b'];
const groqBase='https://api.groq.com/openai/v1';
async function availableChatModels(env,key){
  if(env.GROQ_MODEL)return {models:[env.GROQ_MODEL]};
  // Some restricted keys allow chat without catalog access.
  const fallback={models:preferred.slice(2).concat(preferred.slice(0,2))};
  try{
    const response=await fetch(groqBase+'/models',{headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!response.ok)return fallback;
    const {data}=await response.json();
    if(!Array.isArray(data))return fallback;
    const names=data.filter(m=>m?.active!==false).map(m=>m?.id).filter(id=>
      typeof id==='string'&&/^[a-z0-9._:/-]{1,128}$/i.test(id)
      &&!/(guard|safety|whisper|speech|tts|embed|moderation|compound|transcri|audio|orpheus|rerank|prompt-shield)/i.test(id)
      &&/(instruct|chat|gpt-oss|llama|qwen|kimi|gemma|mistral|deepseek|nemotron|glm-|granite)/i.test(id));
    const models=[...new Set([...preferred.filter(id=>names.includes(id)),...names])];
    return {listed:true,models:models.slice(0,6)};
  }catch{return fallback}
}

// Use the model that passed activation for subsequent chat requests.
async function groqRequest(env,key,messages,limit,models){
  for(const model of models){
    const reasoning=/gpt-oss/i.test(model);
    const result=await fetch(groqBase+'/chat/completions',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
      body:JSON.stringify({model,max_completion_tokens:reasoning?limit+256:limit,
        ...(reasoning?{reasoning_effort:'low'}:{}),temperature:0.4,messages})
    });
    if(model===models.at(-1)||![400,403,404].includes(result.status))return {result,model};
    const code=(await result.clone().json().catch(()=>null))?.error?.code;
    if(result.status!==404&&!['model_decommissioned','model_not_found','model_permission_blocked_org','model_permission_blocked_project'].includes(code))return {result,model};
    await result.body?.cancel();
  }
}
