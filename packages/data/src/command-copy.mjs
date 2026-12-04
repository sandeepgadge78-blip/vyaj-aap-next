// Async I/O आधी फक्त bounded plain data ची detached प्रत. Getter चालवू नका.
const MAX_WIRE=32768,MAX_NODES=4096,MAX_DEPTH=16,MAX_MONEY=10n**24n-1n;
function dataProperty(object,key){
  const d=Object.getOwnPropertyDescriptor(object,key);
  if(!d||!d.enumerable||!Object.hasOwn(d,'value'))throw new RangeError('COMMAND_SHAPE');
  return d.value;
}
function denseArray(value,max){
  if(!Array.isArray(value)||Object.getPrototypeOf(value)!==Array.prototype||value.length>max||Reflect.ownKeys(value).length!==value.length+1)throw new RangeError('COMMAND_SHAPE');
  return value;
}
export function copyFinancialCommands(events){
  const batch=denseArray(events,64);if(batch.length===0)throw new RangeError('COMMAND_SHAPE');
  const result=[];
  for(let i=0;i<batch.length;i++){
    let nodes=0,chars=0;
    const add=n=>{chars+=n;if(chars>MAX_WIRE)throw new RangeError('COMMAND_LIMIT');};
    const copy=(v,depth)=>{
      if(++nodes>MAX_NODES||depth>MAX_DEPTH)throw new RangeError('COMMAND_LIMIT');
      if(v===null||typeof v==='boolean')return v;
      if(typeof v==='string'){add(v.length);return v;}
      if(typeof v==='bigint'){if(v< -MAX_MONEY||v>MAX_MONEY)throw new RangeError('COMMAND_LIMIT');add(v.toString().length);return v;}
      if(typeof v!=='object')throw new RangeError('COMMAND_SHAPE');
      if(Array.isArray(v)){
        const a=denseArray(v,256),out=[];for(let j=0;j<a.length;j++)out.push(copy(dataProperty(a,String(j)),depth+1));return out;
      }
      const proto=Object.getPrototypeOf(v),keys=Reflect.ownKeys(v);
      if((proto!==Object.prototype&&proto!==null)||keys.length>64)throw new RangeError('COMMAND_SHAPE');
      const out=Object.create(null);
      for(const key of keys){if(typeof key!=='string'||['$bigint','__proto__','constructor','prototype'].includes(key))throw new RangeError('COMMAND_SHAPE');add(key.length);out[key]=copy(dataProperty(v,key),depth+1);}
      return out;
    };
    result.push(copy(dataProperty(batch,String(i)),0));
  }
  return result;
}
