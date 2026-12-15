# U30 Air DeepSeek Harness for MU300 LuCI

## 三端架构（三个仓库的关系）

这套系统由三个仓库组成：

| 端 | 仓库 | 负责 |
|---|---|---|
| 设备隧道 | [mu300-tunnel](https://github.com/LittleNineTails/mu300-tunnel) | 设备主动建立 SSH 反向隧道；从门户拉取端口列表并保持隧道运行 |
| 设备 DSH 集成 | [u30air-dsh-luci](https://github.com/LittleNineTails/u30air-dsh-luci) | 在设备上代理 DSH（登录、Host/Origin 校验、前缀、回环端口）；提供 LuCI 设置页 |
| 服务器门户 | [edge-panel](https://github.com/LittleNineTails/edge-panel) | 唯一的公网入口（9443）：门户登录、入口管理、nginx 反向代理、设备同步接口 |

```
浏览器 ──► https://<服务器>:9443/            edge-panel（门户登录）
                │
                ├─ /3443/  ── 登录校验 ──► 127.0.0.1:13443 ──隧道──► 设备 127.0.0.1:3443（u30air-dsh-luci）
                │                                                        │
                │                                                        └─► DSH 127.0.0.1:3080（chroot 内）
                │
                └─ /80/    ── 登录校验 ──► 127.0.0.1:10080 ──隧道──► 设备 127.0.0.1:80（LuCI）
```

要点：

- **9443 是唯一的公网端口**；设备侧端口都只监听设备回环/局域网，由隧道映射到服务器 `127.0.0.1`。
- 设备端口列表由**门户**维护：设备 `mu300-tunnel sync` 用同步密钥（Bearer）向门户拉取，隧道按列表 `-R` 转发；改端口在门户里改。
- **DSH 的“门户直连”端口**固定为设备 `127.0.0.1:3443`（u30air-dsh-luci 的 `tunnelPort`，可在其设置页开关/改），它与 LuCI 里改的公开端口解耦；门户永远连这个回环端口。
- **DSH 挂在 `/3443/` 前缀**下：u30air-dsh-luci 用 `basePath/publicUrl/trustedHost` 适配，门户用 `X-Forwarded-Prefix` 和 Location 前缀改写配合。
- **三道校验**：门户登录（人，edge-panel）；DSH 自己的密码（u30air-dsh-luci）；设备 SSH 密钥（隧道，`restrict`+`permitlisten`）。
- 凭据只有三种：门户登录密码、同步密钥（设备↔门户）、DSH 密码。

部署顺序：设备装 `mu300-tunnel` 并同步 → 门户里加 `3443`/`80` 入口 → 设备 `u30air-dsh-luci` 配 `basePath` 等 → 浏览器访问。

在中兴 U30 Air 的 MU300 OpenWrt 上运行 DeepSeek Harness（DSH）。在 LuCI 的「服务 → DeepSeek Harness」管理服务、端口、HTTP 兼容模式、密码和受信任的浏览器。HTTP 兼容模式已在 iOS Safari 上实测可用。

## 登录方式

- 新安装没有默认密码。打开 DSH 会看到前往 MU300 管理面板设置密码的提示，设置前不能访问 DSH。
- 在「服务 → DeepSeek Harness」设置独立密码。登录只需密码，可选择记住此浏览器 30 天；可在管理页单独移除浏览器，修改密码会撤销所有信任记录。留空保留已有密码。
- 登录页支持跟随系统、浅色和深色外观，并读取 MU300 的语言设置。
- 管理页的「下载 HTTPS 证书」提供公开证书和 SHA-256 指纹。iPhone 下载后仍需在系统设置中手动安装并开启完全信任。
- 代理验证浏览器会话后，为 API 和 WebSocket 请求建立或刷新 DSH 原生会话，启动令牌不发给浏览器。DSH 后端仅监听 `127.0.0.1:3080`。

## 安装

先准备一套已能运行 DSH 的 Alpine ARM64 chroot。参考环境为 MU300 OpenWrt LuCI、Alpine 3.24、Node.js 24 和 `@deepseek-ai/dsh@0.2.2-rc.5`。脚本不下载运行环境，也不改内核：

- chroot 路径：`/mnt/mu300-disk/extra/dsh-test/root`
- 在 chroot 内安装 Node.js、npm、Bash 和 DSH：`npm install --prefix /opt/dsh @deepseek-ai/dsh@0.2.2-rc.5`
- MU300 LAN 地址：`192.168.78.1`。
- 停止已有的手动 DSH 进程后，以 root 在本仓库目录运行 `sh install.sh`。这会安装 LuCI RPC 和服务，启用开机启动；如已有同名服务则更新。修改期间 DSH 会重启，LuCI 可能要求重新登录。

默认入口：[DSH HTTPS](https://192.168.78.1:3443/)。如果 Safari 无法信任设备自签证书，可在管理页启用「HTTP 兼容模式」，然后直接打开 [DSH HTTP](http://192.168.78.1:3443/)，不需要在手机上安装证书。代理会把错误的访问协议跳转到当前模式；从 HTTPS 跳转到 HTTP 前仍须先通过 TLS 握手。HTTP 不加密密码、会话或对话内容，只在可信热点上使用。不要将这个入口转发至公网。

此部署以 root 启动 DSH，`u30-host-shell` 可从 chroot 执行宿主 OpenWrt 命令。请仅在自己的可信局域网使用。仓库不包含设备凭据、API Key、会话、证书私钥或设备备份。

停用：`/etc/init.d/u30-dsh-https disable` 后执行 `/etc/init.d/u30-dsh-https stop`。DSH 运行数据不受影响。

## Alpine 命令工具兼容性

从 v0.2.2 起，安装脚本在 ARM64 Alpine 上强制选用 musl 版 `koffi`，并用原生调用自检。旧加载器可能先加载 glibc 版，导致 DSH 在审批后执行命令时以 `SIGABRT` 退出。更新 npm 依赖后请重新运行安装脚本。

服务启动时会准备基本设备节点和独立的 devpts。若你的 `node-pty` 仍使用 glibc 预编译版本，需要在 Alpine 内用匹配 Node.js 的 `nodejs-dev`、`g++`、`make`、`python3` 重编：进入 `/opt/dsh/node_modules/node-pty` 后运行 `node /usr/lib/node_modules/npm/node_modules/node-gyp/bin/node-gyp.js rebuild --nodedir=/usr -j2`。集成安装脚本不安装编译工具或替你重编。

## Sub-path (reverse proxy prefix)

By default everything is served at `/`. To publish the app under a path prefix (for example behind one port with
other services), add to `/opt/u30-dsh-https/auth.json`:

```json
{
  "basePath": "/3443/",
  "publicUrl": "https://your-server:9443/3443/",
  "trustedHost": "your-server:9443"
}
```

- `basePath` — where the app is mounted; the login form, redirects and the session cookie use it. Default `/`.
- `publicUrl` — the URL DSH advertises (passed as `--public-url`). Defaults to the internal origin + basePath.
- `trustedHost` — an extra authority DSH should accept (`--trusted-host`), e.g. the reverse proxy's host:port.

Existing installations are unaffected when these keys are absent.

