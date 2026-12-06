// Loopback-only static test server. No directory listings, writes, real credentials in URL or deployment.
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
const cloud=process.argv.includes('--cloud-probe'),port=cloud?5174:5173;
const root=resolve(process.cwd(),cloud?'dist/cloud-probe':'dist/business-demo');
const types={'.html':'text/html; charset=utf-8','.mjs':'application/javascript; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.webmanifest':'application/manifest+json'};
await stat(resolve(root,'index.html'));
createServer(async(req,res)=>{
 const deny=(code=404)=>{res.writeHead(code,{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end();};
 try{
  if(!['127.0.0.1:'+port,'localhost:'+port].includes(req.headers.host)||!['GET','HEAD'].includes(req.method))return deny(403);
  const u=new URL(req.url,'http://127.0.0.1:'+port);
  const path=u.pathname==='/'?'index.html':u.pathname.slice(1);
  if(!/^[a-zA-Z0-9_/-]+\.(?:html|js|mjs|css|png|webmanifest)$/.test(path))return deny();
  const file=resolve(root,path);if(!file.startsWith(root+sep)||!(await stat(file)).isFile())return deny();
  const bytes=await readFile(file);
  res.writeHead(200,{'Content-Type':types[extname(file)],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'});
  res.end(req.method==='HEAD'?undefined:bytes);
 }catch{deny();}
}).listen(port,'127.0.0.1',()=>console.log((cloud?'Auth-only demo probe: ':'Synthetic ledger demo: ')+'http://127.0.0.1:'+port+(cloud?'/':'/?secure=1')));
