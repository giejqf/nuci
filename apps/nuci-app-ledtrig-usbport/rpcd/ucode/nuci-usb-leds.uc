// SPDX-License-Identifier: Apache-2.0
'use strict';
import {cursor} from 'uci';
import {methods} from 'nuci.rpc';
import {status,apply} from 'nuci.app.usbled';
return {'nuci.usb-leds':methods({status:{args:{},call:()=>status({uci:cursor()})},apply:{args:{},call:()=>apply({uci:cursor()})}})};
