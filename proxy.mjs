import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
const host='192.168.78.1';
const dir='/opt/u30-dsh-https/';
const cfg=fs.existsSync(dir+'auth.json')?JSON.parse(fs.readFileSync(dir+'auth.json','utf8')):{user:'root'};
const port=cfg.port??3443, authority=host+':'+port;
let token, retryAt=0;
async function verifyAdmin(user,password){
  if(user!==(cfg.user??'root') || !password || password.length>256 || Date.now()<retryAt) return false;
  retryAt=Date.now()+800;
  if(cfg.hash!==undefined){
    if(!/^[a-f0-9]{64}$/.test(cfg.hash) || !/^[a-f0-9]{48}$/.test(cfg.salt)) return false;
    return crypto.timingSafeEqual(crypto.scryptSync(password,cfg.salt,32),Buffer.from(cfg.hash,'hex'));
  }
  if(user!=='root') return false;
  try {
    const r=await fetch('http://127.0.0.1/ubus',{
      method:'POST',headers:{'content-type':'application/json'},redirect:'error',
      signal:AbortSignal.timeout(4000),
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'call',params:[
        '0'.repeat(32),'session','login',{username:user,password,timeout:5}
      ]})
    });
    const {result}=await r.json();
    return result?.[0]===0 && /^[a-f0-9]{32}$/.test(result?.[1]?.ubus_rpc_session||'');
  } catch { return false; }
}
const sessionKey=crypto.randomBytes(32);
const sign=value=>crypto.createHmac('sha256',sessionKey).update(value).digest('hex');
function sessionValid(req) {
  const s=(req.headers.cookie||'').match(/(?:^|;\s*)__Host-u30session=(\d{13})\.([a-f0-9]{64})(?:;|$)/);
  return !!s && Number(s[1])>Date.now() && crypto.timingSafeEqual(Buffer.from(s[2]),Buffer.from(sign(s[1])));
}
function trusted(req, navigation=false) {
  return req.headers.host===authority
    && (!req.headers.origin || req.headers.origin==='https://'+authority)
    && (req.headers['sec-fetch-site']!=='cross-site' || navigation);
}
async function authorized(req) {
  if(sessionValid(req)) return true;
  const h=req.headers.authorization||'';
  if(h.length>512 || !/^Basic /i.test(h)) return false;
  const login=Buffer.from(h.slice(6),'base64').toString();
  const i=login.indexOf(':');
  return i>0 && await verifyAdmin(login.slice(0,i),login.slice(i+1));
}
const child=spawn('/usr/bin/node',['/opt/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js','web','--host','127.0.0.1','--port','3080','--public-url','https://'+authority+'/','--trusted-host',authority,'--no-open'],{stdio:['ignore','pipe','pipe']});
let boot='';
child.stdout.on('data',b=>{
  if(token) return;
  boot=(boot+b).slice(-8192);
  const m=boot.match(/[?&]token=([A-Za-z0-9_-]+)/);
  if(m){token=m[1];boot='';console.log('DSH session exchange available');}
});
child.stderr.resume();
child.on('exit',()=>{console.error('DSH exited');process.exit(1);});
for(const signal of ['SIGTERM','SIGINT']) process.on(signal,()=>child.kill(signal));
const clean=(headers,up=false)=>{
  const h={...headers};
  for(const k of (h.connection||'').split(',')) delete h[k.trim().toLowerCase()];
  for(const k of ['connection','upgrade','proxy-authorization','proxy-authenticate','transfer-encoding','keep-alive','te','trailer']) delete h[k];
  if(up){delete h.authorization; if(h.cookie) h.cookie=h.cookie.split(';').filter(c=>!c.trim().startsWith('__Host-u30session=')).join(';'); for(const k of Object.keys(h)) if(k.startsWith('x-forwarded-')||k==='forwarded') delete h[k];}
  if(h['set-cookie']) h['set-cookie']=h['set-cookie'].map(c=>/;\s*Secure(?:;|$)/i.test(c)?c:c+'; Secure');
  return h;
};
function upstream(req,path,upgrade=false,method=req.method){
  const headers=clean(req.headers,true);
  if(upgrade){headers.connection='Upgrade';headers.upgrade='websocket';}
  return http.request({host:'127.0.0.1',port:3080,path,method,headers});
}
function fail(res,status,headers={}){if(res.headersSent){res.destroy();return;}res.writeHead(status,{'cache-control':'no-store',...headers});res.end();}
const server=https.createServer({key:fs.readFileSync(dir+'server.key'),cert:fs.readFileSync(dir+'server.crt'),minVersion:'TLSv1.2'},async(req,res)=>{
  const navigation=req.method==='GET' && req.url==='/' &&
    req.headers['sec-fetch-mode']==='navigate' && req.headers['sec-fetch-dest']==='document';
  if(!trusted(req,navigation)) return fail(res,403);
  if(!await authorized(req)) return fail(res,401,{'www-authenticate':'Basic realm="DeepSeek Harness"'});
  if(!token) return fail(res,503);
  if(!req.url.startsWith('/') || req.url.startsWith('//') || new URL(req.url,'https://'+authority).searchParams.has('token')) return fail(res,400);
  const out=upstream(req,req.url);
  out.on('error',()=>fail(res,502));
  out.on('response',r=>{
    if(req.method==='GET' && req.url==='/' && r.statusCode===401){
      r.resume();
      const exchange=upstream(req,'/?token='+encodeURIComponent(token));
      exchange.on('error',()=>fail(res,502));
      exchange.on('response',s=>{
        s.resume();
        if(s.statusCode!==303 || !s.headers['set-cookie']) return fail(res,502);
        const expires=String(Date.now()+8*3600000);
        const cookie='__Host-u30session='+expires+'.'+sign(expires)+'; Path=/; Max-Age=28800; Secure; HttpOnly; SameSite=Lax';
        const native=clean(s.headers)['set-cookie'];
        // Use the newly minted native session to serve the first page without another browser round trip.
        const headers=clean(req.headers,true);
        headers.cookie=native.map(c=>c.split(';',1)[0]).join('; ');
        if(navigation) delete headers['sec-fetch-site'];
        const page=http.get({host:'127.0.0.1',port:3080,path:'/',headers},p=>{
          res.writeHead(p.statusCode,{...clean(p.headers),'cache-control':'no-store','set-cookie':[...native,cookie]});
          p.pipe(res);
        });
        page.on('error',()=>fail(res,502));
      });
      return exchange.end();
    }
    res.writeHead(r.statusCode,clean(r.headers));r.pipe(res);
  });
  res.on('close',()=>out.destroy());
  req.pipe(out);
});
server.on('upgrade',async(req,socket,head)=>{
  if(!trusted(req) || !await authorized(req) || !token || req.headers.upgrade?.toLowerCase()!=='websocket' || !req.url.startsWith('/api/') || new URL(req.url,'https://'+authority).searchParams.has('token')){
    return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
  }
  const out=upstream(req,req.url,true);
  out.on('error',()=>socket.destroy());
  out.on('response',r=>{r.resume();socket.end('HTTP/1.1 '+r.statusCode+' Upstream Rejected\r\nConnection: close\r\n\r\n');});
  out.on('upgrade',(r,peer,extra)=>{
    socket.write('HTTP/1.1 101 Switching Protocols\r\n'+r.rawHeaders.reduce((s,v,i)=>s+v+(i%2?'\r\n':': '),'')+'\r\n');
    if(extra.length)socket.write(extra);
    if(head.length)peer.write(head);
    socket.on('error',()=>peer.destroy());peer.on('error',()=>socket.destroy());
    socket.pipe(peer).pipe(socket);
  });
  socket.on('close',()=>out.destroy());out.end();
});
let tlsLogAt=0;
server.on('tlsClientError', (error, socket) => {
  if(Date.now()<tlsLogAt) return;
  tlsLogAt=Date.now()+3000;
  console.warn('DSH HTTPS handshake:',socket.remoteAddress||'unknown',error.code||'unknown');
});
const entry=net.createServer(socket=>{
  socket.on('error',()=>socket.destroy());
  socket.setTimeout(5000,()=>socket.destroy());
  socket.once('data',chunk=>{
    socket.setTimeout(0);
    if(chunk[0]===0x16){
      const peer=net.connect({host:'127.0.0.1',port:server.address().port});
      peer.on('error',()=>socket.destroy());
      socket.on('close',()=>peer.destroy());
      peer.on('close',()=>socket.destroy());
      peer.write(chunk);
      socket.pipe(peer).pipe(socket);
    } else if(chunk[0]>=0x41 && chunk[0]<=0x5a){
      socket.end('HTTP/1.1 303 See Other\r\nLocation: https://'+authority+'/\r\nCache-Control: no-store\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
    } else {
      socket.destroy();
    }
  });
});
server.listen(0,'127.0.0.1',()=>entry.listen(port,host,()=>console.log('DSH HTTPS ready on '+authority)));
