# U30 Air DeepSeek Harness for MU300 LuCI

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
