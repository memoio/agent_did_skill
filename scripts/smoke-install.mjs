#!/usr/bin/env node
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {createHash} from "node:crypto";

const bundle = resolve(fileURLToPath(new URL("..", import.meta.url)));
const temporary = mkdtempSync(resolve(tmpdir(), "memo-opbnb-install-"));
const destination = resolve(temporary, "installed-skill");
function execute(args,extraEnv={}){
  return spawnSync(process.execPath, [resolve(bundle, "scripts/install.mjs"), ...args, "--json"], { encoding: "utf8", timeout: 180_000, env: { ...process.env, HOME: resolve(temporary, "home"), NODE_OPTIONS:`--import=${resolve(bundle,"test/mock-keyring.mjs")}`,...extraEnv } });
}
function run(args) {
  const result=execute(args);
  assert.equal(result.status, 0, result.stderr || result.stdout || result.error?.message);
  return JSON.parse(result.stdout);
}
function cli(dir,args){
  return spawnSync(process.execPath,[resolve(dir,"bin/memo-agent-opbnb-testnet"),...args],{encoding:"utf8",env:{...process.env,HOME:resolve(temporary,"home"),NODE_OPTIONS:`--import=${resolve(bundle,"test/mock-keyring.mjs")}`}});
}
try {
  const preview = run(["--target", "runtime", "--dest", destination, "--dry-run"]);
  assert.equal(preview.installed, false);
  assert.equal(existsSync(destination), false);
  const first = run(["--target", "runtime", "--dest", destination]);
  assert.equal(first.installed, true);
  assert.equal(first.generatedIdentity, true);
  assert.match(first.did,/^did:memo:agent:5611:0x[0-9a-f]{40}$/);
  assert.equal(existsSync(resolve(destination, "node_modules/ethers")), true);
  assert.match(readFileSync(resolve(destination, "SKILL.md"), "utf8"), /chain-5611/);
  writeFileSync(resolve(destination, "old-marker"), "original");
  const staleBackup = `${destination}.backup-previous`;
  mkdirSync(staleBackup);
  writeFileSync(resolve(staleBackup, "SKILL.md"), "---\nname: memo-agent-did-opbnb-testnet\n---\n");
  const upgraded = run(["--target", "runtime", "--dest", destination, "--upgrade"]);
  assert.equal(upgraded.did,first.did);
  assert.equal(upgraded.agentId,first.agentId);
  assert.equal(upgraded.generatedIdentity,false);
  assert.equal(readFileSync(resolve(upgraded.backupPath, "old-marker"), "utf8"), "original");
  assert.equal(upgraded.backupPath.startsWith(resolve(temporary, "home")), true);
  assert.equal(existsSync(staleBackup), false);
  assert.ok(readdirSync(resolve(temporary, "home/.memo-agent-opbnb-install-backups")).some(name => name.startsWith("installed-skill.backup-previous-")));
  assert.equal(existsSync(resolve(destination, "old-marker")), false);
  const other=[];
  for(const name of ["same-vendor/instance-b","same-vendor/instance-c","another-agent","custom-agent-2"]){
    const installed=run(["--target","runtime","--dest",resolve(temporary,name)]);
    other.push(installed);
  }
  assert.equal(new Set([first.did,...other.map(item=>item.did)]).size,other.length+1);
  const alias=resolve(temporary,"same-directory-alias");
  symlinkSync(destination,alias,"dir");
  const aliasInstall=execute(["--target","runtime","--dest",alias,"--upgrade"]);
  assert.notEqual(aliasInstall.status,0);
  assert.match(aliasInstall.stderr,/INSTANCE_DIRECTORY_ALIAS_FORBIDDEN/);
  const own=JSON.parse(cli(destination,["agent","list"]).stdout);
  assert.deepEqual(own.data.agents.map(agent=>agent.did),[first.did]);
  assert.equal(JSON.parse(cli(destination,["--agent",other[0].agentId,"identity","status"]).stdout).error.code,"AGENT_INSTANCE_MISMATCH");
  const interrupted=resolve(temporary,"interrupted");
  const failed=execute(["--target","runtime","--dest",interrupted],{MEMO_TEST_KEYRING_FAIL:"1"});
  assert.notEqual(failed.status,0);
  assert.match(failed.stderr,/INSTANCE_INIT_FAILED: OS_KEYRING_UNAVAILABLE/);
  assert.equal(existsSync(interrupted),false);
  const resumed=run(["--target","runtime","--dest",interrupted]);
  assert.equal(resumed.generatedIdentity,true);
  assert.equal(new Set([first.did,...other.map(item=>item.did),resumed.did]).size,other.length+2);
  const skillsInstalled=resolve(temporary,"skills-installed");
  cpSync(resolve(bundle,"skills/memo-agent-did-opbnb-testnet"),skillsInstalled,{recursive:true,filter:path=>!path.split("/").some(part=>part==="node_modules")});
  const setup=spawnSync(process.execPath,[resolve(skillsInstalled,"scripts/setup-runtime.mjs")],{encoding:"utf8",cwd:skillsInstalled,env:{...process.env,HOME:resolve(temporary,"home")}});
  assert.equal(setup.status,0,setup.stderr||setup.stdout);
  const direct=JSON.parse(cli(skillsInstalled,["agent","init","--new-instance"]).stdout);
  assert.equal(direct.ok,true);
  assert.equal(JSON.parse(cli(skillsInstalled,["agent","init"]).stdout).data.did,direct.data.did);
  assert.equal(new Set([first.did,...other.map(item=>item.did),resumed.did,direct.data.did]).size,other.length+3);
  const bindingHash=createHash("sha256").update(realpathSync(skillsInstalled)).digest("hex");
  rmSync(resolve(temporary,"home/.memo-agent-opbnb-testnet/instances",`${bindingHash}.json`));
  const claimArgs=["--dest",skillsInstalled,"--agent",direct.data.agentId,"--expect-did",direct.data.did];
  const claimEnv={...process.env,HOME:resolve(temporary,"home"),NODE_OPTIONS:`--import=${resolve(bundle,"test/mock-keyring.mjs")}`};
  const badDid=direct.data.did.slice(0,-1)+(direct.data.did.endsWith("a")?"b":"a");
  const badClaim=spawnSync(process.execPath,[resolve(bundle,"scripts/claim-installation.mjs"),...claimArgs.slice(0,-1),badDid],{encoding:"utf8",env:claimEnv});
  assert.notEqual(badClaim.status,0);
  const claimed=spawnSync(process.execPath,[resolve(bundle,"scripts/claim-installation.mjs"),...claimArgs],{encoding:"utf8",env:claimEnv});
  assert.equal(claimed.status,0,claimed.stdout||claimed.stderr);
  assert.equal(JSON.parse(claimed.stdout).did,direct.data.did);
  process.stdout.write(JSON.stringify({ passed: true, installed: true, upgradeBackup: true, distinctDids:other.length+1,aliasRejected:true }) + "\n");
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
