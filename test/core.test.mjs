import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { fileUriToPath, parseSkillFrontmatter, scanSkills } from '../lib/scanner.mjs';
import { getManifestPath, readManifest, writeExcludeList } from '../lib/manifest.mjs';
import {
  loadStore,
  setLocale,
  upsertGroup,
  deleteGroup,
  modifyGroupMembers,
  addCustomProject,
  removeCustomProject,
} from '../lib/groups.mjs';
import { MESSAGES, resolveLang, translateError } from '../ui/i18n.js';

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('manifest: create, preserve existing fields, deduplicate/sort, and delete empty auto-created file', () => {
  const dir = makeTmpDir('sm-manifest-');
  try {
    const mp = getManifestPath(dir, false);
    assert.equal(mp, path.join(dir, '.agents', 'skills.json'));

    // Empty exclude on non-existent file should NOT create file
    const r0 = writeExcludeList(mp, []);
    assert.equal(r0.written, false);
    assert.equal(fs.existsSync(mp), false);

    // Write excludes -> deduplicated and sorted, BOM-free UTF-8
    const r1 = writeExcludeList(mp, ['zeta', 'alpha', 'alpha', '  ']);
    assert.equal(r1.written, true);
    assert.deepEqual(r1.exclude, ['alpha', 'zeta']);
    const rawBytes = fs.readFileSync(mp);
    assert.notEqual(rawBytes[0], 0xef, 'must not contain UTF-8 BOM');
    assert.deepEqual(readManifest(mp).exclude, ['alpha', 'zeta']);

    // Clearing all excludes deletes file when no other keys exist
    const r2 = writeExcludeList(mp, []);
    assert.equal(r2.deleted, true);
    assert.equal(fs.existsSync(mp), false);

    // Preserve existing entries/inherits fields
    fs.mkdirSync(path.dirname(mp), { recursive: true });
    fs.writeFileSync(
      mp,
      JSON.stringify({ entries: [{ path: 'tools/skills' }], inherits: [] }, null, 2),
      'utf8',
    );
    writeExcludeList(mp, ['foo']);
    const parsed1 = readManifest(mp);
    assert.deepEqual(parsed1.data.entries, [{ path: 'tools/skills' }]);
    assert.deepEqual(parsed1.exclude, ['foo']);

    // Clearing exclude when other keys exist keeps file without exclude key
    const r3 = writeExcludeList(mp, []);
    assert.equal(r3.deleted, false);
    assert.equal(fs.existsSync(mp), true);
    const parsed2 = readManifest(mp);
    assert.equal('exclude' in parsed2.data, false);
    assert.deepEqual(parsed2.data.entries, [{ path: 'tools/skills' }]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('groups: CRUD, duplicate rejection, member add/remove, custom projects', () => {
  const dataDir = makeTmpDir('sm-groups-');
  const projDir = makeTmpDir('sm-proj-');
  try {
    assert.deepEqual(loadStore(dataDir).groups, []);

    const { group: g1 } = upsertGroup(dataDir, { name: 'FPGA', skills: ['cdc-audit', 'qor-report', 'cdc-audit'] });
    assert.equal(g1.name, 'FPGA');
    assert.deepEqual(g1.skills, ['cdc-audit', 'qor-report']);

    // Duplicate name rejected (case-insensitive)
    assert.throws(() => upsertGroup(dataDir, { name: 'fpga' }), /ERR_DUP_GROUP:fpga/);

    // Rename succeeds
    const { group: g1Renamed } = upsertGroup(dataDir, { id: g1.id, name: 'FPGA 硬件' });
    assert.equal(g1Renamed.name, 'FPGA 硬件');
    assert.deepEqual(g1Renamed.skills, ['cdc-audit', 'qor-report']);

    // Add & remove members
    const added = modifyGroupMembers(dataDir, {
      groupId: g1.id,
      keys: ['timing-closure', 'cdc-audit'],
      action: 'add',
    });
    assert.deepEqual(added.group.skills, ['cdc-audit', 'qor-report', 'timing-closure']);

    const removed = modifyGroupMembers(dataDir, {
      groupId: g1.id,
      keys: ['qor-report'],
      action: 'remove',
    });
    assert.deepEqual(removed.group.skills, ['cdc-audit', 'timing-closure']);

    // Delete group
    deleteGroup(dataDir, g1.id);
    assert.equal(loadStore(dataDir).groups.length, 0);

    // Custom project add/remove
    const { project } = addCustomProject(dataDir, { path: projDir, name: '测试项目' });
    assert.equal(project.name, '测试项目');
    assert.equal(loadStore(dataDir).customProjects.length, 1);
    removeCustomProject(dataDir, project.id);
    assert.equal(loadStore(dataDir).customProjects.length, 0);

    // Locale persistence
    assert.equal(loadStore(dataDir).locale, 'auto');
    setLocale(dataDir, 'en');
    assert.equal(loadStore(dataDir).locale, 'en');
    setLocale(dataDir, 'zh');
    assert.equal(loadStore(dataDir).locale, 'zh');
    assert.throws(() => setLocale(dataDir, 'fr'), /ERR_INVALID_LOCALE:fr/);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(projDir, { recursive: true, force: true });
  }
});

test('i18n: resolveLang, error translation, and EN/ZH key parity', () => {
  assert.equal(resolveLang('auto', 'zh-CN', 'en-US'), 'zh');
  assert.equal(resolveLang('auto', 'zh-TW', 'en-US'), 'zh');
  assert.equal(resolveLang('auto', 'en-US', 'zh-CN'), 'en');
  assert.equal(resolveLang('auto', '', 'zh-CN'), 'zh');
  assert.equal(resolveLang('auto', '', 'ja-JP'), 'en');
  assert.equal(resolveLang('en', 'zh-CN', 'zh-CN'), 'en');
  assert.equal(resolveLang('zh', 'en-US', 'en-US'), 'zh');

  assert.equal(translateError('ERR_EMPTY_GROUP_NAME', 'en'), 'Group name cannot be empty');
  assert.equal(translateError('ERR_EMPTY_GROUP_NAME', 'zh'), '分组名称不能为空');
  assert.match(translateError('ERR_DUP_GROUP:FPGA', 'zh'), /FPGA/);

  const enKeys = Object.keys(MESSAGES.en).sort();
  const zhKeys = Object.keys(MESSAGES.zh).sort();
  assert.deepEqual(enKeys, zhKeys, 'EN and ZH translation keys must match exactly');
});

test('scanner: Windows file URI decoding, YAML frontmatter parsing, and skipping .system', () => {
  const fakeHome = makeTmpDir('sm-home-');
  try {
    // URI decoding
    const p1 = fileUriToPath('file:///d%3A/Downloads/AD9176_COE');
    assert.match(p1, /^[dD]:[\\/]Downloads[\\/]AD9176_COE$/);
    const p2 = fileUriToPath('file:///e:/GitHub/%E4%B8%AD%E6%96%87%E9%A1%B9%E7%9B%AE');
    assert.match(p2, /^[eE]:[\\/]GitHub[\\/]中文项目$/);

    // Fake ~/.agents/skills with normal skill, folded description, mismatched folder name, and .system
    const agentsSkills = path.join(fakeHome, '.agents', 'skills');
    fs.mkdirSync(path.join(agentsSkills, '.system'), { recursive: true });
    fs.writeFileSync(path.join(agentsSkills, '.system', 'SKILL.md'), '---\nname: hidden\ndescription: hidden\n---\n', 'utf8');

    fs.mkdirSync(path.join(agentsSkills, 'obsidian-plugin-skill'), { recursive: true });
    fs.writeFileSync(
      path.join(agentsSkills, 'obsidian-plugin-skill', 'SKILL.md'),
      '---\nname: obsidian\ndescription: >-\n  Build Obsidian plugins\n  with clean TypeScript.\n---\n# body\n',
      'utf8',
    );

    const parsed = parseSkillFrontmatter(path.join(agentsSkills, 'obsidian-plugin-skill', 'SKILL.md'), 'obsidian-plugin-skill');
    assert.equal(parsed.name, 'obsidian');
    assert.equal(parsed.description, 'Build Obsidian plugins with clean TypeScript.');
    assert.ok(parsed.tokenEstimate > 0);

    const scanned = scanSkills([], { homeDir: fakeHome });
    assert.equal(scanned.length, 1);
    assert.equal(scanned[0].folder, 'obsidian-plugin-skill');
    assert.equal(scanned[0].key, 'obsidian-plugin-skill');
    assert.equal(scanned[0].name, 'obsidian');
    assert.equal(scanned[0].source, 'user_global');
    assert.equal(scanned[0].excludable, true);
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});
