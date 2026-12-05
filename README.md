# Antigravity Skills Manager (`skill-manager`)

English | [简体中文](README_ZH.md)

<img width="1280" height="764" alt="Snipaste_2026-12-05_21-23-39" src="https://github.com/user-attachments/assets/42ffd44d-a01b-4bec-95dd-e159c154eeb3" />


A native MCP App plugin for **Google Antigravity 2.0** that lets you enable or disable global and built-in skills on a per-project basis—reducing unnecessary skill context token injection on every turn, with multi-select batch actions and custom skill groups.

This repository includes **zero-runtime-dependency** prebuilt bundles ([`dist/server.mjs`](dist/server.mjs) + [`dist/app.html`](dist/app.html)). After cloning or copying to another machine, **no `npm install` is required**—only **Node.js ≥ 20** is needed to install and run.

---

## Features

- **Per-Project & Global Default Toggles**: Reads and writes the top-level `exclude` array in `<project>/.agents/skills.json` (and `~/.gemini/config/skills.json`), skipping unwanted skills before context injection. **Non-invasive**: never modifies `SKILL.md` files or external skill repositories under `~/.agents/skills`.
- **Real Context Token Reduction**: Displays live enabled/disabled skill counts and estimated injected vs. saved tokens at the top of the panel. Plugin-bundled skills (which cannot be excluded individually via `skills.json`) are clearly marked and disabled with an explanation instead of showing misleading toggles.
- **Multi-Select Batch Operations**: Search by name/folder/description, filter by source (All / Global / Built-in / Plugin), sort by name, token estimate (descending), or disabled-first, select all, `Shift`-click range selection, batch enable/disable, and batch add/remove from groups.
- **Custom Skill Groups**: Create, rename, and delete groups; remove a skill from a group directly via the **`×`** button on its group badge; apply **Enable Group**, **Disable Group**, or **Only This Group** (enables the group and excludes all other user-global skills) to the active project; automatically clears checked selections after adding to groups.
- **Minimal Context Footprint**: Exposes only 1 concise model-visible tool (`open_skill_manager`). All 9 read/write/group/locale management tools use `visibility: ["app"]` (**0 model tokens**), with no extra rules or bulky prompt files injected.
- **Bilingual UI (EN / 简体中文)**: Automatically follows Antigravity's host locale (`zh*` → Chinese, others → English), with a top-bar `EN / 中文` toggle persisted across sessions.
- **Cross-Platform & Zero Runtime Dependencies**: Works on Windows, macOS, and Linux, adapting automatically to Antigravity light and dark themes.

---

## Installation & Uninstallation

### Prerequisites

- **Google Antigravity 2.0**
- **Node.js ≥ 20**

### Option 1: One-Command Install (Recommended, no `npm install` needed)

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

> The installer copies the 6 runtime files into `~/.gemini/config/plugins/skill-manager/` and cleans up any legacy dev files in the target plugin folder while preserving your saved groups in `plugin_data`.

### Option 2: Manual Install (5 Core Files Only)

Copy the following files with their folder layout into `~/.gemini/config/plugins/skill-manager/` (on Windows: `%USERPROFILE%\.gemini\config\plugins\skill-manager\`):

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

Antigravity automatically discovers the plugin. If you are upgrading an already-running instance, restart `skill-manager_manager` in **MCP Servers** settings.

### Uninstall

- Uninstall **Skills Manager** from Antigravity's **Customizations / Installed** page, or delete `~/.gemini/config/plugins/skill-manager/`.
- Custom group definitions are stored separately in `plugin_data/skill-manager/groups.json` and are not deleted with the plugin folder; remove that file as well if you want a full cleanup.

---

## Usage & Behavior Notes

### Where to Open

1. **Left Sidebar (Full View)**: Click **Skills Manager** in the left navigation rail.
2. **Right Auxiliary Pane**: Click **Skills Manager** under the side pane `+` menu.
3. **Via Chat**: Ask the assistant to open the Skills Manager panel.

### Recommended Workflow

1. Select a project from the top dropdown (click **`+ Add Project`** to register a local folder manually, or select **Global Default** to edit `~/.gemini/config/skills.json`).
2. Create custom groups in the left sidebar (e.g., `FPGA`, `Obsidian`, `Writing`) and assign skills using multi-select (`Shift`-click supported).
3. Use **Only** (Only This Group), **Enable**, **Disable**, or individual switches to tailor active skills for the selected project.
4. To unassign a skill from a group, click **`×`** directly on its group badge in the skill row, or open that group view, select items, and click **`Remove from Group`**.

### Important Details

- **Matched by Folder Name**: Antigravity matches `skills.json` `exclude` entries by the skill's **directory name** (not frontmatter `name`). When they differ, the UI displays the folder badge and writes the exact directory name.
- **Clean Git Repositories**:
  - Updating `exclude` preserves all existing fields in `skills.json` (such as `entries` and `inherits`).
  - When `exclude` becomes empty and no other fields exist in `skills.json`, the empty file is removed automatically.
  - If you prefer not to commit per-developer excludes to a shared Git repository, add `.agents/skills.json` to `.git/info/exclude`.
- **Global Default Precedence**: Skills excluded in the Global Default scope (`~/.gemini/config/skills.json`) remain hidden across all projects until re-enabled there (indicated by an `Off Globally` badge).
- **Plugin-Bundled Skills**: Skills shipped inside installed plugins cannot be excluded via `skills.json`; toggle their parent plugin on the Customizations page instead.
- **Live Effect**: Changes are written atomically as BOM-free UTF-8 and take effect on your **next conversation turn** without restarting Antigravity.

---

## Data Locations & Cross-Machine Migration

| Data | Windows Path | macOS / Linux Path |
| :--- | :--- | :--- |
| Installed plugin directory | `%USERPROFILE%\.gemini\config\plugins\skill-manager\` | `~/.gemini/config/plugins/skill-manager/` |
| Groups & custom projects | `%USERPROFILE%\.gemini\antigravity\plugin_data\skill-manager\groups.json` | `~/.gemini/antigravity/plugin_data/skill-manager/groups.json` |
| Project-level exclusions | `<project-root>\.agents\skills.json` | `<project-root>/.agents/skills.json` |
| Global default exclusions | `%USERPROFILE%\.gemini\config\skills.json` | `~/.gemini/config/skills.json` |

**Migrating to a new machine**: Run the install script on the new machine, then copy `groups.json` from the old machine to the same location (remove or update any machine-specific `customProjects` paths if needed).

---

## Project Structure & MCP Architecture

### Repository Layout

```text
antigravity-skill-manager/
├── assets/
│   └── logo.svg           # Monochrome line-art icon (light/dark adaptive)
├── dist/                  # Prebuilt zero-dependency runtime artifacts
│   ├── app.html           # Single-file MCP App UI bundled by esbuild
│   └── server.mjs         # Single-file MCP Stdio server bundled by esbuild
├── lib/
│   ├── groups.mjs         # Group & custom project persistence
│   ├── manifest.mjs       # Atomic .agents/skills.json read/write & field preservation
│   └── scanner.mjs        # Project discovery, multi-source skill scan, token estimation
├── scripts/
│   └── build.mjs          # Dual UI + server bundle build and validation script
├── test/
│   └── core.test.mjs      # Unit tests using Node built-in test runner
├── ui/
│   ├── template.html      # HTML shell and host theme CSS variables
│   ├── i18n.js            # EN / ZH dictionary and host locale detection
│   └── app.js             # MCP App client logic
├── server.mjs             # MCP Server entry source
├── plugin.json            # Antigravity plugin manifest
├── mcp_config.json        # MCP Server config pointing to dist/server.mjs
├── install.ps1            # Windows installer & MCP hot-reload script
├── install.sh             # macOS / Linux installer & MCP hot-reload script
└── package.json
```

### MCP Surface

- **UI Resource**: `ui://skill-manager/app.html` (`text/html;profile=mcp-app`, read dynamically on open)
- **Model-Visible Tool (1)**:
  - `open_skill_manager`: Registers `global` (sidebar) and `aux_pane` (side pane) entrypoints and returns the initial state snapshot.
- **App-Only Tools (9, `visibility: ["app"]`, 0 model tokens)**:
  - `app_get_state`, `app_set_skills_enabled`, `app_apply_group`, `app_save_group`, `app_delete_group`, `app_modify_group_members`, `app_add_project`, `app_remove_custom_project`, `app_set_locale`

---

## Development, Testing & Hot Reload

After modifying source files (`server.mjs`, `lib/*.mjs`, `ui/*`):

```powershell
# 1. Install build/dev dependencies (@modelcontextprotocol/sdk, @modelcontextprotocol/ext-apps, esbuild)
npm install

# 2. Run unit tests and rebuild zero-dependency bundles
npm test
npm run build

# 3. Deploy to local plugin directory and auto-reload MCP server
powershell -ExecutionPolicy Bypass -File .\install.ps1   # macOS / Linux: bash ./install.sh
```

> When run inside an Antigravity terminal with `ANTIGRAVITY_LS_ADDRESS` and `ANTIGRAVITY_CSRF_TOKEN` set, the install script automatically calls `RefreshMcpServers` to restart `skill-manager_manager`. Otherwise, restart `skill-manager_manager` from **MCP Servers** settings and reopen the panel.
