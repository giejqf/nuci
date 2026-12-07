// SPDX-License-Identifier: Apache-2.0
'use strict';
import {test,eq,done} from 'harness';
import {source_path_ok,descriptor_flags,mark_sources} from 'nuci.runtime';
test('only trusted source files and octal descriptor flags qualify',()=>{
 for(let p in ['/usr/share/rpcd/ucode/nuci-apps.uc','/usr/share/ucode/nuci/app/clamav.uc','/usr/share/ucode/nuci/apps.uc (deleted)'])eq(source_path_ok(p),true);
 for(let p in ['/etc/config/network','/usr/share/ucode/../secret.uc','/tmp/test.uc','socket:[123]'])eq(source_path_ok(p),false);
 eq(descriptor_flags('pos:\t0\nflags:\t0100000\nmnt_id:\t3\n'),32768);eq(descriptor_flags('flags:\t02100000\n'),557056);eq(descriptor_flags('flags: broken'),null);
});
test('close-on-exec marking borrows handles, never reads or closes them, and pins them',()=>{
 let handles={},calls=[],closed=0;
 function attach(fd,mode){eq(mode,'re');push(calls,fd);return {close:()=>closed++};}
 let entries=[{fd:7,path:'/usr/share/ucode/nuci/apps.uc',flags:32768},{fd:8,path:'/usr/share/rpcd/ucode/nuci-apps.uc',flags:32768},
 {fd:9,path:'/etc/config/rpcd',flags:32768},{fd:10,path:'/usr/share/ucode/write.uc',flags:32769},{fd:11,path:'/usr/share/ucode/already.uc',flags:557056}];
 eq(mark_sources(entries,handles,attach),3);eq(calls,[7,8,11]);eq(length(keys(handles)),3);eq(mark_sources(entries,handles,attach),0);eq(closed,0);
});
test('failed descriptor attachment does not claim or close a borrowed handle',()=>{
 let h={};eq(mark_sources([{fd:7,path:'/usr/share/ucode/test.uc',flags:0}],h,()=>null),0);eq(length(keys(h)),0);
});

done();
