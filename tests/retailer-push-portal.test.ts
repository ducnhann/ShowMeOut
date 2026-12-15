import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {pushFixture} from './fixtures/ingest.ts';

// PORTAL_HTML=<folder> keeps the rendered pages for a visual check.
const keep=async(name:string,html:string)=>{
  const folder=process.env.PORTAL_HTML;
  if(folder){await mkdir(folder,{recursive:true});await writeFile(`${folder}/${name}.html`,html)}
};

test('a shop creates, revokes and uses a push key from the Portal, approves the baseline and recovers a blocked revision',async t=>{
  const f=await pushFixture(t);
  f.data.items[0]!.ten='<script>alert(1)</script> Shirt';
  const {page,send}=f.portalFor(f.owner);
  const empty=await page('/catalog');
  assert.match(empty,/id="connect"/);
  assert.match(empty,/href="\/catalog\?method=push"/);
  assert.doesNotMatch(empty,/id="push-api"/);
  assert(!empty.includes(f.key));
  const issued=await send('push-key',{label:'<b>Second</b>'});
  assert.equal(issued.statusCode,200);
  const key=/smo_ing_[A-Za-z0-9_-]+/.exec(issued.body)![0];
  assert.match(issued.body,/chỉ hiện một lần/);
  assert.equal(issued.headers['cache-control'],'no-store');
  await keep('issued',issued.body.replace(key,'smo_ing_'+'0'.repeat(36)+'_'+'x'.repeat(43)));
  assert.equal((await f.open({revision:1},'first',key)).status,201);
  const listed=await page('/catalog?method=push');
  assert(!listed.includes(key));assert.match(listed,/&lt;b&gt;Second/);
  const keyId=key.split('_')[2]!;
  assert.equal((await send('push-revoke',{id:keyId},'wrong')).statusCode,403);
  assert.equal((await send('push-revoke',{id:keyId})).statusCode,302);
  assert.equal((await f.open({revision:2},'second',key)).status,401);
  assert.match(await page('/catalog?method=push'),/Đã thu hồi \d{2}:\d{2} \d{2}\/\d{2}\/20\d{2} UTC\+7/);

  const id=await f.push({revision:100},f.rows(100,(row,i)=>i?{...row,gia_ban:'1.5'}:row));
  const waiting=await page('/catalog');
  await keep('waiting',waiting);
  assert.match(waiting,/Duyệt cách ghép cột chuẩn và nhập/);assert.match(waiting,/&lt;script&gt;alert/);assert.match(waiting,/Dòng lỗi/);
  assert(!waiting.includes('<script>'));
  assert.equal((await send('push-approve',{id})).headers.location,'/catalog?method=push');
  assert.match(await page('/catalog?method=push'),/Dữ liệu đã được gửi để xử lý/);
  await f.worker();
  const live=await page('/catalog');
  assert.match(live,/Push API<\/strong> · đang hoạt động/);assert(!/Shop chưa có nguồn sản phẩm/.test(live));
  assert.match(await page('/'),/Phiên bản 1/);

  const blocked=await f.push({revision:101,mode:'partial'},f.rows(101));
  await f.push({revision:102,mode:'partial'},f.rows(102));
  await f.sql("UPDATE ingest_snapshots SET state='blocked',outcome_code='source_or_validation_failure' WHERE id=$1",[blocked]);
  await f.sql("UPDATE jobs SET state='dead',attempts=3 WHERE snapshot_ref=$1",[blocked]);
  const stuck=await page('/catalog');
  await keep('blocked',stuck);
  assert.match(stuck,/Không đọc được nguồn sản phẩm hoặc phản hồi không hợp lệ/);
  assert.match(stuck,/Phiên bản 101 đang bị chặn/);assert.match(stuck,/1 đang chờ phía sau/);
  assert.equal((await send('push-skip',{id:blocked,reason:'x'})).statusCode,400);
  assert.equal((await f.status(blocked)).state,'blocked');
  assert.equal((await send('push-retry',{id:blocked})).statusCode,302);
  await f.drain();
  assert.equal((await f.status(blocked)).state,'active');
  // The super admin has no shop, so none of these forms are theirs.
  assert.equal((await f.portalFor(f.boss).send('push-key',{label:'x'})).headers.location,'/platform');
});
