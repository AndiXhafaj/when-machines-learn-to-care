// Memory accepts only choices from these lists, never arbitrary text or signal data.
const memoryOptions={
  style:['Keep it short','Explain step by step','Include technical details'],
  interest:['EEG','ECG','EDA','Brain and body together','Experiment design'],
  favorite:['Spot the twin','Unwind in three steps','Follow the tide','Find your surroundings','A quiet minute'],
  feedback:['Helpful','Neutral','Skip next time']
};
function normalizeMemory(value){
  if(!value||Object.keys(value).sort().join()!=='experiments,favorite,interest,style')return null;
  const {style,interest,favorite,experiments}=value;
  if(!Array.isArray(experiments)||experiments.length>5)return null;
  for(const key of ['style','interest','favorite'])
    if(value[key]!==''&&!memoryOptions[key].includes(value[key]))return null;
  for(const row of experiments){
    if(!row||Object.keys(row).sort().join()!=='activity,rating'||
       !memoryOptions.favorite.includes(row.activity)||!memoryOptions.feedback.includes(row.rating))return null;
  }
  return {style,interest,favorite,experiments:experiments.map(({activity,rating})=>({activity,rating}))};
}
function describeMemory(m){
  if(!m)return '';
  return [m.style&&'Reply preference — '+m.style,m.interest&&'Interested in — '+m.interest,
    m.favorite&&'Favorite challenge — '+m.favorite,
    ...m.experiments.map((e,i)=>'Experiment '+(i+1)+' (newest first) — '+e.activity+' · '+e.rating)
  ].filter(Boolean).join('\n');
}
async function readAssistantMemory(env,user){
  const row=await env.DB.prepare('SELECT assistant_memory FROM care_members WHERE identity=?').bind(user).first();
  if(!row)return null;
  const raw=row.assistant_memory;
  const memory=raw?normalizeMemory(JSON.parse(raw)):null;
  const revision=await digestText(JSON.stringify(['medaur-memory-v1',user,raw]));
  return {raw,memory,revision,preview:describeMemory(memory)};
}
async function memoryAPI(req,env){
  const user=userID(req,env);
  if(!user)return fail('Sign in to use memory.',401);
  const body=await formDataJSON(req);
  if(!body)return forbidden();
  const current=await readAssistantMemory(env,user);
  if(!current)return fail('Open your account page and try again.',409);
  const view=({memory,revision,preview})=>reply({ok:true,memory,revision,preview,options:memoryOptions});
  if(body.action==='read')return view(current);
  if(!['save','forget'].includes(body.action))return fail('Unknown memory action.',400);
  const stale=()=>fail('Your account or memory changed. Reopen Memory to review it.',409);
  if(body.revision!==current.revision)return stale();
  const clean=body.action==='save'?normalizeMemory(body.memory):null;
  if(body.action==='save'&&(body.consent!==true||!describeMemory(clean)))return fail('Choose what to remember and confirm saving.',400);
  const raw=clean?JSON.stringify(clean):null;
  const result=await env.DB.prepare('UPDATE care_members SET assistant_memory=? WHERE identity=? AND assistant_memory IS ?')
    .bind(raw,user,current.raw).run();
  if(!result.meta.changes)return stale();
  return view(await readAssistantMemory(env,user));
}
