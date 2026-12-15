'use strict';
'require view';
'require rpc';
'require ui';
const status = rpc.declare({object:'u30dsh', method:'status'});
const certificate = rpc.declare({object:'u30dsh', method:'certificate'});
const toggle = rpc.declare({object:'u30dsh', method:'toggle', params:['enabled']});
const save = rpc.declare({object:'u30dsh', method:'save', params:['port','password','http','tunnel','tunnelPort']});
const revoke = rpc.declare({object:'u30dsh', method:'revoke', params:['id']});
return view.extend({
  load: status,
  handleSaveApply: null,
  handleSave: null,
  handleReset: null,
  render: function(s) {
    if(!s || s.error || !s.port) return E('p',{}, "无法读取服务设置。");
    const enabled=E('input',{type:'checkbox',id:'dsh-enable'});
    enabled.checked=!!s.enabled;
    const port=E('input',{id:'dsh-port',class:'cbi-input-text',type:'number',min:1024,max:65535,value:s.port,required:''});

    const pass=E('input',{id:'dsh-pass',class:'cbi-input-password',type:'password',placeholder:"留空保留当前密码",autocomplete:'new-password',minlength:8,maxlength:128});
    const serviceState=E('span',{},s.running ? "运行中" : "已停止");
    const http=E('input',{type:'checkbox',id:'dsh-http'});
    http.checked=!!s.http;
    const tunnelOn=E('input',{type:'checkbox',id:'dsh-tunnel'});
    tunnelOn.checked=s.tunnel!==false;
    const tunnelPort=E('input',{id:'dsh-tunnel-port',class:'cbi-input-text',type:'number',min:1024,max:65535,value:s.tunnelPort??3443,required:''});






    const link=E('a',{target:'_blank',rel:'noopener noreferrer'});
    const updateLink=(plain,p)=>{link.textContent=plain?'HTTP':'HTTPS';link.href=(plain?'http':'https')+'://192.168.78.1:'+p+'/';};
    updateLink(s.http,s.port);
    const notify=(msg)=>ui.addNotification(null,E('p',{},msg));
    const result=async p=>{ const r=await p; if(!r || !r.ok) throw new Error(r?.error||"操作失败。"); };
    const browsers=E('ul');
    function draw(records){
      browsers.replaceChildren();
      if(!records?.length) browsers.appendChild(E('li',{},'暂无受信任的浏览器'));
      for(const entry of records||[]){
        const remove=E('button',{type:'button',class:'cbi-button cbi-button-remove'},'移除');
        remove.addEventListener('click',async()=>{
          remove.disabled=true;
          try{await result(revoke(entry.id));draw((await status()).browsers);}
          catch(e){notify(e.message);remove.disabled=false;}
        });
        browsers.appendChild(E('li',{},[E('span',{},entry.agent+' · 到期：'+new Date(entry.expires).toLocaleString()),' ',remove]));
      }
    }
    draw(s.browsers);
    const download=E('button',{type:'button',class:'cbi-button'},'下载 HTTPS 证书');
    download.addEventListener('click',async()=>{
      download.disabled=true;
      try{
        const cert=await certificate();
        if(!cert?.der || cert.error) throw new Error('无法读取 HTTPS 证书。');
        const bytes=Uint8Array.from(atob(cert.der),c=>c.charCodeAt(0));
        const url=URL.createObjectURL(new Blob([bytes],{type:'application/x-x509-ca-cert'}));
        const link=E('a',{href:url,download:'u30air-dsh.cer'},'下载证书');
        ui.showModal('安装 HTTPS 证书',[
          E('p',{},'iPhone：下载后打开证书，在「设置 → 通用 → VPN 与设备管理」安装，再到「设置 → 通用 → 关于本机 → 证书信任设置」开启完全信任。'),
          E('p',{style:'overflow-wrap:anywhere'},'SHA-256：'+cert.fingerprint),
          link,' ',E('button',{type:'button',class:'cbi-button',click:()=>{URL.revokeObjectURL(url);ui.hideModal();}},'关闭')
        ]);
      }catch(e){notify(e.message);}
      finally{download.disabled=false;}
    });
    enabled.addEventListener('change',async ()=>{
      enabled.disabled=true;
      try{await result(toggle(enabled.checked)); serviceState.textContent=enabled.checked?"正在启动…":"已停止"; setTimeout(async()=>{try{const x=await status();serviceState.textContent=x.running?"运行中":"已停止";}catch(e){notify(e.message);}},3000);}
      catch(e){enabled.checked=!enabled.checked;notify(e.message);}
      finally{enabled.disabled=false;}
    });
    const row=(id,title,input)=>E('div',{class:'cbi-value'},[E('label',{class:'cbi-value-title',for:id},title),E('div',{class:'cbi-value-field'},input)]);
    const button=E('button',{type:'submit',form:'dsh-settings-form',class:'cbi-button cbi-button-apply'},"保存并应用");
    const form=E('form',{id:'dsh-settings-form'},[
      row('dsh-port',"访问端口",port),
      row('dsh-http',"HTTP 兼容模式",http),
      row('dsh-tunnel',"门户直连",[tunnelOn,' 127.0.0.1:',tunnelPort,E('span',{style:'margin-left:8px;opacity:.7;font-size:12px'},'只允许本机反向隧道使用，独立于“访问端口”')]),


      row('dsh-pass',"新密码",pass),
    ]);
    form.addEventListener('submit',async ev=>{
      ev.preventDefault(); button.disabled=true;
      try{await result(save(Number(port.value),pass.value,http.checked,tunnelOn.checked,Number(tunnelPort.value)));pass.value='';updateLink(http.checked,port.value);draw((await status()).browsers);notify("设置已应用。");}
      catch(e){notify(e.message);}finally{button.disabled=false;}
    });
    return E('div',{class:'cbi-map'},[E('h2',{},'DeepSeek Harness'),E('div',{class:'cbi-section'},[
      row('dsh-enable',"启用服务",[enabled,' ',serviceState,' · ',link]),form,
      row(null,'HTTPS 证书',download),E('div',{class:'cbi-page-actions'},button),
      E('h3',{},'受信任的浏览器'),browsers
    ])]);
  }
});
