import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const GLOBAL_SCOPE_ID = '__global__';

export function resolvePluginDataDir(cliDataDir, homeDir = os.homedir()) {
  const cleaned = typeof cliDataDir === 'string' ? cliDataDir.trim() : '';
  const dir =
    cleaned && !cleaned.includes('${PLUGIN_DATA}')
      ? path.resolve(cleaned)
      : path.join(homeDir, '.gemini', 'antigravity', 'plugin_data', 'skill-manager');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function fileUriToPath(uri) {
  if (typeof uri !== 'string' || !uri.trim()) return null;
  const raw = uri.trim();
  if (!raw.startsWith('file://')) return path.resolve(raw);
  try {
    return fileURLToPath(raw);
  } catch {
    try {
      let decoded = decodeURIComponent(raw.replace(/^file:\/\//i, ''));
      if (/^\/[a-zA-Z]:/.test(decoded)) decoded = decoded.slice(1);
      return path.normalize(decoded);
    } catch {
      return null;
    }
  }
}

function normalizePathKey(p) {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function listProjects(customProjects = [], opts = {}) {
  const homeDir = opts.homeDir || os.homedir();
  const projectsDir = path.join(homeDir, '.gemini', 'config', 'projects');
  const projects = [];
  const seenIds = new Set();

  if (fs.existsSync(projectsDir)) {
    for (const entry of fs.readdirSync(projectsDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const fullPath = path.join(projectsDir, entry.name);
      let data;
      try {
        data = JSON.parse(fs.readFileSync(fullPath, 'utf8').replace(/^\uFEFF/, ''));
      } catch {
        continue;
      }
      const resources = data?.projectResources?.resources;
      if (!Array.isArray(resources) || resources.length === 0) continue;

      const paths = [];
      const seenPathKeys = new Set();
      for (const r of resources) {
        const uri = r?.folderUri || r?.gitFolder?.folderUri;
        const localPath = fileUriToPath(uri);
        if (!localPath) continue;
        const normKey = normalizePathKey(localPath);
        if (seenPathKeys.has(normKey)) continue;
        seenPathKeys.add(normKey);
        if (fs.existsSync(localPath)) {
          paths.push(localPath);
        }
      }
      if (paths.length === 0) continue;

      const id = String(data.id || entry.name.replace(/\.json$/, ''));
      if (seenIds.has(id)) continue;
      seenIds.add(id);

      projects.push({
        id,
        name: String(data.name || path.basename(paths[0])),
        paths,
        isGlobal: false,
        isCustom: false,
      });
    }
  }

  for (const cp of customProjects) {
    if (!cp?.id || !Array.isArray(cp.paths) || cp.paths.length === 0) continue;
    const validPaths = cp.paths.filter((p) => typeof p === 'string' && fs.existsSync(p));
    if (seenIds.has(cp.id)) continue;
    seenIds.add(cp.id);
    projects.push({
      id: cp.id,
      name: String(cp.name || path.basename(cp.paths[0])),
      paths: validPaths.length > 0 ? validPaths : cp.paths,
      missing: validPaths.length === 0,
      isGlobal: false,
      isCustom: true,
    });
  }

  projects.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN', { sensitivity: 'base' }));

  const globalScope = {
    id: GLOBAL_SCOPE_ID,
    name: '全局默认 (~/.gemini/config)',
    paths: [path.join(homeDir, '.gemini', 'config')],
    isGlobal: true,
    isCustom: false,
  };

  return [globalScope, ...projects];
}

function unquoteYaml(val) {
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function parseSkillFrontmatter(skillMdPath, fallbackName = '') {
  let raw = '';
  try {
    raw = fs.readFileSync(skillMdPath, 'utf8').replace(/^\uFEFF/, '');
  } catch {
    return {
      name: fallbackName,
      description: '',
      tokenEstimate: Math.ceil((fallbackName.length + skillMdPath.length + 24) / 3.5),
    };
  }

  let name = fallbackName;
  let description = '';

  const match = raw.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---(?:[ \t]*\r?\n|$)/);
  if (match) {
    const lines = match[1].split(/\r?\n/);
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const kv = line.match(/^([A-Za-z0-9_-]+)[ \t]*:[ \t]*(.*)$/);
      if (!kv) {
        i++;
        continue;
      }
      const key = kv[1].toLowerCase();
      let rest = kv[2].trim();
      if (key === 'name' || key === 'description') {
        if (/^[>|][+-]?$/.test(rest)) {
          const isFolded = rest.startsWith('>');
          const blockLines = [];
          let j = i + 1;
          while (j < lines.length) {
            const nextLine = lines[j];
            if (nextLine.trim() === '') {
              blockLines.push('');
              j++;
              continue;
            }
            if (/^[ \t]+/.test(nextLine)) {
              blockLines.push(nextLine.trim());
              j++;
            } else {
              break;
            }
          }
          const joined = isFolded
            ? blockLines.filter((l, idx, arr) => l !== '' || (idx > 0 && idx < arr.length - 1)).join(' ')
            : blockLines.join('\n');
          if (key === 'name' && joined.trim()) name = joined.trim();
          if (key === 'description') description = joined.trim();
          i = j;
          continue;
        } else if (rest === '') {
          // Handle indented continuation lines with empty first line
          const contLines = [];
          let j = i + 1;
          while (j < lines.length && /^[ \t]+/.test(lines[j])) {
            contLines.push(lines[j].trim());
            j++;
          }
          const joined = contLines.join(' ').trim();
          if (key === 'name' && joined) name = unquoteYaml(joined);
          if (key === 'description' && joined) description = unquoteYaml(joined);
          i = j;
          continue;
        } else {
          // Check if followed by indented continuation lines for plain multiline scalar
          const contLines = [unquoteYaml(rest)];
          let j = i + 1;
          while (j < lines.length && /^[ \t]+/.test(lines[j]) && !/^[ \t]*[A-Za-z0-9_-]+:/.test(lines[j])) {
            contLines.push(lines[j].trim());
            j++;
          }
          const val = contLines.join(' ').trim();
          if (key === 'name' && val) name = val;
          if (key === 'description') description = val;
          i = j;
          continue;
        }
      }
      i++;
    }
  }

  const tokenEstimate = Math.ceil((name.length + skillMdPath.length + description.length + 24) / 3.5);
  return { name: name || fallbackName, description, tokenEstimate };
}

function scanSkillFolder(baseDir, meta) {
  const results = [];
  if (!baseDir || !fs.existsSync(baseDir)) return results;

  let entries;
  try {
    entries = fs.readdirSync(baseDir, { withFileTypes: true });
  } catch {
    return results;
  }

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const skillDir = path.join(baseDir, entry.name);
    const skillMdPath = path.join(skillDir, 'SKILL.md');
    if (!fs.existsSync(skillMdPath)) continue;

    const { name, description, tokenEstimate } = parseSkillFrontmatter(skillMdPath, entry.name);
    results.push({
      id: meta.idPrefix ? `${meta.idPrefix}:${entry.name}` : entry.name,
      key: entry.name,
      folder: entry.name,
      name,
      description,
      source: meta.source,
      pluginName: meta.pluginName || null,
      path: skillMdPath,
      tokenEstimate,
      excludable: meta.excludable,
      nonExcludableReason: meta.nonExcludableReason || null,
    });
  }

  return results;
}

function readDisabledPlugins(homeDir) {
  const configPath = path.join(homeDir, '.gemini', 'config', 'config.json');
  const map = {};
  if (!fs.existsSync(configPath)) return map;
  try {
    const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, ''));
    if (cfg && typeof cfg.plugins === 'object' && cfg.plugins) {
      for (const [dir, val] of Object.entries(cfg.plugins)) {
        if (val && typeof val.enabled === 'boolean') {
          map[dir] = !val.enabled;
        }
      }
    }
  } catch {
    // ignore read errors on config.json
  }
  return map;
}

export function scanSkills(projectPaths = [], opts = {}) {
  const homeDir = opts.homeDir || os.homedir();
  const skills = [];
  const seenGlobalKeys = new Set();

  // 1. User global skills: ~/.agents/skills and ~/.gemini/config/skills
  const globalDirs = [
    path.join(homeDir, '.agents', 'skills'),
    path.join(homeDir, '.gemini', 'config', 'skills'),
  ];
  for (const dir of globalDirs) {
    for (const item of scanSkillFolder(dir, {
      source: 'user_global',
      excludable: true,
    })) {
      if (seenGlobalKeys.has(item.key)) continue;
      seenGlobalKeys.add(item.key);
      skills.push(item);
    }
  }

  // 2. Builtin skills (verified excludable by folder name)
  const builtinDir = path.join(homeDir, '.gemini', 'antigravity', 'builtin', 'skills');
  for (const item of scanSkillFolder(builtinDir, {
    source: 'builtin',
    excludable: true,
  })) {
    if (seenGlobalKeys.has(item.key)) continue;
    seenGlobalKeys.add(item.key);
    skills.push(item);
  }

  // 3. Installed enabled plugin skills (not excludable via skills.json; managed at plugin level)
  const pluginsDir = path.join(homeDir, '.gemini', 'config', 'plugins');
  const disabledOverrides = readDisabledPlugins(homeDir);
  if (fs.existsSync(pluginsDir)) {
    for (const entry of fs.readdirSync(pluginsDir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const pluginDir = path.join(pluginsDir, entry.name);
      const manifestPath = path.join(pluginDir, 'plugin.json');
      if (!fs.existsSync(manifestPath)) continue;

      let pluginName = entry.name;
      let defaultDisabled = false;
      try {
        const raw = fs.readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, '');
        const pj = JSON.parse(raw);
        if (pj?.name) pluginName = String(pj.name);
        if (pj?.disabled === true) defaultDisabled = true;
      } catch {
        // plugin.json may use JSONC comments; fall back to dir name
      }

      const isDisabled =
        entry.name in disabledOverrides ? disabledOverrides[entry.name] : defaultDisabled;
      if (isDisabled) continue;

      const pluginSkillsDir = path.join(pluginDir, 'skills');
      for (const item of scanSkillFolder(pluginSkillsDir, {
        idPrefix: `plugin:${entry.name}`,
        source: 'plugin',
        pluginName,
        excludable: false,
        nonExcludableReason: `由插件 "${pluginName}" 统一控制启停，不支持通过 skills.json 单独排除`,
      })) {
        skills.push(item);
      }
    }
  }

  // 4. Workspace-local skills (optional visibility when viewing a project)
  const seenWorkspaceKeys = new Set();
  for (const p of projectPaths) {
    if (!p || !fs.existsSync(p)) continue;
    const wsSkillsDir = path.join(p, '.agents', 'skills');
    for (const item of scanSkillFolder(wsSkillsDir, {
      idPrefix: 'ws',
      source: 'workspace',
      excludable: true,
    })) {
      if (seenWorkspaceKeys.has(item.key)) continue;
      seenWorkspaceKeys.add(item.key);
      skills.push(item);
    }
  }

  skills.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  return skills;
}
