import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {csvFor} from '../packages/contracts/shop-demo-data.ts';
import type {SourceItem} from '../packages/contracts/catalog.ts';
import type {shopSources} from './shop-demo-sources.ts';
import {pushCatalog} from './demo-push.ts';

type Sources=Awaited<ReturnType<typeof shopSources>>;
const actions={
  csv:'saigon-street','csv-price':'saigon-street',
  push:'techzone','push-price':'techzone',
  stock:'dailymart',feed:'beauty-house'
} as const;

// Change the retailer's own inventory first. Checkout and the next import use the same revision.
export async function changeSource(shops:Sources,action:keyof typeof actions){
  const store=shops.stores.get(actions[action])!;
  const db=await store.connect();
  try{
    await db.query('BEGIN');
    await db.query('LOCK TABLE snapshots IN SHARE ROW EXCLUSIVE MODE');
    const row=(await db.query('SELECT revision,items FROM snapshots ORDER BY revision DESC LIMIT 1')).rows[0];
    const items=row.items as SourceItem[],first=items[0]!;
    if(action==='stock')first.ton_kho=first.ton_kho==='con_hang'?'tam_het':'con_hang';
    if(action==='feed'||action.endsWith('-price'))first.gia_ban=String(Number(first.gia_ban)+10000);
    if(action!=='csv'&&action!=='push'){
      const revision=Number(row.revision)+1;
      first.revision=revision;
      await db.query('INSERT INTO snapshots(revision,items) VALUES($1,$2)',[revision,JSON.stringify(items)]);
    }
    await db.query('COMMIT');
    return items;
  }catch(error){await db.query('ROLLBACK');throw error}finally{db.release()}
}

export function shopConsole(shops:Sources,root:string,origin:string,imageOrigin:string){
  const terminal=createInterface({input:process.stdin,terminal:false});
  const instructions='Demo > csv | csv-price | push | push-price | stock | feed';
  console.log(instructions);
  let busy=false;
  terminal.on('line',async line=>{
    const action=line.trim() as keyof typeof actions;
    if(!Object.hasOwn(actions,action))return console.log(instructions);
    if(busy)return console.warn('Đang cập nhật, vui lòng chờ.');
    busy=true;
    try{
      const key=action.startsWith('push')?(await readFile(join(root,'push-key.txt'),'utf8')).trim():'';
      if(action.startsWith('push')&&!key)throw Error('Missing push-key.txt');
      const items=await changeSource(shops,action),first=items[0]!;
      console.log(actions[action],first.ten,first.gia_ban,first.ton_kho);
      if(action.startsWith('csv')){
        const partial=action==='csv-price';
        const file=join(root,partial?'saigon-price.csv':'saigon-street.csv');
        await writeFile(file,csvFor(partial?[first]:items));
        console.log(file,new Date().toISOString());
      }
      if(key){
        const response=await pushCatalog(fetch,{origin,key,imageOrigin,items,
          change:action==='push-price'?{variant:first.ma_bien_the,price:Number(first.gia_ban)}:undefined});
        console.log('Push',response.state,response.outcome_code??'');
      }
    }catch(error){console.error('Demo:',error instanceof Error?error.message:'update failed')}
    finally{busy=false}
  });
  return terminal;
}
