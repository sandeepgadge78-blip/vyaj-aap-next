import {UnifiedLedger} from '../../../dist/finance/unified.js';
import {planPrefixSync} from './prefix-plan.mjs';

const isYm=v=>typeof v==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(v);

function eventIdOf(wire){
  const obj=JSON.parse(wire);
  return obj?.id;
}
function eventYmOf(wire){
  const obj=JSON.parse(wire);
  if(typeof obj?.date==='string'&&obj.date.length>=7)return obj.date.slice(0,7);
  if(isYm(obj?.ym))return obj.ym;
  return null;
}
function safeRestore(log){
  try{
    const ledger=UnifiedLedger.restore(log);
    const rec=ledger.reconcile();
    return rec.ok?{ok:true,ledger}:{ok:false,reason:'RECONCILE_FAILED'};
  }catch(error){
    return {ok:false,reason:error?.message ?? 'INVALID_LEDGER'};
  }
}

// आर्थिक बदलांत last-write-wins नाही. कोणताही rebase प्रस्ताव वापरकर्त्याच्या स्पष्ट मंजुरीशिवाय लागू होत नाही.
export function resolveSyncConflict({localLog,remoteLog,confirmedCount=0,closedMonths=[]}){
  for(const ym of closedMonths){
    if(!isYm(ym))throw new RangeError('CLOSED_MONTH');
  }
  const closedSet=new Set(closedMonths);
  const plan=planPrefixSync(localLog,remoteLog,confirmedCount);

  if(plan.status==='matching'){
    return Object.freeze({action:'none',status:plan.status,requiresUserReview:false,autoApplied:true,mergedLog:Object.freeze([...localLog])});
  }
  if(plan.status==='local-ahead'){
    const localCheck=safeRestore(localLog);
    if(!localCheck.ok){
      return Object.freeze({action:'blocked-invalid-local',status:plan.status,requiresUserReview:true,autoApplied:false,reason:localCheck.reason});
    }
    return Object.freeze({action:'push-local-suffix',status:plan.status,requiresUserReview:false,autoApplied:false,pendingToPush:plan.localSuffix,mergedLog:Object.freeze([...localLog])});
  }
  if(plan.status==='remote-rewind'){
    return Object.freeze({action:'blocked-rewind',status:plan.status,requiresUserReview:true,autoApplied:false,reason:'REMOTE_BELOW_CONFIRMED'});
  }

  const remoteCheck=safeRestore(remoteLog);
  if(!remoteCheck.ok){
    return Object.freeze({action:'blocked-invalid-remote',status:plan.status,requiresUserReview:true,autoApplied:false,reason:remoteCheck.reason});
  }
  for(const wire of plan.remoteSuffix){
    const ym=eventYmOf(wire);
    if(ym&&closedSet.has(ym)){
      return Object.freeze({action:'blocked-closed-month',status:plan.status,requiresUserReview:true,autoApplied:false,reason:`CLOSED_MONTH:${ym}`});
    }
  }

  if(plan.status==='remote-ahead'){
    return Object.freeze({action:'adopt-remote',status:plan.status,requiresUserReview:false,autoApplied:false,adoptedEvents:plan.remoteSuffix,mergedLog:Object.freeze([...remoteLog])});
  }

  // Fork ('conflict'): प्रत्येक ID व canonical wire तपासा.
  const remoteMap=new Map();
  for(const wire of plan.remoteSuffix){
    remoteMap.set(eventIdOf(wire),wire);
  }
  const conflictingIds=[];
  const disjointLocal=[];
  for(const wire of plan.localSuffix){
    const id=eventIdOf(wire);
    if(remoteMap.has(id)){
      if(remoteMap.get(id)!==wire)conflictingIds.push(id);
    }else{
      disjointLocal.push(wire);
    }
  }
  if(conflictingIds.length>0){
    return Object.freeze({
      action:'blocked-id-conflict',status:plan.status,requiresUserReview:true,autoApplied:false,
      conflictingIds:Object.freeze(conflictingIds),reason:'SAME_ID_DIFFERENT_PAYLOAD'
    });
  }

  for(const wire of disjointLocal){
    const ym=eventYmOf(wire);
    if(ym&&closedSet.has(ym)){
      return Object.freeze({action:'blocked-closed-month',status:plan.status,requiresUserReview:true,autoApplied:false,reason:`CLOSED_MONTH:${ym}`});
    }
  }

  const candidate=[...remoteLog,...disjointLocal];
  const candidateCheck=safeRestore(candidate);
  if(!candidateCheck.ok){
    return Object.freeze({
      action:'blocked-manual-resolution',status:plan.status,requiresUserReview:true,autoApplied:false,
      reason:candidateCheck.reason
    });
  }

  return Object.freeze({
    action:'rebase-proposal',
    status:plan.status,
    requiresUserReview:true,
    autoApplied:false,
    adoptedRemoteEvents:plan.remoteSuffix,
    rebasedLocalEvents:Object.freeze(disjointLocal),
    candidateLog:Object.freeze(candidate)
  });
}
