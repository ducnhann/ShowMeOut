import {randomBytes,randomInt} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {buyerLanguage} from '../../packages/contracts/buyer-locale.ts';
import {normalizeSearch} from '../../packages/contracts/catalog.ts';
import {adjusted,codTimes,endedStages,lostStages,CodOrderSchema,OrderPageSchema,openCaseStates,orderTabs,pageSize,shopMoves,buyerMoves,
  type Actor,type BuyerAction,type CodOrder,type CodScope,type CodStage,type EventKind,type OrderQuery,type ReasonCode,type ShopAction} from '../../packages/contracts/cod-orders.ts';
import type {Quote,ShopCheckout} from '../../packages/contracts/shop-checkout.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {codCases,readCases} from './cod-cases.ts';
import {emailCodes,hash,transaction} from './email-codes.ts';
import type {Mailer} from './mailer.ts';
import {audienceOf,mailStages,orderMail,type MailKind} from './order-mail.ts';
import {orderEmailOf} from './shop-checkout.ts';

export type Row=Record<string,any>;
const letters='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const shortCode=(prefix:string)=>prefix+Array.from({length:6},()=>letters[randomInt(letters.length)]).join('');
const milliseconds="*interval '1 millisecond'";
// A link lives while its order is open, and for 30 days after the order ended or after the link was asked for again.
const liveLink=`(o.ended_at IS NULL OR greatest(o.ended_at,l.created_at)+${codTimes.link}${milliseconds}>now())`;
const maxWaitingOrders=10;
export const openCase=`EXISTS(SELECT 1 FROM cod_cases c WHERE c.order_id=o.order_id AND c.state IN (${openCaseStates.map(state=>`'${state}'`).join()}))`;
// After the last try the shop is told in the Portal that the buyer got no email.
const retryAfter=[1,5,30,180];
export const inScope='($1::text IS NULL OR o.seller_id=$1) AND ($2::text[] IS NULL OR o.seller_id<>ALL($2))';

export type CodOptions={mailer:Mailer;hostedOrigin:string;
  // Where shops and ShowMeOut open their pages, and the address a shop registered with, used until it has proven another for its orders.
  portalOrigin?:string;shopEmail?:(seller:string)=>Promise<string|undefined>;adminEmails?:string[];
  // Whether ShowMeOut lets this shop take new orders. Orders it already has go on.
  shopOpen?:(seller:string)=>Promise<boolean>;
  // Off: no new orders at any shop.
  newOrders?:boolean};
export type Placement={orderId:string;purchaseId:string;channel:string|null;seller:{id:string;name:string};cart:{items:unknown;subtotal:number;discount:number};
  recipient:Record<string,unknown>&{name:string;phone:string;email:string};fee:Extract<Quote,{covered:true}>;settings:ShopCheckout;version:number};
export type CodOrders=ReturnType<typeof codOrders>;
// Everything a step writes besides the order itself, in the same transaction.
export type Tell={
  mail:(db:PoolClient,order:string,kinds:MailKind[],caseId?:string)=>Promise<void>;
  notice:(db:PoolClient,to:'shop'|'admin',order:Row,kind:string,caseId?:string)=>Promise<unknown>};

export function codOrders(pool:Pool,options:CodOptions){
  const codes=emailCodes(pool,options.mailer);
  // Changes are numbered in the order they become visible, so a reader that remembers the last number misses none.
  const numbered=(db:PoolClient)=>db.query("SELECT pg_advisory_xact_lock(hashtextextended('cod:changes',0))");
  const tell:Tell={
    async mail(db,order,kinds,caseId){
      for(const kind of kinds)for(const to of audienceOf(kind)==='admin'?options.adminEmails??[]:[null])
        await db.query('INSERT INTO cod_mail(order_id,kind,case_id,recipient) VALUES($1,$2,$3,$4)',[order,kind,caseId??null,to]);
    },
    notice:(db,to,order,kind,caseId)=>db.query('INSERT INTO notices(audience,seller_id,kind,order_id,case_id) VALUES($1,$2,$3,$4,$5)',[to,order.seller_id,kind,order.order_id,caseId??null])};
  const conflict=()=>new AppError('order_changed',409);
  const noted=(db:PoolClient,order:string,revision:number,by:Actor,kind:EventKind,reason?:{code?:ReasonCode;text?:string},actor?:string)=>db.query(
    'INSERT INTO cod_events(order_id,revision,actor,actor_hash,kind,reason_code,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',[order,revision,by,actor?hash(actor):null,kind,reason?.code??null,reason?.text||null]);

  type Step={kind:EventKind;reason?:{code?:ReasonCode;text?:string};actor?:string;message?:string;amounts?:{items:unknown;subtotal:number;discount:number}};
  // One step of an order. Its caller has locked the row and checked that the step is allowed.
  async function step(db:PoolClient,order:Row,stage:CodStage,by:Actor,{kind,reason,actor,message,amounts}:Step){
    const ended=endedStages.includes(stage),wait=stage==='awaiting_buyer'?codTimes.buyerAnswer:stage==='delivered'?codTimes.complete:null;
    await numbered(db);
    // Waiting for the buyer stops the shop's own clock. It gets back what was left, not a full day.
    const row=(await db.query(`UPDATE cod_orders SET stage=$2,revision=revision+1,change=nextval('cod_order_changes'),
      due_at=CASE WHEN $2='requested' THEN now()+coalesce(answer_left,interval '0') ELSE now()+$3::double precision${milliseconds} END,
      answer_left=CASE WHEN $2='awaiting_buyer' THEN greatest(due_at-now(),interval '0') END,
      shop_message=coalesce($4,shop_message),reason_code=$5,reason=$6,ended_by=$7,ended_at=CASE WHEN $8 THEN now() END,nudged_at=NULL,
      shipped_at=CASE WHEN $2='shipped' THEN now() ELSE shipped_at END,delivered_at=CASE WHEN $2='delivered' THEN now() ELSE delivered_at END,reminded_at=CASE WHEN $2='delivered' THEN NULL ELSE reminded_at END,
      original=CASE WHEN $9::jsonb IS NULL THEN original ELSE coalesce(original,jsonb_build_object('items',items,'subtotal',subtotal,'discount',discount)) END,
      items=coalesce($9,items),subtotal=coalesce($10,subtotal),discount=coalesce($11,discount) WHERE order_id=$1 RETURNING revision`,
    [order.order_id,stage,wait,message||null,reason?.code??null,reason?.text||null,ended?by:null,ended,amounts?JSON.stringify(amounts.items):null,amounts?.subtotal??null,amounts?.discount??null])).rows[0];
    await noted(db,order.order_id,row.revision,by,kind,reason,actor);
    await db.query('UPDATE orders SET status=$2,total=coalesce($3,total),revision=revision+1 WHERE id=$1',[order.order_id,lostStages.includes(stage)?'canceled':'placed',amounts?amounts.subtotal-amounts.discount:null]);
  }

  // The buyer's order, in the same transaction that completes the checkout. Everything it was agreed on is copied into it.
  async function place(db:PoolClient,made:Placement){
    await numbered(db);
    const {recipient,settings,fee}=made;
    if((await db.query("SELECT count(*)::int AS n FROM cod_orders WHERE stage='requested' AND lower(recipient->>'email')=lower($1)",[recipient.email])).rows[0].n>=maxWaitingOrders)throw new AppError('too_many_waiting_orders',409);
    const code=shortCode('SM');
    await db.query(`INSERT INTO cod_orders(order_id,code,seller_id,seller_name,language,items,subtotal,discount,recipient,shipping_fee,purchase_id,channel,terms,search,due_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,now()+${codTimes.shopAnswer}${milliseconds})`,
    [made.orderId,code,made.seller.id,made.seller.name,buyerLanguage(),JSON.stringify(made.cart.items),made.cart.subtotal,made.cart.discount,recipient,fee.fee,made.purchaseId,made.channel,
      {version:made.version,shipping:settings.shipping,rule:fee.rule,...(fee.zone?{zone:fee.zone}:{}),freeShipping:fee.free,feeBefore:fee.before,policies:settings.policies,support:settings.profile.support,phone:settings.profile.phone,email:settings.profile.email},
      normalizeSearch([code,recipient.name,recipient.phone.replace(/\D/g,'')].join(' '))]);
    await noted(db,made.orderId,1,'buyer','placed');
    await tell.mail(db,made.orderId,['placed','shop_new']);
    await tell.notice(db,'shop',{order_id:made.orderId,seller_id:made.seller.id},'order_new');
  }

  const byLink=async(db:Pool|PoolClient,code:string,lock='')=>(await db.query(`SELECT o.* FROM cod_order_links l JOIN cod_orders o ON o.order_id=l.order_id WHERE l.token_hash=$1 AND ${liveLink}${lock}`,[hash(code)])).rows[0] as Row|undefined;
  const linked=async(db:PoolClient,code:string)=>{const order=await byLink(db,code,' FOR UPDATE OF o');if(!order)throw new AppError('order_link_expired',404);return order};
  const settle=(db:PoolClient,order:string,state:'accepted'|'declined'|'withdrawn'|'canceled'|'expired')=>db.query("UPDATE cod_proposals SET state=$2,decided_at=now() WHERE order_id=$1 AND state='pending' RETURNING *",[order,state]).then(result=>result.rows[0] as Row|undefined);
  // The buyer answers the page in front of them: any later change asks them to look again.
  const buyerStep=(code:string,input:BuyerAction)=>transaction(pool,async db=>{
    const order=await linked(db,code),to={agree:'preparing',decline:'canceled',cancel:'canceled',received:'completed'}[input.action] as CodStage;
    // The same button pressed twice.
    if(order.stage===to&&order.revision===input.revision+1)return;
    if(order.revision!==input.revision||!buyerMoves[order.stage as CodStage].includes(input.action))throw conflict();
    switch(input.action){
      case 'agree':{
        const proposal=await settle(db,order.order_id,'accepted');
        if(!proposal)throw conflict();
        await step(db,order,to,'buyer',{kind:'agreed',amounts:{items:proposal.items,subtotal:Number(proposal.subtotal),discount:Number(proposal.discount)}});
        await tell.mail(db,order.order_id,['shop_agreed']);await tell.notice(db,'shop',order,'order_agreed');return;
      }
      case 'decline':
        await settle(db,order.order_id,'declined');
        await step(db,order,to,'buyer',{kind:'declined',reason:{code:'change_declined'}});
        await tell.mail(db,order.order_id,['canceled','shop_canceled']);await tell.notice(db,'shop',order,'order_declined');return;
      case 'cancel':
        await step(db,order,to,'buyer',{kind:'canceled',reason:input.reason});
        await tell.mail(db,order.order_id,['canceled','shop_canceled']);await tell.notice(db,'shop',order,'order_canceled');return;
      case 'received':await step(db,order,to,'buyer',{kind:'completed'});await tell.notice(db,'shop',order,'order_received');
    }
  });
  // Whether or not the two match, the answer is the same, so nobody learns who ordered what.
  const askForLink=(code:string,email:string)=>transaction(pool,async db=>{
    const order=(await db.query("SELECT order_id FROM cod_orders WHERE code=$1 AND lower(recipient->>'email')=lower($2) FOR UPDATE",[code.trim().toUpperCase(),email.trim()])).rows[0];
    if(!order)return;
    const {n,recent}=(await db.query("SELECT count(*)::int AS n,count(*) FILTER (WHERE created_at>now()-interval '5 minutes')::int AS recent FROM cod_mail WHERE order_id=$1 AND kind='link' AND created_at>now()-interval '1 day'",[order.order_id])).rows[0];
    if(!recent&&n<5)await tell.mail(db,order.order_id,['link']);
  });

  const shopStep=(id:string,scope:CodScope,input:ShopAction,actor?:string)=>transaction(pool,async db=>{
    const order=(await db.query(`SELECT * FROM cod_orders o WHERE ${inScope} AND o.order_id=$3 FOR UPDATE`,[scope.seller??null,scope.except??null,id])).rows[0] as Row|undefined;
    if(!order)throw new AppError('order_not_found',404);
    if(order.revision!==input.revision||!shopMoves[order.stage as CodStage].includes(input.action))throw conflict();
    switch(input.action){
      case 'confirm':await step(db,order,'preparing','shop',{kind:'confirmed',actor,message:input.message});await tell.mail(db,id,['confirmed']);break;
      case 'reject':await step(db,order,'rejected','shop',{kind:'rejected',actor,reason:input.reason});await tell.mail(db,id,['rejected']);break;
      case 'adjust':{
        const next=adjusted({items:order.items,subtotal:Number(order.subtotal),discount:Number(order.discount)},input.lines);
        if('error' in next)throw new AppError('adjust_'+next.error,409);
        if(next.kind==='price'){
          // Only cheaper: nothing to ask, the buyer is told.
          await step(db,order,'preparing','shop',{kind:'price_lowered',actor,reason:input.reason,amounts:next});await tell.mail(db,id,['price_lowered']);
        }else{
          await db.query('INSERT INTO cod_proposals(order_id,revision,items,subtotal,discount,reason_code,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',[id,order.revision+1,JSON.stringify(next.items),next.subtotal,next.discount,input.reason.code,input.reason.text||null]);
          await step(db,order,'awaiting_buyer','shop',{kind:'proposed',actor,reason:input.reason});await tell.mail(db,id,['proposal']);
        }
        break;
      }
      case 'withdraw':await settle(db,id,'withdrawn');await step(db,order,'requested','shop',{kind:'withdrawn',actor});await tell.mail(db,id,['withdrawn']);break;
      case 'nudge':{
        // A reminder never moves the deadline.
        const sent=await db.query(`UPDATE cod_orders SET nudged_at=now(),reminded_at=CASE WHEN stage='delivered' THEN coalesce(reminded_at,now()) ELSE reminded_at END WHERE order_id=$1 AND (nudged_at IS NULL OR nudged_at<=now()-${codTimes.nudgeEvery}${milliseconds})`,[id]);
        if(!sent.rowCount)throw new AppError('nudge_too_soon',409);
        await noted(db,id,order.revision,'shop','nudged',undefined,actor);await tell.mail(db,id,[order.stage==='delivered'?'reminder':'proposal']);break;
      }
      case 'cancel':await settle(db,id,'canceled');await step(db,order,'canceled','shop',{kind:'canceled',actor,reason:input.reason});await tell.mail(db,id,['canceled']);break;
      case 'ship':await step(db,order,'shipped','shop',{kind:'shipped',actor,message:input.message});await tell.mail(db,id,['shipped']);break;
      case 'delivered':await step(db,order,'delivered','shop',{kind:'delivered',actor});await tell.mail(db,id,['delivered']);break;
      case 'fail':await step(db,order,'delivery_failed','shop',{kind:'failed',actor,reason:input.reason});await tell.mail(db,id,['failed']);break;
    }
    return (await read(db,id))!;
  });

  const reasonIn=(row:Row)=>row.reason_code||row.reason?{code:row.reason_code??null,text:row.reason??null}:null;
  const iso=(value:Date|null)=>value?.toISOString()??null;
  const canNudge=(row:Row)=>['awaiting_buyer','delivered'].includes(row.stage)&&(!row.nudged_at||Date.now()-row.nudged_at.getTime()>=codTimes.nudgeEvery);
  const lines=(items:Row[])=>items.map(line=>({...(line.variantId?{variantId:line.variantId}:{}),title:line.title,quantity:line.quantity,unitPrice:Number(line.unitPrice)}));
  const sums=(row:Row,fee:number)=>({items:lines(row.items),subtotal:Number(row.subtotal),discount:Number(row.discount),cod:Number(row.subtotal)-Number(row.discount)+fee});
  async function read(db:Pool|PoolClient,id:string):Promise<CodOrder|undefined>{
    const row=(await db.query(`SELECT o.*,EXISTS(SELECT 1 FROM cod_mail m WHERE m.order_id=o.order_id AND m.kind NOT LIKE 'shop\\_%' AND m.kind NOT LIKE 'admin\\_%' AND m.sent_at IS NULL AND m.attempts>1) AS mail_failed FROM cod_orders o WHERE order_id=$1`,[id])).rows[0] as Row|undefined;
    if(!row)return undefined;
    const events=(await db.query('SELECT * FROM cod_events WHERE order_id=$1 ORDER BY id LIMIT 200',[id])).rows,proposal=(await db.query("SELECT * FROM cod_proposals WHERE order_id=$1 AND state='pending'",[id])).rows[0],cases=await readCases(db,{order:id});
    const fee=Number(row.shipping_fee),{cod,...now}=sums(row,fee),ended=row.ended_at as Date|null,terms=row.terms as Row|null;
    return CodOrderSchema.parse({id,code:row.code,sellerId:row.seller_id,sellerName:row.seller_name,channel:row.channel,stage:row.stage,revision:row.revision,...now,total:now.subtotal-now.discount,shippingFee:fee,freeShipping:!!terms?.freeShipping,cod,
      original:row.original?sums(row.original,fee):null,proposal:proposal?{...sums(proposal,fee),reason:reasonIn(proposal),createdAt:iso(proposal.created_at)}:null,
      shopMessage:row.shop_message,reason:reasonIn(row),endedBy:row.ended_by,recipient:row.recipient,
      terms:terms?{version:terms.version,policies:terms.policies,support:terms.support,phone:terms.phone,email:terms.email}:null,
      createdAt:iso(row.created_at),dueAt:iso(row.due_at),shippedAt:iso(row.shipped_at),deliveredAt:iso(row.delivered_at),endedAt:iso(ended),canNudge:canNudge(row),
      canComplain:cases.length<5&&!cases.some(entry=>openCaseStates.includes(entry.state))&&(!ended||Date.now()-ended.getTime()<=codTimes.caseAfterEnd),
      events:events.map(entry=>({at:iso(entry.created_at),by:entry.actor,kind:entry.kind,reason:entry.kind==='upgraded'?null:reasonIn(entry)})),cases,mailFailed:row.mail_failed});
  }
  const readIn=async(id:string,scope:CodScope)=>{
    if(!(await pool.query(`SELECT 1 FROM cod_orders o WHERE ${inScope} AND o.order_id=$3`,[scope.seller??null,scope.except??null,id])).rowCount)throw new AppError('order_not_found',404);
    return (await read(pool,id))!;
  };
  const tabSql:Record<string,string>=Object.fromEntries(orderTabs.map(tab=>[tab,tab==='lost'?"o.stage IN ('canceled','rejected')":tab==='disputed'?openCase:`o.stage='${tab}'`]));
  async function list(query:OrderQuery,scope:CodScope){
    const like=query.q?'%'+normalizeSearch(query.q).replace(/[\\%_]/g,char=>'\\'+char)+'%':null;
    const base=`${inScope} AND ($3::text IS NULL OR o.search LIKE $3 OR o.search LIKE $7) AND ($4::date IS NULL OR o.created_at>=($4::date AT TIME ZONE 'Asia/Ho_Chi_Minh')) AND ($5::date IS NULL OR o.created_at<(($5::date+1) AT TIME ZONE 'Asia/Ho_Chi_Minh')) AND ($6::text IS NULL OR o.channel=$6)`;
    // A phone number typed with spaces or dots finds the digits.
    const digits=query.q&&/^[\d .+()-]+$/.test(query.q)?'%'+query.q.replace(/\D/g,'')+'%':like;
    const values=[scope.seller??null,scope.except??null,like,query.from??null,query.to??null,query.channel??null,digits];
    const counts=(await pool.query(`SELECT count(*)::int AS "all",${orderTabs.map(tab=>`count(*) FILTER (WHERE ${tabSql[tab]})::int AS "${tab}"`).join()} FROM cod_orders o WHERE ${base}`,values)).rows[0] as Record<string,number>;
    const total=counts[query.tab??'all']!,page=Math.min(query.page,Math.max(1,Math.ceil(total/pageSize)));
    const order={newest:'o.created_at DESC',oldest:'o.created_at',due:'o.due_at NULLS LAST',amount:'o.subtotal-o.discount+o.shipping_fee DESC'}[query.sort];
    const rows=(await pool.query(`SELECT o.*,(SELECT c.code FROM cod_cases c WHERE c.order_id=o.order_id AND c.state IN (${openCaseStates.map(state=>`'${state}'`).join()}) LIMIT 1) AS open_case,
      EXISTS(SELECT 1 FROM cod_mail m WHERE m.order_id=o.order_id AND m.kind NOT LIKE 'shop\\_%' AND m.kind NOT LIKE 'admin\\_%' AND m.sent_at IS NULL AND m.attempts>1) AS mail_failed
      FROM cod_orders o WHERE ${base}${query.tab?` AND ${tabSql[query.tab]}`:''} ORDER BY ${order},o.order_id LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}`,values)).rows;
    const channels=(await pool.query(`SELECT DISTINCT o.channel FROM cod_orders o WHERE ${inScope} AND o.channel IS NOT NULL ORDER BY 1 LIMIT 20`,values.slice(0,2))).rows.map(row=>row.channel);
    return OrderPageSchema.parse({total,page,counts,channels,orders:rows.map(row=>({id:row.order_id,code:row.code,sellerName:row.seller_name,buyer:row.recipient.name,phone:row.recipient.phone,pieces:row.items.reduce((sum:number,line:Row)=>sum+line.quantity,0),
      cod:Number(row.subtotal)-Number(row.discount)+Number(row.shipping_fee),stage:row.stage,revision:row.revision,channel:row.channel,createdAt:iso(row.created_at),dueAt:iso(row.due_at),openCase:row.open_case,mailFailed:row.mail_failed,canNudge:canNudge(row)}))});
  }
  // What ShowMeOut keeps of an order for its own reports: no recipient, no items.
  const changes=async(after:number)=>(await pool.query(`SELECT o.change,o.stage,o.seller_id,o.seller_name,r.* FROM cod_orders o JOIN orders r ON r.id=o.order_id WHERE o.change>$1 ORDER BY o.change LIMIT 200`,[after])).rows
    .map(row=>({change:Number(row.change),order:{id:row.id,checkoutId:row.checkout_id,status:row.status,revision:row.revision,currency:row.currency,total:Number(row.total),created_at:row.created_at.toISOString(),stage:row.stage},seller:{id:row.seller_id,name:row.seller_name}}));

  // Steps nobody took in time. Every write looks at the locked row again, so a step taken a moment earlier wins, and a second run finds nothing.
  async function closeOverdue(){
    for(;;){
      const more=await transaction(pool,async db=>{
        // Delivered ends by itself only after a reminder has had a day, and never while a complaint is open.
        const order=(await db.query(`SELECT o.* FROM cod_orders o WHERE due_at<=now() AND (stage IN ('requested','awaiting_buyer') OR stage='delivered' AND reminded_at<=now()-${codTimes.remindAhead}${milliseconds} AND NOT ${openCase}) ORDER BY due_at LIMIT 1 FOR UPDATE SKIP LOCKED`)).rows[0];
        if(!order)return false;
        // A complaint may have been opened while this row was being waited for.
        if(order.stage==='delivered'&&(await db.query(`SELECT 1 FROM cod_orders o WHERE o.order_id=$1 AND ${openCase}`,[order.order_id])).rowCount)return false;
        if(order.stage==='delivered'){await step(db,order,'completed','system',{kind:'completed'});await tell.notice(db,'shop',order,'order_completed')}
        else{
          await settle(db,order.order_id,'expired');
          await step(db,order,'canceled','system',{kind:'canceled',reason:{code:order.stage==='requested'?'shop_timeout':'buyer_timeout'}});
          await tell.mail(db,order.order_id,['canceled','shop_canceled']);await tell.notice(db,'shop',order,'order_expired');
        }
        return true;
      });
      if(!more)break;
    }
    await transaction(pool,async db=>{
      const late=(await db.query(`UPDATE cod_orders o SET reminded_at=now() WHERE stage='delivered' AND reminded_at IS NULL AND delivered_at+${codTimes.remind}${milliseconds}<=now() AND NOT ${openCase} RETURNING order_id`)).rows;
      for(const row of late)await tell.mail(db,row.order_id,['reminder']);
      const soon=(await db.query(`UPDATE cod_orders SET due_noticed_at=now() WHERE stage='requested' AND due_noticed_at IS NULL AND due_at<=now()+${codTimes.dueSoon}${milliseconds} RETURNING order_id,seller_id`)).rows;
      for(const row of soon){await tell.mail(db,row.order_id,['shop_due_soon']);await tell.notice(db,'shop',row,'order_due_soon')}
    });
    await cases.closeOverdue();
  }
  async function sendOne(){
    // Claimed before it is sent, with the time of the next try, so a process that stops half way only delays it.
    const mail=(await pool.query(`UPDATE cod_mail SET attempts=attempts+1,next_at=now()+(ARRAY[${retryAfter}])[least(attempts+1,${retryAfter.length})]*interval '1 minute' WHERE id=(
      SELECT id FROM cod_mail WHERE sent_at IS NULL AND next_at<=now() AND attempts<=${retryAfter.length} ORDER BY next_at,created_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`)).rows[0];
    if(!mail)return false;
    const kind=mail.kind as MailKind,row=(await pool.query('SELECT stage,seller_id,language,recipient FROM cod_orders WHERE order_id=$1',[mail.order_id])).rows[0] as Row,audience=audienceOf(kind);
    const done=()=>pool.query('UPDATE cod_mail SET sent_at=now() WHERE id=$1',[mail.id]);
    let link:string|undefined;
    try{
      const to=audience==='shop'?await orderEmailOf(pool,row.seller_id)??await options.shopEmail?.(row.seller_id):audience==='admin'?mail.recipient as string:row.recipient.email as string,needed=mailStages[kind];
      if(!to||needed&&row.stage!==needed){await done();return true}
      const order=(await read(pool,mail.order_id))!,entry=order.cases.find(item=>item.id===mail.case_id);
      let url=options.portalOrigin&&options.portalOrigin+(audience==='admin'?'/platform/complaints?case='+mail.case_id:'/orders?order='+mail.order_id);
      // Every email to a buyer carries a code of its own, so sending one never breaks the link in an earlier one.
      if(audience==='buyer'){
        link=randomBytes(32).toString('base64url');
        await pool.query('INSERT INTO cod_order_links(token_hash,order_id) VALUES($1,$2)',[hash(link),mail.order_id]);
        url=options.hostedOrigin+'/orders/link/'+link;
      }
      await options.mailer(orderMail(kind,to,order,row.language,url,entry));
      // A link that was asked for again replaces the earlier ones, once it is on its way.
      if(kind==='link')await pool.query('DELETE FROM cod_order_links WHERE order_id=$1 AND token_hash<>$2',[mail.order_id,hash(link!)]);
      await done();
    }catch(error){
      // Mail errors repeat the address they failed for, so only their kind is written down.
      console.error(`[mail] ${kind} not sent, try ${mail.attempts}:`,(error as {code?:string}).code??(error instanceof Error?error.name:'unknown'));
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
  const cases=codCases(pool,{tell,linked,byLink:code=>byLink(pool,code),readOrder:read});
  let timer:NodeJS.Timeout|undefined;
  return {codes,options,place,cases,read:(id:string)=>read(pool,id),readIn,
    open:async(code:string)=>{const order=await byLink(pool,code);return order?read(pool,order.order_id):undefined},
    buyerStep,askForLink,list,shopStep,changes,run,
    start(everyMs=20_000){timer??=setInterval(()=>void run(),everyMs).unref();void run()},
    async stop(){clearInterval(timer);timer=undefined;await running}};
}
