import type {Pool,PoolClient} from 'pg';
import sharp from 'sharp';
import {CaseFileSchema,CasePageSchema,CaseSchema,caseMoves,codTimes,NoticeListSchema,openCaseStates,pageSize,seriousReasons,shopCaseActions,
  type Case,type CaseAction,type CaseQuery,type CaseState,type CodOrder,type CodScope} from '../../packages/contracts/cod-orders.ts';
import {normalizeSearch} from '../../packages/contracts/catalog.ts';
import {AppError} from '../../packages/contracts/errors.ts';
import {inScope,shortCode,type Row,type Tell} from './cod-orders.ts';
import {transaction} from './email-codes.ts';

export const maxPhotos=4,maxPhotoBytes=5*1024*1024;
const maxMessages=60,wait=`now()+${codTimes.caseAnswer}*interval '1 millisecond'`,open=openCaseStates.map(state=>`'${state}'`).join();
// Drawn again as a plain picture: whatever else was in the file, such as where it was taken, does not reach the shop.
export async function readPhotos(files:Buffer[]){
  if(files.length>maxPhotos)throw new AppError('photo_limit',400);
  return Promise.all(files.map(async file=>{
    if(file.length>maxPhotoBytes)throw new AppError('photo_too_large',400);
    try{
      const image=sharp(file,{limitInputPixels:50_000_000}),{format}=await image.metadata();
      if(!['jpeg','png','webp','heif'].includes(format??''))throw new Error('format');
      return await image.rotate().resize(1600,1600,{fit:'inside',withoutEnlargement:true}).webp({quality:80}).toBuffer();
    }catch{throw new AppError('photo_unreadable',400)}
  }));
}
const iso=(value:Date|null)=>value?.toISOString()??null;
const head=(row:Row)=>({id:row.id,code:row.code,orderId:row.order_id,orderCode:row.order_code,sellerId:row.seller_id,sellerName:row.seller_name,reason:row.reason,wish:row.wish,state:row.state,revision:row.revision,createdAt:iso(row.created_at),updatedAt:iso(row.updated_at),
  dueAt:iso(row.due_at),overdue:row.overdue,serious:seriousReasons.includes(row.reason),handler:row.handler});
export async function readCases(db:Pool|PoolClient,by:{order?:string;id?:string}):Promise<Case[]>{
  const rows=(await db.query(`SELECT c.*,o.code AS order_code,o.seller_name,(SELECT jsonb_agg(jsonb_build_object('id',m.id,'by',m.actor,'kind',m.kind,'text',m.body,'offer',m.offer,'at',m.created_at,
      'photos',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id) ORDER BY p.created_at,p.id) FROM cod_case_photos p WHERE p.message_id=m.id),'[]')) ORDER BY m.created_at,m.id) FROM cod_case_messages m WHERE m.case_id=c.id) AS messages
    FROM cod_cases c JOIN cod_orders o ON o.order_id=c.order_id WHERE ($1::uuid IS NULL OR c.order_id=$1) AND ($2::uuid IS NULL OR c.id=$2) ORDER BY c.created_at DESC LIMIT 10`,[by.order??null,by.id??null])).rows;
  return rows.map(row=>CaseSchema.parse({...head(row),decision:row.decision,messages:(row.messages??[]).map((entry:Row)=>({...entry,at:new Date(entry.at).toISOString()}))}));
}

type Needs={tell:Tell;linked:(db:PoolClient,code:string)=>Promise<Row>;byLink:(code:string)=>Promise<Row|undefined>;readOrder:(db:Pool|PoolClient,id:string)=>Promise<CodOrder|undefined>};
export function codCases(pool:Pool,{tell,linked,byLink,readOrder}:Needs){
  const conflict=()=>new AppError('case_changed',409);
  async function say(db:PoolClient,id:string,actor:string,kind:string,text:string,offer?:string,photos:Buffer[]=[]){
    const {messages,pictures}=(await db.query('SELECT (SELECT count(*)::int FROM cod_case_messages WHERE case_id=$1) AS messages,(SELECT count(*)::int FROM cod_case_photos WHERE case_id=$1) AS pictures',[id])).rows[0];
    if(messages>=maxMessages||pictures+photos.length>20)throw new AppError('case_full',409);
    const message=(await db.query('INSERT INTO cod_case_messages(case_id,actor,kind,body,offer) VALUES($1,$2,$3,$4,$5) RETURNING id',[id,actor,kind,text,offer??null])).rows[0].id;
    for(const image of photos)await db.query('INSERT INTO cod_case_photos(case_id,message_id,image) VALUES($1,$2,$3)',[id,message,image]);
  }
  // due: whether the shop now has to answer in time.
  const move=(db:PoolClient,entry:Row,state:CaseState,due=false,set:{handler?:string;decision?:object;overdue?:boolean}={})=>db.query(
    `UPDATE cod_cases SET state=$2,revision=revision+1,updated_at=now(),due_at=${due?wait:'NULL'},handler=coalesce($3,handler),decision=coalesce($4,decision),overdue=coalesce($5,overdue) WHERE id=$1`,[entry.id,state,set.handler??null,set.decision??null,set.overdue??null]);
  // The order's own clock stood still while the complaint was open. The buyer gets a day before the order completes by itself.
  const release=(db:PoolClient,order:string)=>db.query(`UPDATE cod_orders SET due_at=greatest(due_at,now()+${codTimes.remindAhead}*interval '1 millisecond') WHERE order_id=$1 AND stage='delivered'`,[order]);

  return {
    openCase:(link:string,input:{reason:string;wish:string;text:string},photos:Buffer[])=>transaction(pool,async db=>{
      const order=await linked(db,link),view=(await readOrder(db,order.order_id))!;
      const same=view.cases.find(entry=>openCaseStates.includes(entry.state));
      // The same form sent twice.
      if(same&&same.reason===input.reason&&same.messages[0]?.text===input.text)return;
      if(!view.canComplain)throw new AppError(same?'case_already_open':'case_not_possible',409);
      const code=shortCode('KN'),id=(await db.query(`INSERT INTO cod_cases(code,order_id,seller_id,reason,wish,due_at) VALUES($1,$2,$3,$4,$5,${wait}) RETURNING id`,[code,order.order_id,order.seller_id,input.reason,input.wish])).rows[0].id;
      await say(db,id,'buyer','opened',input.text,undefined,photos);
      await tell.notice(db,'shop',order,'case_new',id);await tell.notice(db,'admin',order,'case_new',id);
      await tell.mail(db,order.order_id,['case_received','shop_case','admin_case'],id);
    }),
    buyer:(link:string,id:string,input:{action:'reply'|'agree'|'escalate';revision:number;text?:string},photos:Buffer[]=[])=>transaction(pool,async db=>{
      const order=await linked(db,link),entry=(await db.query('SELECT * FROM cod_cases WHERE id=$1 AND order_id=$2 FOR UPDATE',[id,order.order_id])).rows[0] as Row|undefined;
      if(!entry)throw new AppError('case_not_found',404);
      const state=entry.state as CaseState;
      if(entry.revision!==input.revision||!openCaseStates.includes(state))throw conflict();
      if(input.action==='reply'){
        if(!input.text||input.text.length<2)throw new AppError('invalid_request',400);
        await say(db,id,'buyer','message',input.text,undefined,photos);
        const next=state==='waiting_buyer'?entry.handler?'reviewing':'waiting_shop':state;
        if(next!==state)await move(db,entry,next,next==='waiting_shop');
        else await db.query('UPDATE cod_cases SET revision=revision+1,updated_at=now() WHERE id=$1',[id]);
        await tell.notice(db,'shop',order,photos.length?'case_evidence':'case_message',id);await tell.mail(db,order.order_id,['shop_case_message'],id);
        if(photos.length||entry.handler)await tell.notice(db,'admin',order,photos.length?'case_evidence':'case_message',id);
      }else if(input.action==='agree'){
        if(!['waiting_buyer','remedy_required'].includes(state))throw conflict();
        await say(db,id,'buyer','agreed',input.text??'');
        await move(db,entry,'resolved',false,entry.decision?{}:{decision:{outcome:'both_agree',reason:'Khách đồng ý với cách giải quyết của shop.',remedy:null,sanction:'none',at:new Date().toISOString()}});
        await release(db,order.order_id);
        await tell.notice(db,'shop',order,'case_agreed',id);await tell.notice(db,'admin',order,'case_agreed',id);await tell.mail(db,order.order_id,['shop_case_agreed'],id);
      }else{
        if(entry.handler||!['waiting_shop','waiting_buyer'].includes(state))throw conflict();
        await say(db,id,'buyer','escalated',input.text??'');await move(db,entry,'needs_admin');
        await tell.notice(db,'admin',order,'case_escalated',id);await tell.notice(db,'shop',order,'case_escalated',id);await tell.mail(db,order.order_id,['admin_case_escalated'],id);
      }
    }),
    // scope: the shop whose complaint it is. Without one, ShowMeOut acts.
    act:(id:string,input:CaseAction,as:{by:'shop'|'admin';scope?:CodScope;name:string})=>transaction(pool,async db=>{
      const found=(await db.query('SELECT order_id FROM cod_cases WHERE id=$1',[id])).rows[0];
      // Order first, then complaint: the same order as everywhere else.
      const order=found&&(await db.query(`SELECT * FROM cod_orders o WHERE ${inScope} AND o.order_id=$3 FOR UPDATE`,[as.scope?.seller??null,as.scope?.except??null,found.order_id])).rows[0] as Row|undefined;
      if(!order)throw new AppError('case_not_found',404);
      const entry=(await db.query('SELECT * FROM cod_cases WHERE id=$1 FOR UPDATE',[id])).rows[0] as Row,state=entry.state as CaseState;
      const forShop=(shopCaseActions as readonly string[]).includes(input.action);
      if(as.by==='shop'&&!forShop||as.by==='admin'&&input.action==='remedied')throw new AppError('case_not_allowed',403);
      if(entry.revision!==input.revision||!caseMoves[state].includes(input.action))throw conflict();
      const at=new Date().toISOString(),order_id=order.order_id as string;
      switch(input.action){
        case 'reply':
          await say(db,id,as.by,input.kind,input.text,input.offer);
          if(as.by==='shop'){
            // Once ShowMeOut has the case, an answer goes back to it. A shop never closes a complaint.
            const next=state==='waiting_shop'?entry.handler?'reviewing':'waiting_buyer':state;
            if(next!==state)await move(db,entry,next);else await db.query('UPDATE cod_cases SET revision=revision+1,updated_at=now() WHERE id=$1',[id]);
            await tell.mail(db,order_id,['case_reply'],id);
            if(entry.handler||state==='needs_admin')await tell.notice(db,'admin',order,'case_message',id);
          }else{
            await db.query('UPDATE cod_cases SET revision=revision+1,updated_at=now() WHERE id=$1',[id]);
            await tell.mail(db,order_id,['case_reply','shop_case_message'],id);await tell.notice(db,'shop',order,'case_message',id);
          }
          break;
        case 'remedied':
          await say(db,id,'shop','remedied',input.text);await move(db,entry,'remedy_required');
          await tell.mail(db,order_id,['case_reply','admin_case_remedied'],id);await tell.notice(db,'admin',order,'case_remedied',id);break;
        case 'take':await say(db,id,'admin','taken','');await move(db,entry,'reviewing',false,{handler:as.name});await tell.notice(db,'shop',order,'case_message',id);await tell.mail(db,order_id,['case_taken'],id);break;
        case 'ask':
          await say(db,id,'admin','ask',input.text);await move(db,entry,state==='remedy_required'?state:input.to==='shop'?'waiting_shop':'waiting_buyer',input.to==='shop',{handler:as.name});
          if(input.to==='shop'){await tell.mail(db,order_id,['shop_case_asked'],id);await tell.notice(db,'shop',order,'case_asked',id)}else await tell.mail(db,order_id,['case_asked'],id);break;
        case 'decide':
          await say(db,id,'admin','decision',input.text);
          await move(db,entry,input.remedy?'remedy_required':'resolved',!!input.remedy,{handler:as.name,overdue:false,decision:{outcome:input.outcome,reason:input.text,remedy:input.remedy||null,sanction:input.sanction,at}});
          if(!input.remedy)await release(db,order_id);
          await tell.mail(db,order_id,['case_decided','shop_case_decided'],id);await tell.notice(db,'shop',order,'case_decided',id);break;
        case 'verify':await say(db,id,'admin','verified',input.text);await move(db,entry,'resolved',false,{overdue:false});await release(db,order_id);
          await tell.mail(db,order_id,['case_decided','shop_case_decided'],id);await tell.notice(db,'shop',order,'case_decided',id);break;
        case 'close':await say(db,id,'admin','closed',input.text);await move(db,entry,'closed');await tell.notice(db,'shop',order,'case_closed',id);await tell.mail(db,order_id,['case_closed'],id);break;
      }
      return (await readCases(db,{id}))[0]!;
    }),
    async closeOverdue(){
      await transaction(pool,async db=>{
        const rows=(await db.query(`UPDATE cod_cases c SET state=CASE WHEN state='waiting_shop' THEN 'needs_admin' ELSE state END,overdue=true,due_at=NULL,revision=revision+1,updated_at=now()
          WHERE due_at<=now() AND state IN ('waiting_shop','remedy_required') RETURNING c.*`)).rows;
        for(const row of rows){
          await say(db,row.id,'system','overdue','').catch(error=>{if(!(error instanceof AppError))throw error});
          await tell.notice(db,'admin',row,'case_overdue',row.id);await tell.notice(db,'shop',row,'case_overdue',row.id);await tell.mail(db,row.order_id,['admin_case_overdue','shop_case_overdue'],row.id);
        }
      });
    },
    async list(query:CaseQuery){
      const like=query.q?'%'+normalizeSearch(query.q).replace(/[\\%_]/g,char=>'\\'+char)+'%':null,values=[like,query.seller??null,query.reason??null,query.state??null,query.overdue?true:null,query.from??null,query.to??null];
      const from=`FROM cod_cases c JOIN cod_orders o ON o.order_id=c.order_id WHERE ($1::text IS NULL OR lower(c.code) LIKE $1 OR lower(o.code) LIKE $1 OR lower(o.seller_name) LIKE $1 OR o.seller_id LIKE $1) AND ($2::text IS NULL OR c.seller_id=$2) AND ($3::text IS NULL OR c.reason=$3)
        AND ($4::text IS NULL OR c.state=$4 OR $4='open' AND c.state IN (${open})) AND ($5::boolean IS NULL OR c.overdue AND c.state IN (${open})) AND ($6::date IS NULL OR c.created_at>=($6::date AT TIME ZONE 'Asia/Ho_Chi_Minh')) AND ($7::date IS NULL OR c.created_at<(($7::date+1) AT TIME ZONE 'Asia/Ho_Chi_Minh'))`;
      const total=(await pool.query('SELECT count(*)::int AS n '+from,values)).rows[0].n as number,page=Math.min(query.page,Math.max(1,Math.ceil(total/pageSize)));
      const rows=(await pool.query(`SELECT c.*,o.code AS order_code,o.seller_name ${from} ORDER BY (c.state='needs_admin') DESC,(c.reason=ANY($8) AND c.state IN (${open})) DESC,c.updated_at DESC,c.id LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}`,[...values,seriousReasons])).rows;
      const counts=(await pool.query(`SELECT count(*) FILTER (WHERE state='needs_admin')::int AS "needsAdmin",count(*) FILTER (WHERE state IN (${open}))::int AS open,count(*) FILTER (WHERE overdue AND state IN (${open}))::int AS overdue FROM cod_cases`)).rows[0];
      const shops=(await pool.query(`SELECT o.seller_id AS "sellerId",max(o.seller_name) AS "sellerName",count(DISTINCT o.order_id)::int AS orders,count(c.id)::int AS cases,count(c.id) FILTER (WHERE c.state IN (${open}))::int AS open,count(DISTINCT c.order_id)::int AS "disputedOrders"
        FROM cod_orders o LEFT JOIN cod_cases c ON c.order_id=o.order_id GROUP BY 1 HAVING count(c.id)>0 ORDER BY count(DISTINCT c.order_id)::float/count(DISTINCT o.order_id) DESC,1 LIMIT 100`)).rows;
      return CasePageSchema.parse({cases:rows.map(head),total,page,counts,shops});
    },
    async file(id:string){
      const entry=(await readCases(pool,{id}))[0];
      if(!entry)throw new AppError('case_not_found',404);
      const order=(await readOrder(pool,entry.orderId))!,{recipient}=order;
      // Enough to judge, not enough to visit or call the buyer.
      return CaseFileSchema.parse({case:entry,order:{...order,cases:[],recipient:{name:recipient.name,phone:recipient.phone.replace(/\d(?=(?:\D*\d){3})/g,'•'),email:recipient.email.replace(/^(.).*(@.*)$/,'$1•••$2'),
        address:recipient.ward&&recipient.province?`${recipient.ward.name}, ${recipient.province.name}`:'•••'}}});
    },
    // Who may see a photo: the buyer with the order's link, the order's own shop, and ShowMeOut.
    async photo(id:string,by:{link:string}|{scope:CodScope}|{admin:true}){
      const row=(await pool.query('SELECT p.image,c.order_id,c.seller_id FROM cod_case_photos p JOIN cod_cases c ON c.id=p.case_id WHERE p.id=$1',[id])).rows[0] as Row|undefined;
      const allowed=row&&('admin' in by||('link' in by?(await byLink(by.link))?.order_id===row.order_id:(!by.scope.seller||by.scope.seller===row.seller_id)&&!by.scope.except?.includes(row.seller_id)));
      if(!allowed)throw new AppError('photo_not_found',404);
      return row.image as Buffer;
    },
    async notices(audience:'shop'|'admin',scope:CodScope,limit=50){
      const where=`n.audience=$4 AND ${inScope}`,values=[scope.seller??null,scope.except??null,limit,audience];
      const rows=(await pool.query(`SELECT n.*,o.code AS order_code,o.seller_name,c.code AS case_code FROM notices n JOIN cod_orders o ON o.order_id=n.order_id LEFT JOIN cod_cases c ON c.id=n.case_id WHERE ${where} ORDER BY n.created_at DESC,n.id LIMIT $3`,values)).rows;
      const unread=(await pool.query(`SELECT count(*)::int AS n FROM notices n JOIN cod_orders o ON o.order_id=n.order_id WHERE $3::int IS NOT NULL AND ${where} AND n.read_at IS NULL`,values)).rows[0].n;
      return NoticeListSchema.parse({unread,notices:rows.map(row=>({id:row.id,kind:row.kind,orderId:row.order_id,orderCode:row.order_code,caseId:row.case_id,caseCode:row.case_code,sellerName:row.seller_name,at:iso(row.created_at),read:!!row.read_at}))});
    },
    readNotices:(audience:'shop'|'admin',scope:CodScope)=>pool.query(`UPDATE notices n SET read_at=now() FROM cod_orders o WHERE o.order_id=n.order_id AND n.read_at IS NULL AND n.audience=$3 AND ${inScope}`,[scope.seller??null,scope.except??null,audience]),
  };
}
