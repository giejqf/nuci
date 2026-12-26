// SPDX-License-Identifier: Apache-2.0
// Pin borrowed wrappers until exec: never close a compiler-owned descriptor.
'use strict';
import {lsdir,readlink,readfile,fdopen} from 'fs';
const pinned={};
let startup_timer=null;
function source_path_ok(path){return type(path)=='string'&&match(path,/^\/usr\/share\/(rpcd\/ucode|ucode)\/[A-Za-z0-9_./-]+\.uc( \(deleted\))?$/s)!=null&&index(path,'/../')<0;}
function descriptor_flags(text){let m=type(text)=='string'?match(text,/(^|\n)flags:[ \t]*([0-7]+)(\n|$)/s):null;return m?int(m[2],8):null;}
function mark_sources(entries,handles,attach){let marked=0;for(let e in entries){if(type(e.fd)!='int'||e.fd<3||!source_path_ok(e.path)||type(e.flags)!='int'||(e.flags&3)!=0)continue;
 let key=''+e.fd;if(handles[key])continue;
 // Stock OpenWrt's musl fdopen("re") sets FD_CLOEXEC on the existing fd.
 let f=attach(e.fd,'re');if(!f)continue;handles[key]=f;marked++;
 }return marked;}
function protect_source_fds(){let entries=[];for(let name in lsdir('/proc/self/fd')??[]){if(!match(name,/^[0-9]+$/s))continue;push(entries,{fd:+name,path:readlink('/proc/self/fd/'+name),flags:descriptor_flags(readfile('/proc/self/fdinfo/'+name))});}return mark_sources(entries,pinned,(fd,mode)=>fdopen(fd,mode));}
function schedule_source_protection(create_timer){protect_source_fds();startup_timer=create_timer(1,()=>{protect_source_fds();startup_timer=null;});}
export {source_path_ok,descriptor_flags,mark_sources,protect_source_fds,schedule_source_protection};
