const fs=require('fs'),assert=require('assert');
const html=fs.readFileSync(__dirname+'/../index.html','utf8');
const a=html.indexOf("const ARR=['itin'"),b=html.indexOf('function stamp(');
const client=new Function(html.slice(a,b)+';return {mergeVoyage,sigOf}')();
const gs=fs.readFileSync(__dirname+'/../Code.gs','utf8');
const server=new Function(gs.slice(gs.indexOf('function mergeVoyage_'))+';return mergeVoyage_')();
const N=Date.now();
const T=(o={})=>({id:'t1',name:'Tokyo',u:0,itin:[],exp:[],pack:[],book:[],todo:[],...o});
for(const [name,merge] of [['client',client.mergeVoyage],['server',server]]){
 // legacy: no stamps, newer updated wins whole (old behaviour)
 let A={updated:N+1,trips:[T({name:'old'})],del:{}},B={updated:N+2,trips:[T({name:'new'})]};
 assert.equal(merge(A,B).trips[0].name,'new');
 // two devices add different expenses offline -> both kept
 A={updated:N+5,trips:[T({exp:[{id:'e1',amt:10,u:N+5}]})],del:{}};
 B={updated:N+6,trips:[T({exp:[{id:'e2',amt:20,u:N+6}]})],del:{}};
 let m=merge(A,B);assert.deepEqual(m.trips[0].exp.map(x=>x.id).sort(),['e1','e2']);
 // same item edited on both -> newest u wins, regardless of order
 A={updated:N+9,trips:[T({exp:[{id:'e1',amt:10,u:N+9}]})]};B={updated:N+3,trips:[T({exp:[{id:'e1',amt:99,u:N+3}]})]};
 assert.equal(merge(A,B).trips[0].exp[0].amt,10);assert.equal(merge(B,A).trips[0].exp[0].amt,10);
 // delete on one device survives merge with stale copy
 A={updated:N+8,trips:[T({exp:[]})],del:{e1:N+8}};B={updated:N+4,trips:[T({exp:[{id:'e1',amt:5,u:N+2}]})]};
 assert.equal(merge(A,B).trips[0].exp.length,0);assert.equal(merge(B,A).trips[0].exp.length,0);
 // item re-added (undo) after delete is kept
 B={updated:N+9,trips:[T({exp:[{id:'e1',amt:5,u:N+9}]})]};assert.equal(merge(A,B).trips[0].exp.length,1);
 // different trips on two devices -> both trips
 A={updated:N+1,trips:[T({id:'t1',u:N+1})]};B={updated:N+2,trips:[T({id:'t2',u:N+2})]};assert.equal(merge(A,B).trips.length,2);
 // trip fields: newer trip.u wins, items still merged
 A={updated:N+5,trips:[T({name:'A',u:N+5,todo:[{id:'x',u:N+1}]})]};B={updated:N+6,trips:[T({name:'B',u:N+4,todo:[{id:'y',u:N+6}]})]};
 m=merge(A,B);assert.equal(m.trips[0].name,'A');assert.equal(m.trips[0].todo.length,2);
 // commutative content
 assert.equal(client.sigOf(merge(A,B)).length,client.sigOf(merge(B,A)).length);
 // empty sheet
 assert.equal(merge(null,A),A);assert.equal(merge(A,{}),A);
 console.log(name,'ok');
}
