// The authenticated host supplies the account. Clients only see invitation and conversation IDs.
async function friendsAPI(req,env){
  const reply=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store'}});
  const error=(message,status=400)=>reply({error:message},status);
  const account=req.headers.get('oai-authenticated-user-id');
  if(!account)return error('Sign in to open Friends.',401);
  if(req.method!=='POST'||req.headers.get('origin')!==new URL(req.url).origin||
    req.headers.get('content-type')?.split(';')[0]!=='application/json')return error('Use the Friends page.',403);
  const raw=await req.text();
  if(raw.length>32000)return error('Request too large.',413);
  let data;
  try{data=JSON.parse(raw)}catch{return error('Invalid request.')}
  const {action,link,code}=data||{};
  const query=(sql,...args)=>env.DB.prepare(sql).bind(...args);
  const newCode=()=>crypto.randomUUID().replaceAll('-','').slice(0,16);
  if(action==='save'){
    const nickname=typeof data.nickname==='string'?data.nickname.trim().normalize('NFC'):'';
    const photo=data.photo;
    if(!/^[\p{L}\p{N}_. -]{2,24}$/u.test(nickname))return error('Use 2–24 letters, numbers, spaces, dots, dashes or underscores.');
    if(typeof photo!=='string'||photo.length>28000||(photo&&!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(photo)))return error('Choose a smaller photo.');
    await query(`INSERT INTO social_profiles(account,nickname,photo,invite) VALUES(?,?,?,?)
      ON CONFLICT(account) DO UPDATE SET nickname=excluded.nickname,photo=excluded.photo`,account,nickname,photo,newCode()).run();
    return reply({ok:true});
  }
  const me=await query('SELECT id,nickname,photo,invite FROM social_profiles WHERE account=?',account).first();
  if(!me)return action==='list'?reply({profile:null}):error('Create a profile first.',403);
  const id=me.id;
  if(action==='list'){
    const {results}=await query(`SELECT l.id AS link,l.accepted,l.recipient=? AS incoming,p.nickname,p.photo,
      (SELECT max(m.id) FROM social_messages m WHERE m.link=l.id) AS latest
      FROM social_links l JOIN social_profiles p ON p.id=CASE WHEN l.sender=? THEN l.recipient ELSE l.sender END
      WHERE l.sender=? OR l.recipient=? ORDER BY l.accepted,latest DESC,l.rowid DESC`,id,id,id,id).all();
    return reply({profile:{nickname:me.nickname,photo:me.photo,code:me.invite},links:results});
  }
  if(action==='erase'||action==='rotate'){
    if(action==='erase')await query('DELETE FROM social_profiles WHERE id=?',id).run();
    else await query('UPDATE social_profiles SET invite=? WHERE id=?',newCode(),id).run();
    return reply({ok:true});
  }
  if(action==='invite'){
    if(typeof code!=='string'||!/^\w{16}$/.test(code)||code===me.invite)return error('Enter another person’s friend code.');
    const result=await query(`INSERT OR IGNORE INTO social_links(id,sender,recipient)
      SELECT ?,?,p.id FROM social_profiles p WHERE p.invite=?
      AND (SELECT count(*) FROM social_links WHERE sender=? OR recipient=?)<50
      AND (SELECT count(*) FROM social_links WHERE sender=p.id OR recipient=p.id)<50`,
      crypto.randomUUID(),id,code,id,id).run();
    return result.meta.changes?reply({ok:true}):error('Check the code, existing requests and the 50 contact limit.');
  }
  if(typeof link!=='string')return error('Choose a friend.');
  const denied=()=>error('This conversation is unavailable.',403);
  if(action==='accept'||action==='remove'){
    const result=action==='accept'
      ? await query('UPDATE social_links SET accepted=1 WHERE id=? AND recipient=? AND accepted=0',link,id).run()
      : await query('DELETE FROM social_links WHERE id=? AND (sender=? OR recipient=?)',link,id,id).run();
    return result.meta.changes?reply({ok:true}):denied();
  }
  const access='SELECT id FROM social_links WHERE id=? AND accepted=1 AND (sender=? OR recipient=?)';
  if(!await query(access,link,id,id).first())return denied();
  if(action==='send'){
    const body=typeof data.body==='string'?data.body.trim():'';
    if(!body||body.length>1000)return error('Write a message of up to 1,000 characters.');
    const now=Date.now();
    const saved=await query(`INSERT INTO social_messages(link,author,body,sent)
      SELECT id,?,?,? FROM social_links WHERE id IN (${access})
      AND (SELECT count(*) FROM social_messages WHERE link=? AND author=? AND sent>?)<30`,
      id,body,now,link,id,id,link,id,now-60000).run();
    if(!saved.meta.changes)return error('Please wait a minute before sending more.',429);
    return reply({ok:true});
  }
  if(action!=='read')return error('Unknown action.');
  const {results}=await query(`SELECT id,author=? AS mine,body,sent FROM social_messages
    WHERE link IN (${access}) AND id < ? ORDER BY id DESC LIMIT 100`,id,link,id,id,
    Number.isSafeInteger(data.before)?data.before:Number.MAX_SAFE_INTEGER).all();
  return reply({messages:results.reverse()});
}
