import {createServer} from 'node:http';
import worker from '../dist/server/index.js';
const port=process.env.PORT||4173;
createServer(async(req,res)=>{
 const result=await worker.fetch(new Request(new URL(req.url,'http://localhost:'+port),{method:req.method,headers:req.headers}),{});
 res.writeHead(result.status,Object.fromEntries(result.headers));
 res.end(Buffer.from(await result.arrayBuffer()));
}).listen(Number(port),'0.0.0.0');
