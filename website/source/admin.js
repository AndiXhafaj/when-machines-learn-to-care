// Only the paired account can read dashboard data.
async function digestText(text){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
async function ownerAccess(id,env){
  if(!id||!env.CARE_OWNER_ID)return false;
  return (await digestText('care-groq-setup-v1/'+id)).slice(0,24)===env.CARE_OWNER_ID;
}
const DAY=86400000;
const eventKinds=['demo','analysis','format','duplicate','rate','size','unreadable','engine','processing','mixed'];
async function countEvent(db,event,day=Math.floor(Date.now()/DAY)){
  await db.prepare(`INSERT INTO care_counters(event,started_day,total) VALUES(?,?,1)
    ON CONFLICT(event) DO UPDATE SET total=total+1`).bind(event,day).run();
}
// Record both counters atomically. A null identity state means the session lookup failed.
async function countHomepage(db,signedIn){
  if(signedIn===null)return countEvent(db,'visit');
  const day=Math.floor(Date.now()/DAY);
  await db.prepare(`INSERT INTO care_counters(event,started_day,total)
    VALUES('visit',?,1),('guest_visit',?,?)
    ON CONFLICT(event) DO UPDATE SET total=care_counters.total+excluded.total`)
    .bind(day,day,signedIn?0:1).run();
}
async function anonymousEvent(req,env){
  if(req.method!=='POST'||req.headers.get('origin')!==new URL(req.url).origin||
     req.headers.get('content-type')?.split(';')[0]!=='text/plain'||Number(req.headers.get('content-length'))>32)
    return fail('Invalid event',400);
  const event=await readLimited(req,32);
  if(!eventKinds.includes(event)&&!['app_install','app_open_first'].includes(event))return fail('Invalid event',400);
  await countEvent(env.DB,event);
  return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
}
async function registerVisit(req,env){
  const id=userID(req,env);
  if(!id||!env.DB)return;
  const now=Date.now(),day=Math.floor(now/DAY);
  const upsert=env.DB.prepare(`INSERT INTO care_members(identity,email,first_seen,last_seen) VALUES(?,?,?,?)
    ON CONFLICT(identity) DO UPDATE SET email=coalesce(nullif(excluded.email,''),email),
    last_seen=max(last_seen,excluded.last_seen)`)
    .bind(id,(env.local?'':req.headers.get('oai-authenticated-user-email')||'').slice(0,254),now,now);
  const mark=env.DB.prepare('INSERT OR IGNORE INTO care_activity(day,member) SELECT ?,id FROM care_members WHERE identity=?').bind(day,id);
  const prune=env.DB.prepare('DELETE FROM care_activity WHERE day<?').bind(day-29);
  await env.DB.batch([upsert,mark,prune]);
}
const adminHeaders={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
 'Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'"};
async function adminRoute(req,env,path){
  const id=userID(req,env);
  if(!await ownerAccess(id,env))return new Response('Not authorized',{status:403,headers:adminHeaders});
  if(path==='/admin'||path==='/admin/'||path==='/static/admin-ui.js'||path==='/static/admin.css'){
    if(req.method!=='GET'&&req.method!=='HEAD')return fail('Method not allowed',405);
    const [mime,,body]=assets[path.startsWith('/static/')?path:'/admin.html'];
    return new Response(req.method==='HEAD'?null:body,{headers:{...adminHeaders,'Content-Type':mime}});
  }
  if(path==='/admin/accounts')return manageAccount(req,env);
  if(path!=='/admin/data')return fail('Not found',404);
  if(req.method!=='POST'||req.headers.get('origin')!==new URL(req.url).origin||
     req.headers.get('content-type')?.split(';')[0]!=='application/json')return fail('Use the dashboard.',403);
  if(!env.DB)return fail('Storage unavailable.',503);
  const raw=await readLimited(req,1024);
  if(raw===null)return fail('Invalid filters',400);
  let filter;
  try{filter=JSON.parse(raw)}catch{return fail('Invalid filters',400)}
  if(!filter||typeof filter!=='object'||Array.isArray(filter)||Object.keys(filter).some(k=>!['q','sort','dir','page'].includes(k)))return fail('Invalid filters',400);
  const {q='',sort='last_login',dir='desc',page=1}=filter;
  if(typeof q!=='string'||q.length>254||!['username','signup','last_login','status'].includes(sort)||
     !['asc','desc'].includes(dir)||!Number.isSafeInteger(page)||page<1)return fail('Invalid filters',400);
  const sql=(s,...args)=>env.DB.prepare(s).bind(...args);
  const today=Math.floor(Date.now()/DAY),start=today-29,week=(today-6)*DAY,term=q.trim();
  const totals=await sql(`SELECT count(*) AS users,min(first_seen) AS earliest,
    count(CASE WHEN first_seen>=? THEN 1 END) AS fresh,
    count(CASE WHEN last_seen>=? THEN 1 END) AS active,
    count(CASE WHEN CAST(first_seen/86400000 AS INTEGER)<CAST(last_seen/86400000 AS INTEGER) THEN 1 END) AS returning_users,
    (SELECT count(*) FROM care_shares) AS shared,
    count(CASE WHEN instr(lower(coalesce(username,email)),lower(?))>0 THEN 1 END) AS matches FROM care_members`,week,week,term).first();
  const pages=Math.max(1,Math.ceil(totals.matches/20)),current=Math.min(page,pages);
  const {results:items}=await sql(`SELECT id,username,CASE WHEN username IS NULL THEN email END AS legacy,
    signup,last_login,CASE WHEN disabled THEN 'Disabled' WHEN is_admin THEN 'Admin'
    WHEN username IS NULL THEN 'Unlinked' ELSE 'Active' END AS status FROM care_members
    WHERE instr(lower(coalesce(username,email)),lower(?))>0 ORDER BY ${sort==='username'?'coalesce(username,email) COLLATE NOCASE':sort} ${dir}, id ASC LIMIT 20 OFFSET ?`,term,(current-1)*20).all();
  const {results:daily}=await sql(`SELECT CAST(first_seen/86400000 AS INTEGER) AS day,count(*) AS n
    FROM care_members WHERE first_seen>=? GROUP BY 1`,start*DAY).all();
  const {results:visits}=await sql('SELECT day,count(*) AS n FROM care_activity WHERE day>=? GROUP BY day',start).all();
  const {results:counts}=await sql('SELECT event,total,started_day FROM care_counters').all();
  const since=counts.length?Math.min(...counts.map(row=>row.started_day)):null;
  const activeSince=Math.min(since??Infinity,...visits.map(row=>row.day));
  const first=Math.min(activeSince,totals.earliest==null?Infinity:Math.floor(totals.earliest/DAY));
  const series=Array.from({length:30},(_,i)=>{
    const day=start+i;
    return {day,fresh:day<first?null:daily.find(r=>r.day===day)?.n??0,
      active:day<activeSince?null:visits.find(r=>r.day===day)?.n??0};
  });
  const funnel=Object.fromEntries(['visit',...eventKinds].map(key=>[key,counts.find(c=>c.event===key)?.total??0]));
  const guest=counts.find(c=>c.event==='guest_visit');
  const appCount=kind=>counts.find(c=>c.event===kind)?.total??0;
  return Response.json({installs:appCount('app_install'),firstOpens:appCount('app_open_first'),guestVisits:guest?.total??null,guestSince:guest?.started_day??null,management:!!env.local,totals,items,series,since,funnel:since===null?null:funnel,page:current,pages},{headers:adminHeaders});
}
async function sharingRoute(req,env,path){
  const id=userID(req,env);
  if(!id)return fail('Sign in first.',401);
  if(!env.DB)return fail('Storage unavailable.',503);
  if(req.method!=='POST'||req.headers.get('origin')!==new URL(req.url).origin||
     req.headers.get('content-type')!=='application/json')return fail('Use the site form.',403);
  const raw=await readLimited(req,2048);
  if(raw===null)return fail('Request too large.',413);
  let body;
  try{body=JSON.parse(raw)}catch{return fail('Invalid request.',400)}
  if(!body||typeof body!=='object')return fail('Invalid request.',400);
  const sql=(query,...values)=>env.DB.prepare(query).bind(...values);
  const now=Date.now();
  if(path==='/sharing'){
    const member=await sql('SELECT id,coalesce(username,email) AS email FROM care_members WHERE identity=?',id).first();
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
}
