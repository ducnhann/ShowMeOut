import {createHash,randomBytes,randomInt,timingSafeEqual} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {buyerLanguage} from '../../packages/contracts/buyer-locale.ts';
import {codListLimit,codTimes,endedStages,lostStages,CodOrderSchema,type CodOrder,type CodScope,type CodStage,type ShopAction} from '../../packages/contracts/cod-orders.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import type {Mailer} from './mailer.ts';
import {codeMail,forShop,mailStages,orderMail,type MailKind} from './order-mail.ts';

type Row=Record<string,any>;
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const same=(left:string,right:string)=>timingSafeEqual(Buffer.from(hash(left)),Buffer.from(hash(right)));
const letters='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const orderCode=()=>'SM'+Array.from({length:6},()=>letters[randomInt(letters.length)]).join('');
const emailKey=(email:string)=>hash('email:'+email.trim().toLowerCase());
const milliseconds="*interval '1 millisecond'";
// A link lives while its order is open, and for 30 days after the order ended or after the link was asked for again.
const liveLink=`(o.ended_at IS NULL OR greatest(o.ended_at,l.created_at)+${codTimes.link}${milliseconds}>now())`;
// A buyer can complain once they have agreed to a price.
export const complaintStages:readonly CodStage[]=['agreed','shipped','received','undelivered'];
export const maxComplaints=5;
const maxWaitingOrders=5;
// After the last try the shop is told in the Portal that the buyer got no email.
const retryAfter=[1,5,30,180];

export type CodOptions={mailer:Mailer;hostedOrigin:string;
  // Where a shop opens its orders, and the address it is told about them at. Without them it finds its orders in the Portal by itself.
  portalOrigin?:string;shopEmail?:(seller:string)=>Promise<string|undefined>};
export type EmailCodeResult='sent'|'wait'|'limit'|'failed';
export type CodOrders=ReturnType<typeof codOrders>;

export function codOrders(pool:Pool,options:CodOptions){
  async function transaction<T>(work:(db:PoolClient)=>Promise<T>){
    const db=await pool.connect();
    try{await db.query('BEGIN');const result=await work(db);await db.query('COMMIT');return result}
    catch(error){await db.query('ROLLBACK');throw error}
    finally{db.release()}
  }
  // Changes are numbered in the order they become visible, so a reader that remembers the last number misses none.
  const numbered=(db:PoolClient)=>db.query("SELECT pg_advisory_xact_lock(hashtextextended('cod:changes',0))");
  const queue=(db:PoolClient,order:string,...kinds:MailKind[])=>db.query('INSERT INTO cod_mail(order_id,kind) SELECT $1,unnest($2::text[])',[order,kinds]);

  // One step of an order. Its caller has locked the row and checked that the step is allowed.
  async function step(db:PoolClient,order:Row,stage:CodStage,by:'buyer'|'shop'|'system',set:{shippingFee?:number;message?:string;reason?:string}={}){
    const ended=endedStages.includes(stage),wait=stage==='awaiting_buyer'?codTimes.buyerAnswer:stage==='shipped'?codTimes.complete:null;
    await numbered(db);
    await db.query(`UPDATE cod_orders SET stage=$2,revision=revision+1,change=nextval('cod_order_changes'),due_at=now()+$3::double precision${milliseconds},
      shipping_fee=COALESCE($4,shipping_fee),shop_message=CASE WHEN $8 THEN $5 ELSE COALESCE($5,shop_message) END,reason=$6,ended_by=$7,shipped_at=CASE WHEN $8 THEN now() ELSE shipped_at END,ended_at=CASE WHEN $9 THEN now() END WHERE order_id=$1`,
    [order.order_id,stage,wait,set.shippingFee??null,set.message||null,set.reason||null,ended?by:null,stage==='shipped',ended]);
    await db.query('UPDATE orders SET status=$2,revision=revision+1 WHERE id=$1',[order.order_id,lostStages.includes(stage)?'canceled':'placed']);
  }
  const conflict=()=>new AppError('order_changed',409);

  // The six digits prove that the buyer reads this address. The code itself is never stored.
  async function sendCode(checkout:string,email:string,shop:string):Promise<EmailCodeResult>{
    const code=String(randomInt(1_000_000)).padStart(6,'0'),key=emailKey(email);
    const made=await transaction(async db=>{
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended('cod:codes',0))");
      await db.query("DELETE FROM checkout_email_codes WHERE created_at<now()-interval '1 day'");
      const {recent,tries,address,all}=(await db.query(`SELECT count(*) FILTER (WHERE checkout_id=$1 AND created_at>now()-interval '45 seconds')::int AS recent,count(*) FILTER (WHERE checkout_id=$1)::int AS tries,
        count(*) FILTER (WHERE email_hash=$2 AND created_at>now()-interval '1 hour')::int AS address,count(*) FILTER (WHERE created_at>now()-interval '1 hour')::int AS all FROM checkout_email_codes`,[checkout,key])).rows[0];
      if(tries>=6||address>=8||all>=300)return 'limit' as const;
      if(recent)return 'wait' as const;
      return (await db.query(`INSERT INTO checkout_email_codes(checkout_id,email_hash,code_hash,expires_at) VALUES($1,$2,$3,now()+${codTimes.emailCode}${milliseconds}) RETURNING id`,
        [checkout,key,hash(checkout+':'+code)])).rows[0] as {id:string};
    });
    if(typeof made==='string')return made;
    try{await options.mailer(codeMail(email,code,shop));return 'sent'}
    catch(error){
      console.error('[mail] code not sent:',error instanceof Error?error.message:'unknown');
      await pool.query('DELETE FROM checkout_email_codes WHERE id=$1',[made.id]);
      return 'failed';
    }
  }
  // Only the newest code counts, for five guesses. A wrong guess has to be stored, so this never throws for one.
  async function checkCode(db:PoolClient,checkout:string,email:string,code:string){
    const row=(await db.query('SELECT id,code_hash,email_hash,attempts,expires_at>now() AS live FROM checkout_email_codes WHERE checkout_id=$1 ORDER BY created_at DESC LIMIT 1 FOR UPDATE',[checkout])).rows[0];
    if(!row||!row.live||row.attempts>=5||row.email_hash!==emailKey(email))return 'expired' as const;
    if(same(row.code_hash,hash(checkout+':'+code)))return 'right' as const;
    await db.query('UPDATE checkout_email_codes SET attempts=attempts+1 WHERE id=$1',[row.id]);
    return row.attempts===4?'expired' as const:'wrong' as const;
  }
  const codeWaiting=async(db:PoolClient,checkout:string,email:string)=>Boolean((await db.query(
    'SELECT 1 FROM (SELECT * FROM checkout_email_codes WHERE checkout_id=$1 ORDER BY created_at DESC LIMIT 1) c WHERE expires_at>now() AND attempts<5 AND email_hash=$2',[checkout,emailKey(email)])).rowCount);

  // The buyer's request, in the same transaction that completes the checkout.
  async function place(db:PoolClient,order:string,checkout:Row,cart:{items:unknown;subtotal:unknown;discount:unknown}){
    await numbered(db);
    const email=String(checkout.recipient_information.email);
    if((await db.query("SELECT count(*)::int AS n FROM cod_orders WHERE stage='requested' AND lower(recipient->>'email')=lower($1)",[email])).rows[0].n>=maxWaitingOrders)throw new AppError('too_many_waiting_orders',409);
    await db.query(`INSERT INTO cod_orders(order_id,code,seller_id,seller_name,language,items,subtotal,discount,recipient,due_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,now()+${codTimes.shopAnswer}${milliseconds})`,
      [order,orderCode(),checkout.seller_id,checkout.seller_name,buyerLanguage(),JSON.stringify(cart.items),cart.subtotal,cart.discount,JSON.stringify(checkout.recipient_information)]);
    await queue(db,order,'requested','shop_new');
  }

  // The buyer agrees to the price on the page in front of them: any later change asks them to look again.
  const buyerSteps={agree:{from:['awaiting_buyer'],to:'agreed'},cancel:{from:['requested','awaiting_buyer','agreed'],to:'canceled'},received:{from:['shipped'],to:'received'}} as const satisfies Record<string,{from:CodStage[];to:CodStage}>;
  const byLink=async(db:Pool|PoolClient,code:string,lock='')=>(await db.query(`SELECT o.* FROM cod_order_links l JOIN cod_orders o ON o.order_id=l.order_id WHERE l.token_hash=$1 AND ${liveLink}${lock}`,[hash(code)])).rows[0] as Row|undefined;
  const linked=async(db:PoolClient,code:string)=>{const order=await byLink(db,code,' FOR UPDATE OF o');if(!order)throw new AppError('order_link_expired',404);return order};
  const buyerStep=(code:string,action:keyof typeof buyerSteps,revision:number)=>transaction(async db=>{
    const order=await linked(db,code),{from,to}=buyerSteps[action];
    // The same button pressed twice.
    if(order.stage===to)return;
    if(order.revision!==revision||!(from as readonly CodStage[]).includes(order.stage))throw conflict();
    await step(db,order,to,'buyer');
    if(action==='agree')await queue(db,order.order_id,'shop_agreed');
    if(action==='cancel')await queue(db,order.order_id,'shop_canceled');
  });
  const complain=(code:string,message:string)=>transaction(async db=>{
    const order=await linked(db,code);
    if(!complaintStages.includes(order.stage))throw conflict();
    const sent=(await db.query('SELECT message,reply FROM cod_complaints WHERE order_id=$1',[order.order_id])).rows;
    if(sent.some(row=>row.message===message&&!row.reply))return;
    if(sent.length>=maxComplaints)throw new AppError('too_many_complaints',409);
    await db.query('INSERT INTO cod_complaints(order_id,message) VALUES($1,$2)',[order.order_id,message]);
    await queue(db,order.order_id,'shop_complaint');
  });
  // Whether or not the two match, the answer is the same, so nobody learns who ordered what.
  const askForLink=(code:string,email:string)=>transaction(async db=>{
    const order=(await db.query("SELECT order_id FROM cod_orders WHERE code=$1 AND lower(recipient->>'email')=lower($2) FOR UPDATE",[code.trim().toUpperCase(),email.trim()])).rows[0];
    if(!order)return;
    const {n,recent}=(await db.query("SELECT count(*)::int AS n,count(*) FILTER (WHERE created_at>now()-interval '5 minutes')::int AS recent FROM cod_mail WHERE order_id=$1 AND kind='link' AND created_at>now()-interval '1 day'",[order.order_id])).rows[0];
    if(!recent&&n<5)await queue(db,order.order_id,'link');
  });

  const inScope='($1::text IS NULL OR o.seller_id=$1) AND ($2::text[] IS NULL OR o.seller_id<>ALL($2))';
  const iso=(value:Date|null)=>value?.toISOString()??null;
  const view=(row:Row):CodOrder=>CodOrderSchema.parse({id:row.order_id,code:row.code,sellerId:row.seller_id,sellerName:row.seller_name,stage:row.stage,revision:row.revision,
    items:row.items.map((line:Row)=>({title:line.title,quantity:line.quantity,unitPrice:Number(line.unitPrice)})),subtotal:Number(row.subtotal),discount:Number(row.discount),total:Number(row.subtotal)-Number(row.discount),
    shippingFee:row.shipping_fee===null?null:Number(row.shipping_fee),shopMessage:row.shop_message,reason:row.reason,endedBy:row.ended_by,recipient:row.recipient,
    createdAt:iso(row.created_at),dueAt:iso(row.due_at),shippedAt:iso(row.shipped_at),endedAt:iso(row.ended_at),
    complaints:(row.complaints??[]).map((entry:Row)=>({id:entry.id,message:entry.message,reply:entry.reply,createdAt:new Date(entry.created_at).toISOString()})),mailFailed:Boolean(row.mail_failed)});
  const details=`o.*,(SELECT jsonb_agg(c ORDER BY c.created_at) FROM cod_complaints c WHERE c.order_id=o.order_id) AS complaints,
    EXISTS(SELECT 1 FROM cod_mail m WHERE m.order_id=o.order_id AND NOT starts_with(m.kind,'shop_') AND m.sent_at IS NULL AND m.attempts>1) AS mail_failed`;
  const unanswered='EXISTS(SELECT 1 FROM cod_complaints c WHERE c.order_id=o.order_id AND c.reply IS NULL)';
  const read=async(db:Pool|PoolClient,order:string)=>{const row=(await db.query(`SELECT ${details} FROM cod_orders o WHERE order_id=$1`,[order])).rows[0];return row?view(row):undefined};
  // Open: somebody still has to do something. An answered order with an unanswered complaint is open for the shop as well.
  async function list(which:'open'|'ended',scope:CodScope,limit=codListLimit){
    const rows=(await pool.query(`SELECT ${details} FROM cod_orders o WHERE ${inScope} AND (o.ended_at IS NULL OR ${unanswered})=$3 ORDER BY ${which==='open'?'o.created_at':'o.ended_at DESC'},o.order_id LIMIT $4`,
      [scope.seller??null,scope.except??null,which==='open',limit+1])).rows;
    return {orders:rows.slice(0,limit).map(view),more:rows.length>limit};
  }
  const shopStep=(id:string,scope:CodScope,input:ShopAction)=>transaction(async db=>{
    const order=(await db.query(`SELECT * FROM cod_orders o WHERE ${inScope} AND o.order_id=$3 FOR UPDATE`,[scope.seller??null,scope.except??null,id])).rows[0];
    if(!order)throw new AppError('order_not_found',404);
    if(input.action==='reply'){
      const answered=await db.query('UPDATE cod_complaints SET reply=$3,replied_at=now() WHERE id=$1 AND order_id=$2 AND reply IS NULL',[input.complaintId,id,input.reply]);
      if(!answered.rowCount)throw conflict();
      // A parcel whose complaint was open gets its full time again.
      if(order.stage==='shipped')await db.query(`UPDATE cod_orders SET due_at=greatest(due_at,now()+${codTimes.remind}${milliseconds}) WHERE order_id=$1`,[id]);
      await queue(db,id,'reply');
    }else{
      const from:Record<Exclude<ShopAction['action'],'reply'>,CodStage[]>={accept:['requested'],ship:['agreed'],reject:['requested','awaiting_buyer','agreed','shipped']};
      if(order.revision!==input.revision||!from[input.action].includes(order.stage))throw conflict();
      if(input.action==='accept'){await step(db,order,'awaiting_buyer','shop',{shippingFee:input.shippingFee,message:input.message});await queue(db,id,'accepted')}
      else if(input.action==='ship'){await step(db,order,'shipped','shop',{message:input.message});await queue(db,id,'shipped')}
      else if(order.stage==='shipped'){await step(db,order,'undelivered','shop',{reason:input.reason});await queue(db,id,'undelivered')}
      else{await step(db,order,'rejected','shop',{reason:input.reason});await queue(db,id,'rejected')}
    }
    return (await read(db,id))!;
  });
  // What ShowMeOut keeps of an order for its own reports: no recipient, no items.
  const changes=async(after:number)=>(await pool.query(`SELECT o.change,o.stage,o.seller_id,o.seller_name,r.* FROM cod_orders o JOIN orders r ON r.id=o.order_id WHERE o.change>$1 ORDER BY o.change LIMIT 200`,[after])).rows
    .map(row=>({change:Number(row.change),order:{id:row.id,checkoutId:row.checkout_id,status:row.status,revision:row.revision,currency:row.currency,total:Number(row.total),created_at:row.created_at.toISOString(),stage:row.stage},seller:{id:row.seller_id,name:row.seller_name}}));

  // Steps nobody took in time.
  async function closeOverdue(){
    for(;;){
      const more=await transaction(async db=>{
        const order=(await db.query(`SELECT * FROM cod_orders o WHERE due_at<=now() AND NOT(stage='shipped' AND ${unanswered}) ORDER BY due_at LIMIT 1 FOR UPDATE SKIP LOCKED`)).rows[0];
        if(!order)return false;
        if(order.stage==='shipped')await step(db,order,'received','system');
        else{await step(db,order,'expired','system');await queue(db,order.order_id,'expired','shop_canceled')}
        return true;
      });
      if(!more)break;
    }
    await transaction(async db=>{
      const rows=(await db.query(`UPDATE cod_orders o SET reminded_at=now() WHERE stage='shipped' AND reminded_at IS NULL AND shipped_at+${codTimes.remind}${milliseconds}<=now() AND NOT ${unanswered} RETURNING order_id`)).rows;
      for(const row of rows)await queue(db,row.order_id,'reminder');
    });
  }
  async function sendOne(){
    // Claimed before it is sent, with the time of the next try, so a process that stops half way only delays it.
    const mail=(await pool.query(`UPDATE cod_mail SET attempts=attempts+1,next_at=now()+(ARRAY[${retryAfter}])[least(attempts+1,${retryAfter.length})]*interval '1 minute' WHERE id=(
      SELECT id FROM cod_mail WHERE sent_at IS NULL AND next_at<=now() AND attempts<=${retryAfter.length} ORDER BY next_at,created_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`)).rows[0];
    if(!mail)return false;
    const kind=mail.kind as MailKind,row=(await pool.query('SELECT * FROM cod_orders WHERE order_id=$1',[mail.order_id])).rows[0] as Row;
    const done=()=>pool.query('UPDATE cod_mail SET sent_at=now() WHERE id=$1',[mail.id]);
    let link:string|undefined;
    try{
      const to=forShop(kind)?await options.shopEmail?.(row.seller_id):row.recipient.email as string,needed=mailStages[kind];
      if(!to||needed&&row.stage!==needed){await done();return true}
      const complaint=kind==='reply'||kind==='shop_complaint'?(await pool.query(`SELECT message,reply FROM cod_complaints WHERE order_id=$1 ORDER BY ${kind==='reply'?'replied_at':'created_at'} DESC NULLS LAST LIMIT 1`,[row.order_id])).rows[0]:undefined;
      let url=options.portalOrigin&&options.portalOrigin+'/orders#cod-orders';
      if(!forShop(kind)){
        link=randomBytes(32).toString('base64url');
        await pool.query('INSERT INTO cod_order_links(token_hash,order_id) VALUES($1,$2)',[hash(link),row.order_id]);
        url=options.hostedOrigin+'/orders/link/'+link;
      }
      await options.mailer(orderMail(kind,to,{code:row.code,sellerName:row.seller_name,language:row.language,items:row.items,goods:Number(row.subtotal)-Number(row.discount),shippingFee:row.shipping_fee===null?null:Number(row.shipping_fee),
        reason:row.reason,endedBy:row.ended_by,shopMessage:row.shop_message,dueAt:row.due_at,recipient:row.recipient,reply:complaint?.reply??undefined,complaint:complaint?.message},url));
      // A link that was asked for again replaces the earlier ones, once it is on its way.
      if(kind==='link')await pool.query('DELETE FROM cod_order_links WHERE order_id=$1 AND token_hash<>$2',[row.order_id,hash(link!)]);
      await done();
    }catch(error){
      console.error(`[mail] ${kind} not sent, try ${mail.attempts}:`,error instanceof Error?error.message:'unknown');
      if(link)await pool.query('DELETE FROM cod_order_links WHERE token_hash=$1',[hash(link)]).catch(()=>{});
    }
    return true;
  }
  let running:Promise<void>|undefined,again=false;
  // One run at a time. A run asked for meanwhile follows it, so a change is never left waiting for the timer.
  function run():Promise<void>{
    if(running){again=true;return running}
    running=(async()=>{
      do{again=false;await closeOverdue();while(await sendOne());}while(again);
    })().catch(error=>console.error('[orders]',error instanceof Error?error.message:'failed')).finally(()=>{running=undefined});
    return running;
  }
  let timer:NodeJS.Timeout|undefined;
  return {sendCode,checkCode,codeWaiting,place,read:(order:string)=>read(pool,order),
    open:async(code:string)=>{const order=await byLink(pool,code);return order?read(pool,order.order_id):undefined},
    buyerStep,complain,askForLink,list,shopStep,changes,run,
    start(everyMs=20_000){timer??=setInterval(()=>void run(),everyMs).unref();void run()},
    async stop(){clearInterval(timer);timer=undefined;await running}};
}
