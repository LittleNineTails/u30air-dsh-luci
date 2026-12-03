import fs from 'node:fs';
import net from 'node:net';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
const dir='/opt/u30-dsh-https/';
const file=dir+'auth.json';
const svc='/etc/init.d/u30-dsh-https';
const run=(...args)=>execFileSync('/usr/local/bin/u30-host-shell',['-c','"$@"','dsh-manager',svc,...args],{stdio:'ignore',timeout:10000});
function check(...args){try{run(...args);return true;}catch{return false;}}
function write(value){
  const tmp=file+'.'+crypto.randomUUID();
  fs.writeFileSync(tmp, JSON.stringify(value),{mode:0o600,flag:'wx'});
  fs.renameSync(tmp,file);
}
try{
  const old=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{user:'root'};
  old.port??=3443;
  const action=process.argv[2];
  const enabled=check('enabled');
  const running=check('running');
  if(action==='status'){
    console.log(JSON.stringify({enabled,running,user:old.user,port:old.port})); 
  }else{
    const req=JSON.parse(fs.readFileSync(0,'utf8'));
    if(action==='toggle'){
      if(typeof req.enabled!=='boolean') throw Error('Invalid switch value');
      if(req.enabled){run('enable');try{run('start');}catch(e){if(!enabled)run('disable');throw e;}}
      else {run('disable');run('stop');}
    }else if(action==='save'){
      if(!Number.isInteger(req.port)||req.port<1024||req.port>65535||req.port===3080) throw Error('Invalid port (1024-65535, excluding 3080)');
      if(typeof req.user!=='string'||!/^[A-Za-z0-9_.@-]{1,64}$/.test(req.user)) throw Error('Invalid username');
      if(typeof req.password!=='string'||(req.password!==''&&(req.password.length<8||req.password.length>128||/[\x00-\x1f\x7f]/.test(req.password)))) throw Error('Password must be 8-128 characters');
      if(req.port!==old.port) await new Promise((resolve,reject)=>{
        const s=net.createServer();
        s.once('error',()=>reject(Error('Requested port is not available')));
        s.listen(req.port,'192.168.78.1',()=>s.close(resolve));
      });
      if(!old.hash && req.user!=='root' && !req.password) throw Error('Set a DSH password to use a custom username');
      const next={...old,user:req.user,port:req.port};
      if(req.password){
        next.salt=crypto.randomBytes(24).toString('hex');
        next.hash=crypto.scryptSync(req.password,next.salt,32).toString('hex');
      }
      write(next);
      if(running) try{run('restart');}catch(e){write(old);check('restart');throw e;}
    }else throw Error('Invalid action');
    console.log(JSON.stringify({ok:true}));
  }
}catch(e){console.log(JSON.stringify({error:e.message}));}
