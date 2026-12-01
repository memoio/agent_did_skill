import {createHash} from "node:crypto";
import {existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, unlinkSync, writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {stateBase, generateAgentId, selectedState, validateAgentId} from "./local-state.mjs";

const bindingsRoot=resolve(stateBase,"instances");
export function instancePath(skillRoot){return realpathSync(skillRoot);}
function bindingFile(skillRoot){return resolve(bindingsRoot,`${createHash("sha256").update(instancePath(skillRoot)).digest("hex")}.json`);}
function readFile(path){
  if(!existsSync(path))return null;
  const value=JSON.parse(readFileSync(path,"utf8"));
  if(value.schema!=="memo.agent-instance-binding/1"||!validateAgentId(value.agentId)||!["PENDING","BOUND"].includes(value.state)||typeof value.skillRoot!=="string"||typeof value.did!=="string"&&value.did!==null)throw Error("INSTANCE_BINDING_INVALID");
  return value;
}
export function readInstance(skillRoot){
  const path=bindingFile(skillRoot),value=readFile(path);
  if(value&&value.skillRoot!==instancePath(skillRoot))throw Error("INSTANCE_BINDING_CONFLICT");
  return value;
}
function assertUnclaimed(agentId,skillRoot){
  if(!existsSync(bindingsRoot))return;
  for(const name of readdirSync(bindingsRoot)){
    if(!name.endsWith(".json"))continue;
    const existing=readFile(resolve(bindingsRoot,name));
    if(existing?.agentId===agentId&&existing.skillRoot!==instancePath(skillRoot))throw Error("AGENT_ALREADY_BOUND_TO_INSTANCE");
  }
}
function reserveClaim(agentId,skillRoot){
  mkdirSync(bindingsRoot,{recursive:true,mode:0o700});
  const path=resolve(bindingsRoot,`claim-${agentId}`),owner=instancePath(skillRoot);
  try{writeFileSync(path,owner,{mode:0o600,flag:"wx"});}
  catch(error){
    if(error.code!=="EEXIST")throw error;
    if(readFileSync(path,"utf8")!==owner)throw Error("AGENT_ALREADY_BOUND_TO_INSTANCE");
  }
}
function save(skillRoot,value,create=false){
  mkdirSync(bindingsRoot,{recursive:true,mode:0o700});
  const path=bindingFile(skillRoot),data=JSON.stringify(value)+"\n";
  if(create){writeFileSync(path,data,{mode:0o600,flag:"wx"});return;}
  const temporary=`${path}.${process.pid}.tmp`;
  writeFileSync(temporary,data,{mode:0o600,flag:"wx"});
  try{renameSync(temporary,path);}catch(error){try{unlinkSync(temporary);}catch{}throw error;}
}

export function beginInstance(skillRoot){
  const existing=readInstance(skillRoot);
  if(existing)return existing;
  const agentId=generateAgentId(),value={schema:"memo.agent-instance-binding/1",skillRoot:instancePath(skillRoot),agentId,did:null,state:"PENDING"};
  assertUnclaimed(agentId,skillRoot);
  save(skillRoot,value,true);
  return value;
}
export function completeInstance(skillRoot,agentId,did){
  const existing=readInstance(skillRoot);
  if(!existing||existing.agentId!==agentId||existing.did&&existing.did!==did)throw Error("INSTANCE_BINDING_CONFLICT");
  const state=selectedState(agentId);
  const identity=JSON.parse(readFileSync(state.meta,"utf8"));
  if(identity.did!==did||identity.installationId!==state.installationId)throw Error("INSTANCE_BINDING_CONFLICT");
  const updated={...existing,did,state:"BOUND"};
  save(skillRoot,updated);
  return updated;
}
export function claimInstance(skillRoot,agentId,did,verify){
  validateAgentId(agentId);
  if(readInstance(skillRoot))throw Error("INSTANCE_ALREADY_BOUND");
  assertUnclaimed(agentId,skillRoot);
  const state=selectedState(agentId),identity=JSON.parse(readFileSync(state.meta,"utf8"));
  if(identity.did!==did||!state.isDefault&&identity.agentId!==agentId||identity.agentId&&identity.agentId!==agentId||identity.installationId!==state.installationId||!verify(state,identity))throw Error("INSTANCE_CLAIM_MISMATCH");
  reserveClaim(agentId,skillRoot);
  const value={schema:"memo.agent-instance-binding/1",skillRoot:instancePath(skillRoot),agentId,did,state:"BOUND"};
  save(skillRoot,value,true);
  return {agentId,did,stateDirectory:state.root};
}
