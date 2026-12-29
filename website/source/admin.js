// The host authenticates visitors. Only the previously paired owner may unlock reports.
async function digestText(text){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
async function ownerAccess(id,env){
  if(!id||!env.CARE_OWNER_ID)return false;
  return (await digestText('care-groq-setup-v1/'+id)).slice(0,24)===env.CARE_OWNER_ID;
}
async function registerVisit(req,env){
  const id=req.headers.get('oai-authenticated-user-id');
  if(!id||!env.DB)return;
  const now=Date.now();
  await env.DB.prepare(`INSERT INTO care_members(identity,email,first_seen,last_seen) VALUES(?,?,?,?)
    ON CONFLICT(identity) DO UPDATE SET email=excluded.email,last_seen=excluded.last_seen`)
    .bind(id,(req.headers.get('oai-authenticated-user-email')||'').slice(0,254),now,now).run();
}
async function adminRoute(req,env,path){
  const id=req.headers.get('oai-authenticated-user-id');
  const owner=await ownerAccess(id,env);
  if(!id)return path==='/admin'?Response.redirect(new URL('/signin-with-chatgpt?return_to=%2Fadmin',req.url),302):fail('Sign in first.',401);
  if(path!=='/sharing'&&!owner)return fail('Owner account required.',403);
  if(path==='/admin'&&req.method==='GET'){
    return new Response(assets['/admin.html'][2],{headers:{
      'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store',
      'Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'
    }});
  }
  if(!env.DB)return fail('Storage unavailable.',503);
  if(req.method!=='POST'||req.headers.get('origin')!==new URL(req.url).origin||
     req.headers.get('content-type')!=='application/json')return fail('Use the site form.',403);
  const raw=await req.text();
  if(raw.length>2048)return fail('Request too large.',413);
  let body;
  try{body=JSON.parse(raw)}catch{return fail('Invalid request.',400)}
  if(!body||typeof body!=='object')return fail('Invalid request.',400);
  const sql=(query,...values)=>env.DB.prepare(query).bind(...values);
  const now=Date.now();
  if(path==='/sharing'){
    const member=await sql('SELECT id,email FROM care_members WHERE identity=?',id).first();
    if(!member)return fail('Open the account page and sign in again.',409);
    if(body.action==='remove'){
      await sql('DELETE FROM care_shares WHERE member=? AND digest=?',member.id,String(body.key)).run();
    }else if(body.action==='share'){
      if(body.consent!==true||body.member!==member.id)return fail('Confirm this account before sharing.',400);
      const summary={};
      for(const field of ['alpha','beta','theta','delta','gamma','heart_rate','rmssd','sdnn','mean_eda','scr_per_min','recording_duration_seconds','ecg_score','eda_score']){
        const value=body.summary?.[field];
        if(Number.isFinite(value))summary[field]=value;
      }
      if(!Object.keys(summary).length)return fail('No numeric results available.',400);
      const data=JSON.stringify(summary);
      const result=await sql(`INSERT OR IGNORE INTO care_shares(member,digest,created,summary)
        SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM care_shares WHERE member=?)<100`,
        member.id,await digestText(data),now,data,member.id).run();
      if(!result.meta.changes)return fail('Already shared or 100 shared results reached.',409);
    }else if(body.action!=='list')return fail('Invalid request.',400);
    const list=await sql('SELECT digest,created,summary FROM care_shares WHERE member=? ORDER BY created DESC',member.id).all();
    return reply({member,items:list.results});
  }
  if(!env.CARE_ADMIN_DIGEST)return fail('Admin access is not configured.',503);
  if(path==='/admin/unlock'){
    const attempt=await sql(`INSERT INTO care_unlock(owner,attempts,since) VALUES(?,1,?)
      ON CONFLICT(owner) DO UPDATE SET
      attempts=CASE WHEN since<? THEN 1 ELSE attempts+1 END,
      since=CASE WHEN since<? THEN ? ELSE since END RETURNING attempts`,
      id,now,now-600000,now-600000,now).first();
    if(attempt.attempts>5)return fail('Too many attempts. Try again in 10 minutes.',429);
    if(typeof body.password!=='string'||await digestText(body.password)!==env.CARE_ADMIN_DIGEST)return fail('Incorrect password.',403);
    const token=crypto.randomUUID()+crypto.randomUUID();
    await sql('UPDATE care_unlock SET token=?,expires=?,attempts=0 WHERE owner=?',await digestText(token),now+600000,id).run();
    return reply({token});
  }
  if(!body.token||typeof body.token!=='string')return fail('Unlock required.',403);
  const hash=await digestText(body.token);
  const unlocked=await sql('SELECT expires FROM care_unlock WHERE owner=? AND token=? AND expires>?',id,hash,now).first();
  if(!unlocked)return fail('Unlock again to continue.',403);
  if(body.action==='lock'){
    await sql('UPDATE care_unlock SET token=NULL WHERE owner=? AND token=?',id,hash).run();
    return reply({ok:true});
  }
  if(body.action==='history'){
    const rows=await sql('SELECT created,summary FROM care_shares WHERE member=? ORDER BY created DESC',Number(body.member)).all();
    return reply({items:rows.results});
  }
  const offset=Number.isSafeInteger(body.offset)&&body.offset>=0?body.offset:0;
  const totals=await env.DB.prepare('SELECT COUNT(*) AS members,(SELECT COUNT(*) FROM care_shares) AS shared FROM care_members').first();
  const list=await sql(`SELECT id,email,first_seen,last_seen,(SELECT COUNT(*) FROM care_shares WHERE member=id) AS shares
    FROM care_members ORDER BY id DESC LIMIT 25 OFFSET ?`,offset).all();
  return reply({totals,items:list.results});
}
