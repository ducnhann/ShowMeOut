import {fileFields,toCsv} from '../packages/contracts/catalog-file.ts';
import {writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

// Synthetic products for the demo shops. Each connection method gets the same list under its own codes, so one search finds the
// product in every shop. The pictures are the repository's own photographs, served by the demo retailer.
type Product={code:string;name:string;category:string;price:number;image:string;colour:string;sizes:string[]};
const products:Product[]=[
  {code:'ao-polo',name:'Áo polo cotton',category:'Áo thun',price:259000,image:'polo-01-blue',colour:'Xanh dương',sizes:['M','L']},
  {code:'ao-so-mi',name:'Áo sơ mi trắng',category:'Áo sơ mi',price:329000,image:'shirt-02-white',colour:'Trắng',sizes:['M','L']},
  {code:'ao-hoodie',name:'Áo hoodie nỉ',category:'Áo khoác',price:419000,image:'hoodie-02-black',colour:'Đen',sizes:['M','L']},
  {code:'ao-khoac-jean',name:'Áo khoác jean',category:'Áo khoác',price:549000,image:'jacket-02-denim-blue',colour:'Xanh denim',sizes:['M','L']},
  {code:'giay-the-thao',name:'Giày thể thao',category:'Giày',price:690000,image:'shoes-01-white',colour:'Trắng',sizes:['40','41','42']},
  {code:'tui-da',name:'Túi da đeo chéo',category:'Túi',price:459000,image:'bag-01-brown',colour:'Nâu',sizes:['Một cỡ']},
];
export function demoProducts(shop:string,imageOrigin:string){
  const origin=new URL(imageOrigin).origin;
  if(!origin.startsWith('https://')||!/^[a-z]{2,10}$/.test(shop))throw new Error('An HTTPS origin and a short shop code are required');
  return products.map((p,n)=>({...p,code:shop+'-'+p.code,image:`${origin}/assets/${p.image}.jpg`,
    // One size is sold out, so stock shows as well.
    variants:p.sizes.map((size,i)=>({sku:`${shop}-${p.code}-${size==='Một cỡ'?'1':size}`,size,quantity:n===4&&i===0?0:5+n}))}));
}
// Rows of the Portal's CSV template. The Push client sends the same rows as JSON.
export function demoRows(shop:string,imageOrigin:string){
  return demoProducts(shop,imageOrigin).flatMap(p=>p.variants.map(v=>({ma_san_pham:p.code,ma_bien_the:v.sku,ten:`${p.name} ${v.size} ${p.colour}`,gia_ban:String(p.price),
    ton_kho:v.quantity?'con_hang':'tam_het',url:'https://shop.example/'+p.code,anh:p.image,ten_san_pham:p.name,danh_muc:p.category,kich_co:v.size,mau:p.colour})));
}
export const demoCsv=(imageOrigin:string)=>toCsv([[...fileFields],...demoRows('csv',imageOrigin).map(row=>fileFields.map(f=>row[f]))]);
// The same list as a scheduled feed's whole catalog. The time is when the file was made, as a shop's export would state it.
export function demoFeed(imageOrigin:string,now=new Date()){
  const items=demoRows('feed',imageOrigin).map(({ten_san_pham,danh_muc,kich_co,mau,...row})=>({...row,tien_te:'VND',ten_san_pham,danh_muc,thuoc_tinh:{kich_co,mau}}));
  return JSON.stringify({observed_at:now.toISOString(),total:items.length,items})+'\n';
}

// node --import tsx scripts/demo-catalog.ts https://<retailer name> demo-shop.csv
// node --import tsx scripts/demo-catalog.ts https://<retailer name> demo-feed.json json      ("-" prints it)
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [origin,file,format='csv']=process.argv.slice(2);
  if(!origin||!file||!['csv','json'].includes(format))throw new Error('Use: demo-catalog.ts https://<retailer name> <file> [json]');
  // Written here, not through the shell: older PowerShell versions would change the encoding.
  const text=format==='json'?demoFeed(origin):demoCsv(origin);
  if(file==='-')process.stdout.write(text);else await writeFile(file,text);
}
