import {before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {randomBytes,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';

const {chromium}=createRequire(import.meta.url)('playwright-core');
const root=new URL('../../',import.meta.url);
export const amount=12345678901234567n;
let server,browser,origin;

before(async()=>{
  server=createServer(async(req,res)=>{
    const path=new URL(req.url,'http://127.0.0.1').pathname;
    if(path==='/'){
      res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Recovery test</title><input type="file">');
      return;
    }
    if(!/^\/(?:dist\/(?:finance|customers)|packages\/(?:data|security|backup|customers|accounts|guardian|intelligence|sync)\/src)\/[a-z-]+\.m?js$/.test(path)&&
       path!=='/tests/browser/web-recovery-fixture.mjs'){res.writeHead(404).end();return;}
    try{
      const src=await readFile(fileURLToPath(new URL(path.slice(1),root)));
      res.writeHead(200,{'Content-Type':'application/javascript'}).end(src);
    }catch{res.writeHead(404).end();}
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({executablePath:process.env.VYAJ_TEST_CHROMIUM,headless:true});
});
after(async()=>{
  try{await browser?.close();}finally{if(server?.listening)await new Promise(r=>server.close(r));}
});

export async function fixture(t){
  const context=await browser.newContext();
  t.after(()=>context.close());
  const data={name:'vyaj-demo-'+randomUUID(),bytes:[...randomBytes(32)]};
  async function page(){
    const tab=await context.newPage();
    await tab.goto(origin);
    await tab.evaluate(async()=>{globalThis.fixture=await import('/tests/browser/web-recovery-fixture.mjs');});
    return tab;
  }
  async function open(overrides={}){
    const tab=await page();
    await tab.evaluate(async config=>{globalThis.app=await globalThis.fixture.openFixture(config);},{...data,...overrides});
    return tab;
  }
  function call(tab,method,...args){
    return tab.evaluate(([name,args])=>globalThis.app[name](...args),[method,args]);
  }
  async function interrupt(tab,point,method,...args){
    await call(tab,'interrupt',point);
    await tab.evaluate(([method,args])=>{
      globalThis.operation=globalThis.app[method](...args).then(
        ()=>{document.documentElement.dataset.failure='INTERRUPTION_NOT_REACHED';},
        error=>{document.documentElement.dataset.failure=String(error);}
      );
    },[method,args]);
    await tab.waitForFunction(point=>{
      const state=document.documentElement.dataset;
      return state.interrupted===point||Boolean(state.failure);
    },point,{timeout:8000});
    assert.equal(await tab.getAttribute('html','data-failure'),null);
    assert.equal(await tab.getAttribute('html','data-interrupted'),point);
    await tab.close();

  }
  return {context,origin,data,page,open,call,interrupt};
}
export async function verify(f,tab,anchor){
  assert.deepEqual(await f.call(tab,'total',anchor),{revision:1n,amount,balanced:true});
  assert.deepEqual(await f.call(tab,'commit',anchor),{posted:0,duplicates:1,revision:1n,anchor});
  assert.equal((await f.call(tab,'inspect')).head.anchor,anchor);
}
