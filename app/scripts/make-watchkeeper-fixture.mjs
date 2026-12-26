/** Synthetic contract fixture only; no captured game data. */
import {writeFile} from 'node:fs/promises';
const out=process.argv[2];
if(!out||!out.toLowerCase().endsWith('.json'))throw new Error('Provide a new synthetic .json output file');
const synthetic={
  at:1798280000,seq:10,session:'1798279980',
  player:{x:101,y:202,z:303},boat:{x:404,y:505,z:606},
  quests:[
    {id:'DA_Quest_TLC_TEST_A',status:'Completed',tasks:[{index:0,value:5}]},
    {id:'DA_Quest_TLC_TEST_B',status:'InProgress',tasks:[{index:1,value:3},{index:2,value:0}]}
  ]
};
await writeFile(out,JSON.stringify(synthetic),{flag:'wx'});
console.log('Synthetic Watchkeeper-shaped JSON created; 2 quest records, 3 objective records.');
