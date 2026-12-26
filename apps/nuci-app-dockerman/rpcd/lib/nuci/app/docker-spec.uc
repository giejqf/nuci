// SPDX-License-Identifier: Apache-2.0
'use strict';
function object(v){return type(v)=='object'&&!('length' in v);}
function id_ok(v){return type(v)=='string'&&length(v)<=128&&match(v,/^[A-Za-z0-9][A-Za-z0-9_.-]*$/s)!=null;}
function tag_ok(v){return type(v)=='string'&&length(v)<=128&&match(v,/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/s)!=null;}
function user_ok(v){return type(v)=='string'&&length(v)<=64&&match(v,/^[A-Za-z0-9_.:-]+$/s)!=null;}
function profile_ok(v){return type(v)=='string'&&length(v)<=64&&match(v,/^[A-Za-z0-9_]+$/s)!=null;}
function image_ok(v){if(type(v)!='string'||length(v)<1||length(v)>255||!match(v,/^[A-Za-z0-9][A-Za-z0-9_.\/:@-]*$/s))return false;return index(split(v,'/'),'..')<0;}
function path_ok(v){return type(v)=='string'&&length(v)<=512&&substr(v,0,1)=='/'&&index(v,'\u0000')<0&&!match(v,/[\r\n]/s)&&index(split(v,'/'),'..')<0;}
function token_ok(v){return type(v)=='string'&&match(v,/^(job|upload|download|console)-[A-Za-z0-9]{6}$/s)!=null;}
function encode(v){let out='';for(let i=0;i<length(v);i++){let c=substr(v,i,1);out+=match(c,/^[A-Za-z0-9_.~-]$/s)?c:sprintf('%%%02X',ord(c));}return out;}
function query(params){let out=[];for(let k,v in params??{})if(v!=null)push(out,encode(k)+'='+encode(type(v)=='string'?v:sprintf('%J',v)));return length(out)?'?'+join('&',out):'';}
function bounded(v,min,max){return type(v)=='int'&&v>=min&&v<=max;}
function command_ok(v){if(type(v)!='array'||length(v)<1||length(v)>64)return false;let bytes=0;for(let a in v){if(type(a)!='string'||index(a,'\u0000')>=0||length(a)>4096)return false;bytes+=length(a);}return bytes<=16384;}
function bool(v){return type(v)=='bool';}
function spec(op,p){
 if(type(op)!='string'||!object(p)||length(sprintf('%J',p))>48000)return null;
 let method='POST',path='',body=null,q={},timeout=120,mode='json',auth=p.auth??'';
 if(auth!=''&&!profile_ok(auth))return null;
 let parts=split(op,'.'),kind=parts[0],action=parts[1],id=p.id;
 if(length(parts)!=2)return null;
 if(kind=='container'){
  if(action=='create'){
   if(!object(p.spec)||type(p.spec.Image)!='string'||!image_ok(p.spec.Image)||p.name!=null&&!id_ok(p.name))return null;
   path='/containers/create';q.name=p.name;body=p.spec;
  }else{
   if(!id_ok(id))return null;path='/containers/'+encode(id);
   if(index(['start','stop','restart','pause','unpause','kill'],action)>=0){path+='/'+action;if(index(['stop','restart'],action)>=0){if(p.timeout!=null&&!bounded(p.timeout,0,120))return null;q.t=p.timeout??10;timeout=150;}if(action=='kill'){if(p.signal!=null&&!match(p.signal,/^(SIG)?(TERM|KILL|INT|HUP|QUIT|USR1|USR2|STOP|CONT)$/s))return null;q.signal=p.signal??'SIGKILL';}}
   else if(action=='remove'){method='DELETE';q={force:!!p.force,v:!!p.volumes};}
   else if(action=='rename'){if(!id_ok(p.name))return null;path+='/rename';q.name=p.name;}
   else if(action=='update'){if(!object(p.spec))return null;path+='/update';body=p.spec;}
   else if(action=='inspect'){method='GET';path+='/json';}
   else if(action=='stats'){method='GET';path+='/stats';q={stream:false,'one-shot':true};timeout=10;}
   else if(action=='top'){method='GET';path+='/top';if(p.ps_flags!=null&&(type(p.ps_flags)!='string'||length(p.ps_flags)>128||!match(p.ps_flags,/^[A-Za-z0-9_, -]+$/s)))return null;q.ps_args=p.ps_flags??'w';}
   else if(action=='changes'){method='GET';path+='/changes';}
   else if(action=='logs'){if(p.tail!=null&&!bounded(p.tail,1,2000))return null;method='GET';path+='/logs';q={stdout:true,stderr:true,timestamps:true,tail:p.tail??200};mode='stream';}
   else if(action=='exec'){if(!command_ok(p.command)||p.user!=null&&!user_ok(p.user))return null;path+='/exec';body={AttachStdout:true,AttachStderr:true,AttachStdin:false,Tty:false,Cmd:p.command,User:p.user??''};mode='exec';timeout=120;}
   else if(action=='console'){if(!command_ok(p.command??['/bin/sh'])||p.user!=null&&!user_ok(p.user))return null;path+='/exec';body={AttachStdout:true,AttachStderr:true,AttachStdin:true,Tty:true,Cmd:p.command??['/bin/sh'],User:p.user??''};mode='console';timeout=300;}
   else if(action=='export'){method='GET';path+='/export';mode='download';timeout=1200;}
   else if(action=='archive_get'){if(!path_ok(p.path))return null;method='GET';path+='/archive';q.path=p.path;mode='download';timeout=1200;}
   else if(action=='archive_put'){if(!path_ok(p.path)||!token_ok(p.upload)||substr(p.upload,0,7)!='upload-')return null;method='PUT';path+='/archive';q.path=p.path;mode='upload';timeout=1200;}
   else return null;
  }
 }else if(kind=='image'){
  if(action=='pull'){if(!image_ok(p.image))return null;path='/images/create';q.fromImage=p.image;mode='ndjson';timeout=1200;}
  else if(action=='import'){if(!token_ok(p.upload)||substr(p.upload,0,7)!='upload-'||!image_ok(p.repo)||p.tag!=null&&!tag_ok(p.tag))return null;path='/images/create';q={fromSrc:'-',repo:p.repo,tag:p.tag??'latest'};mode='upload';timeout=1200;}
  else if(action=='load'){if(!token_ok(p.upload)||substr(p.upload,0,7)!='upload-')return null;path='/images/load';mode='upload';timeout=1200;}
  else if(action=='build'){if(!token_ok(p.upload)||substr(p.upload,0,7)!='upload-'||!image_ok(p.tag)||p.dockerfile!=null&&(!path_ok('/'+p.dockerfile)||substr(p.dockerfile,0,1)=='/'))return null;path='/build';q={t:p.tag,dockerfile:p.dockerfile??'Dockerfile',rm:true,nocache:!!p.nocache};if(p.buildargs!=null){if(!object(p.buildargs))return null;q.buildargs=p.buildargs;}mode='upload';timeout=1200;}
  else if(action=='commit'){if(!id_ok(p.container)||!image_ok(p.repo)||p.tag!=null&&!tag_ok(p.tag)||p.spec!=null&&!object(p.spec))return null;path='/commit';q={container:p.container,repo:p.repo,tag:p.tag??'latest',pause:true};body=p.spec??{};}
  else{
   if(!image_ok(id))return null;path='/images/'+encode(id);
   if(action=='inspect'){method='GET';path+='/json';}
   else if(action=='history'){method='GET';path+='/history';}
   else if(action=='remove'){method='DELETE';q.force=!!p.force;}
   else if(action=='tag'){if(!image_ok(p.repo)||p.tag!=null&&!tag_ok(p.tag))return null;path+='/tag';q={repo:p.repo,tag:p.tag??'latest'};}
   else if(action=='push'){let slash=index(id,'/'),last=split(id,'/');let tail=last[length(last)-1],tag=match(tail,/:([^:]+)$/s);if(tag){path='/images/'+encode(substr(id,0,length(id)-length(tag[0])))+'/push';q.tag=tag[1];}else path+='/push';mode='ndjson';timeout=1200;}
   else if(action=='save'){method='GET';path+='/get';mode='download';timeout=1200;}
   else return null;
  }
 }else if(kind=='network'){
  if(action=='create'){if(!object(p.spec)||!id_ok(p.spec.Name))return null;path='/networks/create';body=p.spec;}
  else{if(!id_ok(id))return null;path='/networks/'+encode(id);if(action=='inspect')method='GET';else if(action=='remove'){if(index(['bridge','host','none'],id)>=0)return null;method='DELETE';}else if(action=='connect'||action=='disconnect'){if(!id_ok(p.container)||p.endpoint!=null&&!object(p.endpoint))return null;path+='/'+action;body=action=='connect'?{Container:p.container,EndpointConfig:p.endpoint??{}}:{Container:p.container,Force:!!p.force};}else return null;}
 }else if(kind=='volume'){
  if(action=='create'){if(!object(p.spec)||!id_ok(p.spec.Name))return null;path='/volumes/create';body=p.spec;}
  else{if(!id_ok(id))return null;path='/volumes/'+encode(id);if(action=='inspect')method='GET';else if(action=='remove'){method='DELETE';q.force=!!p.force;}else return null;}
 }else if(kind=='system'){
  if(action=='df'){method='GET';path='/system/df';}
  else if(action=='prune'){if(!bool(p.confirm)||!p.confirm||index(['containers','images','networks','volumes','build'],p.kind)<0)return null;path=p.kind=='build'?'/build/prune':'/'+p.kind+'/prune';if(p.all&&p.kind=='images')q.filters={dangling:['false']};if(p.all&&p.kind=='volumes')q.filters={all:['true']};if(p.all&&p.kind=='build')q.all=true;timeout=1200;}
  else if(action=='auth'){if(auth=='')return null;path='/auth';mode='auth';timeout=30;}
  else return null;
 }else return null;
 return {method,path:path+query(q),body,timeout,mode,auth,result:kind=='image'&&index(['pull','push','load','import','build'],action)>=0?'ndjson':mode,upload:p.upload??null};
}
function text(v,n){return type(v)=='string'?substr(v,0,n):'';}
function arr(v){return type(v)=='array'?v:[];}
function sanitize(kind,data){
 if(kind=='info'){let out={};for(let key in ['ID','Name','ServerVersion','OperatingSystem','OSType','Architecture','KernelVersion','DockerRootDir','Driver','CgroupDriver','CgroupVersion','NCPU','MemTotal','Containers','ContainersRunning','ContainersPaused','ContainersStopped','Images','NFd','NGoroutines'])if(type(data?.[key])=='string'||type(data?.[key])=='int')out[key]=type(data[key])=='string'?text(data[key],512):data[key];return out;}
 let rows=kind=='volumes'?arr(data?.Volumes):arr(data),out=[];
 for(let r in rows){if(length(out)>=500)break;
  if(kind=='containers')push(out,{id:text(r.Id,64),name:replace(text(r.Names?.[0],128),/^\//s,''),image:text(r.Image,255),state:text(r.State,32),created:r.Created,ports:map(slice(arr(r.Ports),0,64),p=>({private:p.PrivatePort,public:p.PublicPort,protocol:text(p.Type,8),ip:text(p.IP,64)})),networks:keys(r.NetworkSettings?.Networks??{})});
  else if(kind=='images')push(out,{id:text(r.Id,80),tags:slice(arr(r.RepoTags),0,64),created:r.Created,size:r.Size,shared:r.SharedSize,containers:r.Containers});
  else if(kind=='networks')push(out,{id:text(r.Id,64),name:text(r.Name,128),driver:text(r.Driver,64),scope:text(r.Scope,32),internal:!!r.Internal,ipv6:!!r.EnableIPv6,subnets:map(slice(arr(r.IPAM?.Config),0,32),p=>({subnet:text(p.Subnet,128),gateway:text(p.Gateway,128)}))});
  else if(kind=='volumes')push(out,{id:text(r.Name,128),name:text(r.Name,128),driver:text(r.Driver,64),scope:text(r.Scope,32),created:text(r.CreatedAt,64),mountpoint:text(r.Mountpoint,512)});
  else if(kind=='events')push(out,{id:text(r.Actor?.ID??r.id,128),type:text(r.Type,32),action:replace(text(r.Action??r.status,64),/^(exec_(create|start)):.*$/s,'$1'),time:r.time,nano:type(r.timeNano)=='int'?sprintf('%d',r.timeNano):text(r.timeNano,32)});
 }
 return out;
}
export {object,id_ok,image_ok,path_ok,token_ok,encode,query,command_ok,spec,sanitize};
