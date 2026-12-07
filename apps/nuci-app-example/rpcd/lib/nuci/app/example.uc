// SPDX-License-Identifier: Apache-2.0
'use strict';
import {context} from 'nuci.util';
import {STATUS} from 'nuci.rpc';
function bounded_number(v){return type(v)=='string'&&match(v,/^(0|[1-9][0-9]{0,6})$/)&&+v<=1000000?+v:null;}
// Public projection: never expose the demo password or arbitrary UCI options.
function sample(ctx){let c=context(ctx),counts={};for(let name in ['cats','dogs','parakeets'])counts[name]=bounded_number(c.uci?.get('nuci_example','animals','num_'+name));return {counts,synthetic:true,missing:null};}
function dataset(){return {entries:[{id:'text',value:'NuCI',items:['router','network']},{id:'numbers',value:42,items:[1,2,3]}]};}
function echo(text){if(type(text)!='string'||length(text)>160||index(text,'\u0000')>=0||match(text,/[\r\n]/))return STATUS.INVALID_ARGUMENT;return {text,bytes:length(text)};}
export {bounded_number,sample,dataset,echo};
