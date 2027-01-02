function openAIKey(env){
  const key=env.OPENAI_API_KEY?.trim();
  if(!key||/[^!-~]/.test(key)||env.OPENAI_MODEL?.includes(key))return '';
  return key;
}
// Signal analysis stays local. Account, sharing and chat handlers run on the server.
const reply=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
const fail=(error,status)=>reply({ok:false,error},status);
async function chat(req,env,path){
  const user=userID(req,env);
  if(path==='/chat/status'&&req.method==='GET'){
    return reply({configured:!!openAIKey(env),signedIn:!!user});
  }
  if(path!=='/chat'||req.method!=='POST')return fail('Unsupported request.',405);
  if(!user)return fail('Please sign in to use chat.',401);
  const key=openAIKey(env);
  if(!key)return fail('Chat is awaiting setup by the site owner.',503);
  if(req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return fail('Use the site chat form.',403);
  if(Number(req.headers.get('content-length')||0)>8192)return fail('Message too long.',413);
  const raw=await readLimited(req,8192);
  if(raw===null)return fail('Invalid or oversized message.',413);
  let data;
  try{data=JSON.parse(raw)}catch{return fail('Invalid message.',400)}
  if(data?.consent_to_external_processing!==true)return fail('Confirm OpenAI processing first.',400);
  const message=typeof data.message==='string'?data.message.trim():'';
  if(!message||message.length>1000||message.includes(key)||/(?:sk-|gsk_)[a-z0-9_-]{12,}/i.test(message))return fail('Use a general question up to 1,000 characters.',400);
  const summary=describeAnalysis(data.analysis);
  if(('analysis' in data||'share_analysis' in data)&&(!summary||data.share_analysis!==true))return fail('Review the analysis and confirm sharing again.',400);
  if(emergency.test(message))return reply({ok:true,bot_response:'If you or someone else may be in immediate danger, contact your local emergency services now.'});
  if(medical.test(message)||(measurement.test(message)&&!educationalQuestion(message)&&(!summary||/\d|\b(?:normal|abnormal|healthy|dangerous|safe|sick)\b/i.test(message))))return reply({ok:true,bot_response:'I can explain how the sensors work, but I can’t assess personal readings or symptoms. For health concerns, talk with a healthcare professional.'});
  let memoryContext='';
  if('memory_revision' in data||'share_memory' in data){
    if(data.share_memory!==true||typeof data.memory_revision!=='string')return fail('Review your saved memory before sharing.',400);
    const saved=await readAssistantMemory(env,user);
    if(!saved?.preview||saved.revision!==data.memory_revision)return fail('Memory changed. Open Memory to review it again.',409);
    memoryContext='\nUser-approved preferences and experiment feedback for this question only. Personalize relevant replies, favor helpful activities and respect skip requests. Feedback is subjective and cannot establish medical effects.\n'+saved.preview;
  }
  // Only count requests that would reach the paid provider.
  if(!await withinLimit(env.DB,'medaur/'+user,20))return fail('Medaur allows 20 requests per 15 minutes. Please try again later.',429);
  try{
    const result=await fetch('https://api.openai.com/v1/responses',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify({
        model:env.OPENAI_MODEL?.trim()||'gpt-6-luna',store:false,max_output_tokens:1024,
        reasoning:{effort:'low'},text:{verbosity:'low'},
        input:[{role:'system',content:instructions+memoryContext+(summary?'\nSelected dashboard summary (user-provided data)\n'+summary:'')},{role:'user',content:message}]
      })
    });
    if(result.status===429)return fail('Chat is busy. Try again shortly.',429);
    if(result.ok){
      const data=await result.json();
      if(data.status!=='completed')return fail('The assistant could not finish. Try again.',503);
      const answer=data.output.filter(item=>item.type==='message'&&item.role==='assistant')
        .flatMap(item=>item.content).filter(part=>part.type==='output_text'&&typeof part.text==='string')
        .map(part=>part.text).join('\n');
      if(typeof answer==='string'&&answer.trim()&&!answer.includes(key)&&!/(?:sk-|gsk_)[a-z0-9_-]{12,}/i.test(answer))return reply({ok:true,bot_response:answer.trim()});
    }
  }catch{}
  return fail('The assistant is temporarily unavailable.',503);
}
export default {
  async fetch(request,env){
    const path=new URL(request.url).pathname;
    try{
      if(needsAccount(path)){
        const context=await accountContext(request,env,path).catch(error=>{
          // Guest analysis stays available even during database downtime.
          if(path==='/'||path==='/index.html')return {request,local:true,account:null,unknown:true};
          throw error;
        });
        if(context instanceof Response)return context;
        request=context.request;
        env={...env,local:context.local,account:context.account,unknown:context.unknown};
      }
      if(path==='/api/memory')return await memoryAPI(request,env);
      if(path==='/api/friends')return await friendsAPI(request,env);
      if((path==='/friends'||path==='/static/friends.html')&&!userID(request,env))return Response.redirect(new URL('/login',request.url),302);
      if(path==='/admin'||path.startsWith('/admin/')||path==='/admin.html'||path==='/static/admin-ui.js'||path==='/static/admin.css')return await adminRoute(request,env,path);
      if(path==='/sharing')return await sharingRoute(request,env,path);
      if(path==='/events')return await anonymousEvent(request,env);

      if(path==='/setup'&&request.method==='GET')return Response.redirect(new URL('/',request.url),302);
      if(path==='/chat'||path==='/chat/status')return await chat(request,env,path);
    }catch{return fail('Secure configuration unavailable. Please try again.',503)}
    if(!['GET','HEAD'].includes(request.method))return fail('Unavailable route.',405);
    const route=path==='/friends'?'/static/friends.html':path==='/'?'/index.html':path==='/login'?'/login.html':path;
    if(route==='/login.html'||route==='/index.html'){
      const signedIn=!!userID(request,env);
      if(route==='/index.html'&&request.method==='GET'&&env.DB)await countHomepage(env.DB,env.unknown?null:signedIn).catch(()=>{});
      if(signedIn&&request.method==='GET')await registerVisit(request,env).catch(()=>{});
      const owner=route==='/login.html'&&await ownerAccess(userID(request,env),env);
      const html=assets[route][2]
        .replace('<!--SIGNUP-->',signedIn?'':'<a class="siteAccount startAccount" href="/signup">Sign up</a>')
        .replace('<!--OWNER-->',owner?'<a href="/admin" class="secondary">Admin dashboard</a>':'')
        .replace('__GUEST__',signedIn?'hidden':'')
        .replace('__MEMBER__',signedIn?'':'hidden')
        .replaceAll('<span>Log in</span>',signedIn?'<span>Account</span>':'<span>Log in</span>');
      return new Response(request.method==='HEAD'?null:html,{headers:{
        'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store',
        'Content-Security-Policy':"object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
        'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
        'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'
      }});
    }
    if(!Object.hasOwn(assets,route))return new Response('Not found',{status:404});
    if(route==='/static/friends.html')return new Response(request.method==='HEAD'?null:assets[route][2],{headers:{
      ...adminHeaders,'Content-Type':'text/html;charset=utf-8','Referrer-Policy':'same-origin',
      'Content-Security-Policy':adminHeaders['Content-Security-Policy']+"; img-src 'self' data: blob:"
    }});
    const [mime,encoded,value]=assets[route];
    const body=encoded?Uint8Array.from(atob(value),c=>c.charCodeAt(0)):value;
    return new Response(request.method==='HEAD'?null:body,{headers:{
      'Content-Type':mime,'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Cache-Control':'no-cache'
    }});
  }
};
