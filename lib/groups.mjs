import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const STORE_FILE = 'groups.json';
const VALID_LOCALES = new Set(['auto', 'en', 'zh']);

function normalizeLocale(val) {
  return typeof val === 'string' && VALID_LOCALES.has(val) ? val : 'auto';
}

function defaultStore() {
  return {
    version: 1,
    locale: 'auto',
    groups: [],
    customProjects: [],
  };
}

function getStorePath(dataDir) {
  return path.join(dataDir, STORE_FILE);
}

export function loadStore(dataDir) {
  const filePath = getStorePath(dataDir);
  if (!fs.existsSync(filePath)) return defaultStore();
  try {
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    const groups = Array.isArray(parsed?.groups)
      ? parsed.groups
          .filter((g) => g && typeof g.id === 'string' && typeof g.name === 'string')
          .map((g) => ({
            id: g.id,
            name: g.name.trim(),
            skills: [...new Set((Array.isArray(g.skills) ? g.skills : []).filter((s) => typeof s === 'string' && s.trim()))].sort(),
          }))
      : [];
    const customProjects = Array.isArray(parsed?.customProjects)
      ? parsed.customProjects
          .filter((p) => p && typeof p.id === 'string' && Array.isArray(p.paths) && p.paths.length > 0)
          .map((p) => ({
            id: p.id,
            name: String(p.name || path.basename(p.paths[0])),
            paths: p.paths.filter((x) => typeof x === 'string' && x.trim()),
          }))
      : [];
    return {
      version: 1,
      locale: normalizeLocale(parsed?.locale),
      groups,
      customProjects,
    };
  } catch {
    return defaultStore();
  }
}

export function saveStore(dataDir, store) {
  fs.mkdirSync(dataDir, { recursive: true });
  const filePath = getStorePath(dataDir);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const payload = {
    version: 1,
    locale: normalizeLocale(store?.locale),
    groups: store.groups || [],
    customProjects: store.customProjects || [],
  };
  const content = `${JSON.stringify(payload, null, 2)}\n`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  try {
    fs.renameSync(tmpPath, filePath);
  } catch {
    try {
      fs.writeFileSync(filePath, content, 'utf8');
    } finally {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
    }
  }
  return payload;
}

export function setLocale(dataDir, locale) {
  if (typeof locale !== 'string' || !VALID_LOCALES.has(locale)) {
    throw new Error(`ERR_INVALID_LOCALE:${locale}`);
  }
  const store = loadStore(dataDir);
  store.locale = locale;
  return saveStore(dataDir, store);
}

export function upsertGroup(dataDir, { id, name, skills }) {
  const trimmedName = typeof name === 'string' ? name.trim() : '';
  if (!trimmedName) {
    throw new Error('ERR_EMPTY_GROUP_NAME');
  }
  const store = loadStore(dataDir);
  const dup = store.groups.find(
    (g) => g.id !== id && g.name.toLowerCase() === trimmedName.toLowerCase(),
  );
  if (dup) {
    throw new Error(`ERR_DUP_GROUP:${trimmedName}`);
  }

  const normalizedSkills = Array.isArray(skills)
    ? [...new Set(skills.filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim()))].sort()
    : null;

  let target;
  if (id) {
    target = store.groups.find((g) => g.id === id);
    if (!target) throw new Error(`ERR_GROUP_NOT_FOUND:${id}`);
    target.name = trimmedName;
    if (normalizedSkills !== null) target.skills = normalizedSkills;
  } else {
    target = {
      id: `grp_${crypto.randomBytes(4).toString('hex')}`,
      name: trimmedName,
      skills: normalizedSkills || [],
    };
    store.groups.push(target);
  }

  saveStore(dataDir, store);
  return { store, group: target };
}

export function deleteGroup(dataDir, id) {
  const store = loadStore(dataDir);
  const before = store.groups.length;
  store.groups = store.groups.filter((g) => g.id !== id);
  if (store.groups.length === before) {
    throw new Error(`ERR_GROUP_NOT_FOUND:${id}`);
  }
  saveStore(dataDir, store);
  return store;
}

export function modifyGroupMembers(dataDir, { groupId, keys, action }) {
  if (action !== 'add' && action !== 'remove') {
    throw new Error(`ERR_INVALID_ACTION:${action}`);
  }
  const store = loadStore(dataDir);
  const group = store.groups.find((g) => g.id === groupId);
  if (!group) throw new Error(`ERR_GROUP_NOT_FOUND:${groupId}`);

  const cleanKeys = (Array.isArray(keys) ? keys : [])
    .filter((k) => typeof k === 'string' && k.trim())
    .map((k) => k.trim());
  const set = new Set(group.skills);

  if (action === 'add') {
    for (const k of cleanKeys) set.add(k);
  } else {
    for (const k of cleanKeys) set.delete(k);
  }

  group.skills = [...set].sort();
  saveStore(dataDir, store);
  return { store, group };
}

export function addCustomProject(dataDir, { path: dirPath, name }) {
  const raw = typeof dirPath === 'string' ? dirPath.trim() : '';
  if (!raw) throw new Error('ERR_EMPTY_PROJECT_PATH');
  const resolved = path.resolve(raw);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`ERR_INVALID_DIR:${resolved}`);
  }

  const store = loadStore(dataDir);
  const norm = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  const existing = store.customProjects.find((p) =>
    p.paths.some((pp) => (process.platform === 'win32' ? path.resolve(pp).toLowerCase() : path.resolve(pp)) === norm),
  );
  if (existing) {
    return { store, project: existing };
  }

  const project = {
    id: `custom:${crypto.randomBytes(4).toString('hex')}`,
    name: (typeof name === 'string' && name.trim()) || path.basename(resolved),
    paths: [resolved],
  };
  store.customProjects.push(project);
  saveStore(dataDir, store);
  return { store, project };
}

export function removeCustomProject(dataDir, id) {
  const store = loadStore(dataDir);
  store.customProjects = store.customProjects.filter((p) => p.id !== id);
  saveStore(dataDir, store);
  return store;
}
