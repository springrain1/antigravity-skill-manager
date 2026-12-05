import fs from 'node:fs';
import path from 'node:path';

export function getManifestPath(scopeDir, isGlobal = false) {
  return isGlobal
    ? path.join(scopeDir, 'skills.json')
    : path.join(scopeDir, '.agents', 'skills.json');
}

export function readManifest(manifestPath) {
  if (!fs.existsSync(manifestPath)) {
    return { exists: false, data: {}, exclude: [] };
  }
  const raw = fs.readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, '');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Failed to parse ${manifestPath}: ${err.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Top-level JSON in ${manifestPath} must be an object`);
  }
  const exclude = Array.isArray(parsed.exclude)
    ? [...new Set(parsed.exclude.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()))].sort()
    : [];
  return { exists: true, data: parsed, exclude };
}

function atomicWriteUtf8(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  try {
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    // Windows fallback when destination is briefly locked by AV/watcher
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
}

export function writeExcludeList(manifestPath, excludeKeys) {
  const nextExclude = [
    ...new Set(
      (excludeKeys || [])
        .filter((k) => typeof k === 'string' && k.trim())
        .map((k) => k.trim()),
    ),
  ].sort();

  const current = readManifest(manifestPath);
  const otherKeys = Object.keys(current.data).filter((k) => k !== 'exclude');

  if (nextExclude.length === 0 && otherKeys.length === 0) {
    if (current.exists) {
      fs.unlinkSync(manifestPath);
      return { written: false, deleted: true, exclude: [] };
    }
    return { written: false, deleted: false, exclude: [] };
  }

  const nextData = { ...current.data };
  if (nextExclude.length > 0) {
    nextData.exclude = nextExclude;
  } else {
    delete nextData.exclude;
  }

  atomicWriteUtf8(manifestPath, `${JSON.stringify(nextData, null, 2)}\n`);
  return { written: true, deleted: false, exclude: nextExclude };
}

export function getScopeExcludes(scope) {
  const union = new Set();
  const manifestPaths = [];
  if (!scope || !Array.isArray(scope.paths)) {
    return { exclude: [], manifestPaths };
  }
  for (const dir of scope.paths) {
    if (!dir || !fs.existsSync(dir)) continue;
    const mp = getManifestPath(dir, Boolean(scope.isGlobal));
    manifestPaths.push(mp);
    const { exclude } = readManifest(mp);
    for (const k of exclude) union.add(k);
  }
  return { exclude: [...union].sort(), manifestPaths };
}

export function setScopeExcludes(scope, excludeKeys) {
  if (!scope || !Array.isArray(scope.paths) || scope.paths.length === 0) {
    throw new Error('ERR_INVALID_SCOPE');
  }
  const existingDirs = scope.paths.filter((d) => d && fs.existsSync(d));
  if (existingDirs.length === 0) {
    throw new Error('ERR_SCOPE_DIR_MISSING');
  }
  const results = [];
  for (const dir of existingDirs) {
    const mp = getManifestPath(dir, Boolean(scope.isGlobal));
    results.push({ path: mp, ...writeExcludeList(mp, excludeKeys) });
  }
  return results;
}
