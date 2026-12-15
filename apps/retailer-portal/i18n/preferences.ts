import {formatMoney} from '../../../packages/contracts/buyer-locale.ts';
import {AsyncLocalStorage} from 'node:async_hooks';
import {en} from './en.ts';
import {vi} from './vi.ts';

export const languages=['vi','en'] as const;
export const themes=['auto','light','dark'] as const;
type Preferences={language:typeof languages[number];theme:typeof themes[number]};
const context=new AsyncLocalStorage<Preferences>();
export const language=()=>context.getStore()?.language??'vi';
export const theme=()=>context.getStore()?.theme??'auto';
export const messages=()=>language()==='en'?en:vi;
export const ui=()=>messages().ui;

// Scope the selection to this request, including asynchronous API calls and error pages.
export function withPreferences<T>(cookie:string|undefined,render:()=>T){
  const pairs=cookie?.split(';').map(s=>s.trim())??[];
  return context.run({
    language:languages.find(value=>pairs.includes('__Host-portal-language='+value))??'vi',
    theme:themes.find(value=>pairs.includes('__Host-portal-theme='+value))??'auto'
  },render);
}

export const common=()=>messages().common;
export const sourceState=(state:string)=>Object.hasOwn(common(),state)?common()[state as keyof ReturnType<typeof common>]:state;

export const vnd=(amount:number)=>formatMoney(amount,'VND',language());
export function portalTime(value:string){
  const instant=new Date(value);
  if(!Number.isFinite(instant.getTime()))return value;
  return instant.toLocaleString(language()==='vi'?'vi-VN':'en-GB',{
    timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit',year:'numeric'
  })+' UTC+7';
}
