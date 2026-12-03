#!/bin/sh
exec /usr/bin/ucode -e '
import { connect } from "ubus";
import { stdin } from "fs";
let request = json(stdin.read("line") || "{}");
if (request.username != "root" || type(request.password) != "string" || !length(request.password))
    exit(1);
let bus = connect();
let session = bus.call("session", "login", { username: request.username, password: request.password, timeout: 5 });
if (type(session?.ubus_rpc_session) != "string")
    exit(1);
bus.call("session", "destroy", { ubus_rpc_session: session.ubus_rpc_session });
exit(0);
'
