import {readFile,writeFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
const root='dist/business-demo',digest=b=>createHash('sha256').update(b).digest('hex');
async function files(dir=''){
 const list=await readdir(join(root,dir),{withFileTypes:true}),out=[];
 for(const entry of list){
  const path=dir?dir+'/'+entry.name:entry.name;
  if(entry.isDirectory())out.push(...await files(path));
  else if(entry.isFile()&&/\.(?:html|css|js|mjs|webmanifest|png)$/.test(path)&&path!=='sw.js')out.push(path);
  else throw Error('UNEXPECTED_BUILD_ASSET:'+path);
 }
 return out;
}
const names=(await files()).sort(),assets=[];
for(const name of names)assets.push([name,digest(await readFile(join(root,name)))]);
const template=await readFile('apps/web/business-demo/sw-template.js','utf8'),build=digest(JSON.stringify([digest(template),assets]));
await writeFile(join(root,'sw.js'),'const BUILD='+JSON.stringify(build)+';\nconst ASSETS='+JSON.stringify(assets)+';\n'+template);
console.log('Offline shell '+build+' · '+assets.length+' verified static assets');
