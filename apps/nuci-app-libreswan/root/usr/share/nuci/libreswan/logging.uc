// SPDX-License-Identifier: Apache-2.0
'use strict';
import {cursor} from 'uci';
import {update} from 'nuci.app.libreswan_logging';
let env={};for(let key in ['PLUTO_CONNECTION','PLUTO_VERB','PLUTO_MY_CLIENT','PLUTO_PEER_CLIENT'])env[key]=getenv(key);
exit(update({uci:cursor()},ARGV[0],env)?0:9);
