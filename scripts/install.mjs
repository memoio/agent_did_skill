#!/usr/bin/env node
import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";

const bundleRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const skillName = "memo-agent-did-opbnb-testnet";
const source = resolve(bundleRoot, "skills", skillName);
const instanceModule = resolve(source,"src","instance-binding.mjs");

main().catch((error) => {
  process.stderr.write(`安装失败：${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});

async function main() {
  requireNode();
  const options = parseOptions(process.argv.slice(2));
  const target = normalizeTarget(String(options.target || ""));
  const destination = resolveDestination(target, options);
  validateDestination(destination);

  if (options["dry-run"]) {
    emit(options, { installed: false, dryRun: true, target, destination, generatedIdentity: false });
    return;
  }

  const {readInstance}=await import(instanceModule);
  const existing=existsSync(destination);
  const bound=existing?readInstance(destination):null;
  if(existing&&options.upgrade&&bound?.state!=="BOUND")throw Error("INSTANCE_MIGRATION_REQUIRED: 先核对原使用者，再运行 agent claim <agentId> --expect-did <完整DID>");
  mkdirSync(dirname(destination), { recursive: true });
  let backupPath;
  if (existsSync(destination)) {
    if (!options.upgrade) throw new Error(`目标已存在：${destination}。升级请增加 --upgrade；安装器不会静默覆盖。`);
  }
  migrateInTreeBackups(destination);
  if (existsSync(destination)) {
    backupPath = resolve(backupRoot(), `${skillName}-${safeTimestamp()}-${randomUUID()}`);
    moveDirectory(destination, backupPath);
  }

  let copied = false;
  try {
    mkdirSync(destination);
    copied = true;
    cpSync(source, destination, {
      recursive: true,
      errorOnExist: true,
      filter: (path) => !["node_modules", ".data", ".git", ".DS_Store"].includes(basename(path)),
    });
    const install = spawnSync(process.execPath, [resolve(destination, "scripts", "setup-runtime.mjs"), "--json"], {
      cwd: destination,
      encoding: "utf8",
      timeout: 120_000,
    });
    let runtime;
    try { runtime = JSON.parse(install.stdout); } catch { /* Report a bounded error below. */ }
    if (install.error || install.status !== 0 || runtime?.ready !== true) throw new Error(`${runtime?.error?.code || "RUNTIME_SETUP_FAILED"}: ${runtime?.error?.message || "运行依赖准备失败"}`);
    const initialized=spawnSync(process.execPath,[resolve(destination,"bin","memo-agent-opbnb-testnet"),"agent","init",...(bound?[]:["--new-instance"])],{cwd:destination,encoding:"utf8",timeout:120_000});
    let identity;
    try{identity=JSON.parse(initialized.stdout);}catch{}
    if(initialized.error||initialized.status!==0||identity?.ok!==true)throw Error(`INSTANCE_INIT_FAILED: ${identity?.error?.code||"本地身份初始化失败"}`);
    chmodSync(resolve(destination, "bin", "memo-agent-opbnb-testnet"), 0o755);

    emit(options, {
      installed: true,
      target,
      destination,
      backupPath: backupPath || null,
      runtimeDependenciesReady: true,
      generatedIdentity: !bound,
      agentId:identity.data.agentId,
      did:identity.data.did,
      next: [
        `node "${resolve(destination, "bin", "memo-agent-opbnb-testnet")}" config check`,
        `node "${resolve(destination, "bin", "memo-agent-opbnb-testnet")}" agent list`,
        "确认 Profile 后单独运行 register --profile <profile.json>，再处理 Invitation 或 Offer。",
      ],
    });
  } catch (error) {
    if (copied && existsSync(destination)) rmSync(destination, { recursive: true, force: true });
    if (backupPath && existsSync(backupPath) && !existsSync(destination)) moveDirectory(backupPath, destination);
    throw error;
  }
}

function parseOptions(args) {
  const result = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg.startsWith("--")) throw new Error(`未知参数：${arg}`);
    const key = arg.slice(2);
    if (["upgrade", "dry-run", "json"].includes(key)) {
      result[key] = true;
      continue;
    }
    const value = args[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`缺少参数值：${arg}`);
    result[key] = value;
    index += 1;
  }
  const allowed = new Set(["target", "project", "dest", "upgrade", "dry-run", "json"]);
  for (const key of Object.keys(result)) if (!allowed.has(key)) throw new Error(`未知参数：--${key}`);
  return result;
}

function normalizeTarget(value) {
  const aliases = {
    agent: "agent-user",
    codex: "codex-user",
    claude: "claude-user",
    "project-agent": "agent-project",
    "project-codex": "codex-project",
    "project-claude": "claude-project",
  };
  const target = aliases[value] || value;
  if (!["agent-user", "agent-project", "codex-user", "claude-user", "codex-project", "claude-project", "runtime"].includes(target)) {
    throw new Error("请使用 --target agent-user|agent-project|codex-user|claude-user|codex-project|claude-project|runtime");
  }
  return target;
}

function resolveDestination(target, options) {
  if (target === "agent-user") return resolve(homedir(), ".agents", "skills", skillName);
  if (target === "agent-project") return resolve(String(options.project || process.cwd()), ".agents", "skills", skillName);
  if (target === "codex-user") return resolve(process.env.CODEX_HOME || resolve(homedir(), ".codex"), "skills", skillName);
  if (target === "claude-user") return resolve(homedir(), ".claude", "skills", skillName);
  if (target === "codex-project") return resolve(String(options.project || process.cwd()), ".codex", "skills", skillName);
  if (target === "claude-project") return resolve(String(options.project || process.cwd()), ".claude", "skills", skillName);
  if (!options.dest) throw new Error("runtime 目标必须提供 --dest <独立目录>");
  return resolve(String(options.dest));
}

function validateDestination(destination) {
  const forbidden = new Set([resolve("/"), resolve(homedir()), bundleRoot, source]);
  if (forbidden.has(destination) || destination === dirname(destination)) throw new Error("拒绝使用过宽或源目录作为安装目标");
  const fromSource = relative(source, destination);
  const toSource = relative(destination, source);
  const inside = (value) => value === "" || (!value.startsWith(`..${sep}`) && value !== ".." && !isAbsolute(value));
  if (inside(fromSource) || inside(toSource)) throw new Error("安装目标不能包含 Skill 源目录或位于源目录内");
  if(existsSync(destination)&&lstatSync(destination).isSymbolicLink())throw Error("INSTANCE_DIRECTORY_ALIAS_FORBIDDEN");
}

function requireNode() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 5)) throw new Error(`需要 Node.js >=22.5.0，当前为 ${process.versions.node}`);
}

function emit(options, payload) {
  if (options.json) {
    process.stdout.write(JSON.stringify(payload) + "\n");
    return;
  }
  process.stdout.write(`${payload.dryRun ? "预计安装到" : "已安装到"}：${payload.destination}\n`);
  if (payload.backupPath) process.stdout.write(`旧版本备份：${payload.backupPath}\n`);
  if (!payload.dryRun) process.stdout.write(`Skill、运行依赖及本地身份已准备：Agent ID ${payload.agentId}，DID ${payload.did}。\n`);
  process.stdout.write("安装过程不注册链上 DID，也不发送交易。\n");
  for (const command of payload.next || []) process.stdout.write(`下一步：${command}\n`);
}

function safeTimestamp() {
  return new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
}

function backupRoot() {
  const directory = resolve(homedir(), ".memo-agent-opbnb-install-backups");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  return directory;
}

function moveDirectory(from, to) {
  mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
  try { renameSync(from, to); }
  catch (error) {
    if (error.code !== "EXDEV") throw error;
    cpSync(from, to, { recursive: true, errorOnExist: true });
    rmSync(from, { recursive: true, force: true });
  }
}

function migrateInTreeBackups(destination) {
  const parent = dirname(destination), prefix = `${basename(destination)}.backup-`;
  for (const name of readdirSync(parent)) {
    if (!name.startsWith(prefix)) continue;
    const oldPath = resolve(parent, name), skillFile = resolve(oldPath, "SKILL.md");
    if (!existsSync(skillFile)) continue;
    const contents = readFileSync(skillFile, "utf8");
    if (!/^name: memo-agent-did-opbnb-testnet$/m.test(contents)) continue;
    moveDirectory(oldPath, resolve(backupRoot(), `${name}-${randomUUID()}`));
  }
}
