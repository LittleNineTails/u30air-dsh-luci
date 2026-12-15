import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import crypto from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
const dir='/opt/u30-dsh-https/';
const cfg=fs.existsSync(dir+'auth.json')?JSON.parse(fs.readFileSync(dir+'auth.json','utf8')):{auth:false};
const host='192.168.78.1';
const port=cfg.port??3443, authority=host+':'+port;
// tunnel-only listener on loopback: the reverse tunnel always connects here, whatever public port is set
const tunnelHost='127.0.0.1';
const tunnelPort=cfg.tunnelPort??3443;
const tunnelOn=cfg.tunnel!==false;
const tunnelAuthority=tunnelHost+':'+tunnelPort;
const tunnelOrigin='http://'+tunnelAuthority;
const useHttp=cfg.http===true;
const scheme=useHttp?'http':'https';
const origin=scheme+'://'+authority;
// optional mount path: set "basePath": "/3443/" in auth.json when the app is published under a sub-path
const basePath=(()=>{let b=String(cfg.basePath||'/');if(!b.startsWith('/'))b='/'+b;if(!b.endsWith('/'))b+='/';return b;})();
const publicUrl=cfg.publicUrl||origin+basePath;

const cookieName=useHttp?'u30session':'__Host-u30session';
const configured=/^[a-f0-9]{64}$/.test(cfg.hash) && /^[a-f0-9]{48}$/.test(cfg.salt);
let token, retryAt=0;
const sessionKey=/^[a-f0-9]{64}$/.test(cfg.sessionKey)?Buffer.from(cfg.sessionKey,'hex'):crypto.randomBytes(32);
const sign=value=>crypto.createHmac('sha256',sessionKey).update('u30-password-only-v1:'+origin+':'+value).digest('hex');
const trustDir=dir+'trusted';
fs.mkdirSync(trustDir,{recursive:true,mode:0o700});
function sessionValid(req) {
  const s=(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(cookieName+'='))?.slice(cookieName.length+1).match(/^(\d{13})\.(-|[a-f0-9]{32})\.([a-f0-9]{64})$/);
  return !!s && Number(s[1])>Date.now() && crypto.timingSafeEqual(Buffer.from(s[3]),Buffer.from(sign(s[1]+'.'+s[2])))
    && (s[2]==='-' || fs.existsSync(trustDir+'/'+s[2]));
}
function trusted(req, navigation=false) {
  const okHost=req.headers.host===authority || req.headers.host===tunnelAuthority;
  const okOrigin=!req.headers.origin || req.headers.origin===origin || req.headers.origin===tunnelOrigin;
  return okHost
    && okOrigin
    && (req.headers['sec-fetch-site']!=='cross-site' || navigation);
}
function authorized(req) { return configured && sessionValid(req); }
function loginPage(res,error=false){
  const challenge=crypto.randomBytes(24).toString('hex');
  const nonce=crypto.randomBytes(18).toString('base64');
  const lang=spawnSync('/usr/local/bin/u30-host-shell',['-c','uci -q get luci.main.lang'],{encoding:'utf8',timeout:1000}).stdout?.trim();
  const chinese=lang==='zh_cn' || (lang!=='en' && lang!=='zh_tw' && /^zh/i.test(res.req.headers['accept-language']||''));
  const t=(zh,en)=>chinese?zh:en;
  const headers={'content-type':'text/html; charset=utf-8','cache-control':'no-store','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-"+nonce+"'; form-action 'self'; frame-ancestors 'none'",'referrer-policy':'same-origin'};
  if(configured) headers['set-cookie']='u30login='+challenge+'; Path=/; Max-Age=600; HttpOnly; SameSite=Strict'+(useHttp?'':'; Secure');
  res.writeHead(error?401:200,headers);
  res.end(`<!doctype html><html lang="${chinese?'zh-CN':'en'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${t('登录 · DeepSeek Harness','Sign in · DeepSeek Harness')}</title>
<style>
:root{color-scheme:light;--bg:#f3f5f7;--panel:#fff;--text:#20262c;--muted:#515960;--line:#c3cbd2;--accent:#08734f;--error:#a72a23}
@media(prefers-color-scheme:dark){:root:not([data-mode]){color-scheme:dark;--bg:#151719;--panel:#202326;--text:#f1f3f5;--muted:#b6bfc6;--line:#505960;--accent:#61dcb1;--error:#ffafa8}}
:root[data-mode=dark]{color-scheme:dark;--bg:#151719;--panel:#202326;--text:#f1f3f5;--muted:#b6bfc6;--line:#505960;--accent:#61dcb1;--error:#ffafa8}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px system-ui,sans-serif}
main{width:calc(100% - 32px);max-width:420px;margin:clamp(32px,12vh,120px) auto;padding:24px;background:var(--panel);border:1px solid var(--line);border-radius:8px}
header{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
header span{font-size:13px;font-weight:650;color:var(--muted)}h1{font-size:24px;margin:22px 0}
input,select,button{font:inherit}select{font-size:13px;padding:7px;border-radius:6px;border:1px solid var(--line);background:var(--panel);color:var(--text)}
input[type=password],button{width:100%;padding:11px 12px;border:1px solid var(--line);border-radius:6px;margin-top:7px;background:var(--panel);color:var(--text)}
button{margin-top:18px;background:var(--accent);border-color:transparent;color:var(--panel);font-weight:650;cursor:pointer}
a{color:var(--accent)}.remember{display:flex;align-items:center;gap:8px;margin-top:15px;color:var(--muted);font-size:14px}
[role=alert]{color:var(--error)}:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
</style></head><body><main><header><span>MU300</span><select id="mode" aria-label="${t('外观','Appearance')}"><option value="auto">${t('跟随系统','System')}</option><option value="light">${t('浅色','Light')}</option><option value="dark">${t('深色','Dark')}</option></select></header>
<h1>DeepSeek Harness</h1>${configured?
  (error?'<p role="alert">'+t('密码不正确或登录已过期，请重试。','Incorrect password or expired login. Please try again.')+'</p>':'')+
  '<form method="post" action="'+basePath+'__u30_login"><input type="hidden" name="csrf" value="'+challenge+'"><label for="password">'+t('密码','Password')+'</label><input id="password" name="password" type="password" autocomplete="current-password" maxlength="128" required><label class="remember"><input type="checkbox" name="remember" value="1">'+t('记住此浏览器 30 天','Remember this browser for 30 days')+'</label><button>'+t('登录','Sign in')+'</button></form>':
  '<p>'+t('尚未设置 DSH 密码。','No DSH password has been set.')+'</p><a href="https://192.168.78.1/cgi-bin/luci/admin/services/u30dsh">'+t('前往 MU300 设置密码','Set password in MU300')+'</a>'}
</main><script nonce="${nonce}">const mode=document.getElementById('mode'),key='u30-dsh-appearance';function apply(value){if(value==='light'||value==='dark')document.documentElement.dataset.mode=value;else delete document.documentElement.dataset.mode}try{const stored=localStorage.getItem(key);if(['auto','light','dark'].includes(stored))mode.value=stored}catch{}apply(mode.value);mode.addEventListener('change',()=>{apply(mode.value);try{localStorage.setItem(key,mode.value)}catch{}})</script></body></html>`);
}
const child=spawn('/usr/bin/node',['/opt/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js','web','--host','127.0.0.1','--port','3080','--public-url',publicUrl,'--trusted-host',authority,'--trusted-host',tunnelAuthority].concat(cfg.trustedHost?['--trusted-host',cfg.trustedHost]:[]).concat(['--no-open']),{stdio:['ignore','pipe','pipe']});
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
  if(up){delete h.authorization; if(h.cookie) h.cookie=h.cookie.split(';').filter(c=>!c.trim().startsWith(cookieName+'=')).join(';'); for(const k of Object.keys(h)) if(k.startsWith('x-forwarded-')||k==='forwarded') delete h[k];}
  if(!useHttp && h['set-cookie']) h['set-cookie']=h['set-cookie'].map(c=>/;\s*Secure(?:;|$)/i.test(c)?c:c+'; Secure');
  return h;
};
function upstream(req,path,upgrade=false,method=req.method,nativeCookie){
  const headers=clean(req.headers,true);
  if(nativeCookie) headers.cookie=nativeCookie;
  if(upgrade){headers.connection='Upgrade';headers.upgrade='websocket';}
  return http.request({host:'127.0.0.1',port:3080,path,method,headers});
}
function fail(res,status,headers={}){if(res.headersSent){res.destroy();return;}res.writeHead(status,{'cache-control':'no-store',...headers});res.end();}
function exchangeNative(req){
  return new Promise((resolve,reject)=>{
    const call=upstream(req,'/?token='+encodeURIComponent(token),false,'GET');
    call.removeHeader('cookie');
    call.removeHeader('content-length');
    call.removeHeader('content-type');
    call.removeHeader('origin');
    call.removeHeader('sec-fetch-site');
    call.once('error',reject);
    call.setTimeout(4000,()=>call.destroy(new Error('Session exchange timeout')));
    call.once('response',response=>{
      response.resume();
      const cookies=response.headers['set-cookie'];
      if(response.statusCode!==303 || !cookies?.length) return reject(new Error('Session exchange rejected'));
      resolve(cookies.map(c=>c.split(';',1)[0]).join('; '));
    });
    call.end();
  });
}
const apiSessions=new Map();
async function nativeForApi(req){
  const key=(req.headers.cookie||'').split(';').map(c=>c.trim()).find(c=>c.startsWith(cookieName+'='));
  let cached=apiSessions.get(key);
  if(!cached || cached.until<=Date.now()){
    if(apiSessions.size>=128) apiSessions.delete(apiSessions.keys().next().value);
    cached={until:Date.now()+60000,pending:exchangeNative(req)};
    apiSessions.set(key,cached);
  }
  try{return await cached.pending;}
  catch(e){if(apiSessions.get(key)===cached) apiSessions.delete(key);throw e;}
}
const tls={key:fs.readFileSync(dir+'server.key'),cert:fs.readFileSync(dir+'server.crt'),minVersion:'TLSv1.2'};
const server=useHttp?http.createServer():https.createServer(tls);
server.on('request',async(req,res)=>{
  const navigation=req.method==='GET' && req.url==='/' &&
    req.headers['sec-fetch-mode']==='navigate' && req.headers['sec-fetch-dest']==='document';
  if(!trusted(req,navigation)) return fail(res,403);
  if(req.method==='POST' && req.url==='/__u30_login'){
    if(!configured || !/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type']||'')) return fail(res,403);
    let body='';
    req.setEncoding('utf8');
    req.on('error',()=>{});
    req.on('data',chunk=>{body+=chunk;if(body.length>2048)req.destroy();});
    req.on('end',()=>{
      const form=new URLSearchParams(body);
      const csrf=(req.headers.cookie||'').match(/(?:^|;\s*)u30login=([a-f0-9]{48})(?:;|$)/);
      const password=form.get('password')||'';
      if(!csrf || csrf[1]!==form.get('csrf') || password.length>128 || Date.now()<retryAt) return loginPage(res,true);
      retryAt=Date.now()+800;
      if(!crypto.timingSafeEqual(crypto.scryptSync(password,cfg.salt,32),Buffer.from(cfg.hash,'hex'))) return loginPage(res,true);
      const age= form.get('remember')==='1'?2592000:28800;
      const expires=String(Date.now()+age*1000);
      const id=age===2592000?crypto.randomBytes(16).toString('hex'):'-';
      if(id!=='-'){
        try{fs.writeFileSync(trustDir+'/'+id,JSON.stringify({created:Date.now(),expires:Number(expires),agent:(req.headers['user-agent']||'未知浏览器').slice(0,160)}),{mode:0o600,flag:'wx'});}
        catch{return fail(res,503);}
      }
      const value=expires+'.'+id;
      return fail(res,303,{'location':basePath,'set-cookie':cookieName+'='+value+'.'+sign(value)+'; Path='+basePath+'; HttpOnly; SameSite=Lax'+(id!=='-'?'; Max-Age='+age:'')+(useHttp?'':'; Secure')});
    });
    return;
  }
  if(!authorized(req)) return req.method==='GET' && req.url==='/' ? loginPage(res) : fail(res,401);
  if(!token) return fail(res,503);
  if(!req.url.startsWith('/') || req.url.startsWith('//') || new URL(req.url,'https://'+authority).searchParams.has('token')) return fail(res,400);
  let nativeCookie;
  if(/^\/api(?:\/|\?|$)/.test(req.url)){
    try{nativeCookie=await nativeForApi(req);}
    catch{return fail(res,502);}
    if(!authorized(req)) return fail(res,401);
  }
  const out=upstream(req,req.url,false,req.method,nativeCookie);
  out.on('error',()=>fail(res,502));
  out.on('response',r=>{
    if(req.method==='GET' && req.url==='/' && r.statusCode===401){
      r.resume();
      const exchange=upstream(req,'/?token='+encodeURIComponent(token));
      exchange.on('error',()=>fail(res,502));
      exchange.on('response',s=>{
        s.resume();
        if(s.statusCode!==303 || !s.headers['set-cookie']) return fail(res,502);
        const native=clean(s.headers)['set-cookie'];
        // Use the newly minted native session to serve the first page without another browser round trip.
        const headers=clean(req.headers,true);
        headers.cookie=native.map(c=>c.split(';',1)[0]).join('; ');
        if(navigation) delete headers['sec-fetch-site'];
        const page=http.get({host:'127.0.0.1',port:3080,path:'/',headers},p=>{
          res.writeHead(p.statusCode,{...clean(p.headers),'cache-control':'no-store','set-cookie':native});
          p.pipe(res);
        });
        page.on('error',()=>fail(res,502));
      });
      return exchange.end();
    }
    const h=clean(r.headers);
    if(basePath!=='/' && typeof h.location==='string' && h.location.startsWith('/') && !h.location.startsWith(basePath) && !h.location.startsWith('//')) h.location=basePath.replace(/\/$/,'')+h.location;
    res.writeHead(r.statusCode,h);r.pipe(res);
  });
  res.on('close',()=>out.destroy());
  req.pipe(out);
});
let wsLogAt=0;
function wsLog(result){
  if(Date.now()<wsLogAt) return;
  wsLogAt=Date.now()+2000;
  console.warn('DSH WebSocket:',result);
}
server.on('upgrade',async(req,socket,head)=>{
  if(!trusted(req)) wsLog('origin rejected');
  else if(!authorized(req)) wsLog('session missing or expired');
  else if(!token) wsLog('backend not ready');
  else if(!req.url.startsWith('/api/')) wsLog('unexpected upgrade route');
  if(!trusted(req) || !authorized(req) || !token || req.headers.upgrade?.toLowerCase()!=='websocket' || !req.url.startsWith('/api/') || new URL(req.url,'https://'+authority).searchParams.has('token')){
    return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
  }
  function connectWs(nativeCookie){
  if(socket.destroyed) return;
  const out=upstream(req,req.url,true,req.method,nativeCookie);
  out.on('error',()=>{wsLog('backend connection failed');socket.destroy();});
  out.on('response',r=>{
    r.resume();
    if(r.statusCode===401 && !nativeCookie && !socket.destroyed){
      const exchange=upstream(req,'/?token='+encodeURIComponent(token),false,'GET');
      exchange.on('error',()=>socket.destroy());
      exchange.on('response',response=>{
        response.resume();
        const cookies=response.headers['set-cookie'];
        if(response.statusCode!==303 || !cookies?.length){wsLog('native session refresh failed');socket.destroy();return;}
        if(!authorized(req)){socket.destroy();return;}
        connectWs(cookies.map(c=>c.split(';',1)[0]).join('; '));
      });
      exchange.setTimeout(4000,()=>exchange.destroy());
      exchange.end();
      return;
    }
    wsLog('backend returned '+r.statusCode);
    socket.end('HTTP/1.1 '+r.statusCode+' Upstream Rejected\r\nConnection: close\r\n\r\n');
  });
  out.on('upgrade',(r,peer,extra)=>{
    wsLog('101 connected');
    socket.write('HTTP/1.1 101 Switching Protocols\r\n'+r.rawHeaders.reduce((s,v,i)=>s+v+(i%2?'\r\n':': '),'')+'\r\n');
    if(extra.length)socket.write(extra);
    if(head.length)peer.write(head);
    socket.on('error',()=>peer.destroy());peer.on('error',()=>socket.destroy());
    socket.pipe(peer).pipe(socket);
  });
  socket.on('close',()=>out.destroy());out.end();
  }
  connectWs();
});
let tlsLogAt=0;
const tlsServer=useHttp?https.createServer(tls,(req,res)=>fail(res,303,{location:origin+'/'})):server;
tlsServer.on('tlsClientError', (error, socket) => {
  if(Date.now()<tlsLogAt) return;
  tlsLogAt=Date.now()+3000;
  console.warn('DSH HTTPS handshake:',socket.remoteAddress||'unknown',error.code||'unknown');
});
const entryHandler=socket=>{
  socket.on('error',()=>socket.destroy());
  socket.setTimeout(5000,()=>socket.destroy());
  socket.once('data',chunk=>{
    socket.setTimeout(0);
    if(chunk[0]===0x16 || (useHttp && chunk[0]>=0x41 && chunk[0]<=0x5a)){
      const target=chunk[0]===0x16?tlsServer:server;
      const peer=net.connect({host:'127.0.0.1',port:target.address().port});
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
};
const entry=net.createServer(entryHandler);
const entryTunnel=net.createServer(entryHandler);
const listenEntry=()=>{
  entry.listen(port,host,()=>console.log('DSH ready on '+origin));
  if(tunnelOn) entryTunnel.listen(tunnelPort,tunnelHost,()=>console.log('DSH tunnel on '+tunnelOrigin));
};
server.listen(0,'127.0.0.1',()=>useHttp?tlsServer.listen(0,'127.0.0.1',listenEntry):listenEntry());
