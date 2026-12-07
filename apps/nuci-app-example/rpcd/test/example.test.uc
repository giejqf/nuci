// SPDX-License-Identifier: Apache-2.0
'use strict';
import {test,eq,ok,done} from 'harness';
import {uci_stub} from 'stubs';
import {bounded_number,sample,dataset,echo} from 'nuci.app.example';
let data={nuci_example:{animals:{'.type':'animals',num_cats:'0',num_dogs:'12',num_parakeets:'9999999'},third:{'.type':'third',password_option:'synthetic-private-example'}}},ctx={uci:uci_stub(data)};
test('public projection handles zero, invalid and missing counters without exposing the demo password',()=>{
 eq(sample(ctx),{counts:{cats:0,dogs:12,parakeets:null},synthetic:true,missing:null});eq(index(sprintf('%J',sample(ctx)),'synthetic-private'),-1);data.nuci_example.animals.num_dogs='42';eq(sample(ctx).counts.dogs,42);eq(sample({}).counts,{cats:null,dogs:null,parakeets:null});
 for(let v in ['-1','01','1000001','1\n',{},null])eq(bounded_number(v),null);eq(bounded_number('1000000'),1000000);
});
test('structured sample preserves mixed scalar/list types and returns a fresh bounded dataset',()=>{
 let d=dataset();eq(length(d.entries),2);eq(type(d.entries[0].value),'string');eq(type(d.entries[1].value),'int');eq(d.entries[1].items,[1,2,3]);d.entries[0].items=[];ok(length(dataset().entries[0].items)>0);
});
test('echo preserves text literally and validates UTF-8 byte limits and controls server-side',()=>{
 eq(echo('<script>synthetic</script>'),{text:'<script>synthetic</script>',bytes:26});eq(echo('路'),{text:'路',bytes:3});eq(echo(''),{text:'',bytes:0});for(let v in [null,{},'x\n','x\r','x\u0000',join('',map([1,2,3,4,5,6,7,8,9,10,11],x=>'1234567890123456'))])eq(echo(v),2);
});
done();
