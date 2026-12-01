import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const skill = resolve(import.meta.dirname, "..");
const moduleUrl = pathToFileURL(resolve(skill, "src/local-state.mjs")).href;
const bindingUrl = pathToFileURL(resolve(skill,"src/instance-binding.mjs")).href;
function isolated(code, home) {
  return spawnSync(process.execPath, ["--input-type=module", "-e", `import { selectedState, claimDefault, listAgents, generateAgentId, stateBase } from ${JSON.stringify(moduleUrl)}; ${code}`], {
    encoding: "utf8", env: { ...process.env, HOME: home, MEMO_AGENT_OPBNB_HOME: "" },
  });
}

test("independent Agent IDs have different directories and installation IDs", () => {
  const home = mkdtempSync(resolve(tmpdir(), "memo-agent-state-"));
  try {
    const result = isolated('const a=selectedState("agent-a",true),b=selectedState("agent-b",true); console.log(JSON.stringify({a:a.root,b:b.root,first:a.installationId,second:b.installationId,repeat:selectedState("agent-a").installationId}));', home);
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.notEqual(output.a, output.b);
    assert.notEqual(output.first, output.second);
    assert.equal(output.first, output.repeat);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("new Agent IDs are generated without user input or state changes", () => {
  const home = mkdtempSync(resolve(tmpdir(), "memo-agent-generated-"));
  try {
    const result = isolated('const first=generateAgentId(),second=generateAgentId();const existedBefore=await import("node:fs").then(fs=>fs.existsSync(stateBase));const saved=selectedState(first,true);console.log(JSON.stringify({first,second,existedBefore,root:saved.root,next:generateAgentId()}));', home);
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.match(output.first, /^agent-[0-9a-f]{24}$/);
    assert.match(output.second, /^agent-[0-9a-f]{24}$/);
    assert.equal(output.existedBefore, false);
    assert.notEqual(output.first, output.second);
    assert.notEqual(output.first, output.next);
    assert.equal(output.root, resolve(home, ".memo-agent-opbnb-testnet", "agents", output.first));
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("CLI refuses identity commands without an explicit Agent ID", () => {
  const home = mkdtempSync(resolve(tmpdir(), "memo-agent-cli-"));
  try {
    const result = spawnSync(process.execPath, [resolve(skill, "bin/memo-agent-opbnb-testnet"), "identity", "status"], { encoding: "utf8", env: { ...process.env, HOME: home } });
    assert.notEqual(result.status, 0);
    assert.equal(JSON.parse(result.stdout).error.code, "INSTANCE_UNBOUND");
    const unknown = spawnSync(process.execPath, [resolve(skill, "bin/memo-agent-opbnb-testnet"), "--agent", "unknown", "identity", "status"], { encoding: "utf8", env: { ...process.env, HOME: home, MEMO_AGENT_OPBNB_HOME: "" } });
    assert.equal(JSON.parse(unknown.stdout).error.code, "INSTANCE_UNBOUND");
    assert.equal(existsSync(resolve(home, ".memo-agent-opbnb-testnet")), false);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("CLI does not accept a user-chosen ID for a new Agent", () => {
  const home = mkdtempSync(resolve(tmpdir(), "memo-agent-init-arg-"));
  try {
    const result = spawnSync(process.execPath, [resolve(skill, "bin/memo-agent-opbnb-testnet"), "agent", "init", "chosen-id"], { encoding: "utf8", env: { ...process.env, HOME: home, MEMO_AGENT_OPBNB_HOME: "" } });
    assert.notEqual(result.status, 0);
    assert.match(JSON.parse(result.stdout).error.code, /USAGE:.*agent init \[--new-instance\]/);
    assert.equal(existsSync(resolve(home, ".memo-agent-opbnb-testnet")), false);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("copying an installation marker cannot make two Agent IDs share a keyring entry", () => {
  const home = mkdtempSync(resolve(tmpdir(), "memo-agent-duplicate-"));
  try {
    const result = isolated(`
      const fs=await import("node:fs"),p=await import("node:path");
      const a=selectedState("agent-a",true),b=selectedState("agent-b",true);
      fs.writeFileSync(p.resolve(b.root,"installation-id"),a.installationId);
      try{selectedState("agent-b");process.exitCode=1;}catch(e){if(e.message!=="DUPLICATE_INSTALLATION_ID")process.exitCode=1;}
    `, home);
    assert.equal(result.status, 0, result.stderr);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("default identity can only be claimed once with its exact DID", () => {
  const home = mkdtempSync(resolve(tmpdir(), "memo-agent-claim-"));
  try {
    const result = isolated(`
      const fs=await import("node:fs"),p=await import("node:path");
      fs.mkdirSync(stateBase);fs.writeFileSync(p.resolve(stateBase,"installation-id"),"existing-installation");
      const did="did:memo:agent:5611:0x1111111111111111111111111111111111111111";
      fs.writeFileSync(p.resolve(stateBase,"identity.json"),JSON.stringify({schema:"memo.opbnb-agent-local/1",installationId:"existing-installation",did,address:"0x1111111111111111111111111111111111111111",publicKey:"existing-public-key"}));
      const other=selectedState("agent-b",true);
      fs.writeFileSync(p.resolve(other.root,"identity.json"),JSON.stringify({schema:"memo.opbnb-agent-local/1",agentId:"agent-b",installationId:other.installationId,did:"did:memo:agent:5611:0x2222222222222222222222222222222222222222"}));
      const unclaimed=listAgents().map(item=>item.source).join(",")==="unclaimed-default,named";
      let wrong=false,wrongKey=false,repeat=false;
      try{claimDefault("original","did:memo:agent:5611:0x2222222222222222222222222222222222222222",()=>true);}catch(e){wrong=e.message==="DEFAULT_IDENTITY_MISMATCH";}
      try{claimDefault("original",did,()=>false);}catch(e){wrongKey=e.message==="DEFAULT_IDENTITY_MISMATCH";}
      const claimed=claimDefault("original",did,(installationId,actualDid,address,publicKey)=>installationId==="existing-installation"&&actualDid===did&&address==="0x1111111111111111111111111111111111111111"&&publicKey==="existing-public-key");
      try{claimDefault("second",did,()=>true);}catch(e){repeat=e.message==="DEFAULT_IDENTITY_ALREADY_CLAIMED";}
      console.log(JSON.stringify({wrong,wrongKey,repeat,unclaimed,claimed:claimed.did,selected:selectedState("original").root===stateBase}));
    `, home);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { wrong: true, wrongKey: true, repeat: true, unclaimed: true, claimed: "did:memo:agent:5611:0x1111111111111111111111111111111111111111", selected: true });
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("arbitrary Agent instances keep separate DIDs, including two from the same vendor",()=>{
  const home=mkdtempSync(resolve(tmpdir(),"memo-agent-instances-"));
  try{
    const result=isolated(`
      import {beginInstance,completeInstance,readInstance,claimInstance} from ${JSON.stringify(bindingUrl)};
      const fs=await import("node:fs"),p=await import("node:path");
      const names=["same-vendor/worker-a","same-vendor/worker-b",...Array.from({length:10},(_,index)=>"host-"+index)],records=[];
      for(const name of names){
        const dir=p.resolve(${JSON.stringify(home)},name);fs.mkdirSync(dir,{recursive:true});
        const pending=beginInstance(dir),retry=beginInstance(dir),state=selectedState(pending.agentId,true);
        if(pending.agentId!==retry.agentId)throw Error("RETRY_CREATED_NEW_ID");
        const did="did:memo:agent:5611:0x"+(records.length+1).toString(16).padStart(40,"0");
        fs.writeFileSync(state.meta,JSON.stringify({schema:"memo.opbnb-agent-local/1",agentId:pending.agentId,installationId:state.installationId,did}));
        completeInstance(dir,pending.agentId,did);
        records.push({dir,id:pending.agentId,did,repeat:beginInstance(dir).agentId,restored:readInstance(dir).did});
      }
      let crossRejected=false,claimRejected=false;
      try{claimInstance(records[1].dir,records[0].id,records[0].did,()=>true)}catch(e){crossRejected=e.message==="INSTANCE_ALREADY_BOUND";}
      const extra=p.resolve(${JSON.stringify(home)},"extra");fs.mkdirSync(extra);
      try{claimInstance(extra,records[0].id,records[0].did,()=>true)}catch(e){claimRejected=e.message==="AGENT_ALREADY_BOUND_TO_INSTANCE";}
      const alias=p.resolve(${JSON.stringify(home)},"alias-to-first");fs.symlinkSync(records[0].dir,alias,"dir");
      const aliasSame=readInstance(alias).did===records[0].did&&beginInstance(alias).agentId===records[0].id;
      console.log(JSON.stringify({distinct:new Set(records.map(x=>x.id)).size===names.length,dids:new Set(records.map(x=>x.did)).size===names.length,stable:records.every(x=>x.id===x.repeat&&x.did===x.restored),crossRejected,claimRejected,aliasSame}));
    `,home);
    assert.equal(result.status,0,result.stderr);
    assert.deepEqual(JSON.parse(result.stdout),{distinct:true,dids:true,stable:true,crossRejected:true,claimRejected:true,aliasSame:true});
  }finally{rmSync(home,{recursive:true,force:true});}
});

test("legacy DID needs exact DID and key verification before instance claim",()=>{
  const home=mkdtempSync(resolve(tmpdir(),"memo-agent-legacy-"));
  try{
    const result=isolated(`
      import {claimInstance,readInstance} from ${JSON.stringify(bindingUrl)};
      const fs=await import("node:fs"),p=await import("node:path");
      const dir=p.resolve(${JSON.stringify(home)},"codex");fs.mkdirSync(dir);
      const state=selectedState("agent-legacy",true),did="did:memo:agent:5611:0x"+"a".repeat(40);
      fs.writeFileSync(state.meta,JSON.stringify({schema:"memo.opbnb-agent-local/1",agentId:"agent-legacy",installationId:state.installationId,did}));
      let wrongDid=false,wrongKey=false;
      try{claimInstance(dir,"agent-legacy",did.slice(0,-1)+"b",()=>true)}catch(e){wrongDid=e.message==="INSTANCE_CLAIM_MISMATCH";}
      try{claimInstance(dir,"agent-legacy",did,()=>false)}catch(e){wrongKey=e.message==="INSTANCE_CLAIM_MISMATCH";}
      const claimed=claimInstance(dir,"agent-legacy",did,()=>true);
      console.log(JSON.stringify({wrongDid,wrongKey,claimed:claimed.did===did,bound:readInstance(dir).agentId==="agent-legacy"}));
    `,home);
    assert.equal(result.status,0,result.stderr);
    assert.deepEqual(JSON.parse(result.stdout),{wrongDid:true,wrongKey:true,claimed:true,bound:true});
  }finally{rmSync(home,{recursive:true,force:true});}
});
