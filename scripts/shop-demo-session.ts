import path from 'node:path';
import {mkdir,readFile,writeFile,rename,lstat} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createInterface} from 'node:readline/promises';
import {profiles} from '../packages/contracts/shop-demo-data.ts';

export function shopArgs(args:string[]){
  const [action,...values]=args.filter(x=>x!=='--');
  if(action==='ready'&&!values.length)return {mode:'ready',reset:false};
  const mode=values[0];
  if((action==='reset'||action==='onboard')&&values.length===1&&mode&&
    (mode==='all'||profiles.some(p=>p.code===mode)||action==='reset'&&mode==='ready'))return {mode,reset:action==='reset'};
  throw Error('Use demo:shops:onboard -- all | '+profiles.map(p=>p.code).join(' | '));
}

export async function selectSession(args:string[],env:NodeJS.ProcessEnv){
  const {mode,reset}=shopArgs(args);
  if(env.APP_ENVIRONMENT!=='demo'||env.LIVE_FRESH==='1'||env.LIVE_RESET==='1')throw Error('Requires persistent demo mode');
  const base=path.resolve('.cache','demo-shops',mode);
  for(const dir of [path.resolve('.cache'),path.dirname(base),base]){
    await mkdir(dir,{recursive:true});
    if((await lstat(dir)).isSymbolicLink())throw Error('Refusing a linked demo directory');
  }
  const file=path.join(base,'current');
  let id=await readFile(file,'utf8').catch(err=>{if(err.code!=='ENOENT')throw err;return ''});
  if(id&&!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id))throw Error('Invalid demo session');
  if(reset){
    if(!id)throw Error('No session to reset');
    if(await lstat(path.join(base,id,'postgres','postmaster.pid')).then(()=>true,e=>{if(e.code!=='ENOENT')throw e;return false}))throw Error('Stop the demo before resetting');
    const prompt=createInterface({input:process.stdin,output:process.stdout});
    try{
      if(await prompt.question('Nhập '+mode+' để bắt đầu phiên mới, giữ bản cũ trên đĩa: ')!==mode)return false;
    }finally{prompt.close()}
    const next=randomUUID(),tmp=path.join(base,next+'.tmp');
    await writeFile(tmp,next,{flag:'wx'});
    await rename(tmp,file);
    console.log('Đã chọn phiên mới cho '+mode);
    return false;
  }
  if(!id){id=randomUUID();await writeFile(file,id,{flag:'wx'})}
  const root=path.join(base,id);
  await mkdir(root,{recursive:true});
  if((await lstat(root)).isSymbolicLink())throw Error('Refusing a linked demo directory');
  for(const key of ['AUTH_SUPER_ADMIN_SUBJECTS','PORTAL_ORIGIN','PORTAL_CLIENT_ID','PORTAL_CLIENT_SECRET','RETAILER_HOSTED_ORIGIN','UCP_PLATFORM_PROFILE_URL'])
    if(!env[key]?.trim())throw Error('Missing '+key);
  if(env.UCP_COMMERCE_DEMO!=='enabled')throw Error('Enable UCP_COMMERCE_DEMO');
  Object.assign(env,{TENANT_ID:id,LIVE_EMPTY_CATALOG:'1',LIVE_DATA_DIR:root,CLIENT_JOURNAL_PATH:path.join(root,'buyer.sqlite'),SHOP_DEMO_MODE:mode});
  delete env.CATALOG_SOURCE_ORIGIN;
  delete env.CATALOG_SOURCE_TOKEN;
  return mode;
}
