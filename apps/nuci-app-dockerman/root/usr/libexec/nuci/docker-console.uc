// SPDX-License-Identifier: Apache-2.0
'use strict';
import {cursor} from 'uci';
import {readfile} from 'fs';
import {locate,write,read_json} from 'nuci.app.docker-files';
import {console_worker} from 'nuci.app.docker-console';
let ctx={uci:cursor()},id=ARGV[0],dir=locate(ctx,id);
if(!dir)exit(2);
write(dir+'/worker.pid',split(readfile('/proc/self/stat')??'',' ')[0]);
let result=console_worker(ctx,dir,read_json(dir+'/request.json',65536));
write(dir+'/finished',''+time());exit(result);
