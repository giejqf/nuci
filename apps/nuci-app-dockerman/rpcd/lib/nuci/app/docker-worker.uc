// SPDX-License-Identifier: Apache-2.0
'use strict';
import {readfile,unlink,stat} from 'fs';
import {context} from 'nuci.util';
import {spec,sanitize,query,id_ok} from 'nuci.app.docker-spec';
import {ROOT,MAX_JSON,base,write,atomic,read_json,transfer,transfer_create,transfer_drop,transfer_seal} from 'nuci.app.docker-files';
import {http,json_body,negotiated,registry,demux} from 'nuci.app.docker-http';
// File system a directory lives on, from the longest matching mount point.
function mount_type(ctx,path){
 let c=context(ctx),best='',type_=null;
 for(let line in split(readfile(c.root+'/proc/mounts')??'','\n')){
  let f=split(line,' '),dir=f[1];
  if(!dir||dir!='/'&&path!=dir&&index(path,dir+'/')!=0)continue;
  if(length(dir)>=length(best)){best=dir;type_=f[2];}
 }
 return type_;
}
function refresh_worker(ctx,dir){
 let c=context(ctx),target=c.root+ROOT+'/snapshot.json',prior=read_json(target)??{},connection=negotiated(c,dir);
 if(!connection){atomic(target,sprintf('%J',{connected:false,updated:time(),error:'unavailable',info:{},containers:[],images:[],networks:[],volumes:[],events:[],auth_profiles:[]}));return 1;}
 let snapshot={...prior,connected:true,updated:time(),version:connection.version,api:connection.api,error:null,errors:{},truncated:[],auth_profiles:[]};
 c.uci?.foreach('dockerd','auth',s=>push(snapshot.auth_profiles,s['.name']));
 let endpoints={info:'/info',containers:'/containers/json?all=true&limit=500',images:'/images/json',networks:'/networks',volumes:'/volumes',events:'/events'+query({since:time()-3600,until:time(),filters:{type:['container','image','network','volume']}})};
 for(let kind,path in endpoints){
  let response=http(c,dir,'GET',connection.prefix+path);
  if(response.code<200||response.code>=300||response.exit!=0||response.size>MAX_JSON){snapshot.errors[kind]=response.code;continue;}
  let data=null;
  if(kind=='events'){data=[];for(let line in split(readfile(response.file)??'','\n'))if(length(line)){try{push(data,json(line));}catch(e){}}}
  else data=read_json(response.file);
  if(data==null){snapshot.errors[kind]=0;continue;}
  if(kind=='events')data=slice(data,-100);
  let cleaned=sanitize(kind,data);if(kind!='info'){let limited=[],bytes=2;for(let row in cleaned){let n=length(sprintf('%J',row))+1;if(bytes+n>65536){push(snapshot.truncated,kind);break;}push(limited,row);bytes+=n;}if(length(cleaned)>=500&&index(snapshot.truncated,kind)<0)push(snapshot.truncated,kind);cleaned=limited;}else{let fs=mount_type(c,cleaned.DockerRootDir??'/');if(fs)cleaned.RootFilesystem=fs;}snapshot[kind]=cleaned;
 }
 for(let kind in ['info','containers','images','networks','volumes','events'])snapshot[kind]??=kind=='info'?{}:[];
 unlink(dir+'/response');atomic(target,sprintf('%J',snapshot));return 0;
}
function response_data(response,mode){
 let raw=response.size<=MAX_JSON?readfile(response.file)??'':'';
 if(mode=='stream')return {output_b64:b64enc(substr(demux(raw),-65536)),truncated:response.size>65536||response.exit==63};
 if(mode=='ndjson'){let rows=[],tail='';for(let line in split(raw,'\n'))if(length(line)){try{let v=json(line);if(v.error)return {error:v.error};if(v.stream)tail+=v.stream;if(length(tail)>65536)tail=substr(tail,-65536);if(length(rows)<256)push(rows,v);}catch(e){}}return {events:rows,output:tail,truncated:response.exit==63};}
 if(!length(raw))return null;try{return json(raw);}catch(e){return {output_b64:b64enc(substr(raw,0,65536)),truncated:response.size>65536};}
}
// The Engine explains a refusal in a JSON object, whatever the operation returns otherwise.
function refusal(response){
 if(response.code>=200&&response.code<300||response.size>65536)return null;
 try{let message=json(readfile(response.file)??'')?.message;return type(message)=='string'?substr(message,0,1000):null;}catch(e){return null;}
}
function request_worker(ctx,dir,request){
 let c=context(ctx),params=request.params;if(request.operation=='container.top')params={...params,ps_flags:c.uci?.get('nuci_docker','main','ps_flags')??'w'};let s=spec(request.operation,params),connection=negotiated(c,dir);
 if(!s||!connection){atomic(dir+'/result.json',sprintf('%J',{ok:false,error:s?'unavailable':'invalid_request'}));return 1;}
 let options={timeout:s.timeout,body:s.body,build:request.operation=='image.build'},download=null,upload=null;
 if(s.auth){options.auth=registry(c,s.auth);if(!options.auth){atomic(dir+'/result.json',sprintf('%J',{ok:false,error:'unknown_auth'}));return 1;}}
 if(s.mode=='auth'){options.body=options.auth;options.auth=null;}
 if(s.mode=='upload'){
  upload=transfer(c,s.upload);if(!upload||upload.kind!='upload'||!upload.done||upload.size!=upload.expected){atomic(dir+'/result.json',sprintf('%J',{ok:false,error:'invalid_upload'}));return 1;}options.upload=upload.file;write(upload.dir+'/use.json',sprintf('%J',{pid:+split(readfile('/proc/self/stat')??'',' ')[0]}));
 }
 if(s.mode=='download'){
  download=transfer_create(c,'download');if(!download){atomic(dir+'/result.json',sprintf('%J',{ok:false,error:'storage_unavailable'}));return 1;}let t=transfer(c,download.id);options.output=t.file;options.download=true;
 }
 let response=http(c,dir,s.method,connection.prefix+s.path,options),data=response_data(response,s.result);
 if(s.mode=='exec'&&response.code>=200&&response.code<300&&id_ok(data?.Id)){
  let exec_id=data.Id;response=http(c,dir,'POST',connection.prefix+'/exec/'+exec_id+'/start',{body:{Detach:false,Tty:false},timeout:s.timeout});data=response_data(response,'stream');
  let inspect=json_body(http(c,dir,'GET',connection.prefix+'/exec/'+exec_id+'/json'));data={...data,exit_code:inspect?.ExitCode,running:!!inspect?.Running};
 }
 if(s.mode=='auth'&&data){data={status:data.Status??null,has_token:!!data.IdentityToken};}
 let ok=response.code>=200&&response.code<300&&response.exit==0&&!data?.error;
 if(download){if(ok){transfer_seal(c,download.id);data={download:download.id,size:transfer(c,download.id)?.size??0};}else transfer_drop(c,download.id,true);}
 if(upload)transfer_drop(c,s.upload,true);
 if(stat(dir+'/cancel')){atomic(dir+'/result.json',sprintf('%J',{ok:false,error:'canceled'}));return 1;}
 atomic(dir+'/result.json',sprintf('%J',{ok,code:response.code,error:ok?null:refusal(response)??data?.error??response.error??'request_failed',data}));
 unlink(dir+'/response');write(dir+'/request.json',sprintf('%J',{kind:request.kind??'action',operation:request.operation,created:request.created??time()}));return ok?0:1;
}
export {mount_type,refusal,refresh_worker,response_data,request_worker};
