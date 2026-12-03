#!/bin/sh
set -eu
cd "$(dirname "$0")"
root=/mnt/mu300-disk/extra/dsh-test/root
dir="$root/opt/u30-dsh-https"
svc=/etc/init.d/u30-dsh-https
test "$(id -u)" = 0
test -x "$root/usr/bin/node"
test -x "$root/usr/sbin/chroot"
test -f "$root/opt/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js"
test -x "$root/bin/bash" || { echo 'Install Bash inside the Alpine chroot first.' >&2; exit 1; }
test -f "$root/lib/ld-musl-aarch64.so.1"
test -x /usr/bin/ucode
command -v openssl >/dev/null
ip -4 addr show br-lan | grep -q 'inet 192.168.78.1/'
umask 077
koffi="$root/opt/dsh/node_modules/@koromix/koffi-linux-arm64"
test -s "$koffi/musl_arm64/koffi.node"
test -f "$koffi/index.js"
[ -e "$koffi/index.js.pre-musl" ] || cp -p "$koffi/index.js" "$koffi/index.js.pre-musl"
cp koffi-musl-index.js "$koffi/index.js.next"
mv "$koffi/index.js.next" "$koffi/index.js"
if ! chroot "$root" /usr/bin/node -e 'const k=require("/opt/dsh/node_modules/koffi"); if(k.load(null).func("int getpid()")()!==process.pid) process.exit(1)'; then
  cp -p "$koffi/index.js.pre-musl" "$koffi/index.js"
  exit 1
fi
mkdir -p "$dir" "$root/usr/local/bin" "$root/proc"
if [ ! -e "$dir/server.key" ] && [ ! -e "$dir/server.crt" ]; then
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -noenc -days 365 \
    -subj /CN=192.168.78.1 -addext subjectAltName=IP:192.168.78.1 \
    -keyout "$dir/server.key" -out "$dir/server.crt"
fi
test -s "$dir/server.key" && test -s "$dir/server.crt"
cp proxy.mjs "$dir/proxy.mjs"
cp login.uc /usr/libexec/u30-dsh-login.uc
cp luci/manage.mjs "$dir/manage.mjs"
cp u30-host-shell "$root/usr/local/bin/u30-host-shell"
cp u30-dsh-https "$svc"
cp luci/rpc.sh /usr/libexec/rpcd/u30dsh
chmod 755 "$svc" /usr/libexec/rpcd/u30dsh "$root/usr/local/bin/u30-host-shell"
mkdir -p /www/luci-static/resources/view/u30dsh
cp luci/settings.js /www/luci-static/resources/view/u30dsh/settings.js
cp luci/menu.json /usr/share/luci/menu.d/luci-app-u30dsh.json
cp luci/acl.json /usr/share/rpcd/acl.d/luci-app-u30dsh.json
chmod 644 /www/luci-static/resources/view/u30dsh/settings.js /usr/share/luci/menu.d/luci-app-u30dsh.json /usr/share/rpcd/acl.d/luci-app-u30dsh.json
for f in /tmp/luci-indexcache /tmp/luci-indexcache.*.json; do
  [ ! -f "$f" ] || rm -f "$f"
done
/etc/init.d/rpcd restart
if "$svc" enabled; then
  "$svc" restart
else
  "$svc" enable
  "$svc" start
fi
