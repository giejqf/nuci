// SPDX-License-Identifier: Apache-2.0
'use strict';
import {cursor} from 'uci';
import {methods} from 'nuci.rpc';
import {status,run} from 'nuci.app.commands';
return {'nuci.commands':methods({status:{args:{id:''},call:a=>status({uci:cursor()},a.id)},run:{args:{id:'',args:[]},call:a=>run({uci:cursor()},a.id,a.args)}})};
