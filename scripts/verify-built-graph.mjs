import {readFile,readdir,stat} from 'node:fs/promises';
import {resolve,dirname,relative} from 'node:path';
const target=process.argv[2]??'business-demo';
if(!['business-demo','cloud-probe'].includes(target))throw Error('BUILT_ROOT');
const root=resolve('dist',target),seen=new Set(),active=new Set();
let edges=0;
async function walk(file){
 if(active.has(file))throw Error('BUILT_MODULE_CYCLE:'+relative(root,file));
 if(seen.has(file))return;
 active.add(file);
 const source=await readFile(file,'utf8');
 // Static import/export statements only; runtime imports are separately browser-tested.
 const imports=source.matchAll(/^\s*(?:import\s*(?:[^;\n]*?\s+from\s*)?|export\s+[^;\n]*?\s+from\s*)['"]([^'"]+)['"]/gm);
 for(const [,specifier] of imports){
  if(!specifier.startsWith('./')&&!specifier.startsWith('../'))throw Error('BUILT_EXTERNAL_MODULE:'+specifier);
  const target=resolve(dirname(file),specifier);
  if(!target.startsWith(root+'/')||!(await stat(target)).isFile())throw Error('BUILT_IMPORT:'+specifier);
  edges++;await walk(target);
 }
 active.delete(file);seen.add(file);
}
async function all(dir){
 for(const entry of await readdir(dir,{withFileTypes:true})){
  const target=resolve(dir,entry.name);
  if(entry.isDirectory())await all(target);
  else if(/\.(mjs|js)$/.test(entry.name)&&entry.name!=='sw.js')await walk(target);
 }
}
await all(root);
console.log(target+' local ESM graph: '+seen.size+' modules, '+edges+' static edges; no detected cycles or missing imports.');
