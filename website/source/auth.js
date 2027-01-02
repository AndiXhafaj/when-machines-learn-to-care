// The first privileged enrollment permanently switches account resolution to app sessions.
const sessionName='__Host-care',pairName='__Host-care-pair';
const randomKey=()=>crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');
const getCookie=(r,name)=>(r.headers.get('cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1);
const cookieLine=(name,value,ttl)=>name+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+ttl;
const forbidden=()=>new Response('Not authorized',{status:403,headers:adminHeaders});
function needsAccount(path){
  return ['/','/index.html','/login','/signup','/login.html','/account.html','/owner-setup','/account','/api/memory','/api/friends','/static/friends.html','/friends','/sharing','/setup','/chat','/chat/status','/static/admin-ui.js','/static/admin.css'].includes(path)||path.startsWith('/admin');
}
function userID(req,env){
  return env.local?env.account?.identity:req.headers.get('oai-authenticated-user-id');
}
function accountPage(mode,name='',pair='',setCookie='',previous=false){
  const html=assets['/account.html'][2].replace('<!--PREVIOUS-->',previous?'<a class="secondary" href="/login?previous=1">Use my previous account</a>':'').replace('__MODE__',mode).replace('__NAME__',name).replace('__PAIR__',pair);
  return new Response(html,{headers:{...adminHeaders,'Content-Type':'text/html;charset=utf-8','Referrer-Policy':'same-origin',...(setCookie?{'Set-Cookie':setCookie}:{})}});
}
async function accountContext(request,env,path){
  const db=env.DB;
  const enrolled=!!(await db.prepare('SELECT id FROM care_members WHERE is_admin=1').first());
  const token=getCookie(request,sessionName);
  const account=token?await db.prepare(`SELECT m.id,m.identity,m.is_admin,m.username,m.epoch FROM care_sessions s
    JOIN care_members m ON m.id=s.member AND s.epoch=m.epoch
    WHERE s.token=? AND s.expires>? AND m.disabled=0`).bind(await digestText(token),Date.now()).first():null;
  // New accounts can use their own sessions before the owner completes migration.
  const local=enrolled||!!account;
  const get=['GET','HEAD'].includes(request.method);
  if(path==='/owner-setup'){
    if(local)return forbidden();
    const prev=getCookie(request,pairName);
    const key=/^[a-f0-9]{64}$/.test(prev||'')?prev:randomKey();
    const id=await digestText('owner/'+key);
    const approved=id===env.CARE_BOOTSTRAP_ID;
    if(get)return accountPage(approved?'owner':'pair','',id,cookieLine(pairName,key,86400));
    if(!approved)return forbidden();
    return accountAction(request,env,null,true);
  }
  if(path==='/account.html')return new Response('Not found',{status:404});
  if(path==='/account')return accountAction(request,env,account,false);
  const signup=path==='/signup';
  if(signup||path==='/login'||path==='/login.html'){
    if(!get)return fail('Method not allowed',405);
    const legacy=!local&&(request.headers.get('oai-authenticated-user-id')||
      new URL(request.url).searchParams.get('previous')==='1');
    if(!legacy||signup){
      if(account&&request.method==='GET')await registerVisit(request,{...env,local,account});
      return accountPage(account?(account.is_admin?'admin':'member'):signup?'signup':'login',account?.username,'','',!local);
    }
  }
  if(local){
    if((path.startsWith('/admin')||path.startsWith('/static/admin')||path==='/setup')&&!account?.is_admin)return forbidden();

  }
  return {request,local,account};
}
// Bound memory even when the sender omits Content-Length. Limit bytes before decoding.
async function readLimited(req,limit){
  const reader=req.body?.getReader();
  if(!reader)return '';
  const bytes=new Uint8Array(limit);
  let size=0;
  try{
    if(Number(req.headers.get('content-length'))>limit)return null;
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      if(value.byteLength>limit-size)return null;
      bytes.set(value,size);
      size+=value.byteLength;
    }
    return new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size));
  }catch{return null}
  finally{reader.cancel().catch(()=>{});reader.releaseLock()}
}
async function formDataJSON(req){
  if(req.method!=='POST'||req.headers.get('origin')!==new URL(req.url).origin||
     req.headers.get('content-type')!=='application/json'||req.headers.get('x-care-form')!=='1'||
     Number(req.headers.get('content-length'))>2048)return null;
  const body=await readLimited(req,2048);
  if(body===null)return null;
  try{return JSON.parse(body)}catch{return null}
}
async function withinLimit(db,key,max){
  const now=Date.now();
  const row=await db.prepare(`INSERT INTO care_limits(bucket,attempts,expires) VALUES(?,1,?)
    ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN expires<=? THEN 1 ELSE attempts+1 END,
    expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING attempts`)
    .bind(await digestText(key),now+900000,now,now).first();
  return row.attempts<=max;
}
async function accountAction(req,env,account,owner){
  const body=await formDataJSON(req);
  if(!body)return forbidden();
  const db=env.DB,sql=(q,...a)=>db.prepare(q).bind(...a);
  const action=owner?'owner':body.action;
  const clear=()=>Response.json({ok:true},{headers:{...adminHeaders,'Set-Cookie':cookieLine(sessionName,'',0)}});
  if(action==='logoutAll'){
    if(!account)return forbidden();
    await db.batch([
      sql('UPDATE care_members SET epoch=epoch+1 WHERE id=? AND epoch=?',account.id,account.epoch),
      sql('DELETE FROM care_sessions WHERE member=? AND epoch<=?',account.id,account.epoch)
    ]);
    return clear();
  }
  if(action==='logout'){
    await sql('DELETE FROM care_sessions WHERE token=?',await digestText(getCookie(req,sessionName)||'')).run();
    return clear();
  }
  if(!owner&&!['signup','login','change','redeem'].includes(action))return fail('Unknown action.',400);
  if(action==='change'&&!account)return forbidden();
  const name=action==='change'?account.username:typeof body.username==='string'?body.username.trim():'';
  const valid=x=>typeof x==='string'&&[...x].length>=12&&new TextEncoder().encode(x).length<=72&&!x.includes('\0');
  if(!/^[a-zA-Z0-9_]{3,32}$/.test(name)||!valid(body.password)||action==='change'&&!valid(body.current))
    return fail('Use 3–32 letters, digits or underscores and a password of at least 12 characters (72 bytes maximum).',400);
  const ip=req.headers.get('cf-connecting-ip');
  const limited=()=>fail('Too many attempts. Try again in 15 minutes.',429);
  if(!owner){
    if(!await withinLimit(db,'all',300)||ip&&!await withinLimit(db,'network/'+ip,50))return limited();
    if(action==='signup'&&!await withinLimit(db,'signup/'+(ip||'site'),10))return limited();
    if(['login','change'].includes(action)&&!await withinLimit(db,'login/'+name.toLowerCase(),8))return limited();
  }
  const now=Date.now();
  await db.batch([sql('DELETE FROM care_limits WHERE expires<=?',now),sql('DELETE FROM care_sessions WHERE expires<=?',now)]);
  const hash=()=>careBcrypt.hashSync(body.password,10);
  const invalid=()=>fail('Credentials are incorrect or this account is unavailable.',401);
  let member;
  if(action==='login'||action==='change'){
    const row=await sql('SELECT id,passhash,epoch,disabled FROM care_members WHERE username=?',name).first();
    if(!row){hash();return invalid()}
    if(!careBcrypt.compareSync(action==='change'?body.current:body.password,row.passhash)||row.disabled)return invalid();
    if(action==='change'){
      const result=await sql(`UPDATE care_members SET passhash=?,epoch=epoch+1,code_hash=NULL,code_until=NULL
        WHERE id=? AND epoch=? AND disabled=0`,hash(),account.id,account.epoch).run();
      return result.meta.changes?clear():invalid();
    }
    member=await sql('UPDATE care_members SET last_login=? WHERE id=? AND epoch=? AND disabled=0 RETURNING id,epoch',now,row.id,row.epoch).first();
    if(!member)return invalid();
    await sql('DELETE FROM care_limits WHERE bucket=?',await digestText('login/'+name.toLowerCase())).run();
  }else if(action==='signup'){
    member=await sql(`INSERT OR IGNORE INTO care_members(identity,email,first_seen,last_seen,username,passhash,signup,last_login)
      VALUES(?,'',?,?,?,?,?,?) RETURNING id,epoch`,'local-'+crypto.randomUUID(),now,now,name,hash(),now,now).first();
  }else if(owner){
    // Match the existing privately paired owner, never a client-supplied identity.
    // Some early members opened Friends directly before visit tracking existed.
    await sql(`INSERT OR IGNORE INTO care_members(identity,email,first_seen,last_seen)
      SELECT account,'',?,? FROM social_profiles`,now,now).run();
    const rows=await db.prepare('SELECT identity FROM care_members WHERE username IS NULL').all();
    let identity;
    for(const row of rows.results)if(await ownerAccess(row.identity,env)){identity=row.identity;break}
    if(!identity)return fail('Open the existing owner account page once before linking.',409);
    member=await sql(`UPDATE OR IGNORE care_members SET username=?,passhash=?,signup=?,last_login=?,is_admin=1,epoch=epoch+1
      WHERE identity=? AND username IS NULL AND NOT EXISTS(SELECT 1 FROM care_members WHERE is_admin=1) RETURNING id,epoch`,
      name,hash(),now,now,identity).first();
  }else{
    const code=typeof body.code==='string'?body.code.trim():'';
    if(!/^[a-f0-9]{32}$/.test(code))return invalid();
    const digest=await digestText(code);
    member=await sql(`UPDATE OR IGNORE care_members SET username=coalesce(username,?),passhash=?,signup=coalesce(signup,?),
      last_login=?,epoch=epoch+1,code_hash=NULL,code_until=NULL
      WHERE code_hash=? AND code_until>? AND disabled=0 AND is_admin=0 AND (username IS NULL OR username=?) RETURNING id,epoch`,
      name,hash(),now,now,digest,Date.now(),name).first();
    if(!member)return fail('Check the code and username. The code may have expired or the name may be taken.',400);
  }
  if(!member)return fail('This username is unavailable.',409);
  const token=randomKey();
  await sql('INSERT INTO care_sessions(token,member,epoch,expires) VALUES(?,?,?,?)',await digestText(token),member.id,member.epoch,now+43200000).run();
  return Response.json({ok:true},{headers:{...adminHeaders,'Set-Cookie':cookieLine(sessionName,token,43200)}});
}
async function manageAccount(req,env){
  if(!env.local||!env.account?.is_admin)return forbidden();
  const data=await formDataJSON(req);
  if(!Number.isSafeInteger(data?.id)||!['disable','enable','issue'].includes(data.action))return forbidden();
  const issue=data.action==='issue',code=crypto.randomUUID().replaceAll('-','');
  const row=await (issue?env.DB.prepare(`UPDATE care_members SET code_hash=?,code_until=?
    WHERE id=? AND is_admin=0 AND disabled=0 RETURNING id`).bind(await digestText(code),Date.now()+900000,data.id)
    :env.DB.prepare(`UPDATE care_members SET disabled=?,epoch=epoch+1,code_hash=NULL,code_until=NULL
    WHERE id=? AND is_admin=0 RETURNING id`).bind(data.action==='disable'?1:0,data.id)).first();
  if(!row)return fail('Account unavailable.',409);
  return reply(issue?{code}:{ok:true});
}
