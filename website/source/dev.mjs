// Ephemeral guest preview. Do not grant identity from browser-supplied headers.
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readdirSync,readFileSync} from 'node:fs';
import worker from '../dist/server/index.js';
const db=new DatabaseSync(':memory:');
for(const file of readdirSync('drizzle').sort())if(file.endsWith('.sql'))db.exec(readFileSync('drizzle/'+file,'utf8'));
const DB={batch:async list=>Promise.all(list.map(s=>s.run())),prepare(q){
 const stmt=db.prepare(q);
 function bind(...a){return {bind,run:()=>({meta:stmt.run(...a)}),first:()=>stmt.get(...a),all:()=>({results:stmt.all(...a)})}}
 return bind();
}};
const port=process.env.PORT||4173;
createServer(async(req,res)=>{
 const headers=new Headers(req.headers);
 headers.delete('oai-authenticated-user-id');
 headers.delete('oai-authenticated-user-email');
 const result=await worker.fetch(new Request(new URL(req.url,'http://localhost:'+port),{method:req.method,headers,...(['GET','HEAD'].includes(req.method)?{}:{body:req,duplex:'half'})}),{DB});
 res.writeHead(result.status,Object.fromEntries(result.headers));
 res.end(Buffer.from(await result.arrayBuffer()));
}).listen(Number(port),'0.0.0.0');
