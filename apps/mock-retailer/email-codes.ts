import {createHash,randomInt,timingSafeEqual} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {codTimes} from '../../packages/contracts/cod-orders.ts';
import type {Mail,Mailer} from './mailer.ts';

export const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
export const same=(left:string,right:string)=>timingSafeEqual(Buffer.from(hash(left)),Buffer.from(hash(right)));
export const emailKey=(email:string)=>hash('email:'+email.trim().toLowerCase());
export async function transaction<T>(pool:Pool,work:(db:PoolClient)=>Promise<T>){
  const db=await pool.connect();
  try{await db.query('BEGIN');const result=await work(db);await db.query('COMMIT');return result}
  catch(error){await db.query('ROLLBACK');throw error}
  finally{db.release()}
}
export type EmailCodeResult='sent'|'wait'|'limit'|'failed';
export type EmailCodes=ReturnType<typeof emailCodes>;
// Six digits prove that somebody reads an address. subject: what the proof is for, such as one purchase. The code itself is never stored.
export function emailCodes(pool:Pool,mailer:Mailer){
  return {
    async send(subject:string,email:string,write:(code:string)=>Mail):Promise<EmailCodeResult>{
      const code=String(randomInt(1_000_000)).padStart(6,'0'),key=emailKey(email);
      const made=await transaction(pool,async db=>{
        await db.query("SELECT pg_advisory_xact_lock(hashtextextended('cod:codes',0))");
        await db.query("DELETE FROM email_codes WHERE created_at<now()-interval '1 day'");
        const {recent,tries,address,all}=(await db.query(`SELECT count(*) FILTER (WHERE subject=$1 AND created_at>now()-interval '45 seconds')::int AS recent,count(*) FILTER (WHERE subject=$1 AND created_at>now()-interval '1 hour')::int AS tries,
          count(*) FILTER (WHERE email_hash=$2 AND created_at>now()-interval '1 hour')::int AS address,count(*) FILTER (WHERE created_at>now()-interval '1 hour')::int AS all FROM email_codes`,[subject,key])).rows[0];
        if(tries>=6||address>=8||all>=300)return 'limit' as const;
        if(recent)return 'wait' as const;
        return (await db.query(`INSERT INTO email_codes(subject,email_hash,code_hash,expires_at) VALUES($1,$2,$3,now()+${codTimes.emailCode}*interval '1 millisecond') RETURNING id`,
          [subject,key,hash(subject+':'+code)])).rows[0] as {id:string};
      });
      if(typeof made==='string')return made;
      try{await mailer(write(code));return 'sent'}
      catch(error){
        console.error('[mail] code not sent:',error instanceof Error?error.name:'unknown');
        await pool.query('DELETE FROM email_codes WHERE id=$1',[made.id]);
        return 'failed';
      }
    },
    // Only the newest code counts, once, for five guesses. A wrong guess has to be stored, so this never throws for one.
    async check(db:PoolClient,subject:string,email:string,code:string){
      const row=(await db.query('SELECT id,code_hash,email_hash,attempts,expires_at>now() AS live FROM email_codes WHERE subject=$1 ORDER BY created_at DESC LIMIT 1 FOR UPDATE',[subject])).rows[0];
      if(!row||!row.live||row.attempts>=5||row.email_hash!==emailKey(email))return 'expired' as const;
      if(same(row.code_hash,hash(subject+':'+code))){await db.query('UPDATE email_codes SET expires_at=now() WHERE id=$1',[row.id]);return 'right' as const}
      await db.query('UPDATE email_codes SET attempts=attempts+1 WHERE id=$1',[row.id]);
      return row.attempts===4?'expired' as const:'wrong' as const;
    },
    waiting:async(db:Pool|PoolClient,subject:string,email:string)=>Boolean((await db.query(
      'SELECT 1 FROM (SELECT * FROM email_codes WHERE subject=$1 ORDER BY created_at DESC LIMIT 1) c WHERE expires_at>now() AND attempts<5 AND email_hash=$2',[subject,emailKey(email)])).rowCount),
  };
}
