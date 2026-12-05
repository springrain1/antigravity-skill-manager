# Antigravity Skills Manager (`skill-manager`)

[English](README.md) | 简体中文

面向 **Google Antigravity 2.0** 的原生技能管理插件（MCP App）。支持按项目精准开启或关闭全局与内置技能，从源头上减少每轮对话注入上下文的冗余技能 Token，并提供多选批量操作与自定义技能分组管理。

本仓库内置**零运行时依赖**预构建产物（[`dist/server.mjs`](dist/server.mjs) + [`dist/app.html`](dist/app.html)），克隆或拷贝到新电脑后**无需执行 `npm install`**，只需本机装有 Node.js ≥ 20 即可一键安装使用。

---

## 核心特性

- **按项目与全局默认精准切换**：通过读写项目根目录下的 `.agents/skills.json`（以及全局 `~/.gemini/config/skills.json`）顶层 `exclude` 字段实现，直接跳过不需要的技能加载。**零侵入**，不会修改 `~/.agents/skills` 中的任何 `SKILL.md` 文件或外部技能仓库。
- **真实降低上下文 Token 注入**：顶部实时统计当前项目已启用/已关闭技能数及预计注入与节省 Token，帮助裁剪冗余全局技能；对不可通过 `skills.json` 排除的插件技能置灰标明原因，由所属插件总开关统一控制，不提供无效假开关。
- **多选批量操作**：支持关键词搜索、来源筛选（全部 / 全局 / 内置 / 插件）、排序（按名称 / 按 Token 降序 / 已关闭优先）、全选、`Shift` 范围连选、一键批量开启/关闭、批量加入/移出分组。
- **自定义技能分组**：支持新建、重命名、删除分组；支持在技能条目上点击分组标签的 **`×`** 直接移出分组；支持对当前项目一键执行 **开组 / 关组 / 仅此组**（开启本组技能并关闭其余用户全局技能）；归组成功后自动清空当前勾选。
- **极低自身上下文开销**：除 1 个极简入口工具 `open_skill_manager` 外，其余 9 个数据读写、分组与语言工具全部标记为 `visibility: ["app"]`（模型不可见、**0 model tokens**），不附带额外规则或冗长提示词。
- **中英双语自适应**：自动跟随 Antigravity 宿主语言（`zh*` 显示简体中文，其他语言显示英文），并支持顶栏 `EN / 中文` 按钮一键切换与持久化保存。
- **跨平台且免依赖安装**：支持 Windows、macOS、Linux，界面自动适配 Antigravity 亮色与暗色主题。

---

## 安装与卸载

### 前置要求

- **Google Antigravity 2.0**
- **Node.js ≥ 20**（服务端运行环境）

### 方式一：一键脚本安装（推荐，无需 `npm install`）

```powershell
# Windows (PowerShell)
git clone https://github.com/springrain1/antigravity-skill-manager.git
cd antigravity-skill-manager
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

```bash
# macOS / Linux
git clone https://github.com/springrain1/antigravity-skill-manager.git
cd antigravity-skill-manager
bash ./install.sh
```

> 若从仓库目录直接运行 `.\install.ps1`（如已设置脚本执行策略），效果完全一致。脚本会自动将运行所需的 6 个文件部署到 `~/.gemini/config/plugins/skill-manager/`，并清理旧版本遗留的开发期文件（不会触碰已保存的分组数据）。

### 方式二：手动安装（仅需 5 个核心文件）

如果不想运行脚本，只需将下列文件按目录结构复制到 `~/.gemini/config/plugins/skill-manager/`（Windows 为 `%USERPROFILE%\.gemini\config\plugins\skill-manager\`）：

```text
~/.gemini/config/plugins/skill-manager/
├── plugin.json
├── mcp_config.json
├── assets/
│   └── logo.svg
└── dist/
    ├── server.mjs
    └── app.html
```

Antigravity 会自动发现新插件并在侧边栏挂载入口；若此前已运行过旧版本，请在 **MCP Servers** 设置页点击重启 `skill-manager_manager`。

### 卸载

- 在 Antigravity 的 **Customizations / Installed** 页面卸载 **Skills Manager**，或直接删除插件目录 `~/.gemini/config/plugins/skill-manager/`。
- 自定义分组数据独立保存在 `plugin_data/skill-manager/groups.json`，卸载插件目录不会误删已有分组配置；如需彻底清理可一并删除该文件。

---

## 使用指南与注意事项

### 打开入口

1. **左侧边栏全屏视图**：点击左侧导航栏中的 **Skills Manager**
2. **右侧辅助面板**：点击侧边栏 `+` 菜单中的 **Skills Manager**
3. **对话触发**：向助手发送“打开 Skills Manager 面板”等指令

### 推荐工作流

1. 在顶部下拉框选择目标项目（或点击 **`+ 添加项目`** 手动录入本地项目目录；也可切换到 **全局默认** 编辑全局 `skills.json`）。
2. 按技术栈或场景在左侧新建分组（例如 `FPGA`、`Obsidian`、`文档写作`），多选技能（支持 `Shift` 连选）一键归组。
3. 在当前项目中点击分组卡片上的 **仅此组**、**开组** 或 **关组**，或直接切换单条技能开关。
4. 如需把某项技能从某个分组取消归属，直接点击该技能行分组标签上的 **`×`**，或切到该分组视图勾选后点击 **`移出此分组`**。

### 关键机制与注意事项

- **按目录名精确匹配**：Antigravity 的 `skills.json` 顶层 `exclude` 按技能所在**文件夹名**匹配（而非 `SKILL.md` 的 `name` 字段）。当两者不一致时，面板会自动以目录名 badge 展示并正确写入目录名。
- **零侵入与 Git 工作区友好**：
  - 修改 `exclude` 时会完整保留原 `skills.json` 中的 `entries`、`inherits` 等其它配置字段。
  - 当清空全部排除项且文件内无其它字段时，会自动删除空的 `skills.json`，避免在项目里留下空配置文件。
  - 如果项目使用 Git 管理且不希望将个人技能偏好提交到团队仓库，建议将 `.agents/skills.json` 加入项目 `.git/info/exclude`。
- **全局默认作用域提示**：在「全局默认 (`~/.gemini/config/skills.json`)」中关闭的技能会对所有项目生效，面板会以红色「全局已关」提示，需在全局默认视图中重新开启。
- **插件技能**：来自已安装插件（如 `agy-powertools`、`ponytail`）的技能无法通过 `skills.json` 单独排除，须在插件管理页面启停对应插件。
- **即时生效**：每次开关或分组应用都会以无 BOM UTF-8 原子写入磁盘，**无需重启 Antigravity**，下一轮对话直接生效。

---

## 数据路径与跨设备迁移

| 数据类型 | Windows 路径 | macOS / Linux 路径 |
| :--- | :--- | :--- |
| 插件运行目录 | `%USERPROFILE%\.gemini\config\plugins\skill-manager\` | `~/.gemini/config/plugins/skill-manager/` |
| 自定义分组与自定义项目 | `%USERPROFILE%\.gemini\antigravity\plugin_data\skill-manager\groups.json` | `~/.gemini/antigravity/plugin_data/skill-manager/groups.json` |
| 项目级技能排除配置 | `<项目根目录>\.agents\skills.json` | `<项目根目录>/.agents/skills.json` |
| 全局默认技能排除配置 | `%USERPROFILE%\.gemini\config\skills.json` | `~/.gemini/config/skills.json` |

**迁移到新电脑**：在新电脑运行安装脚本后，将旧电脑的 `groups.json` 复制到新电脑同位置即可恢复全部分组（若其中 `customProjects` 包含旧电脑绝对路径，按需删除该字段或重新添加即可）。

---

## 项目结构与 MCP 架构

### 目录结构

```text
antigravity-skill-manager/
├── assets/
│   └── logo.svg           # 单色线性插件图标（适配亮/暗主题）
├── dist/                  # 预构建零依赖运行产物（提交到仓库以便免安装部署）
│   ├── app.html           # esbuild 打包的单文件 MCP App 前端
│   └── server.mjs         # esbuild 打包的单文件 MCP Stdio 服务端
├── lib/
│   ├── groups.mjs         # 分组与自定义项目持久化存储
│   ├── manifest.mjs       # .agents/skills.json 原子读写与保留字段合并
│   └── scanner.mjs        # 项目发现、多源技能扫描与 frontmatter Token 估算
├── scripts/
│   └── build.mjs          # 前端 + 服务端双端单文件构建与校验脚本
├── test/
│   └── core.test.mjs      # Node 原生单元测试（node:test）
├── ui/
│   ├── template.html      # 界面模板与宿主主题样式变量
│   ├── i18n.js            # 中英双语词典与宿主语言自动识别
│   └── app.js             # MCP App 交互逻辑
├── server.mjs             # MCP Server 源码入口
├── plugin.json            # Antigravity 插件清单
├── mcp_config.json        # MCP Server 启动配置（指向 dist/server.mjs）
├── install.ps1            # Windows 一键部署与热重启脚本
├── install.sh             # macOS / Linux 一键部署与热重启脚本
└── package.json
```

### MCP 资源与工具

- **UI 资源**：`ui://skill-manager/app.html`（MIME 类型 `text/html;profile=mcp-app`，每次打开按需读取）
- **模型可见工具（1 个）**：
  - `open_skill_manager`：注册左侧栏 `global` 与右侧面板 `aux_pane` 双入口，返回初始状态快照并挂载界面。
- **App-Only 工具（9 个，`visibility: ["app"]`，不占模型上下文）**：
  - `app_get_state`、`app_set_skills_enabled`、`app_apply_group`、`app_save_group`、`app_delete_group`、`app_modify_group_members`、`app_add_project`、`app_remove_custom_project`、`app_set_locale`

---

## 本地开发、测试与热重载

修改源码（`server.mjs`、`lib/*.mjs`、`ui/*`）后，执行以下命令完成测试、构建与热部署：

```powershell
# 1. 首次开发安装构建依赖（@modelcontextprotocol/sdk、@modelcontextprotocol/ext-apps、esbuild）
npm install

# 2. 运行单元测试与双端单文件打包
npm test
npm run build

# 3. 部署到本机插件目录并自动热重启 MCP 服务
powershell -ExecutionPolicy Bypass -File .\install.ps1   # macOS / Linux: bash ./install.sh
```

> 在 Antigravity 内置终端执行安装脚本且存在 `ANTIGRAVITY_LS_ADDRESS` 与 `ANTIGRAVITY_CSRF_TOKEN` 时，会自动调用 `RefreshMcpServers` 热重启 `skill-manager_manager`；若在系统独立终端运行，请在 **MCP Servers** 设置页重启 `skill-manager_manager` 后重新打开面板即可加载最新版本。
