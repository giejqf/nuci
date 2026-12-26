// SPDX-License-Identifier: Apache-2.0
'use strict';
import {stat,readfile,unlink} from 'fs';
import {context} from 'nuci.util';
import {path_ok,query} from 'nuci.app.docker-spec';
import {MAX_JSON,MAX_TRANSFER,write,read_json} from 'nuci.app.docker-files';
function settings(ctx){let c=context(ctx),socket=c.uci?.get('nuci_docker','main','socket')??'/var/run/docker.sock',version=c.uci?.get('nuci_docker','main','api_version')??'auto';if(!path_ok(socket)||version!='auto'&&!match(version,/^1\.(4[0-9]|5[0-5])$/s))return null;return {socket,version};}
function http(ctx,dir,method,path,options){let c=context(ctx),conf=settings(c),o=options??{};if(!conf||index(['GET','POST','PUT','DELETE'],method)<0||type(path)!='string'||substr(path,0,1)!='/'||length(path)>16384||(index(path,'\u0000')>=0||match(path,/[\r\n]/s)))return {code:0,error:'invalid_request'};
 let out=o.output??dir+'/response',headers=dir+'/headers',body=dir+'/body';if(!write(out,''))return {code:0,error:'write_failed'};
 let argv=['/usr/bin/curl','--silent','--show-error','--http1.1','--unix-socket',c.root+conf.socket,'--connect-timeout','2','--max-time',''+(o.timeout??3),'--max-filesize',''+(o.download?MAX_TRANSFER:MAX_JSON),'--request',method,'--output',out,'--write-out','%{json}'];
 if(o.auth){write(headers,(o.build?'X-Registry-Config: ':'X-Registry-Auth: ')+b64enc(sprintf('%J',o.build?{[o.auth.serveraddress]:o.auth}:o.auth))+'\n');push(argv,'--header','@'+headers);}
 if(o.upload){push(argv,'--header','Content-Type: application/x-tar','--data-binary','@'+o.upload);}
 else if(o.body!=null){if(!write(body,sprintf('%J',o.body)))return {code:0,error:'write_failed'};push(argv,'--header','Content-Type: application/json','--data-binary','@'+body);}
 push(argv,'http://localhost'+path);
 let meta=null;try{meta=json(c.run(argv)??'');}catch(e){}unlink(headers);unlink(body);
 let size=stat(out)?.size??0,code=meta?.http_code??0;
 return {code,exit:meta?.exitcode??1,file:out,size,truncated:size>MAX_JSON,error:meta?.errormsg??null};
}
function json_body(response){return response?.code>=200&&response.code<300&&response.exit==0?read_json(response.file):null;}
function negotiated(ctx,dir){let conf=settings(ctx);if(!conf)return null;let r=http(ctx,dir,'GET','/version'),v=json_body(r);if(!v)return null;let server=match(v.ApiVersion??'',/^1\.([0-9]+)$/s),floor=match(v.MinAPIVersion??'',/^1\.([0-9]+)$/s);if(!server)return null;let chosen=conf.version=='auto'?min(+server[1],55):+substr(conf.version,2);if(chosen<40||chosen<+(floor?.[1]??40)||chosen>+server[1])return null;return {prefix:'/v1.'+chosen,version:v.Version,api:'1.'+chosen};}
function registry(ctx,name){let c=context(ctx),s=null;if(type(name)!='string'||length(name)>64||!match(name,/^[A-Za-z0-9_]+$/s))return null;c.uci?.foreach('dockerd','auth',v=>{if(v['.name']==name)s=v;});if(!s)return null;return {username:s.username??'',password:s.password??'',serveraddress:s.serveraddress??'',identitytoken:s.token??''};}
function demux(raw){if(type(raw)!='string')return '';if(length(raw)<8||ord(substr(raw,0,1))>2||substr(raw,1,3)!='\u0000\u0000\u0000')return raw;let out='',pos=0;while(pos+8<=length(raw)){let n=0;for(let i=4;i<8;i++)n=n*256+ord(substr(raw,pos+i,1));if(n>1048576)break;out+=substr(raw,pos+8,min(n,length(raw)-pos-8));pos+=8+n;}return out;}
export {settings,http,json_body,negotiated,registry,demux};
