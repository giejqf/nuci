// SPDX-License-Identifier: Apache-2.0
'use strict';
import {cursor} from 'uci';
import {methods} from 'nuci.rpc';
import {sample,dataset,echo} from 'nuci.app.example';
return {'nuci.example':methods({sample:{call:()=>sample({uci:cursor()})},dataset:{call:dataset},echo:{args:{text:''},call:a=>echo(a.text)}})};
