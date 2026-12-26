// SPDX-License-Identifier: Apache-2.0
'use strict';
import {open,lstat,realpath,glob,rename,unlink,chmod,stat,mkdir,mkdtemp,rmdir} from 'fs';
import {context} from 'nuci.util';
import {start,status as job_status} from 'nuci.job';
import {STATUS} from 'nuci.rpc';
function read(path,max_){let s=lstat(path);if(s?.type!='file'||s.size>max_)return null;let f=open(path,'re');if(!f)return null;let out=f.read(max_+1);f.close();return length(out??'')<=max_?out:null;}
function schema(ctx){let raw=read(context(ctx).root+'/usr/share/nuci/keepalived-schema.json',32768);try{return json(raw);}catch(e){return {};}}
function token(v){return type(v)=='string'&&length(v)<=64&&match(v,/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/s)!=null;}
function ip(v){return type(v)=='string'&&index(v,'%')<0&&iptoarr(v)!=null;}
function field_ok(f,v){if(type(v)=='array'){if(f.kind!='list'||length(v)>64||f.required&&!length(v))return false;for(let x in v)if(!field_ok({...f,kind:f.ref?'token':f.key=='notification_email'?'email':'path',required:true},x))return false;return true;}if(v==null||v=='')return !f.required;if(type(v)!='string'||length(v)>2048||index(v,'\u0000')>=0||match(v,/[\r\n{}"\\;#]/s))return false;
 if(f.kind=='bool')return index(['0','1'],v)>=0;if(f.kind=='flag')return v=='1';if(f.kind=='enum')return index(f.choices,v)>=0;
 if(f.kind=='int'||f.kind=='float')return match(v,f.kind=='int'?/^-?(0|[1-9][0-9]*)$/s:/^(0|[1-9][0-9]*)(\.[0-9]+)?$/s)!=null&&+v>=f.min&&+v<=f.max;
 if(index(['ip','ipv4','ipv6','cidr'],f.kind)>=0){let p=split(v,'/');return length(p)<=(f.kind=='cidr'?2:1)&&ip(p[0])&&(f.kind!='ipv4'||index(p[0],':')<0)&&(f.kind!='ipv6'||index(p[0],':')>=0)&&(length(p)==1||match(p[1],/^[0-9]{1,3}$/s)&&+p[1]<=(index(p[0],':')>=0?128:32));}
 if(f.kind=='device')return length(v)<=15&&match(v,/^[A-Za-z0-9_][A-Za-z0-9_.:@-]*$/s)!=null;
 if(f.kind=='path')return match(v,/^\/[A-Za-z0-9_./-]+$/s)!=null&&index(split(v,'/'),'..')<0&&index(split(v,'/'),'.')<0;
 if(f.kind=='label')return match(v,/^[A-Za-z0-9_]{1,4}$/s)!=null;if(f.kind=='password')return match(v,/^[!-~]{1,8}$/s)!=null;
 if(f.kind=='email')return match(v,/^[A-Za-z0-9_.+@-]+@[A-Za-z0-9.-]+$/s)!=null;if(f.kind=='host')return ip(v)||length(v)<=253&&match(v,/^[A-Za-z0-9][A-Za-z0-9.-]*$/s)!=null;
 if(f.kind=='digest')return length(v)==32&&match(v,/^[0-9a-fA-F]+$/s)!=null;if(f.kind=='mark')return match(v,/^(0x)?[0-9a-fA-F]{1,8}$/s)!=null;
 if(f.kind=='urlpath')return match(v,/^\/[!-~]*$/s)!=null;if(f.kind=='publickey')return match(v,/^(ssh-(rsa|ed25519)|ecdsa-sha2-nistp(256|384|521)) [A-Za-z0-9+\/]+={0,2}( [A-Za-z0-9_.@-]+)?$/s)!=null;
 return token(v);
}
function sections(ctx){let rows=[];context(ctx).uci?.foreach('keepalived',null,s=>{if(length(rows)<257)push(rows,s);});return rows;}
function issues(ctx){let rows=sections(ctx),defs=schema(ctx),out=[],names={};function bad(s,f){if(length(out)<64)push(out,{section:s,field:f});}if(length(rows)>256||!length(keys(defs))){bad('','structure');return out;}let globals=filter(rows,s=>s['.name']=='globals'&&s['.type']=='globals');if(length(globals)!=1){bad('globals','structure');return out;}if(globals[0].alt_config_file)return field_ok({kind:'path'},globals[0].alt_config_file)?out:[{section:'globals',field:'alt_config_file'}];
 for(let s in rows){let kind=s['.type'];if(defs[kind]==null)continue;for(let f in defs[kind]){let v=s[f.key]??(f.kind=='list'?[]:'');if(f.kind=='list'&&type(v)=='string')v=split(v,/[[:space:]]+/s);if(!field_ok(f,v))bad(s['.name'],f.key);}if(s.name){let key=kind+'/'+s.name;if(names[key])bad(s['.name'],'name');names[key]=true;}}
 for(let s in rows){for(let f in defs[s['.type']]??[])if(f.ref){let values=s[f.key]??[];if(type(values)=='string')values=split(values,/[[:space:]]+/s);for(let v in values)if(v&&!names[f.ref+'/'+v])bad(s['.name'],f.key);}if(s['.type']=='vrrp_instance'&&s.auth_type&&!s.auth_pass)bad(s['.name'],'auth_pass');if(s['.type']=='vrrp_instance'&&s.accept&&s.no_accept)bad(s['.name'],'accept');}
 return out;
}
function event(ctx,name,kind){if(!token(name))return {state:'UNKNOWN',event:null};let base=context(ctx).root+'/var/run/keepalived/'+name+'_'+kind;let raw=trim(read(base+'/STATUS',64)??''),t=trim(read(base+'/TIME',32)??'');return {state:index(['NOTIFY_MASTER','NOTIFY_BACKUP','NOTIFY_FAULT','NOTIFY_STOP','NOTIFY_INIT'],raw)>=0?replace(raw,'NOTIFY_',''):'UNKNOWN',event:length(t)<=12&&match(t,/^[0-9]+$/s)?+t:null};}
function snapshot_rows(raw){let parsed;try{parsed=json(raw);}catch(e){return [];}if(type(parsed)!='array')return [];let out=[];for(let row in slice(parsed,0,128)){let d=row.data,s=row.stats;if(!token(d?.iname))continue;function n(v){return index(['int','double'],type(v))>=0&&v>=0&&v<9007199254740992?v:null;}push(out,{name:d.iname,device:substr(d.ifp_ifname??'',0,15),state:({'0':'INIT','1':'BACKUP','2':'MASTER','3':'FAULT'})[d.state]??'UNKNOWN',sent:n(s?.advert_sent),received:n(s?.advert_rcvd),transition:n(d.last_transition)});}return out;}
/*
 * The state that Keepalived last reported. Its hotplug script loses events that
 * arrive together, as they do for a group: then the group's state holds for
 * its instances, and else the one in the last counter report.
 */
function instance_event(ctx, rows, instance, details) {
	let e = event(ctx, instance.name, 'INSTANCE');
	for (let s in rows)
		if (e.state == 'UNKNOWN' && s['.type'] == 'vrrp_sync_group' && index(s.group ?? [], instance.name) >= 0)
			e = event(ctx, s.name, 'GROUP');
	return e.state == 'UNKNOWN' && details ? { state: details.state, event: null } : e;
}
function status(ctx){let c=context(ctx),running=false,pid=null;for(let n,v in c.ubus?.call('service','list',{name:'keepalived'})?.keepalived?.instances??{})if(v.running&&v.command?.[0]=='/usr/sbin/keepalived'){running=true;pid=v.pid??null;}let rows=sections(c),global_=filter(rows,s=>s['.name']=='globals')[0]??{},raw=read(c.root+'/tmp/keepalived.json',1048576),details=snapshot_rows(raw),mtime=raw!=null?stat(c.root+'/tmp/keepalived.json')?.mtime:null,instances=[],groups=[];
 for(let s in rows){if(s['.type']=='vrrp_instance'&&length(instances)<128){let d=filter(details,r=>r.name==s.name)[0],e=instance_event(c,rows,s,d);push(instances,{name:s.name??s['.name'],device:s.interface??'',initial:s.state??'BACKUP',...e,sent:d?.sent??null,received:d?.received??null,transition:d?.transition??null});}if(s['.type']=='vrrp_sync_group'&&length(groups)<128)push(groups,{name:s.name??s['.name'],...event(c,s.name,'GROUP')});}if(global_.alt_config_file)for(let d in details)if(length(instances)<128&&!length(filter(instances,r=>r.name==d.name)))push(instances,{...d,initial:'',event:null});return {running,pid,boot:length(glob(c.root+'/etc/rc.d/S[0-9][0-9]keepalived')??[])>0,enabled:global_.enabled!='0',alternative:!!global_.alt_config_file,sync_available:lstat(c.root+'/usr/bin/keepalived-rsync-inotify')?.type=='file',issues:issues(c),instances,groups,snapshot_time:mtime??null,truncated:length(rows)>256||raw==null&&lstat(c.root+'/tmp/keepalived.json')!=null,job:job_status(c,'keepalived'),snapshot_job:job_status(c,'keepalived-stats')};}
function service(ctx,action){if(type(action)!='string'||index(['start','stop','restart','reload','enable','disable'],action)<0)return STATUS.INVALID_ARGUMENT;let c=context(ctx);if(index(['start','restart','reload'],action)>=0&&length(issues(c)))return STATUS.INVALID_ARGUMENT;return start(c,'keepalived',['/etc/init.d/keepalived',action]);}
function snapshot(ctx){return start(ctx,'keepalived-stats',['/usr/libexec/nuci/keepalived-snapshot']);}
function file_path(ctx,kind,name){let c=context(ctx);if(kind=='notification')return name==''?c.root+'/etc/keepalived.user':null;if(index(['key','script','alternative'],kind)<0||!token(name))return null;let folder=kind=='key'?'keys':kind=='script'?'scripts':'',base=c.root+'/etc/keepalived'+(folder?'/'+folder:'');let parent=c.root+'/etc/keepalived';if(lstat(parent)?.type!='directory'||realpath(parent)!=parent)return null;let bs=lstat(base);if(bs&&(bs.type!='directory'||realpath(base)!=base))return null;let path=base+'/'+name,s=lstat(path);return s&&s.type!='file'?null:path;}
/*
 * Which version of a file the caller has seen. A private key is identified by
 * its inode, size and change time, so that its content stays on the router.
 */
function revision(kind, text, st) {
	if (!st)
		return 'absent';
	return kind == 'key' ? b64enc(`${st.inode}:${st.size}:${st.ctime}`) : b64enc(text);
}

function file_get(ctx, kind, name) {
	let path = file_path(ctx, kind, name);
	if (!path)
		return STATUS.INVALID_ARGUMENT;
	let st = lstat(path);
	let text = read(path, 16384);
	if (st && text == null)
		return STATUS.NOT_SUPPORTED;
	return {
		path: substr(path, length(context(ctx).root)),
		exists: !!st,
		text: kind == 'key' ? '' : text ?? '',
		revision: revision(kind, text, st)
	};
}

function file_set(ctx, kind, name, text, expected) {
	let path = file_path(ctx, kind, name);
	if (!path || type(text) != 'string' || length(text) > 16384 ||
	    match(replace(text, /[\t\r\n]/gs, ''), /[[:cntrl:]]/s) != null ||
	    type(expected) != 'string' || length(expected) > 22000)
		return STATUS.INVALID_ARGUMENT;
	let previous = file_get(ctx, kind, name);
	if (type(previous) != 'object' || previous.revision != expected)
		return STATUS.INVALID_ARGUMENT;
	let parent = substr(path, 0, rindex(path, '/'));
	if (!lstat(parent) && !mkdir(parent, 448))
		return STATUS.UNKNOWN_ERROR;
	// Complete the new file in a private directory, then move it into place.
	let dir = mkdtemp(path + '.nuci-XXXXXX');
	if (!dir)
		return STATUS.UNKNOWN_ERROR;
	let tmp = dir + '/content';
	let f = open(tmp, 'wex', 384);
	if (!f) {
		rmdir(dir);
		return STATUS.UNKNOWN_ERROR;
	}
	let count = f.write(text);
	let closed = f.close();
	if (count != length(text) || !closed || lstat(path)?.type == 'link' || !rename(tmp, path)) {
		unlink(tmp);
		rmdir(dir);
		return STATUS.UNKNOWN_ERROR;
	}
	rmdir(dir);
	chmod(path, kind == 'script' ? 448 : 384);
	return file_get(ctx, kind, name);
}

export {read,schema,token,ip,field_ok,sections,issues,event,snapshot_rows,status,service,snapshot,file_path,file_get,file_set};
