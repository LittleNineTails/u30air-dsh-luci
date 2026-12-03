# U30 Air DeepSeek Harness for MU300 LuCI

在中兴 U30 Air 的 MU300 OpenWrt 上运行 DeepSeek Harness（DSH），通过 HTTPS 反向代理提供浏览器原生账号密码弹窗，在 LuCI 的「服务 → DeepSeek Harness」管理启停、HTTPS 端口及独立反代凭据。

## 登录方式

- 新安装默认账号为 `root`，**密码由设备现有的 MU300 管理员密码验证**。代理仅通过本机 uhttpd 的 `/ubus` 调用 LuCI 的认证后端，不保存这条密码，也没有出厂通用密码。请先给 MU300 管理员设置非空密码。
- 在 DSH 管理页设置独立密码后，反代只接受 DSH 凭据；账号也可独立设置。之后留空密码框会保留当前密码。已有部署的独立凭据不会被安装脚本覆盖。
- 反代通过 DSH 自带的令牌兑换建立会话，启动令牌不发给浏览器。DSH 后端仅监听 `127.0.0.1:3080`。

## 安装

先准备一套已能运行 DSH 的 Alpine ARM64 chroot。参考环境为 MU300 OpenWrt LuCI、Alpine 3.24、Node.js 24 和 `@deepseek-ai/dsh@0.2.2-rc.5`。脚本不下载运行环境，也不改内核：

- chroot 路径：`/mnt/mu300-disk/extra/dsh-test/root`
- 在 chroot 内安装 Node.js、npm 和 DSH：`npm install --prefix /opt/dsh @deepseek-ai/dsh@0.2.2-rc.5`
- MU300 LAN 地址：`192.168.78.1`；LuCI 的 `/ubus` 已启用且在本机 HTTP 可访问。
- 停止已有的手动 DSH 进程后，以 root 在本仓库目录运行 `sh install.sh`。这会安装 LuCI RPC 和服务，启用开机启动；如已有同名服务则更新。修改期间 DSH 会重启，LuCI 可能要求重新登录。

默认入口：[DSH HTTPS](https://192.168.78.1:3443/)；输入 HTTP 地址会跳转至 HTTPS。默认生成自签证书，iOS Safari 的 WebSocket 仍可能因不信任证书而失败。可在设备上的代理配置目录换入可信的证书和私钥；当前代码固定使用上述 IP，若改为域名，需同步修改反代的 Host、DSH 的 trusted host、面板入口与 DNS。不要将这个入口转发至公网。

此部署以 root 启动 DSH，`u30-host-shell` 可从 chroot 执行宿主 OpenWrt 命令。请仅在自己的可信局域网使用。仓库不包含设备凭据、API Key、会话、证书私钥或设备备份。

停用：`/etc/init.d/u30-dsh-https disable` 后执行 `/etc/init.d/u30-dsh-https stop`。DSH 运行数据不受影响。
