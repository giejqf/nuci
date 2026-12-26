// SPDX-License-Identifier: Apache-2.0
'use strict';
import {readfile,lsdir,unlink,stat} from 'fs';
// Loaded only in the detached worker; rpcd never opens a console socket.
const socket = require('socket');
import {context} from 'nuci.util';
import {spec,id_ok} from 'nuci.app.docker-spec';
import {atomic,read_json,write,private_dir} from 'nuci.app.docker-files';
import {settings,http,json_body,negotiated} from 'nuci.app.docker-http';
function console_worker(ctx,dir,request){
 let c=context(ctx),s=spec('container.console',request.params),connection=negotiated(c,dir),conf=settings(c),exec_id=null,conn=null,output='',total=0,started=time(),pending='',finished=false;
 function save(running,error){atomic(dir+'/console.json',sprintf('%J',{running,error,exec_id,container:request.params.id,base:total-length(output),total,data:b64enc(output),started,updated:time()}));}
 function stop_exec(){
  if(!exec_id)return;let detail=json_body(http(c,dir,'GET',connection.prefix+'/exec/'+exec_id+'/json'));
  let pid=detail?.Pid,group=type(pid)=='int'&&pid>1?readfile('/proc/'+pid+'/cgroup'):null;
  if(detail?.Running&&group&&index(group,detail.ContainerID??request.params.id)>=0){
   let before=match(readfile('/proc/'+pid+'/stat')??'',/^[0-9]+ \(.+\) (.*)$/s),stamp=before?split(before[1],' ')[19]:null;
   let fields=before?split(before[1],' '):[],target=fields[2]==''+pid&&fields[3]==''+pid?'-'+pid:''+pid;
   c.spawn(['/bin/kill','-TERM',target]);
   for(let i=0;i<10&&stat('/proc/'+pid);i++)socket.poll(20);
   let after=match(readfile('/proc/'+pid+'/stat')??'',/^[0-9]+ \(.+\) (.*)$/s);
   if(stamp&&after&&split(after[1],' ')[19]==stamp)c.spawn(['/bin/kill','-KILL',target]);
  }
 }
 if(!s||!connection||!conf){save(false,'unavailable');return 1;}
 let response=http(c,dir,'POST',connection.prefix+s.path,{body:s.body,timeout:10}),data=json_body(response);
 if(!id_ok(data?.Id)){save(false,'exec_failed');return 1;}exec_id=data.Id;
 if(!private_dir(c,substr(dir,length(c.root))+'/input')){save(false,'write_failed');stop_exec();return 1;}
 conn=socket.connect({path:c.root+conf.socket},null,null,2000);
 if(!conn){save(false,'unavailable');stop_exec();return 1;}
 let body=sprintf('%J',{Detach:false,Tty:true,ConsoleSize:[24,80]}),headers='POST '+connection.prefix+'/exec/'+exec_id+'/start HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: tcp\r\nContent-Type: application/json\r\nContent-Length: '+length(body)+'\r\n\r\n'+body,sent=0;
 while(sent<length(headers)){let n=conn.send(substr(headers,sent),socket.MSG_DONTWAIT);if(n>0)sent+=n;else if(time()-started>10){conn.close();save(false,'timeout');stop_exec();return 1;}else socket.poll(50,[conn,socket.POLLOUT]);}
 let prefix='',ready=false,error=null;
 save(true,null);
 while(time()-started<300){
  if(stat(dir+'/close'))break;
  for(let name in sort(lsdir(dir+'/input')??[]))if(length(name)==10&&match(name,/^[0-9]+$/s)&&length(pending)<65536){let v=readfile(dir+'/input/'+name);if(v&&length(v)<=4096)pending+=v;unlink(dir+'/input/'+name);}
  if(ready&&length(pending)){let n=conn.send(pending,socket.MSG_DONTWAIT);if(n>0)pending=substr(pending,n);}
  let events=socket.poll(50,[conn,socket.POLLIN|socket.POLLERR|socket.POLLHUP]),flags=events?.[0]?.[1]??0;
  if(flags&socket.POLLIN){
   let chunk=conn.recv(8192,socket.MSG_DONTWAIT);
   if(chunk==''){finished=true;break;}
   if(chunk!=null){
    if(!ready){prefix+=chunk;let i=index(prefix,'\r\n\r\n');if(i<0){if(length(prefix)>8192){error='invalid_response';break;}continue;}let status=match(prefix,/^HTTP\/1\.[01] ([0-9]{3})/s);if(!status||index(['101','200'],status[1])<0){error='exec_failed';break;}chunk=substr(prefix,i+4);ready=true;prefix='';}
    total+=length(chunk);output+=chunk;if(length(output)>65536)output=substr(output,-65536);
    save(true,null);
   }
  }
  if(flags&socket.POLLERR||flags&socket.POLLHUP&&!(flags&socket.POLLIN)){finished=true;break;}
 }
 if(!finished)stop_exec();conn.close();save(false,error);return error?1:0;
}
export {console_worker};
