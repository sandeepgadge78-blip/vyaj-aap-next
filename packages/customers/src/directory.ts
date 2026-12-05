// ग्राहकाची ओळख आणि आर्थिक खाते वेगळे आहेत. या module मध्ये रक्कम किंवा दर लिहिण्याची परवानगी नाही.
type Job = ''|'govt'|'private'|'business';
type Role = 'customer'|'guarantor';
export type Profile = Readonly<{
  id:string;role:Role;name:string;mobile:string;jobType:Job;companyDept:string;
  retirementDate:string;note:string;guarantorText:string;extraGuarantorsText:string;
}>;
type Fields=Omit<Profile,'id'|'role'>;
type Command=Readonly<{owner:string;id:string;date:string}&(
  {kind:'create';profile:Profile}|
  {kind:'edit';target:string;fields:Fields}|
  {kind:'link';customer:string;guarantor:string}|
  {kind:'unlink';customer:string;guarantor:string}
)>;
type Snapshot=Readonly<{version:1;owner:string;log:readonly string[]}>;
const LIMIT=2000, BATCH=64, WIRE=16000;
const fields=['name','mobile','jobType','companyDept','retirementDate','note','guarantorText','extraGuarantorsText'] as const;
function exact(v:unknown,keys:readonly string[]):Record<string,unknown>{
  if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))throw new Error('PROFILE_OBJECT');
  const actual=Reflect.ownKeys(v);
  if(actual.length!==keys.length||!keys.every(k=>actual.includes(k)))throw new Error('PROFILE_FIELDS');
  const out:Record<string,unknown>=Object.create(null);
  for(const k of keys){const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!('value'in d)||!d.enumerable)throw new Error('PROFILE_FIELDS');out[k]=d.value;}
  return out;
}
function ident(v:unknown){if(typeof v!=='string'||! /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(v))throw new Error('PROFILE_ID');return v;}
function day(v:unknown){if(typeof v!=='string'||! /^\d{4}-\d{2}-\d{2}$/.test(v))throw new Error('PROFILE_DATE');const [y,m,d]=v.split('-').map(Number);if(y===undefined||m===undefined||d===undefined||y<1900||y>2199)throw new Error('PROFILE_DATE');const date=new Date(Date.UTC(y,m-1,d));if(date.toISOString().slice(0,10)!==v)throw new Error('PROFILE_DATE');return v;}
function str(v:unknown,max:number,required=false,multiline=false){
  if(typeof v!=='string'||v.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(v)||(!multiline&&/[\r\n\t]/u.test(v)))throw new Error('PROFILE_TEXT');
  // NFC normalization ने मराठी अक्षरे समान राहतात. मूळ ओळख phone वर ठरत नाही.
  const result=v.trim().normalize('NFC');
  if(result.length>max||(required&&!result))throw new Error('PROFILE_TEXT');return result;
}
export function normalizeMobile(v:unknown):string{
  if(typeof v!=='string'||v.length>32)throw new Error('PROFILE_MOBILE');
  const s=v.trim();if(s==='')return '';
  // फक्त मान्य भारतीय नंबररूपे; जादा अंक कापून दुसरा नंबर बनवू नये.
  if(!/^(?:\+91[ -]?)?[0-9][0-9 -]*$/.test(s))throw new Error('PROFILE_MOBILE');
  let digits=s.replace(/[ -]/g,'');
  if(digits.startsWith('+91'))digits=digits.slice(3);
  else if(digits.length===12&&digits.startsWith('91'))digits=digits.slice(2);
  else if(digits.length===11&&digits.startsWith('0'))digits=digits.slice(1);
  if(!/^\d{10}$/.test(digits))throw new Error('PROFILE_MOBILE');return digits;
}
function data(v:unknown):Fields{
  const a=exact(v,fields);
  const job=a.jobType;
  if(job!==''&&job!=='govt'&&job!=='private'&&job!=='business')throw new Error('PROFILE_JOB');
  return {name:str(a.name,200,true),mobile:normalizeMobile(a.mobile),jobType:job,
    companyDept:str(a.companyDept,300),retirementDate:a.retirementDate===''?'':day(a.retirementDate),
    note:str(a.note,4000,false,true),guarantorText:str(a.guarantorText,500),extraGuarantorsText:str(a.extraGuarantorsText,1500)};
}
function profile(v:unknown):Profile{
  const a=exact(v,['id','role',...fields]);if(a.role!=='customer'&&a.role!=='guarantor')throw new Error('PROFILE_ROLE');
  const f=Object.fromEntries(fields.map(k=>[k,a[k]]));
  return Object.freeze({id:ident(a.id),role:a.role,...data(f)});
}
function command(v:unknown,owner:string):Command{
  const k=Object.getOwnPropertyDescriptor(v??{},'kind')?.value;
  const common=['owner','id','date','kind'];
  const a=exact(v,k==='create'?[...common,'profile']:k==='edit'?[...common,'target','fields']:k==='link'||k==='unlink'?[...common,'customer','guarantor']:common);
  if(a.owner!==owner)throw new Error('PROFILE_OWNER');
  const base={owner,id:ident(a.id),date:day(a.date)};
  if(k==='create')return {...base,kind:k,profile:profile(a.profile)};
  if(k==='edit')return {...base,kind:k,target:ident(a.target),fields:data(a.fields)};
  if(k==='link'||k==='unlink')return {...base,kind:k,customer:ident(a.customer),guarantor:ident(a.guarantor)};
  throw new Error('PROFILE_COMMAND');
}
function wire(c:Command){const s=JSON.stringify(c);if(s.length>WIRE)throw new Error('PROFILE_WIRE');return s;}
function dense(value:unknown,max:number):unknown[]{
  if(!Array.isArray(value)||value.length>max||Reflect.ownKeys(value).length!==value.length+1)throw new Error('PROFILE_LIMIT');
  const out:unknown[]=[];
  for(let i=0;i<value.length;i++){const d=Object.getOwnPropertyDescriptor(value,String(i));if(!d||!('value'in d)||!d.enumerable)throw new Error('PROFILE_ARRAY');out.push(d.value);}
  return out;
}
// जुन्या App प्रमाणे Roman अक्षरांत लिहिलेल्या मराठी नावाच्या शोधासाठी consonant skeleton.
const mr:Readonly<Record<string,string>>=Object.freeze({
  'अ':'a','आ':'a','इ':'i','ई':'i','उ':'u','ऊ':'u','ए':'e','ऐ':'ai','ओ':'o','औ':'au',
  'क':'k','ख':'kh','ग':'g','घ':'gh','च':'ch','छ':'chh','ज':'j','झ':'jh','ट':'t','ठ':'th',
  'ड':'d','ढ':'dh','ण':'n','त':'t','थ':'th','द':'d','ध':'dh','न':'n','प':'p','फ':'ph',
  'ब':'b','भ':'bh','म':'m','य':'y','र':'r','ल':'l','व':'v','श':'sh','ष':'sh','स':'s',
  'ह':'h','ळ':'l','ा':'a','ि':'i','ी':'i','ु':'u','ू':'u','े':'e','ै':'ai','ो':'o','ौ':'au','ं':'n','्':''
});
function skeleton(v:string){
  return Array.from(v.toLowerCase().replace(/क्ष/g,'ksh').replace(/ज्ञ/g,'dny').replace(/त्र/g,'tr').replace(/श्र/g,'shr'),
    ch=>mr[ch]??ch).join('').replace(/f/g,'ph').replace(/w/g,'v').replace(/[aeiou\s]/g,'');
}
class Projection{
  profiles=new Map<string,Profile>();
  links=new Map<string,Set<string>>();
  events=new Map<string,string>();
  last='';
  apply(c:Command,w:string){
    if(this.events.has(c.id))throw new Error('PROFILE_DUPLICATE_LOG');
    if(c.date<this.last)throw new Error('PROFILE_DATE_ORDER');
    switch(c.kind){
      case 'create':
        if(this.profiles.has(c.profile.id))throw new Error('PROFILE_EXISTS');
        this.profiles.set(c.profile.id,c.profile);break;
      case 'edit':{
        const old=this.profiles.get(c.target);if(!old)throw new Error('PROFILE_UNKNOWN');
        this.profiles.set(c.target,Object.freeze({id:old.id,role:old.role,...c.fields}));break;
      }
      case 'link':case 'unlink':{
        if(c.customer===c.guarantor||this.profiles.get(c.customer)?.role!=='customer'||this.profiles.get(c.guarantor)?.role!=='guarantor')throw new Error('PROFILE_LINK');
        const linked=this.links.get(c.customer)??new Set<string>();
        if(c.kind==='link'){if(linked.has(c.guarantor))throw new Error('PROFILE_LINK_EXISTS');linked.add(c.guarantor);}
        else if(!linked.delete(c.guarantor))throw new Error('PROFILE_LINK_UNKNOWN');
        this.links.set(c.customer,linked);break;
      }
    }
    this.events.set(c.id,w);this.last=c.date;
  }
}
function replay(owner:string,log:unknown){
  const p=new Projection();
  for(const w of dense(log,LIMIT)){
    if(typeof w!=='string'||w.length>WIRE)throw new Error('PROFILE_WIRE');
    const c=command(JSON.parse(w),owner);if(wire(c)!==w)throw new Error('PROFILE_CANONICAL');
    p.apply(c,w);
  }
  return p;
}
// In-memory deterministic domain. Persist/restore करताना encrypted owner-scoped port आवश्यक.
export class CustomerDirectory{
  readonly #owner:string;
  #p=new Projection();
  constructor(owner:string){this.#owner=ident(owner);}
  get revision(){return BigInt(this.#p.events.size);}
  snapshot():Snapshot{return Object.freeze({version:1,owner:this.#owner,log:Object.freeze([...this.#p.events.values()])});}
  static restore(owner:string,snapshot:unknown){
    const a=exact(snapshot,['version','owner','log']);
    if(a.version!==1||a.owner!==owner)throw new Error('PROFILE_SNAPSHOT');
    const d=new CustomerDirectory(owner);d.#p=replay(owner,a.log);return d;
  }
  commit(input:unknown,expected:bigint){
    if(typeof expected!=='bigint'||expected<0n||expected>this.revision)throw new Error('PROFILE_VERSION');
    const pending=new Map<string,{c:Command;w:string}>();
    let duplicates=0;
    for(const raw of dense(input,BATCH)){
      const c=command(raw,this.#owner),w=wire(c);
      const prior=this.#p.events.get(c.id)??pending.get(c.id)?.w;
      if(prior!==undefined){if(prior!==w)throw new Error('PROFILE_ID_CONFLICT');duplicates++;continue;}
      pending.set(c.id,{c,w});
    }
    if(pending.size===0)return Object.freeze({posted:0,duplicates,revision:this.revision});
    if(expected!==this.revision)throw new Error('PROFILE_VERSION');
    if(this.#p.events.size+pending.size>LIMIT)throw new Error('PROFILE_LIMIT');
    const next=replay(this.#owner,this.snapshot().log);
    for(const {c,w} of pending.values())next.apply(c,w);
    this.#p=next;
    return Object.freeze({posted:pending.size,duplicates,revision:this.revision});
  }
  // Storage मधून replay झालेल्या directory ची स्वतंत्र संरचना पडताळणी.
  reconcile(){
    let links=0;
    for(const [customer,ids] of this.#p.links){
      if(this.#p.profiles.get(customer)?.role!=='customer')return Object.freeze({ok:false});
      for(const id of ids){
        if(id===customer||this.#p.profiles.get(id)?.role!=='guarantor')return Object.freeze({ok:false});
        links++;
      }
    }
    for(const [id,p] of this.#p.profiles){if(id!==p.id)return Object.freeze({ok:false});}
    return Object.freeze({ok:true,profiles:this.#p.profiles.size,links,events:this.#p.events.size});
  }
  get(id:string){return this.#p.profiles.get(ident(id));}
  linked(customer:string){
    if(this.get(customer)?.role!=='customer')throw new Error('PROFILE_LINK');
    return Object.freeze([...(this.#p.links.get(customer)??[])].sort().map(id=>this.#p.profiles.get(id)!));
  }
  customersFor(guarantor:string){
    if(this.get(guarantor)?.role!=='guarantor')throw new Error('PROFILE_LINK');
    return Object.freeze([...this.#p.links].filter(([,ids])=>ids.has(guarantor)).map(([id])=>id).sort().map(id=>this.#p.profiles.get(id)!));
  }
  search({query='',job='all',role='all'}:{query?:string;job?:Job|'all';role?:Role|'all'}={}){
    if(!['all','','govt','private','business'].includes(job)||!['all','customer','guarantor'].includes(role))throw new Error('PROFILE_FILTER');
    const q=str(query,200).toLowerCase(),digits=q.replace(/[ -]/g,'');
    let phone=/^\d+$/.test(digits)?digits:null;
    try{if(q)phone=normalizeMobile(q);}catch{/* नाव/अपूर्ण नंबर म्हणून शोध सुरू राहतो. */}
    const skel=/[a-z]/.test(q)?skeleton(q):'';
    const rows=[...this.#p.profiles.values()].filter(p=>(job==='all'||job===p.jobType)&&(role==='all'||role===p.role)&&
      (!q||[p.name,p.companyDept,p.guarantorText,p.extraGuarantorsText,p.note].some(s=>s.toLowerCase().includes(q))||
        (phone!==null&&p.mobile.includes(phone))||
        (skel.length>0&&[p.name,p.companyDept,p.guarantorText,p.extraGuarantorsText,p.note].some(s=>skeleton(s).includes(skel)))));
    return Object.freeze(rows.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0));
  }
}
