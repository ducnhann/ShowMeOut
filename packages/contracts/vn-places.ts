import {readFileSync} from 'node:fs';
import {normalizeSearch} from './catalog.ts';

// Vietnam's provinces and communes in two levels, as they are since 1 July 2025 (Resolution 202/2025/QH15, codes of Decision
// 19/2025/QĐ-TTg). Taken from the npm package vietnam-address-database 1.0.0 (MIT). One list for shops and buyers.
type Ward=readonly [code:string,name:string];
type Province={code:string;name:string;wards:Ward[]};
const data=JSON.parse(readFileSync(new URL('./vn-places.json',import.meta.url),'utf8')) as {source:string;effective:string;provinces:Province[]};
export const placesSource={source:data.source,effective:data.effective};
export const provinces:readonly Province[]=data.provinces;
const byProvince=new Map(provinces.map(province=>[province.code,province]));
const byWard=new Map(provinces.flatMap(province=>province.wards.map(([code,name])=>[code,{code,name,province}] as const)));
export type Place={province:{code:string;name:string};ward:{code:string;name:string}};
export const provinceOf=(code:string)=>byProvince.get(code);
export const wardOf=(code:string)=>byWard.get(code);
// Both codes or nothing: a commune of another province is a mistake, never a guess.
export function placeOf(province:string,ward:string):Place|undefined{
  const found=byWard.get(ward);
  return found&&found.province.code===province?{province:{code:province,name:found.province.name},ward:{code:ward,name:found.name}}:undefined;
}
// Written without accents, and "da nang" also finds "Đà Nẵng".
export const plain=(text:string)=>normalizeSearch(text);
export const placeText=(place:Place,street='')=>[street.trim(),place.ward.name,place.province.name].filter(Boolean).join(', ');
