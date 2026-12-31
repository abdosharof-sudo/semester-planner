import {createServer} from "node:http";
import {DatabaseSync} from "node:sqlite";
import {mkdirSync,readFileSync} from "node:fs";
import worker from "../dist/server/index.js";
const dir=new URL("../data/",import.meta.url);
mkdirSync(dir,{recursive:true});
const database=new DatabaseSync(new URL("semester.sqlite",dir));
database.exec(readFileSync(new URL("../drizzle/0000_semester.sql",import.meta.url),"utf8").replace("CREATE TABLE ","CREATE TABLE IF NOT EXISTS "));
const DB={prepare(sql){const stmt=database.prepare(sql);const wrap=(args)=>({first:async()=>stmt.get(...args),run:async()=>({meta:{changes:Number(stmt.run(...args).changes)}})});return {...wrap([]),bind:(...args)=>wrap(args)};}};
const port=Number(process.env.PORT||8000);
const server=createServer(async(req,res)=>{
  try {
    // Local-only: reject foreign Host and Origin to defend against browser cross-site/DNS rebinding.
    if(!["127.0.0.1:"+port,"localhost:"+port].includes(req.headers.host)|| (req.headers.origin && !["http://127.0.0.1:"+port,"http://localhost:"+port].includes(req.headers.origin))) {res.writeHead(403);res.end("Forbidden");return;}
    const chunks=[];let size=0;
    for await(const chunk of req){size+=chunk.length;if(size>2_000_000){res.writeHead(413);res.end();return;}chunks.push(chunk);}
    const request=new Request("http://127.0.0.1:"+port+req.url,{method:req.method,headers:req.headers,...(["GET","HEAD"].includes(req.method)?{}:{body:Buffer.concat(chunks)})});
    const response=await worker.fetch(request,{DB});
    res.writeHead(response.status,Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {res.writeHead(500);res.end("Server error");}
});
server.listen(port,"127.0.0.1",()=>console.log("Semester Planner: http://127.0.0.1:"+port+" (local only)"));
