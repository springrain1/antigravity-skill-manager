import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  registerAppTool,
  registerAppResource,
  RESOURCE_MIME_TYPE,
} from '@modelcontextprotocol/ext-apps/server';
import {
  GLOBAL_SCOPE_ID,
  resolvePluginDataDir,
  listProjects,
  scanSkills,
} from './lib/scanner.mjs';
import { getScopeExcludes, setScopeExcludes } from './lib/manifest.mjs';
import {
  loadStore,
  setLocale,
  upsertGroup,
  deleteGroup,
  modifyGroupMembers,
  addCustomProject,
  removeCustomProject,
} from './lib/groups.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_URI = 'ui://skill-manager/app.html';
const APP_HTML_PATH = fs.existsSync(path.join(__dirname, 'app.html'))
  ? path.join(__dirname, 'app.html')
  : path.join(__dirname, 'dist', 'app.html');

function parseCliDataDir(argv) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--data-dir' && argv[i + 1]) return argv[i + 1];
    if (argv[i].startsWith('--data-dir=')) return argv[i].slice('--data-dir='.length);
  }
  return process.env.SKILL_MANAGER_DATA_DIR || '';
}

const DATA_DIR = resolvePluginDataDir(parseCliDataDir(process.argv.slice(2)));

function buildState(requestedScopeId) {
  const store = loadStore(DATA_DIR);
  const rawScopes = listProjects(store.customProjects);
  const globalScope = rawScopes.find((s) => s.id === GLOBAL_SCOPE_ID);
  const globalExcludedKeys = globalScope ? getScopeExcludes(globalScope).exclude : [];
  const globalExcludedSet = new Set(globalExcludedKeys);

  const scopes = rawScopes.map((scope) => {
    let excludedCount = 0;
    try {
      excludedCount = getScopeExcludes(scope).exclude.length;
    } catch {
      excludedCount = 0;
    }
    return { ...scope, excludedCount };
  });

  // Default to first real project if available, otherwise global
  let activeScope =
    scopes.find((s) => s.id === requestedScopeId) ||
    scopes.find((s) => !s.isGlobal && !s.missing) ||
    scopes[0];

  const { exclude: excludedKeys, manifestPaths } = getScopeExcludes(activeScope);
  const excludedSet = new Set(excludedKeys);

  const rawSkills = scanSkills(activeScope.isGlobal ? [] : activeScope.paths);

  // Build skill->group lookup
  const groupBySkill = new Map();
  for (const g of store.groups) {
    for (const k of g.skills) {
      if (!groupBySkill.has(k)) groupBySkill.set(k, []);
      groupBySkill.get(k).push({ id: g.id, name: g.name });
    }
  }

  const skills = rawSkills.map((s) => {
    const excludedInScope = s.excludable && excludedSet.has(s.key);
    const excludedGlobally = !activeScope.isGlobal && s.excludable && globalExcludedSet.has(s.key);
    return {
      ...s,
      enabled: !excludedInScope,
      excludedInScope,
      excludedGlobally,
      effectiveEnabled: !excludedInScope && !excludedGlobally,
      groups: groupBySkill.get(s.key) || [],
    };
  });

  const excludableSkills = skills.filter((s) => s.excludable);
  const enabledCount = excludableSkills.filter((s) => s.effectiveEnabled).length;
  const excludedCount = excludableSkills.length - enabledCount;
  const totalTokens = skills.reduce((sum, s) => sum + s.tokenEstimate, 0);
  const enabledTokens = skills.filter((s) => s.effectiveEnabled).reduce((sum, s) => sum + s.tokenEstimate, 0);
  const savedTokens = Math.max(0, totalTokens - enabledTokens);

  const excludableKeySet = new Set(excludableSkills.map((s) => s.key));
  const skillEnabledMap = new Map(excludableSkills.map((s) => [s.key, s.effectiveEnabled]));

  const groups = store.groups.map((g) => {
    const validMembers = g.skills.filter((k) => excludableKeySet.has(k));
    const activeMembers = validMembers.filter((k) => skillEnabledMap.get(k));
    return {
      ...g,
      totalCount: g.skills.length,
      validCount: validMembers.length,
      enabledCount: activeMembers.length,
    };
  });

  return {
    localePref: store.locale || 'auto',
    scopes,
    activeScopeId: activeScope.id,
    activeScope: { ...activeScope, manifestPaths },
    skills,
    excludedKeys,
    globalExcludedKeys,
    groups,
    stats: {
      totalCount: skills.length,
      excludableCount: excludableSkills.length,
      enabledCount,
      excludedCount,
      totalTokens,
      enabledTokens,
      savedTokens,
    },
    capabilities: {
      matchBy: 'folder',
      canExcludeUserGlobal: true,
      canExcludeBuiltin: true,
      canExcludePlugin: false,
    },
  };
}

function okState(state, summaryText) {
  return {
    content: [{ type: 'text', text: summaryText }],
    structuredContent: state,
  };
}

function errResult(err) {
  const msg = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: 'text', text: msg }],
  };
}

const server = new McpServer(
  { name: 'skill-manager', version: '1.1.0' },
  { capabilities: { tools: {}, resources: {} } },
);

registerAppResource(
  server,
  'Skills Manager App',
  APP_URI,
  {
    mimeType: RESOURCE_MIME_TYPE,
    _meta: { ui: { prefersBorder: false } },
  },
  async () => {
    const html = fs.readFileSync(APP_HTML_PATH, 'utf8');
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: html,
          _meta: { ui: { prefersBorder: false } },
        },
      ],
    };
  },
);

// Single minimal model-visible tool to keep context token usage tiny
registerAppTool(
  server,
  'open_skill_manager',
  {
    title: 'Skills Manager',
    description: 'Open the visual Skills Manager UI for per-project toggles and groups.',
    inputSchema: {
      projectId: z.string().optional().describe('Optional project or scope ID'),
    },
    _meta: {
      ui: { resourceUri: APP_URI },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Skills Manager' },
          { type: 'global', title: 'Skills Manager' },
        ],
      },
    },
  },
  async (args = {}) => {
    try {
      const state = buildState(args?.projectId);
      const { activeScope, stats } = state;
      return okState(
        state,
        `Opened Skills Manager (${activeScope.name}: ${stats.enabledCount}/${stats.excludableCount} enabled, ~${stats.savedTokens} tokens saved).`,
      );
    } catch (err) {
      return errResult(err);
    }
  },
);

const APP_ONLY_META = { ui: { visibility: ['app'] } };

server.registerTool(
  'app_get_state',
  {
    description: 'Get skills manager state for a scope.',
    inputSchema: {
      scopeId: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async (args = {}) => {
    try {
      const state = buildState(args?.scopeId);
      return okState(state, 'ok');
    } catch (err) {
      return errResult(err);
    }
  },
);

server.registerTool(
  'app_set_skills_enabled',
  {
    description: 'Enable or disable skills in the specified scope.',
    inputSchema: {
      scopeId: z.string(),
      keys: z.array(z.string()),
      enabled: z.boolean(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ scopeId, keys, enabled }) => {
    try {
      const store = loadStore(DATA_DIR);
      const scopes = listProjects(store.customProjects);
      const scope = scopes.find((s) => s.id === scopeId);
      if (!scope) throw new Error(`ERR_SCOPE_NOT_FOUND:${scopeId}`);

      const currentSkills = scanSkills(scope.isGlobal ? [] : scope.paths);
      const excludableSet = new Set(currentSkills.filter((s) => s.excludable).map((s) => s.key));
      const { exclude } = getScopeExcludes(scope);
      const nextSet = new Set(exclude);

      for (const k of keys) {
        if (!excludableSet.has(k)) continue;
        if (enabled) nextSet.delete(k);
        else nextSet.add(k);
      }

      setScopeExcludes(scope, [...nextSet]);
      const state = buildState(scopeId);
      return okState(state, enabled ? `Enabled ${keys.length} skill(s)` : `Disabled ${keys.length} skill(s)`);
    } catch (err) {
      return errResult(err);
    }
  },
);

server.registerTool(
  'app_apply_group',
  {
    description: 'Apply a skill group to a scope (enable, disable, or only).',
    inputSchema: {
      scopeId: z.string(),
      groupId: z.string(),
      mode: z.enum(['enable', 'disable', 'only']),
    },
    _meta: APP_ONLY_META,
  },
  async ({ scopeId, groupId, mode }) => {
    try {
      const store = loadStore(DATA_DIR);
      const scopes = listProjects(store.customProjects);
      const scope = scopes.find((s) => s.id === scopeId);
      if (!scope) throw new Error(`ERR_SCOPE_NOT_FOUND:${scopeId}`);

      const group = store.groups.find((g) => g.id === groupId);
      if (!group) throw new Error(`ERR_GROUP_NOT_FOUND:${groupId}`);

      const currentSkills = scanSkills(scope.isGlobal ? [] : scope.paths);
      const excludableSet = new Set(currentSkills.filter((s) => s.excludable).map((s) => s.key));
      const groupKeySet = new Set(group.skills.filter((k) => excludableSet.has(k)));
      const { exclude } = getScopeExcludes(scope);
      const nextSet = new Set(exclude);

      if (mode === 'enable') {
        for (const k of groupKeySet) nextSet.delete(k);
      } else if (mode === 'disable') {
        for (const k of groupKeySet) nextSet.add(k);
      } else if (mode === 'only') {
        // Enable all skills in this group; exclude all other excludable user_global skills
        // (leave builtin skills untouched unless explicitly in group or already excluded)
        for (const s of currentSkills) {
          if (!s.excludable) continue;
          if (groupKeySet.has(s.key)) {
            nextSet.delete(s.key);
          } else if (s.source === 'user_global') {
            nextSet.add(s.key);
          }
        }
      }

      setScopeExcludes(scope, [...nextSet]);
      const state = buildState(scopeId);
      return okState(state, `Applied ${mode} to group "${group.name}"`);
    } catch (err) {
      return errResult(err);
    }
  },
);

server.registerTool(
  'app_save_group',
  {
    description: 'Create or update a skill group.',
    inputSchema: {
      id: z.string().optional(),
      name: z.string(),
      skills: z.array(z.string()).optional(),
      scopeId: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ id, name, skills, scopeId }) => {
    try {
      const { group } = upsertGroup(DATA_DIR, { id, name, skills });
      const state = buildState(scopeId);
      return okState(state, `Saved group "${group.name}"`);
    } catch (err) {
      return errResult(err);
    }
  },
);

server.registerTool(
  'app_delete_group',
  {
    description: 'Delete a skill group.',
    inputSchema: {
      id: z.string(),
      scopeId: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ id, scopeId }) => {
    try {
      deleteGroup(DATA_DIR, id);
      const state = buildState(scopeId);
      return okState(state, 'Deleted group');
    } catch (err) {
      return errResult(err);
    }
  },
);

server.registerTool(
  'app_modify_group_members',
  {
    description: 'Add or remove skills from a group.',
    inputSchema: {
      groupId: z.string(),
      keys: z.array(z.string()),
      action: z.enum(['add', 'remove']),
      scopeId: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ groupId, keys, action, scopeId }) => {
    try {
      const { group } = modifyGroupMembers(DATA_DIR, { groupId, keys, action });
      const state = buildState(scopeId);
      return okState(state, `Updated group "${group.name}"`);
    } catch (err) {
      return errResult(err);
    }
  },
);

server.registerTool(
  'app_add_project',
  {
    description: 'Add a custom local project directory.',
    inputSchema: {
      path: z.string(),
      name: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ path: dirPath, name }) => {
    try {
      const { project } = addCustomProject(DATA_DIR, { path: dirPath, name });
      const state = buildState(project.id);
      return okState(state, `Added project "${project.name}"`);
    } catch (err) {
      return errResult(err);
    }
  },
);

server.registerTool(
  'app_remove_custom_project',
  {
    description: 'Remove a custom project entry.',
    inputSchema: {
      id: z.string(),
      scopeId: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ id, scopeId }) => {
    try {
      removeCustomProject(DATA_DIR, id);
      const nextScope = scopeId === id ? undefined : scopeId;
      const state = buildState(nextScope);
      return okState(state, 'Removed custom project');
    } catch (err) {
      return errResult(err);
    }
  },
);

server.registerTool(
  'app_set_locale',
  {
    description: 'Set UI language preference.',
    inputSchema: {
      locale: z.enum(['auto', 'en', 'zh']),
      scopeId: z.string().optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ locale, scopeId }) => {
    try {
      setLocale(DATA_DIR, locale);
      const state = buildState(scopeId);
      return okState(state, `Language set to ${locale}`);
    } catch (err) {
      return errResult(err);
    }
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[skill-manager] fatal error:', err);
  process.exit(1);
});
