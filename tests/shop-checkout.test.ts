import test from 'node:test';
import assert from 'node:assert/strict';
import {activeFrom,basicFee,problemsOf,quote,type Draft,type Shipping} from '../packages/contracts/shop-checkout.ts';
import {placeOf,provinces,wardOf} from '../packages/contracts/vn-places.ts';
import {adjusted} from '../packages/contracts/cod-orders.ts';
import {demoSettings} from '../apps/mock-retailer/shop-checkout.ts';

const hcm=provinces.find(province=>province.code==='79')!,hanoi=provinces.find(province=>province.code==='01')!;
const at=(province:typeof hcm,index=0)=>placeOf(province.code,province.wards[index]![0])!;
const shipping=(more:Partial<Shipping>={}):Shipping=>({origin:{province:'79',ward:hcm.wards[0]![0],street:'12 Lê Lợi'},coverage:{kind:'nationwide'},fee:{kind:'distance',same:20000,other:40000},zones:[],freeFrom:null,...more});
const draft=(more:Partial<Shipping>):Draft=>({...demoSettings(20000),shipping:shipping(more)});

test('the list of places has 34 provinces and 3321 communes, and a commune only belongs to its own province',()=>{
  assert.equal(provinces.length,34);assert.equal(provinces.flatMap(province=>province.wards).length,3321);
  assert.equal(wardOf(hcm.wards[0]![0])!.province.code,'79');
  assert.equal(placeOf('01',hcm.wards[0]![0]),undefined);assert.equal(placeOf('79','99999'),undefined);
});
test('350,000 with delivery of 20, 30 and 40 thousand is 370, 380 and 390 thousand',()=>{
  const settings=shipping({zones:[{name:'Gần shop',wards:[hcm.wards[1]![0]],fee:30000}]}),total=(place:ReturnType<typeof at>)=>{const answer=quote(settings,place,350000);assert.ok(answer.covered);return 350000+answer.fee};
  assert.deepEqual([total(at(hcm)),total(at(hcm,1)),total(at(hanoi))],[370000,380000,390000]);
  assert.equal(basicFee(settings,at(hcm,1))!.rule,'zone','a zone wins over the same-province price');
});
test('free delivery starts exactly at the limit, on the goods after the discount',()=>{
  const settings=shipping({freeFrom:500000}),fee=(goods:number)=>{const answer=quote(settings,at(hcm),goods);assert.ok(answer.covered);return [answer.fee,answer.free]};
  assert.deepEqual([fee(499999),fee(500000),fee(500001)],[[20000,false],[0,true],[0,true]]);
});
test('a shop only delivers where it says it does',()=>{
  const near=shipping({coverage:{kind:'province'},fee:{kind:'distance',same:20000,other:null}});
  assert.equal(quote(near,at(hanoi),1e6).covered,false);assert.equal(quote(near,at(hcm),1e6).covered,true);
  const list=shipping({coverage:{kind:'list',provinces:['01'],wards:[hcm.wards[2]![0]]}});
  assert.deepEqual([at(hanoi,5),at(hcm,2),at(hcm,3)].map(place=>quote(list,place,1).covered),[true,true,false]);
});
test('settings cannot be used while a covered place has no price, zones overlap or a zone lies outside',()=>{
  const wrong=(more:Partial<Shipping>)=>problemsOf(draft(more),true);
  assert.deepEqual(wrong({}),[]);assert.deepEqual(problemsOf(draft({}),false),['order_email']);
  assert.deepEqual(wrong({fee:{kind:'distance',same:20000,other:null}}),['fee_other_missing']);
  assert.deepEqual(wrong({coverage:{kind:'province'},fee:{kind:'distance',same:null,other:null}}),['fee_same_missing']);
  assert.deepEqual(wrong({coverage:{kind:'province'},fee:{kind:'distance',same:20000,other:null}}),[]);
  // Only one commune is covered and a zone gives it a price, so the general price is not needed.
  const one=hanoi.wards[0]![0];
  assert.deepEqual(wrong({coverage:{kind:'list',provinces:[],wards:[one]},fee:{kind:'distance',same:null,other:null},zones:[{name:'A',wards:[one],fee:1000}]}),[]);
  assert.deepEqual(wrong({zones:[{name:'A',wards:[one],fee:1000},{name:'B',wards:[one],fee:2000}]}),['zone_overlap']);
  assert.deepEqual(wrong({coverage:{kind:'province'},zones:[{name:'A',wards:[one],fee:1000}]}),['zone_outside']);
  assert.deepEqual(wrong({coverage:{kind:'list',provinces:[],wards:[]}}),['coverage_empty']);
  assert.ok(wrong({fee:{kind:'flat',amount:-1}}).includes('fee'));
  assert.deepEqual(problemsOf({},false),['order_email','cod','profile','origin','coverage','fee','policies']);
  assert.equal(activeFrom(draft({})).shipping.freeFrom,null);
});
test('an order can only get smaller or cheaper, and the discount shrinks with it',()=>{
  const order={items:[{title:'A',quantity:2,unitPrice:200000},{title:'B',quantity:1,unitPrice:150000}],subtotal:550000,discount:55001};
  assert.deepEqual(adjusted(order,[{quantity:2,unitPrice:200000},{quantity:0,unitPrice:150000}]),{kind:'items',items:[order.items[0]],subtotal:400000,discount:40001});
  const cheaper=adjusted(order,[{quantity:2,unitPrice:190000},{quantity:1,unitPrice:150000}]);assert.ok('kind' in cheaper&&cheaper.kind==='price');
  const bad=(lines:[number,number][])=>{const answer=adjusted(order,lines.map(([quantity,unitPrice])=>({quantity,unitPrice})));return 'error' in answer?answer.error:''};
  assert.deepEqual([bad([[3,200000],[1,150000]]),bad([[2,200001],[1,150000]]),bad([[2,200000],[1,150000]]),bad([[0,0],[0,0]]),bad([[2,1]])],['only_lower','only_lower','nothing_changed','nothing_left','lines_mismatch']);
  for(let price=200000;price>0;price-=7919){const answer=adjusted(order,[{quantity:2,unitPrice:price},{quantity:1,unitPrice:149999}]);assert.ok('kind' in answer&&answer.subtotal-answer.discount<=550000-55001)}
});
