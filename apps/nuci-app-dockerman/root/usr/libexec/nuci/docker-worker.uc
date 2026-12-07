// SPDX-License-Identifier: Apache-2.0
'use strict';
import {cursor} from 'uci';
import {readfile} from 'fs';
import {locate,write,read_json,remove} from 'nuci.app.docker-files';
import {refresh_worker,request_worker} from 'nuci.app.docker-worker';
let mode=ARGV[0],id=ARGV[1],ctx={uci:cursor()},dir=locate(ctx,id);
if(!dir)exit(2);
let pid=split(readfile('/proc/self/stat')??'',' ')[0];write(dir+'/worker.pid',pid);
let rc=2;
if(mode=='refresh')rc=refresh_worker(ctx,dir);
else if(mode=='request')rc=request_worker(ctx,dir,read_json(dir+'/request.json',65536));
write(dir+'/finished',''+time());
if(mode=='refresh')remove(ctx,id);
exit(rc);
