// Non-financial, device-local presentation preferences. Never store searches, identities or security secrets.
import {widgetLayout} from './dashboard.mjs';
export function presentationPreferences(value={}){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['theme','density','widgets','mode'].includes(k)))throw new Error('PREFERENCES_FIELDS');
 const {theme='dark',density='standard',widgets=widgetLayout(),mode='enterprise360'}=value;
 if(!['simple','pro','enterprise360'].includes(mode)||!['dark','light','system'].includes(theme)||!['compact','standard','ultra'].includes(density))throw new Error('PREFERENCES_VALUE');
 return Object.freeze({theme,density,widgets:widgetLayout(widgets),mode});
}
// Explicit synthetic demo namespace: no authenticated preferences or business data stored here.
const KEY='vyaj-synthetic-demo-presentation-v1';
export function loadDemoPreferences(storage){
 try{const raw=storage.getItem(KEY);if(raw===null||raw.length>2048)return presentationPreferences();return presentationPreferences(JSON.parse(raw));}
 catch{return presentationPreferences();}
}
export function saveDemoPreferences(storage,value){
 const validated=presentationPreferences(value);
 try{storage.setItem(KEY,JSON.stringify(validated));return true;}catch{return false;}
}
