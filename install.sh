#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
DIST_SERVER="${SCRIPT_DIR}/dist/server.mjs"
DIST_HTML="${SCRIPT_DIR}/dist/app.html"

if [ ! -f "$DIST_SERVER" ] || [ ! -f "$DIST_HTML" ]; then
  echo "缺少预构建产物 (dist/server.mjs 或 dist/app.html)。请先执行: npm install && npm run build" >&2
  exit 1
fi

TARGET_DIR="${HOME}/.gemini/config/plugins/skill-manager"
mkdir -p "${TARGET_DIR}/assets" "${TARGET_DIR}/dist"

# 清理旧开发期冗余文件（不动 plugin_data 下的用户分组数据）
for legacy in node_modules lib ui scripts test server.mjs package.json package-lock.json .gitignore install.ps1 install.sh; do
  rm -rf "${TARGET_DIR:?}/${legacy}"
done

cp "${SCRIPT_DIR}/plugin.json" "${TARGET_DIR}/plugin.json"
cp "${SCRIPT_DIR}/mcp_config.json" "${TARGET_DIR}/mcp_config.json"
cp "${SCRIPT_DIR}/README.md" "${TARGET_DIR}/README.md"
cp "${SCRIPT_DIR}/assets/logo.svg" "${TARGET_DIR}/assets/logo.svg"
cp "${DIST_SERVER}" "${TARGET_DIR}/dist/server.mjs"
cp "${DIST_HTML}" "${TARGET_DIR}/dist/app.html"
chmod +x "${TARGET_DIR}/dist/server.mjs"

echo "已安装零依赖插件到: ${TARGET_DIR}"

if [ -n "${ANTIGRAVITY_LS_ADDRESS:-}" ] && [ -n "${ANTIGRAVITY_CSRF_TOKEN:-}" ] && command -v curl >/dev/null 2>&1; then
  if curl -sf -X POST \
    "http://${ANTIGRAVITY_LS_ADDRESS}/exa.language_server_pb.LanguageServerService/RefreshMcpServers" \
    -H "Content-Type: application/json" \
    -H "x-codeium-csrf-token: ${ANTIGRAVITY_CSRF_TOKEN}" \
    -d '{"serverName":"skill-manager_manager"}' >/dev/null; then
    echo "已自动触发 Antigravity 热重启 MCP 服务 (skill-manager_manager)。"
  else
    echo "提示：自动热重启未完成，若旧版本已在运行，请在 MCP Servers 设置页重启 skill-manager_manager。"
  fi
else
  echo "提示：Antigravity 会自动发现新插件；若已加载旧版本，请在 MCP Servers 设置页重启 skill-manager_manager。"
fi
