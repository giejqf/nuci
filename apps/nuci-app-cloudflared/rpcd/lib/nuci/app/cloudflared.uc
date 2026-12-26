// SPDX-License-Identifier: Apache-2.0
'use strict';
import {glob} from 'fs';
import {context} from 'nuci.util';
import {STATUS} from 'nuci.rpc';
import {start,status as job_status} from 'nuci.job';
function scalar(v){return type(v)=='array'?join(' ',v):v;}
function path_ok(v){return type(v)=='string'&&match(v,/^\/(etc|var|tmp)\/[A-Za-z0-9_./-]+$/s)!=null&&index(split(v,'/'),'..')<0;}
// `cloudflared tunnel login` keeps its certificate and credentials in root's home.
function credential_ok(v){return path_ok(v)||(type(v)=='string'&&match(v,/^\/root\/\.cloudflared\/[A-Za-z0-9_./-]+$/s)!=null&&index(split(v,'/'),'..')<0);}
function ip_ok(v){if(index(v,':')<0){let p=split(v,'.');if(length(p)!=4)return false;for(let x in p)if(!match(x,/^[0-9]{1,3}$/s)||+x>255)return false;return true;}if(!match(v,/^[0-9A-Fa-f:]+$/s)||index(v,':::')>=0)return false;let parts=split(v,'::'),n=0;if(length(parts)>2||(length(parts)==1&&(substr(v,0,1)==':'||substr(v,-1)==':')))return false;for(let p in parts)if(length(p))for(let g in split(p,':')){if(!match(g,/^[0-9A-Fa-f]{1,4}$/s))return false;n++;}return length(parts)==2?n<8:n==8;}
function field_ok(k,v){
 if(v==null||v=='')return true;v=scalar(v);
 if(type(v)!='string'||length(v)>4096||index(v,'\u0000')>=0||match(v,/[\r\n]/s))return false;
 if(k=='enabled')return index(['0','1'],v)>=0;
 if(k=='token')return match(v,/^[A-Za-z0-9+\/_=-]+$/s)!=null;
 if(k=='config'||k=='origincert')return credential_ok(v);
 if(k=='logfile')return path_ok(v);
 if(k=='interfaces'){for(let n in split(trim(v),/[[:space:]]+/s))if(length(n)>32||!match(n,/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/s))return false;return true;}
 if(k=='edge_ip_version')return index(['auto','4','6'],v)>=0;
 if(k=='protocol')return index(['auto','quic','http2'],v)>=0;
 if(k=='region')return v=='us';
 if(k=='loglevel')return index(['debug','info','warn','error','fatal'],v)>=0;
 if(k=='retries')return match(v,/^[0-9]+$/s)!=null&&+v<=100;
 if(k=='grace_period')return match(v,/^([0-9]+(\.[0-9]+)?(ms|s|m|h))+$/s)!=null;
 if(k=='tag')return match(v,/^[A-Za-z0-9_.-]+=[A-Za-z0-9_.:-]+$/s)!=null;
 if(k=='metrics'){let m=match(v,/^(localhost|127\.0\.0\.1|\[::1\]):([0-9]{1,5})$/s);return m!=null&&+m[2]>=1&&+m[2]<=65535;}
 if(k=='edge_bind_address')return ip_ok(v);
 return true;
}
function config_valid(ctx){let c=context(ctx),s=null;c.uci?.foreach('cloudflared','cloudflared',v=>{if(v['.name']=='config')s=v;});if(!s)return false;for(let k,v in s)if(!field_ok(k,v))return false;return true;}
// The init script refuses to start while the option is off.
function enabled(ctx){let on=false;context(ctx).uci?.foreach('cloudflared','cloudflared',v=>{if(v['.name']=='config'&&v.enabled=='1')on=true;});return on;}
function status(ctx){let c=context(ctx),svc=c.ubus?.call('service','list',{name:'cloudflared'})?.cloudflared,running=false;for(let k,v in svc?.instances??{})if(v.running)running=true;let j=job_status(c,'cloudflared');return {running,boot:length(glob(c.root+'/etc/rc.d/S[0-9][0-9]cloudflared')??[])>0,enabled:enabled(c),config_valid:config_valid(c),job:{running:j.running,rc:j.rc}};}
function service(ctx,action){if(type(action)!='string'||index(['start','stop','restart','enable','disable'],action)<0)return STATUS.INVALID_ARGUMENT;if(index(['start','restart'],action)>=0&&!config_valid(ctx))return STATUS.INVALID_ARGUMENT;return start(context(ctx),'cloudflared',['/etc/init.d/cloudflared',action]);}
export {path_ok,field_ok,config_valid,status,service};
