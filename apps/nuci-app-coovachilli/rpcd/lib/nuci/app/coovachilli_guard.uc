// SPDX-License-Identifier: Apache-2.0
'use strict';
import {mkdtemp,writefile,unlink,rmdir} from 'fs';
function device_ok(v){return type(v)=='string'&&length(v)<=15&&match(v,/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/s)!=null;}
function table_name(tun){if(!device_ok(tun))return null;let hex='';for(let i=0;i<length(tun);i++)hex+=sprintf('%02x',ord(tun,i));return 'nuci_chilli_'+hex;}
function rules(tun,dev){let table=table_name(tun);if(!table||!device_ok(dev)||tun==dev)return null;return 'add table inet '+table+'\nflush table inet '+table+'\nadd chain inet '+table+' input { type filter hook input priority -10; policy accept; }\nadd rule inet '+table+' input iifname "'+dev+'" drop\nadd chain inet '+table+' forward { type filter hook forward priority -10; policy accept; }\nadd rule inet '+table+' forward iifname "'+dev+'" drop\nadd rule inet '+table+' forward oifname "'+dev+'" drop\n';}
function guard(action,tun,dev,exec){let table=table_name(tun);if(!table)return 2;exec??=a=>system(a);if(action=='down')return exec(['/usr/sbin/nft','delete','table','inet',table]);if(action!='up')return 2;let text=rules(tun,dev);if(text==null)return 2;let dir=mkdtemp('/tmp/nuci-chilli-guard-XXXXXX');if(!dir)return 9;let p=dir+'/rules.nft';if(!writefile(p,text)){rmdir(dir);return 9;}let rc=exec(['/usr/sbin/nft','-f',p]);unlink(p);rmdir(dir);return rc;}
function owned_tables(raw){let d=null;try{d=json(raw);}catch(e){return [];}let out=[];for(let x in d?.nftables??[])if(x.table?.family=='inet'&&type(x.table?.name)=='string'&&length(x.table.name)<=42&&match(x.table.name,/^nuci_chilli_([0-9a-f]{2})+$/s))push(out,x.table.name);return out;}
export {device_ok,table_name,rules,guard,owned_tables};
