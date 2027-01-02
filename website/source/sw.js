// Never cache private pages, API responses, or recording data.
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET'||req.mode!=='navigate')return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin||!['/','/index.html'].includes(url.pathname))return;
  event.respondWith(fetch(req).catch(()=>new Response(
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Medaur · Offline</title><body style="background:#061526;color:#ebf8ff;font:18px/1.6 system-ui;padding:12vh 8vw"><h1>Medaur</h1><p>Connect to the internet to open your dashboard.</p><a href="/" style="color:#7ff4dc">Try again</a></body></html>',
    {status:503,headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store'}}
  )));
});
