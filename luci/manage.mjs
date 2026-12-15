import fs from 'node:fs';
import net from 'node:net';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
const dir='/opt/u30-dsh-https/';
const file=dir+'auth.json';
const trust=dir+'trusted';
const svc='/etc/init.d/u30-dsh-https';
const run=(...args)=>execFileSync('/usr/local/bin/u30-host-shell',['-c','"$@"','dsh-manager',svc,...args],{stdio:'ignore',timeout:10000});
function check(...args){try{run(...args);return true;}catch{return false;}}
function write(value){
  const tmp=file+'.'+crypto.randomUUID();
  fs.writeFileSync(tmp, JSON.stringify(value),{mode:0o600,flag:'wx'});
  fs.renameSync(tmp,file);
}
try{
  const old=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{user:'root',auth:false};
  old.port??=3443;
  const action=process.argv[2];
  if(action==='certificate'){
    const cert=new crypto.X509Certificate(fs.readFileSync(dir+'server.crt'));
    console.log(JSON.stringify({der:cert.raw.toString('base64'),fingerprint:cert.fingerprint256}));
    process.exit(0);
  }
  const enabled=check('enabled');
  const running=check('running');
  if(action==='status'){
    const browsers=[];
    if(fs.existsSync(trust)) for(const id of fs.readdirSync(trust)){
      if(!/^[a-f0-9]{32}$/.test(id)) continue;
      try{
        const v=JSON.parse(fs.readFileSync(trust+'/'+id,'utf8'));
        if(v.expires>Date.now()) browsers.push({id,agent:v.agent,created:v.created,expires:v.expires});
        else fs.unlinkSync(trust+'/'+id);
      }catch{}
    }
    browsers.sort((a,b)=>b.created-a.created);
    console.log(JSON.stringify({enabled,running,port:old.port,http:old.http===true,custom:!!old.hash,browsers,tunnel:old.tunnel!==false,tunnelPort:old.tunnelPort??3443}));
  }else{
    const req=JSON.parse(fs.readFileSync(0,'utf8'));
    if(action==='revoke'){
      if(typeof req.id!=='string'||!/^[a-f0-9]{32}$/.test(req.id)) throw Error('无效的浏览器记录');
      fs.rmSync(trust+'/'+req.id,{force:true});
      if(running) run('restart');
    }else if(action==='toggle'){
      if(typeof req.enabled!=='boolean') throw Error('Invalid switch value');
      if(req.enabled){run('enable');try{run('start');}catch(e){if(!enabled)run('disable');throw e;}}
      else {run('disable');run('stop');}
    }else if(action==='save'){
      if(!Number.isInteger(req.port)||req.port<1024||req.port>65535||req.port===3080) throw Error('Invalid port (1024-65535, excluding 3080)');

      if(typeof req.password!=='string'||(req.password!==''&&(req.password.length<8||req.password.length>128||/[\x00-\x1f\x7f]/.test(req.password)))) throw Error('Password must be 8-128 characters');

      if(req.port!==old.port) await new Promise((resolve,reject)=>{
        const s=net.createServer();
        s.once('error',()=>reject(Error('Requested port is not available')));
        s.listen(req.port,'192.168.78.1',()=>s.close(resolve));
      });

      if(typeof req.http!=='boolean') throw Error('Invalid HTTP mode');
      if(typeof req.tunnel!=='boolean') throw Error('Invalid tunnel switch');
      const tunnelPort=req.tunnelPort??old.tunnelPort??3443;
      if(!Number.isInteger(tunnelPort)||tunnelPort<1024||tunnelPort>65535||tunnelPort===3080) throw Error('Invalid tunnel port (1024-65535, excluding 3080)');
      const oldOn=old.tunnel!==false, oldPort=old.tunnelPort??3443;
      if(req.tunnel && (!oldOn || tunnelPort!==oldPort)) await new Promise((resolve,reject)=>{
        const s=net.createServer();
        s.once('error',()=>reject(Error('Tunnel port is not available')));
        s.listen(tunnelPort,'127.0.0.1',()=>s.close(resolve));
      });
      const next={...old,port:req.port,http:req.http,tunnel:req.tunnel,tunnelPort};
      delete next.user;
      delete next.auth;
      if(req.password){
        next.sessionKey=crypto.randomBytes(32).toString('hex');
        next.salt=crypto.randomBytes(24).toString('hex');
        next.hash=crypto.scryptSync(req.password,next.salt,32).toString('hex');
        if(fs.existsSync(trust)) for(const id of fs.readdirSync(trust))
          if(/^[a-f0-9]{32}$/.test(id)) fs.rmSync(trust+'/'+id,{force:true});
      }
      write(next);
      if(running) try{run('restart');}catch(e){write(old);check('restart');throw e;}
    }else throw Error('Invalid action');
    console.log(JSON.stringify({ok:true}));
  }
}catch(e){console.log(JSON.stringify({error:e.message}));}
