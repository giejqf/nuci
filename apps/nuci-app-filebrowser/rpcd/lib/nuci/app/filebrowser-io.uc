// SPDX-License-Identifier: Apache-2.0
'use strict';
import {open,stat,lstat,unlink} from 'fs';
import {context} from 'nuci.util';
import {CHUNK,version,identity,readable,writable} from 'nuci.app.filebrowser-paths';
import {load,write,save,stage_valid} from 'nuci.app.filebrowser-state';
// This function runs only in the fixed, timed child, never in rpcd.
function worker(ctx,id){let c=context(ctx),m=load(c,id,null);if(!m)return false;let result=null;
 if(m.kind=='read'&&m.operation=='read'){
  if(readable(c,m.path)!=m.path||version(stat(c.root+m.path))!=m.revision)return false;let f=open(c.root+m.path,'re');if(!f)return false;let opened=stat('/proc/self/fd/'+f.fileno());if(opened?.type!='file'||version(opened)!=m.revision||!f.seek(m.offset)){f.close();return false;}let data=f.read(m.length);f.close();if(type(data)!='string'&&data!=null||version(stat(c.root+m.path))!=m.revision)return false;data??='';if(!length(data)&&m.offset<opened.size)return false;result={data:b64enc(data),offset:m.offset+length(data),size:opened.size,done:m.offset+length(data)>=opened.size};
 }else if(m.kind=='upload'&&m.operation=='append'){
  if(!stage_valid(c,m)||writable(c,m.path,false)!=m.path||identity(stat(c.root+m.parent))!=m.parent_identity)return false;let input=open(m.dir+'/chunk','re');if(!input)return false;let bytes=input.read(CHUNK+1);input.close();if(type(bytes)!='string'||!length(bytes)||length(bytes)>CHUNK||m.offset+length(bytes)>m.size)return false;let f=open(c.root+m.stage,'ae');if(!f)return false;let opened=stat('/proc/self/fd/'+f.fileno());if(opened?.type!='file'||version(opened)!=m.stage_version){f.close();return false;}let n=f.write(bytes);f.close();if(n!=length(bytes))return false;m.offset+=n;m.updated=time();m.stage_version=version(lstat(c.root+m.stage));if(!save(c,m.id,m))return false;result={offset:m.offset};
 }else return false;
 return write(m.dir+'/result.json',sprintf('%J',result));
}
export {worker};
