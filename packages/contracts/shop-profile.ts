import {z} from 'zod';
import {normalizeSearch} from './catalog.ts';
import {websiteHost} from './readiness.ts';

// What a new shop writes about itself. The Portal's form and the API read the same rules. See docs/PORTAL_ONBOARDING.md.
export const industries=['fashion','shoes','bags','cosmetics','sports','home','electronics','mother_baby','books','food','other','alcohol','tobacco','medicine','weapons','adult'] as const;
// Allowed to register. ShowMeOut looks at each case.
export const restrictedIndustries:readonly string[]=['alcohol','tobacco','medicine','weapons','adult'];
// Where a buyer finishes an order: in ShowMeOut's cart, or on the product's page on the shop's own website. See ADR 0013.
export const orderModes=['showmeout','website'] as const;
export type OrderMode=typeof orderModes[number];
export const shopSizes=['under_1000','under_10000','over_10000'] as const;

// A public https address, written with or without its scheme. Only the host is kept. It is never requested.
export const WebsiteSchema=z.string().trim().max(500).transform((value,ctx)=>{
  try{
    const url=new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value)?value:'https://'+value),host=websiteHost(url.hostname.replace(/\.$/,''));
    if(url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+(?=[a-z0-9-]*[a-z])[a-z0-9-]{2,63}$/.test(host)&&
      !/\.(local|localhost|internal|test|invalid|lan|home\.arpa)$/.test(host)&&
      // "com.vn" is where shops are, not a shop.
      !/^(com|net|org|edu|gov|co|ac)\.[a-z]{2}$/.test(host)&&host.length<=253)return host;
  }catch{/* not an address */}
  ctx.addIssue({code:'custom',message:'website_invalid'});
  return z.NEVER;
});
export const ShopCodeSchema=z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{2,39}$/);
const registration={shopCode:ShopCodeSchema.optional(),shopName:z.string().trim().min(2).max(120),contactName:z.string().trim().min(2).max(100),email:z.string().trim().email().max(254),
  phone:z.string().trim().regex(/^\+?[0-9 .()-]{7,20}$/),orderMode:z.enum(orderModes),website:WebsiteSchema.optional(),industry:z.enum(industries),catalogSize:z.enum(shopSizes).optional(),
  taxCode:z.string().trim().regex(/^[0-9]{10}(-?[0-9]{3})?$/).optional()};
// Only a shop that sells on its own website must have one.
const hasWebsite=(form:{orderMode?:OrderMode;website?:string})=>form.orderMode!=='website'||!!form.website,websiteMissing={message:'website_required',path:['website']};
export const RegistrationFormSchema=z.strictObject({...registration,acceptTerms:z.literal('on')}).refine(hasWebsite,websiteMissing);
// Programs that registered shops before the form asked for more still may.
export const ShopRegistrationSchema=z.strictObject({...registration,orderMode:registration.orderMode.default('showmeout'),industry:registration.industry.optional(),acceptTerms:z.literal(true)}).refine(hasWebsite,websiteMissing);
export const registrationFields=Object.keys(RegistrationFormSchema.shape) as (keyof typeof RegistrationFormSchema.shape)[];

export const shopCodeFrom=(name:string)=>{
  const code=normalizeSearch(name).replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,36).replace(/-+$/,'');
  return code.length>=3?code:('shop-'+code).replace(/-$/,'');
};
export const numberedCode=(code:string,n:number)=>code.slice(0,40-String(n).length-1).replace(/-+$/,'')+'-'+n;

// Terms for shops, apart from the shoppers' terms in platform-policy.ts. Changing the text means a new version, which every shop accepts again.
export const shopTermsVersion='2026-12-14';
export const shopTerms:{title:string;text:string}[]=[
  {title:'Dự án trình diễn',text:'ShowMeOut là đồ án đại học. Không có thanh toán thật và không giao hàng thật.'},
  {title:'Dữ liệu sản phẩm',text:'Shop cho phép ShowMeOut lưu và hiển thị tên, ảnh, giá, tình trạng và đường dẫn sản phẩm cho trợ lý AI và người mua qua các kênh đã bật.'},
  {title:'Tính chính xác',text:'Shop chịu trách nhiệm về nội dung, giá, tình trạng hàng và quyền dùng hình ảnh. Giá quá cũ sẽ bị ẩn.'},
  {title:'Sản phẩm bị hạn chế',text:'Shop không đăng hàng bị pháp luật cấm. ShowMeOut có thể từ chối, ẩn hoặc gỡ sản phẩm và nêu lý do.'},
  {title:'Giới hạn của AI',text:'Trợ lý AI có thể diễn đạt sai. Trang của shop là nguồn cuối cùng về giá và điều kiện bán.'},
  {title:'Dừng bất kỳ lúc nào',text:'Shop có thể tạm dừng hiển thị. Nội dung trợ lý đã trả lời trước đó không thu hồi được.'},
  {title:'Thông tin liên hệ',text:'Tên, email và số điện thoại chỉ dùng để xét duyệt và liên hệ về shop.'}
];
