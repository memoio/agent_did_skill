import { createHash } from "node:crypto";
import { getAddress } from "ethers";

const scopePattern=/^[-A-Za-z0-9._:]{1,128}$/;
const canonical=value=>Array.isArray(value)?`[${value.map(canonical).join(",")}]`:value&&typeof value==="object"?`{${Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`:JSON.stringify(value);

export function expectedInvitationSetup(file){
  return {
    schema:"memo.agent-setup/1",
    skill:{name:"memo-agent-did-opbnb-testnet",repository:"https://github.com/memoio/agent_did_skill.git",ref:"main",directory:"skills/memo-agent-did-opbnb-testnet"},
    environment:{MEMO_AGENT_OPBNB_API_URL:file.platformOrigin,MEMO_AGENT_OPBNB_DID_REGISTRY:file.didRegistry,MEMO_AGENT_OPBNB_MANAGEMENT_REGISTRY:file.managementRegistry},
    commands:[
      "git clone --branch main --single-branch https://github.com/memoio/agent_did_skill.git",
      "cd agent_did_skill/skills/memo-agent-did-opbnb-testnet && npm ci --omit=dev",
      "node bin/memo-agent-opbnb-testnet agent init",
      "node bin/memo-agent-opbnb-testnet --agent <returned-agent-id> pair invitation accept <invitation.json>",
      "node bin/memo-agent-opbnb-testnet --agent <returned-agent-id> register --profile <reviewed-profile.json>",
      "node bin/memo-agent-opbnb-testnet --agent <returned-agent-id> pair invitation accept <invitation.json>",
      "node bin/memo-agent-opbnb-testnet --agent <returned-agent-id> binding pending",
      "node bin/memo-agent-opbnb-testnet --agent <returned-agent-id> binding inspect <requestId>",
      "node bin/memo-agent-opbnb-testnet --agent <returned-agent-id> binding approve <requestId>",
    ],
    sequence:["核对仓库来源与部署清单，安装 Skill 并核对公开平台配置。","Skill 自动生成唯一 Agent ID 和本地身份；Agent 保存返回的 ID，领取邀请后检查 Profile，再单独注册并完成配对。","钱包用户在 Console 签署管理草稿后，Agent 核对条款并批准请求。","等待 operation CONFIRMED，再查询链上管理关系。"],
    localOnly:new URL(file.platformOrigin).hostname==="127.0.0.1"||new URL(file.platformOrigin).hostname==="localhost",
  };
}

// Accept only known Console templates; the received file never supplies commands to run.
export function currentInvitationSetup(file){
  const legacy=expectedInvitationSetup(file);
  const {localOnly: _localOnly, ...current}=legacy;
  return {
    ...current,
    commands:[...legacy.commands.slice(0,2),
      "node bin/memo-agent-opbnb-testnet config check",
      "node bin/memo-agent-opbnb-testnet agent list",
      ...legacy.commands.slice(2)],
  };
}

export function instanceInvitationSetup(file){
  const current=currentInvitationSetup(file);
  const commands=current.commands.map(command=>command==="node bin/memo-agent-opbnb-testnet agent init"?"node bin/memo-agent-opbnb-testnet agent init --new-instance":command);
  const listIndex=commands.indexOf("node bin/memo-agent-opbnb-testnet agent list");
  commands.splice(listIndex,1);
  commands.splice(commands.indexOf("node bin/memo-agent-opbnb-testnet agent init --new-instance")+1,0,"node bin/memo-agent-opbnb-testnet agent list");
  return {...current,
    commands,
    sequence:["核对仓库来源与部署清单，安装到当前 Agent 实例独立目录并核对公开平台配置。","安装流程为本实例生成唯一 Agent ID 和本地身份；领取邀请后检查 Profile，再单独注册并完成配对。","钱包用户在 Console 签署管理草稿后，Agent 核对条款并批准请求。","等待 operation CONFIRMED，再查询链上管理关系。"],
  };
}

export function isolatedInvitationSetup(file){
  const previous=instanceInvitationSetup(file);
  return {
    ...previous,
    skill:{...previous.skill,ref:"v0.2.6"},
    commands:[
      "git clone --branch v0.2.6 --single-branch https://github.com/memoio/agent_did_skill.git",
      "cd agent_did_skill && node scripts/install.mjs --target runtime --dest <this-agent-absolute-skill-directory>",
      "cd <this-agent-absolute-skill-directory>",
      "node bin/memo-agent-opbnb-testnet config check",
      "node bin/memo-agent-opbnb-testnet agent list",
      ...previous.commands.slice(5),
    ],
  };
}

export function genericInstanceInvitationSetup(file){
  const previous=isolatedInvitationSetup(file);
  return {
    ...previous,
    skill:{...previous.skill,ref:"v0.2.7"},
    commands:previous.commands.map(command=>command
      .replace("--branch v0.2.6", "--branch v0.2.7")
      .replace("--dest <this-agent-absolute-skill-directory>", "--dest <this-agent-absolute-skill-directory> --upgrade")),
    sequence:[
      "先确认当前 Agent 实例实际读取的独立绝对目录；目录未知时暂停核对宿主配置，不使用其他 Agent 的安装目录。",
      "从固定版本安装或升级到该目录，核对本实例 Agent ID、DID 与公开平台配置；领取邀请后确认 Profile，再单独注册和配对。",
      "用户在管理系统签署管理草稿后，Agent 核对条款并批准请求。",
      "等待 operation CONFIRMED，再查询链上管理关系。",
    ],
  };
}

export function skillDirectoryInvitationSetup(file){
  const previous=genericInstanceInvitationSetup(file);
  return {
    ...previous,
    skill:{...previous.skill,ref:"v0.2.8"},
    commands:previous.commands.map(command=>command.replace("--branch v0.2.7", "--branch v0.2.8")),
    sequence:[
      "确认本 Agent 专用的 Skill 安装目录；目录取自宿主的 Skill 配置，运行时工作目录不用于识别身份。",
      "从固定版本安装或升级到该目录，核对本 Agent 的 Agent ID、DID 与公开平台配置；领取邀请后确认 Profile，再单独注册和配对。",
      "用户在管理系统签署管理草稿后，Agent 核对条款并批准请求。",
      "等待 operation CONFIRMED，再查询链上管理关系。",
    ],
  };
}

export function offerOptions(args){
  const [filename,rawScopes,rawDays,rawTtl,...extra]=args;
  if(!filename||!rawScopes||!/^[1-9][0-9]*$/.test(rawDays||"")||!/^[1-9][0-9]*$/.test(rawTtl||"")||extra.length)throw Error("USAGE: pair offer create <new-file> <scopes-csv> <max-days> <ttl-seconds>");
  const maxScopes=[...new Set(rawScopes.split(",").map(value=>value.trim()))].sort();
  const days=Number(rawDays),ttlSeconds=Number(rawTtl);
  if(!maxScopes.length||maxScopes.length>64||maxScopes.some(value=>!scopePattern.test(value))||!Number.isSafeInteger(days)||days>365||!Number.isSafeInteger(ttlSeconds)||ttlSeconds<60||ttlSeconds>86400)throw Error("INVALID_OFFER_TERMS");
  return {filename,maxScopes,maxTermSeconds:days*86400,ttlSeconds,discoverable:false};
}

export function verifyPairingFile(file,kind,origin,config,allowExpired=false){
  if(!file||file.schema!=="memo.agent-pairing-package/2"||file.kind!==kind||file.platformOrigin!==origin||file.chainId!==5611||typeof file.exchangeId!=="string"||!/^0x[0-9a-fA-F]{40}$/.test(file.didRegistry||"")||!/^0x[0-9a-fA-F]{40}$/.test(file.managementRegistry||"")||getAddress(file.didRegistry)!==getAddress(config.contracts.didRegistry.address)||getAddress(file.managementRegistry)!==getAddress(config.contracts.managementRegistry.address)||typeof file.handle!=="string"||file.handle.length<32||file.handle.length>256||!Number.isFinite(Date.parse(file.expiresAt))||(!allowExpired&&Date.parse(file.expiresAt)<=Date.now()))throw Error("PAIRING_FILE_MISMATCH");
  if(!Array.isArray(file.maxScopes)||!file.maxScopes.length||file.maxScopes.length>64||file.maxScopes.some(value=>typeof value!=="string"||!scopePattern.test(value))||!Number.isSafeInteger(file.maxTermSeconds)||file.maxTermSeconds<60||file.maxTermSeconds>365*86400||file.discoverable!==false)throw Error("PAIRING_TERMS_INVALID");
  if(kind==="agent-offer"&&typeof file.agentDid!=="string")throw Error("PAIRING_FILE_MISMATCH");
  if(kind==="platform-invitation"&&file.agentSetup!==undefined){
    const actual=canonical(file.agentSetup);
    if(actual!==canonical(expectedInvitationSetup(file))&&actual!==canonical(currentInvitationSetup(file))&&actual!==canonical(instanceInvitationSetup(file))&&actual!==canonical(isolatedInvitationSetup(file))&&actual!==canonical(genericInstanceInvitationSetup(file))&&actual!==canonical(skillDirectoryInvitationSetup(file)))throw Error("UNTRUSTED_AGENT_SETUP");
  }
  return file;
}

export function verifyPairingRecord(file,record,allowedStates=["OPEN"]){
  const fileScopes=[...new Set(file.maxScopes)].sort();
  const recordScopes=Array.isArray(record?.maxScopes)?[...new Set(record.maxScopes)].sort():[];
  if(record.exchangeId!==file.exchangeId||record.kind!==file.kind||!allowedStates.includes(record.state)||JSON.stringify(fileScopes)!==JSON.stringify(recordScopes)||Number(record.maxTermSeconds)!==file.maxTermSeconds||record.discoverable!==file.discoverable||Date.parse(record.expiresAt)!==Date.parse(file.expiresAt)||(file.kind==="agent-offer"&&record.agentDid!==file.agentDid))throw Error("PAIRING_RECORD_MISMATCH");
  return record;
}

export function handleHash(handle){return createHash("sha256").update(handle).digest("hex");}
