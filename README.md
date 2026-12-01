# MEMO Agent DID · opBNB Testnet Skill

本仓库只提供 [`memo-agent-did-opbnb-testnet`](skills/memo-agent-did-opbnb-testnet/SKILL.md)。它支持 opBNB Testnet（chain ID `5611`）上的 Agent DID 注册、Invitation/Offer 配对、钱包管理关系双签、身份生命周期和实例管理。核心是可由任意 Agent 阅读的 `SKILL.md` 和独立 Node CLI，不依赖特定模型。Agent 身份密钥留在运行 CLI 的机器的系统密钥库；平台负责发送测试链交易。

## 安装

Agent 所在设备需要 Node.js 22.5.0 或更新版本、终端和系统密钥库。Skill 的唯一代码来源是 [memoio/agent_did_skill](https://github.com/memoio/agent_did_skill)。先确认**当前 Agent 的 Skill 安装目录**：即宿主从中加载 `memo-agent-did-opbnb-testnet/SKILL.md` 的目录。任意厂商、同一厂商的多个 Agent 都各用不同的绝对安装目录；不知道安装位置时查看宿主的 Skill 配置，不按 Agent 的运行工作目录猜测，也不从其他 Agent 的身份清单中选择 DID。通用安装命令为：

```sh
git clone --branch v0.2.8 --single-branch https://github.com/memoio/agent_did_skill.git
cd agent_did_skill
node scripts/install.mjs --target runtime --dest "/absolute/path/read/by/this-agent/memo-agent-did-opbnb-testnet"
```

安装器复制 Skill、准备锁定依赖，并为这个目录生成 Agent ID 和本地 DID。已有**已绑定**目录升级时增加 `--upgrade`；它核验并返回原 DID。旧版未绑定目录先核实原使用者，按下方流程认领。安装和初始化不注册链上 DID，也不发送交易。安装路径必须由该 Agent 的宿主实际读取，单纯创建目录不会让宿主自动加载 Skill。身份只按 Skill 安装目录区分，Agent 运行时切换工作目录不会更换 DID。若两个路径通过符号链接指向同一份 Skill 安装文件，它们仍代表同一个 Agent 身份；安装器拒绝把符号链接本身作为新安装目标。

支持 Skills 的宿主也可安装固定版本，但先核对安装后的实际目录是否只供当前实例使用，再在该目录准备依赖和身份：

```sh
npx skills add memoio/agent_did_skill@v0.2.8 --skill memo-agent-did-opbnb-testnet -g
SKILL_DIR="/absolute/path/actually/read/by/this-agent/memo-agent-did-opbnb-testnet"
cd "$SKILL_DIR"
node scripts/setup-runtime.mjs
node bin/memo-agent-opbnb-testnet agent init --new-instance
node bin/memo-agent-opbnb-testnet config check
```

`skills add` 本身只安装文件，不准备 Node 依赖或 DID。若它安装到多个 Agent 共用的目录，该目录不能作为不同实例的身份边界；改用上述通用安装器分别安装。`agent init --new-instance` 对已绑定目录返回原 DID。

安装器还提供快捷目标，仅适合对应目录由**一个** Agent 实例独占的情况：

```sh
node scripts/install.mjs --target codex-user
node scripts/install.mjs --target claude-user
```

安装目标与厂商名称无关。同一厂商有两个 Agent 时，也分别使用 `runtime --dest` 指向两个不同的 Skill 安装目录：

| 运行环境 | 安装目标 | 使用方式 |
| --- | --- | --- |
| 任意 Agent 实例 | `runtime --dest <独立绝对目录>` | 首选；每个实例选不同的实际目录 |
| 由单一实例独占的标准目录 | `agent-user`、`agent-project`、`codex-user`、`codex-project`、`claude-user` 或 `claude-project` | 仅在确认宿主读取且不与其他实例共用时使用 |

仓库中的 `agents/openai.yaml` 和 `.codex-plugin` 只是对应宿主的可选入口，其他 Agent 直接使用 `SKILL.md` 与 CLI。GitHub 安装器升级已绑定目录时需显式加 `--upgrade`；旧程序目录会被备份，DID 保持不变。旧版未绑定目录必须先核对原使用者，按下方命令认领后再升级。安装只创建本地 DID，不注册上链或发送交易。仅提供网页聊天、不能访问本机文件、终端或系统密钥库的 Agent，需要先连接具备这些能力的本地运行环境。

旧版安装目录认领示例：先在新版仓库的 Skill 目录运行 `node scripts/setup-runtime.mjs`，再回到仓库根目录执行以下命令。`OLD_SKILL` 必须是原 Agent 实际使用的安装目录；脚本会核对原 DID 和系统密钥库，不更换密钥。

```sh
OLD_SKILL="/absolute/path/to/existing/memo-agent-did-opbnb-testnet"
node scripts/claim-installation.mjs --dest "$OLD_SKILL" --agent "<核实的原 agentId>" --expect-did "<完整的原 DID>"
node scripts/install.mjs --target runtime --dest "$OLD_SKILL" --upgrade
```

给 Agent 的安装提示词（[Skill 的 GitHub 目录](https://github.com/memoio/agent_did_skill/tree/main/skills/memo-agent-did-opbnb-testnet)）：

> 请从 `https://github.com/memoio/agent_did_skill` 安装或更新 `memo-agent-did-opbnb-testnet`，阅读其 `SKILL.md` 并完成依赖准备与 `config check`。先核对当前实例的 DID，不得复用其他客户端身份；需要我确认注册资料时请暂停。只报告 Agent ID、DID 和当前状态，不展示凭据或密钥。Invitation 的实际文件名由管理系统自动写入交付给你的短指令。

## 连接平台

Skill 内置共享测试服务器的公开配置：API 为 `https://agent-did-test.memolabs.net`，chain ID 为 `5611`，DID Registry 为 `0x456Df7c0C189BF0187a8c0A70c713F8Da609c9d7`，Management Registry 为 `0x9e589B142543ea9E15eE25C53823354319dB3929`。每次链操作仍与平台 `/api/v1/chain/config` 比较部署 ID、创世块与合约地址，不匹配就停止。它不包含 Relayer 私钥。

若需连接另一份经过核验的部署（包括本机开发环境），请**同时**配置以下三项；只覆盖其中一部分会报错：

```sh
export MEMO_AGENT_OPBNB_API_URL="https://<该部署的域名>"
export MEMO_AGENT_OPBNB_DID_REGISTRY="<该部署的 DID Registry 地址>"
export MEMO_AGENT_OPBNB_MANAGEMENT_REGISTRY="<该部署的 Management Registry 地址>"
```

新安装默认连接上述 HTTPS 平台。已有安装不会自动更新；Skills 安装应切换到新的固定版本并重新运行 `node scripts/setup-runtime.mjs`，GitHub 安装器应在新版本仓库中对原安装目标加 `--upgrade`。已设置的 `MEMO_AGENT_OPBNB_*` 环境变量仍优先于内置值，需移除旧的本机覆盖或同时更新三项。运行 `node bin/memo-agent-opbnb-testnet config check` 可只读核对实际 API 与公开合约配置，不需要选择 Agent ID 或签名。升级不会迁移或替换各 Agent 的本机密钥库身份。

## 创建 DID、注册及生成 Offer

同一主机上每个独立 Agent 实例有不同的安装目录和本地 DID。安装器自动生成身份；通过 Skills 安装的实例在准备依赖后运行 `agent init --new-instance`。后续在该目录运行 CLI 会自动选中本实例，`--agent` 若传入其他实例 ID 则拒绝。安装后只读核对：

```sh
node bin/memo-agent-opbnb-testnet agent list
node bin/memo-agent-opbnb-testnet identity status
```

新 Agent 的 `document.json` 与 `profile.template.json` 位于返回的 `stateDirectory`。把模板复制为 `profile.json`，填写并确认非空的名称与描述，然后单独注册：

```sh
AGENT_STATE="/absolute/path/from/agent-list/stateDirectory"
node bin/memo-agent-opbnb-testnet register --profile "$AGENT_STATE/profile.json"
node bin/memo-agent-opbnb-testnet pair offer create "$AGENT_STATE/offers/agent.memo-offer.json" agent.read 30 900
```

`agent init` 不发送交易；`register` 才请求平台发送注册交易。此 Offer 示例权限上限为 `agent.read`，最长管理期限 30 天，文件有效期 900 秒。钱包用户在 Console 导入 Offer 并签名，Agent 使用同一返回 ID 执行 `binding pending`、`binding inspect <requestId>`、`binding approve <requestId>`。新 Agent 接受 Invitation 时，先带返回 ID 运行 `pair invitation accept <invitation.json>` 领取；确认 Profile 并独立注册后，重复接受命令完成配对。

已有默认目录中的注册 DID 应由原 Agent 一次性领取，领取时必须核对完整 DID：`node bin/memo-agent-opbnb-testnet agent claim-default <原Agent-ID> --expect-did <现有DID>`。之后使用上方的 `scripts/claim-installation.mjs` 将原客户端安装目录与该 DID 绑定，再升级程序。这些操作不更换钥匙或发送交易。

安装后可直接发给 Agent 的 Offer 提示词：

> 请阅读已安装的 `memo-agent-did-opbnb-testnet/SKILL.md`。先从本实例独立目录运行 `agent list`，只核对本实例身份；Skill 已安装不代表本 Agent 以前有 DID，不能沿用另一实例的 DID。如果本 Agent 的 DID 已注册且尚未绑定，请用权限 `agent.read`、最长 30 天、有效期 900 秒，在该 Agent 的独立 `offers` 目录中新建 Offer。只返回 DID、exchangeId、文件路径和到期时间；不要输出文件内容或密钥。

安装本身不会创建 Offer。更多命令和签名校验要求见 [SKILL.md](skills/memo-agent-did-opbnb-testnet/SKILL.md)。

## 离线验证

```sh
npm ci --prefix skills/memo-agent-did-opbnb-testnet --ignore-scripts --no-audit --no-fund
npm run check
```

`check` 不会注册 DID 或发送测试链交易。
