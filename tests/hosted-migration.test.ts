import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {database} from '../apps/api/db.ts';
import {retailerServer} from '../apps/mock-retailer/server.ts';
import {localPostgres} from '../scripts/local-postgres.ts';

const migration=(name:string)=>readFile(new URL('../migrations/'+name,import.meta.url),'utf8');
const retailerFiles=(await readdir(new URL('../migrations',import.meta.url))).filter(name=>/^\d+-(retailer|seller|hosted)/.test(name)&&!['007-retailer-settings.sql','025-hosted-checkout.sql'].includes(name)).sort();

// The databases of a deployment that ran the earlier flow: the shop typed a delivery fee and the buyer agreed to it.
test('orders of the earlier flow keep their amounts, their links and their complaints, and can still be finished',{timeout:120000},async t=>{
  const pg=await localPostgres(),admin=database(pg.adminUrl);
  await admin.query('CREATE DATABASE earlier');
  const at=(url:string)=>{const next=new URL(url);next.pathname='/earlier';return next.href},owner=database(at(pg.adminUrl)),pool=database(at(pg.retailerUrl));
  let app:ReturnType<typeof retailerServer>|undefined;
  t.after(async()=>{await app?.close();await pool.end();await owner.end();await admin.end();await pg.postgres.stop()});
  assert.equal(retailerFiles.at(-1),'011-hosted-checkout.sql');
  for(const name of retailerFiles.slice(0,-1))await owner.query(await migration(name));
  const recipient={name:'Đặng Thị Ánh',phone:'0901 234 567',address:'5 Hàng Bạc, Hà Nội',email:'old@mail.example'},links=new Map<string,string>();
  async function place(stage:string,more:{fee?:number;due?:string}={}){
    const cart=randomUUID(),checkout=randomUUID(),id=randomUUID(),token=randomBytes(32).toString('base64url'),gone=['rejected','canceled','expired','undelivered'].includes(stage);
    await pool.query("INSERT INTO carts(id,owner_key,status,currency,items,subtotal,total) VALUES($1,$2,'checked_out','VND','[]',100000,100000)",[cart,'guest-'+cart]);
    await pool.query("INSERT INTO checkouts(id,cart_id,owner_key,status,currency,total,pay_on_delivery) VALUES($1,$2,$3,'completed','VND',100000,true)",[checkout,cart,'guest-'+cart]);
    await pool.query("INSERT INTO orders(id,checkout_id,owner_key,status,currency,total) VALUES($1,$2,$3,$4,'VND',100000)",[id,checkout,'guest-'+cart,gone?'canceled':'placed']);
    await pool.query(`INSERT INTO cod_orders(order_id,code,seller_id,seller_name,stage,items,subtotal,discount,recipient,shipping_fee,due_at,ended_at) VALUES($1,$2,'smo-official','ShowMeOut Official',$3,$4,100000,0,$5,$6,${more.due?`now()+interval '${more.due}'`:'NULL'},$7)`,
      [id,'SM'+randomBytes(4).toString('hex').toUpperCase(),stage,JSON.stringify([{variantId:'shirt-01-M',title:'Áo',quantity:2,unitPrice:50000}]),recipient,more.fee??null,gone||stage==='received'?new Date():null]);
    await pool.query('INSERT INTO cod_order_links(token_hash,order_id) VALUES($1,$2)',[createHash('sha256').update(token).digest('hex'),id]);links.set(id,'/orders/link/'+token);
    return id;
  }
  const ids={requested:await place('requested',{due:'20 hours'}),priced:await place('awaiting_buyer',{fee:25000,due:'20 hours'}),agreed:await place('agreed',{fee:25000}),shipped:await place('shipped',{fee:0,due:'5 days'}),
    received:await place('received',{fee:15000}),expired:await place('expired'),undelivered:await place('undelivered',{fee:10000}),rejected:await place('rejected')};
  await pool.query("INSERT INTO cod_complaints(order_id,message) VALUES($1,'Chưa thấy hàng')",[ids.shipped]);
  await pool.query("INSERT INTO cod_complaints(order_id,message,reply,replied_at) VALUES($1,'Hộp bị móp','Shop xin lỗi',now())",[ids.received]);
  await pool.query("INSERT INTO cod_mail(order_id,kind) VALUES($1,'accepted')",[ids.priced]);

  const upgrade=async()=>{for(const name of retailerFiles)await owner.query(await migration(name))};
  await owner.query(await migration('011-hosted-checkout.sql'));
  const everything=async()=>JSON.stringify(await Promise.all(['cod_orders','cod_events','cod_proposals','cod_cases','cod_case_messages','cod_mail'].map(async name=>(await owner.query(`SELECT * FROM ${name} ORDER BY 1`)).rows)));
  const once=await everything();await upgrade();await upgrade();
  assert.equal(await everything(),once,'running the migrations again changes nothing');

  const mails:string[]=[],token=randomUUID()+randomUUID(),server=app=retailerServer(pool,token,{hostedOrigin:'https://retailer.example',payOnDelivery:{newOrders:false,mailer:async mail=>{mails.push(mail.to+' '+mail.subject)}}});
  const api=async(url:string,payload:object)=>{const res=await server.inject({method:'POST',url,headers:{authorization:'Bearer '+token},payload});return {status:res.statusCode,body:res.json()}};
  const read=async(id:string)=>(await api(`/commerce/cod-orders/${id}/read`,{scope:{}})).body;
  assert.deepEqual(await Promise.all(Object.values(ids).map(async id=>{const order=await read(id);return [order.stage,order.cod,order.reason?.code??null]})),
    [['requested',100000,null],['awaiting_buyer',125000,null],['preparing',125000,null],['shipped',100000,null],['completed',115000,null],['canceled',100000,'shop_timeout'],['canceled',110000,'returned_to_shop'],['rejected',100000,null]]);
  assert.deepEqual([(await read(ids.shipped)).cases[0].state,(await read(ids.received)).cases[0].state,(await read(ids.received)).cases[0].messages.length],['waiting_shop','resolved',2]);
  assert.deepEqual((await api('/commerce/cod-orders/list',{query:{q:'Đặng thi anh',sort:'newest',page:1},scope:{}})).body.total,8,'the search finds them without accents');

  // New orders are off. These go on: the old link opens, the buyer agrees, the shop sends.
  const page=await server.inject({url:links.get(ids.priced)!,headers:{accept:'text/html','accept-language':'vi'}});
  assert.equal(page.statusCode,200);assert.match(page.body.replaceAll('\u00a0',' '),/125\.000 ₫/);
  const press=(id:string,action:string,revision:number)=>server.inject({method:'POST',url:links.get(id)+'/'+action,headers:{accept:'text/html',origin:'https://retailer.example','content-type':'application/x-www-form-urlencoded'},payload:'revision='+revision});
  await press(ids.priced,'agree',1);assert.equal((await read(ids.priced)).stage,'preparing');
  const act=(id:string,action:object)=>api('/commerce/cod-orders/'+id,{scope:{},actor:'shop',action});
  assert.equal((await act(ids.agreed,{action:'ship',revision:1})).body.stage,'shipped');
  assert.equal((await act(ids.requested,{action:'confirm',revision:1})).body.stage,'preparing');
  await press(ids.shipped,'received',1);assert.equal((await read(ids.shipped)).stage,'completed');
  await new Promise(done=>setTimeout(done,150));assert(!mails.some(mail=>/undefined/.test(mail)));
});

test('ShowMeOut’s own list learns the new names once',{timeout:120000},async t=>{
  const pg=await localPostgres(),admin=database(pg.adminUrl);await admin.query('CREATE DATABASE earlier');
  const url=new URL(pg.adminUrl);url.pathname='/earlier';const owner=database(url.href);
  t.after(async()=>{await owner.end();await admin.end();await pg.postgres.stop()});
  const files=(await readdir(new URL('../migrations',import.meta.url))).filter(name=>name.endsWith('.sql')&&!retailerFiles.includes(name)).sort();
  assert.equal(files.at(-1),'025-hosted-checkout.sql');
  for(const name of files.slice(0,-1))await owner.query(await migration(name));
  const tenant=randomUUID();await owner.query("INSERT INTO tenants VALUES($1,'demo')",[tenant]);
  for(const stage of ['requested','agreed','received','expired',null])await owner.query("INSERT INTO retailer_order_summaries(tenant_id,environment,order_id,status,currency,amount,placed_at,stage) VALUES($1,'demo',gen_random_uuid(),'placed','VND',1,now(),$2)",[tenant,stage]);
  await owner.query(`INSERT INTO shops(tenant_id,environment,owner_subject,seller_id,name,contact_name,email,phone,terms_version,terms_accepted_at,website,order_mode,state) VALUES($1,'demo','o','old-shop','Old shop','Owner','o@example.com','0901234567','v1',now(),'old.example','website','active')`,[tenant]);
  for(let i=0;i<2;i++)await owner.query(await migration('025-hosted-checkout.sql'));
  assert.deepEqual((await owner.query('SELECT stage FROM retailer_order_summaries ORDER BY stage')).rows.map(row=>row.stage),['canceled','completed','preparing','requested',null]);
  assert.deepEqual((await owner.query('SELECT order_mode,website_verified,hosted_ready FROM shops')).rows,[{order_mode:'website',website_verified:null,hosted_ready:false}],'a shop that sold before proves its website, or finishes its settings');
});
