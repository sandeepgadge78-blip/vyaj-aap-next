// Minimal standards-based OOXML writer: no formulas, macros, external relationships or dependencies.
// Exact decimal money is stored as text (Excel's numeric precision is limited to 15 digits).
import {masterColumns,masterCells,masterPages} from './master-report.mjs';
import {formatPaise} from './business-views.mjs';
const enc=new TextEncoder();
const xml=s=>String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu,'\ufffd').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let n=0;n<8;n++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c;});
const crc=bytes=>{let c=0xffffffff;for(const v of bytes)c=crcTable[(c^v)&255]^(c>>>8);return (c^0xffffffff)>>>0;};
function header(size,fields){const a=new Uint8Array(size),v=new DataView(a.buffer);for(const [offset,width,value] of fields)v[width===2?'setUint16':'setUint32'](offset,value,true);return a;}
function zip(files){
 const parts=[],central=[];let offset=0,centralSize=0;
 for(const [path,content] of files){
  const name=enc.encode(path),data=enc.encode(content),checksum=crc(data);
  if(data.length>16*1024*1024)throw Error('XLSX_LIMIT');
  const local=header(30,[[0,4,0x04034b50],[4,2,20],[10,2,0],[12,2,33],[14,4,checksum],[18,4,data.length],[22,4,data.length],[26,2,name.length]]);
  const directory=header(46,[[0,4,0x02014b50],[4,2,20],[6,2,20],[14,2,33],[16,4,checksum],[20,4,data.length],[24,4,data.length],[28,2,name.length],[42,4,offset]]);
  parts.push(local,name,data);central.push(directory,name);offset+=local.length+name.length+data.length;centralSize+=directory.length+name.length;
 }
 if(offset+centralSize>24*1024*1024)throw Error('XLSX_LIMIT');
 return new Blob([...parts,...central,header(22,[[0,4,0x06054b50],[8,2,files.length],[10,2,files.length],[12,4,centralSize],[16,4,offset]])],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships',pkg='http://schemas.openxmlformats.org/package/2006/relationships';
const decl='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
function column(n){let s='';for(n++;n;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;}
function sheet(rows){
 if(!Array.isArray(rows)||rows.length>10000)throw Error('XLSX_LIMIT');
 return decl+'<worksheet xmlns="'+ns+'"><sheetData>'+rows.map((row,i)=>{
  if(!Array.isArray(row)||row.length>32)throw Error('XLSX_LIMIT');
  return '<row r="'+(i+1)+'">'+row.map((cell,j)=>{
   if(typeof cell!=='string'||cell.length>32767)throw Error('XLSX_CELL');
   return '<c r="'+column(j)+(i+1)+'" t="inlineStr"><is><t xml:space="preserve">'+xml(cell)+'</t></is></c>';
  }).join('')+'</row>';
 }).join('')+'</sheetData></worksheet>';
}
export function workbook(sheets){
 if(!Array.isArray(sheets)||!sheets.length||sheets.length>8||new Set(sheets.map(s=>s.name)).size!==sheets.length)throw Error('XLSX_SHEETS');
 const files=[],types=[],rels=[],names=[];
 for(const [i,s] of sheets.entries()){
  if(typeof s.name!=='string'||!s.name||s.name.length>31||/[\[\]*?:/\\]/.test(s.name))throw Error('XLSX_NAME');
  const n=i+1,path='xl/worksheets/sheet'+n+'.xml';
  files.push([path,sheet(s.rows)]);types.push('<Override PartName="/'+path+'" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>');
  rels.push('<Relationship Id="rId'+n+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+n+'.xml"/>');names.push('<sheet name="'+xml(s.name)+'" sheetId="'+n+'" r:id="rId'+n+'"/>');
 }
 files.push(['[Content_Types].xml',decl+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+types.join('')+'</Types>'],
 ['_rels/.rels',decl+'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
 ['xl/workbook.xml',decl+'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets>'+names.join('')+'</sheets></workbook>'],
 ['xl/_rels/workbook.xml.rels',decl+'<Relationships xmlns="'+pkg+'">'+rels.join('')+'</Relationships>']);
 return zip(files);
}
const exactNote='INR values are exact decimal text, not floating-point cells. No formulas.';
const totalCells=(t,name)=>masterCells({...t,name,mobile:'',guarantor:'',rate:'',promise:''});
export function masterXlsx(r){
 const cash=(label,value)=>[label,...Array(11).fill(''),formatPaise(value)];
 return workbook([{name:'Master',rows:[masterColumns.slice(),...r.rows.map(masterCells),totalCells(r.totals,'Grand total'),cash(r.scope?'Outside scope excluded':'Unlinked cashbook',r.unallocatedCashbook),cash(r.scope?'Scoped journal net':'Journal net',r.journalNet)]},
 {name:'Page totals',rows:[masterColumns.slice(),...masterPages(r).map((p,i)=>totalCells(p.totals,'Group '+(i+1))),totalCells(r.totals,'Grand total')]},
 {name:'Report info',rows:[['From',r.from],['To',r.to],['Scope',r.scope?.name??'Whole business'],[r.notes],[exactNote]]}]);
}
export function activityXlsx(v){
 return workbook([{name:'Activity',rows:[['Date','ID','Account','Category','Incoming INR','Outgoing INR','Net INR','Correction target'],...v.rows.map(r=>[r.date,r.id,r.account??'',r.category,formatPaise(r.incoming),formatPaise(r.outgoing),formatPaise(r.net),r.target??''])]},
 {name:'Totals',rows:[['From',v.from],['To',v.to],['Actual incoming',formatPaise(v.actualIncoming)],['Actual outgoing',formatPaise(v.actualOutgoing)],['Journal net',formatPaise(v.net)],['Correction net',formatPaise(v.correctionNet)],[exactNote]]}]);
}
export function annualXlsx(r){
 const keys=['income','expense','accrualResult','liquidIn','liquidOut','netLiquid'];
 return workbook([{name:'Annual',rows:[['Month',...keys],...r.rows.map(x=>[x.month,...keys.map(k=>formatPaise(x[k]))]),['Grand total',...keys.map(k=>formatPaise(r.totals[k]))],[r.notes],[exactNote]]}]);
}
export function cashbookXlsx(r,from,to){
 const keys=['opening','debit','credit','closing'];
 return workbook([{name:'Cashbook',rows:[['Account',...keys],...r.rows.map(x=>[x.id,...keys.map(k=>formatPaise(x[k]))]),['Journal net',formatPaise(r.netLiquid)],['Trial debit',formatPaise(r.trialDebit)],['Trial credit',formatPaise(r.trialCredit)],['From',from],['To',to],[exactNote]]}]);
}
