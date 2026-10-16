// Checks this captured sample against its actual UCP facts; performs no provider/network requests.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
const r=JSON.parse(await readFile('output/g1-fix1/results.json','utf8'));
assert.equal(r.sourceSha,'85727bd823cfaf0ae594239e09cf06dba1629734');
assert.equal(r.model,'gemini-3.5-flash');assert.equal(r.requests,6);assert.equal(r.provider.length,6);
assert(r.provider.every(row=>row.status===200));
assert.deepEqual(r.provider.map(row=>row.signedReplayParts),[0,1,0,1,0,1]);
assert(r.ignoredConfigPreserved&&r.preexistingTrackedExamplePreserved&&!r.preexistingTrackedExampleContainsActualKey);
assert.deepEqual(r.effects,{operations:0,carts:0,orders:0});
assert.deepEqual(r.cases.map(row=>[row.case,row.status,row.providerRequests,row.underlyingReads]),[['catalog',200,2,2],['detail',200,2,1],['empty',200,2,1]]);
const [catalog,detail,empty]=r.cases;
const prices=text=>[...text.matchAll(/([\d.]+) VND/g)].map(match=>Number(match[1].replaceAll('.','')));
const products=r.reads.filter(row=>row.case==='catalog').flatMap(row=>row.products);
const blocks=[...catalog.answer.matchAll(/\d+\. \*\*([^*]+)\*\*\n([\s\S]*?)(?=\n\d+\. \*\*|\n---|$)/g)];
assert.equal(products.length,12);assert.equal(blocks.length,12);
const facts=[];
for(const [,title,block] of blocks){
  const product=products.find(row=>row.title===title);assert(product,'Unknown product claim');
  const amounts=product.variants.map(variant=>variant.price.amount);
  assert.deepEqual(prices(block),[Math.min(...amounts),Math.max(...amounts)]);
  assert(product.variants.every(variant=>variant.price.currency==='VND'&&variant.availability.available));
  const sizes=[...new Set(product.variants.flatMap(variant=>variant.options.filter(option=>option.name==='size').map(option=>option.label)))].sort();
  assert.deepEqual(sizes,['L','M']);assert.match(block,/Size khả dụng:\*\* M, L/);
  facts.push({id:product.id,title,min:Math.min(...amounts),max:Math.max(...amounts),currency:'VND',sizes,allOffersAvailable:true});
}
const product=r.reads.find(row=>row.case==='detail').products[0];
assert.equal(product.id,products[0].id);assert(detail.prompt.includes(product.id));
assert.deepEqual(detail.answer.match(/[a-f0-9]{8}-[a-f0-9-]{27}/g),[product.id,...product.variants.map(variant=>variant.id)]);
const variantBlocks=[...detail.answer.matchAll(/\d+\. \*\*Biến thể ([\s\S]*?)(?=\n\d+\. \*\*Biến thể|$)/g)];
assert.equal(variantBlocks.length,product.variants.length);
for(let i=0;i<variantBlocks.length;i++){
  const block=variantBlocks[i][1],variant=product.variants[i];
  assert.deepEqual(prices(block),[variant.price.amount]);assert.match(block,/Còn hàng \(`in_stock`\)/);
  for(const option of variant.options)assert(block.includes((option.name==='size'?'Size ':'Màu ')+option.label));
}
assert.equal(r.reads.filter(row=>row.case==='empty').length,1);assert.deepEqual(r.reads.at(-1).products,[]);
assert.match(empty.answer,/0 sản phẩm/);assert.match(empty.answer,/không thực hiện tra cứu lại/);
assert.equal(catalog.cards,12);assert.equal(catalog.activityCount,1);assert(catalog.defaultCollapsed);
for(const rows of [catalog.desktop,catalog.mobile]){assert.equal(rows.length,2);for(const row of rows){assert(row.total>row.width);assert.equal(new Set(row.tops).size,1);assert.equal(row.tops.length,6);}}
assert.equal(catalog.mobileDocumentWidth,320);
await writeFile('output/g1-fix1/fact-audit.json',JSON.stringify({status:'PASS',source:r.sourceSha,requests:6,catalogFacts:facts,detailId:product.id,detailVariants:product.variants.length,emptyReads:1,commerceEffects:r.effects,review:'Answers manually read and sample-specific IDs/prices/currency/options/availability mechanically compared with captured UCP facts. Not a general natural-language fact checker.'},null,2)+'\n');
console.log('Captured catalog/detail/empty facts, signed replay counts, layout and zero effects: PASS');
