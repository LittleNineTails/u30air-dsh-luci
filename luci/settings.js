'use strict';
'require view';
'require rpc';
'require ui';
const status = rpc.declare({object:'u30dsh', method:'status'});
const toggle = rpc.declare({object:'u30dsh', method:'toggle', params:['enabled']});
const save = rpc.declare({object:'u30dsh', method:'save', params:['port','user','password']});
return view.extend({
  load: status,
  handleSaveApply: null,
  handleSave: null,
  handleReset: null,
  render: function(s) {
    if(!s || s.error || !s.port) return E('p',{}, _('Unable to load service settings.'));
    const enabled=E('input',{type:'checkbox',id:'dsh-enable',checked:s.enabled?'checked':null});
    if(!s.enabled) enabled.removeAttribute('checked');
    const port=E('input',{id:'dsh-port',class:'cbi-input-text',type:'number',min:1024,max:65535,value:s.port,required:''});
    const user=E('input',{id:'dsh-user',class:'cbi-input-text',value:s.user,required:'',autocomplete:'username'});
    const pass=E('input',{id:'dsh-pass',class:'cbi-input-password',type:'password',placeholder:_('Leave blank to keep current password'),autocomplete:'new-password',minlength:8,maxlength:128});
    const serviceState=E('span',{},s.running ? _('Running') : _('Stopped'));
    const link=E('a',{target:'_blank',rel:'noopener noreferrer',href:'https://192.168.78.1:'+s.port+'/'},'HTTPS');
    const notify=(msg)=>ui.addNotification(null,E('p',{},msg));
    const result=async p=>{ const r=await p; if(!r || !r.ok) throw new Error(r?.error||_('Operation failed.')); };
    enabled.addEventListener('change',async ()=>{
      enabled.disabled=true;
      try{await result(toggle(enabled.checked)); serviceState.textContent=enabled.checked?_('Starting…'):_('Stopped'); setTimeout(async()=>{try{const x=await status();serviceState.textContent=x.running?_('Running'):_('Stopped');}catch(e){notify(e.message);}},3000);}
      catch(e){enabled.checked=!enabled.checked;notify(e.message);}
      finally{enabled.disabled=false;}
    });
    const row=(id,title,input)=>E('div',{class:'cbi-value'},[E('label',{class:'cbi-value-title',for:id},title),E('div',{class:'cbi-value-field'},input)]);
    const button=E('button',{type:'submit',class:'cbi-button cbi-button-apply'},_('Save & Apply'));
    const form=E('form',{},[
      row('dsh-port',_('HTTPS port'),port),
      row('dsh-user',_('Username'),user),
      row('dsh-pass',_('New password'),pass),
      E('div',{class:'cbi-page-actions'},button)
    ]);
    form.addEventListener('submit',async ev=>{
      ev.preventDefault(); button.disabled=true;
      try{await result(save(Number(port.value),user.value,pass.value));pass.value='';link.href='https://192.168.78.1:'+port.value+'/';notify(_('Settings applied.'));}
      catch(e){notify(e.message);}finally{button.disabled=false;}
    });
    return E('div',{class:'cbi-map'},[E('h2',{},'DeepSeek Harness'),E('div',{class:'cbi-section'},[
      row('dsh-enable',_('Enable service'),[enabled,' ',serviceState,' · ',link]),form
    ])]);
  }
});
