import {CustomerDirectory} from '../../../dist/customers/directory.js';

// Local access gate; कायमस्वरूपी storage किंवा Firebase authentication याची जागा घेत नाही.
export function createSessionDirectory({owner,gate,session,snapshot}){
  const guard=()=>gate.assert(session,owner);
  guard();
  const directory=snapshot===undefined?new CustomerDirectory(owner):CustomerDirectory.restore(owner,snapshot);
  return Object.freeze({
    get revision(){guard();return directory.revision;},
    commit(commands,expected){guard();return directory.commit(commands,expected);},
    get(id){guard();return directory.get(id);},
    search(filters){guard();return directory.search(filters);},
    linked(id){guard();return directory.linked(id);},
    customersFor(id){guard();return directory.customersFor(id);}
  });
}
