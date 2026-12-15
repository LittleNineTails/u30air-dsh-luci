#!/bin/sh
case "$1:$2" in
list:) printf '%s\n' '{"status":{},"certificate":{},"save":{"port":0,"password":"","http":true,"tunnel":true,"tunnelPort":3443},"toggle":{"enabled":true},"revoke":{"id":""}}' ;;
call:status|call:certificate|call:save|call:toggle|call:revoke)
 root=/mnt/mu300-disk/extra/dsh-test/root
 grep -qs " $root/proc " /proc/mounts || mount -t proc proc "$root/proc" || exit 1
 exec /usr/sbin/chroot "$root" /usr/bin/node /opt/u30-dsh-https/manage.mjs "$2"
 ;;
*) exit 1 ;;
esac
