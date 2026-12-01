#!/usr/bin/env node
import {existsSync,lstatSync,readFileSync} from "node:fs";
import {resolve,isAbsolute} from "node:path";
import {createRequire} from "node:module";
import {fileURLToPath,pathToFileURL} from "node:url";

const skill=resolve(fileURLToPath(new URL("../skills/memo-agent-did-opbnb-testnet",import.meta.url)));
const require=createRequire(resolve(skill,"package.json"));
const {Entry}=require("@napi-rs/keyring");
const {Wallet}=require("ethers");
const {claimInstance}=await import(pathToFileURL(resolve(skill,"src/instance-binding.mjs")).href);
const args=process.argv.slice(2);
const option=name=>{const index=args.indexOf(name);return index<0?null:args[index+1];};
try{
  if(args.length!==6||!option("--dest")||!option("--agent")||!option("--expect-did")||!isAbsolute(option("--dest")))throw Error("USAGE: claim-installation --dest <existing absolute Skill directory> --agent <agentId> --expect-did <full DID>");
  const dest=resolve(option("--dest"));
  if(!existsSync(dest)||!lstatSync(dest).isDirectory()||lstatSync(dest).isSymbolicLink()||!/^name: memo-agent-did-opbnb-testnet$/m.test(readFileSync(resolve(dest,"SKILL.md"),"utf8")))throw Error("INSTALLATION_TARGET_INVALID");
  const claimed=claimInstance(dest,option("--agent"),option("--expect-did"),(state,identity)=>{
    try{
      const secret=new Entry("com.memo.agent-did.opbnb-testnet",`${state.installationId}:identity:v1`).getSecret();
      if(!secret)return false;
      const wallet=new Wallet(`0x${Buffer.from(secret).toString("hex")}`);
      return wallet.address===identity.address&&wallet.signingKey.publicKey===identity.publicKey&&`did:memo:agent:5611:${wallet.address.toLowerCase()}`===identity.did;
    }catch{return false;}
  });
  process.stdout.write(JSON.stringify({ok:true,...claimed})+"\n");
}catch(error){process.stdout.write(JSON.stringify({ok:false,error:error.message})+"\n");process.exitCode=1;}
