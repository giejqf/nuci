// SPDX-License-Identifier: Apache-2.0
'use strict';
import {cursor} from 'uci';
import {enroll_run} from 'nuci.app.csshnpd';
if(length(ARGV)!=1)exit(2);
exit(enroll_run({uci:cursor()},ARGV[0]));
