import {demoRating} from './demo-rating.ts';
import type {Audience,Occasion,Season} from './taxonomy.ts';
import type {SourceItem} from './catalog.ts';
import type {DemoShop} from './demo-shops.ts';

// HeyCupie sells on its own website (apps/heycupie). The website and ShowMeOut both read these products from the shop's own database,
// so every link below opens the page of that exact product, colour and size.
export const heycupieOrigin='https://heycupie.cv';
export const heycupieCode='heycupie';
// One flat fee, waived from this order value.
export const shipping={fee:30000,freeFrom:500000};
type Colour={name:string;photo:string;out?:string[]};
type Product={id:string;name:string;category:string;price:number;sizes:string[];colours:Colour[];type:string;occasions:Occasion[];season:Season;audience:Audience;material:string;fit:string;text:string};

const products:Product[]=[
  {id:'cardigan-len',name:'Áo cardigan len vặn thừng',category:'Áo len',price:520000,sizes:['S','M','L'],type:'cardigan',occasions:['winter','work','everyday'],season:'cold',audience:'women',material:'Len pha',fit:'Dáng vừa',
    text:'Cardigan dệt vặn thừng, mở cúc phía trước. Mặc ngoài áo thun hay đầm đều được, đủ ấm cho phòng lạnh và chiều gió.',
    colours:[{name:'Xám',photo:'cardigan-01-grey'},{name:'Kem',photo:'cardigan-01-cream',out:['S']}]},
  {id:'ao-len-tron',name:'Áo len dệt trơn',category:'Áo len',price:459000,sizes:['S','M','L','XL'],type:'sweater',occasions:['winter','everyday'],season:'cold',audience:'unisex',material:'Len pha',fit:'Dáng vừa',
    text:'Áo len dệt trơn, bo tay và bo gấu. Mỗi màu có kiểu cổ hơi khác nhau, xem ảnh của màu bạn chọn.',
    colours:[{name:'Kem',photo:'sweater-01-cream'},{name:'Đỏ đô',photo:'sweater-01-burgundy'},{name:'Xanh navy',photo:'sweater-01-navy',out:['XL']}]},
  {id:'hoodie-khoa-keo',name:'Áo hoodie khóa kéo',category:'Áo khoác',price:389000,sizes:['S','M','L'],type:'hoodie',occasions:['everyday','travel','winter'],season:'cold',audience:'unisex',material:'Nỉ cotton',fit:'Dáng vừa',
    text:'Hoodie khóa kéo, mặc vào cởi ra nhanh. Có mũ và hai túi trước.',
    colours:[{name:'Xám',photo:'hoodie-03-grey'},{name:'Xanh navy',photo:'hoodie-03-navy'}]},
  {id:'ao-khoac-da',name:'Áo khoác dạ cổ lông',category:'Áo khoác',price:890000,sizes:['M','L'],type:'coat',occasions:['winter','work','party','travel'],season:'cold',audience:'women',material:'Dạ pha',fit:'Dáng dài',
    text:'Áo khoác dạ dài qua gối, hai hàng cúc, cổ lông nhân tạo. Dành cho những ngày lạnh nhất.',
    colours:[{name:'Nâu camel',photo:'coat-01-camel'},{name:'Đen',photo:'coat-01-black',out:['L']}]},
  {id:'chan-vay-xep-ly',name:'Chân váy xếp ly',category:'Váy',price:329000,sizes:['S','M'],type:'skirt',occasions:['work','party'],season:'mild',audience:'women',material:'Vải pha',fit:'Xếp ly',
    text:'Chân váy xếp ly dáng midi, cạp cao. Đi cùng áo len hoặc sơ mi.',
    colours:[{name:'Đen',photo:'skirt-03-black'},{name:'Be',photo:'skirt-03-beige'}]},
  {id:'dam-om',name:'Đầm ôm dáng midi',category:'Váy',price:449000,sizes:['S','M','L'],type:'dress',occasions:['party','work'],season:'mild',audience:'women',material:'Vải co giãn',fit:'Dáng ôm',
    text:'Đầm ôm dáng midi, cổ vuông. Khoác thêm cardigan là đủ ấm khi trời trở lạnh.',
    colours:[{name:'Đỏ đô',photo:'dress-03-burgundy'},{name:'Đen',photo:'dress-03-black'}]},
  {id:'mu-len',name:'Mũ len gập vành',category:'Phụ kiện',price:99000,sizes:['F'],type:'beanie',occasions:['winter','everyday'],season:'cold',audience:'unisex',material:'Len pha',fit:'Co giãn',
    text:'Mũ len dệt gân, gập vành, ôm đầu vừa phải. Một cỡ cho hầu hết mọi người.',
    colours:[{name:'Đỏ đô',photo:'cap-04-burgundy'},{name:'Kem',photo:'cap-04-cream'},{name:'Đen',photo:'cap-04-black'}]},
  {id:'khan-len',name:'Khăn len bản to',category:'Phụ kiện',price:159000,sizes:['F'],type:'scarf',occasions:['winter','everyday','travel'],season:'cold',audience:'unisex',material:'Len pha',fit:'Bản to',
    text:'Khăn len bản to, quàng hai vòng vẫn dư. Trùm lên vai cũng ấm.',
    colours:[{name:'Xám',photo:'scarf-02-grey'},{name:'Be',photo:'scarf-02-beige'},{name:'Đỏ',photo:'scarf-01-red',out:['F']}]},
  {id:'gang-tay-len',name:'Găng tay len',category:'Phụ kiện',price:119000,sizes:['F'],type:'gloves',occasions:['winter','travel'],season:'cold',audience:'unisex',material:'Len dệt kim',fit:'Co giãn',
    text:'Găng tay len dệt kim, bo cổ tay dài để gió không lùa.',
    colours:[{name:'Đen',photo:'gloves-01-black'},{name:'Xám',photo:'gloves-01-grey'}]},
  {id:'tat-co-cao',name:'Tất cổ cao',category:'Tất',price:59000,sizes:['F'],type:'crew-socks',occasions:['everyday','winter','sport'],season:'cold',audience:'unisex',material:'Cotton',fit:'Cổ cao',
    text:'Tất cotton cổ cao, đệm dày ở gót và mũi chân.',
    colours:[{name:'Xám',photo:'socks-04-grey'},{name:'Xanh navy',photo:'socks-04-navy'}]},
  {id:'tui-deo-cheo',name:'Túi đeo chéo mini',category:'Phụ kiện',price:279000,sizes:['F'],type:'crossbody',occasions:['party','everyday'],season:'all',audience:'women',material:'Da tổng hợp',fit:'Mini',
    text:'Túi đeo chéo nhỏ, vừa điện thoại, ví và chìa khóa.',
    colours:[{name:'Hồng',photo:'bag-05-pink'},{name:'Nâu',photo:'bag-05-tan'}]},
];
// What a colour or a size looks like in an address: "Đỏ đô" is do-do.
export const slug=(value:string)=>value.normalize('NFD').replace(/\p{M}/gu,'').replace(/[đĐ]/g,'d').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
export const productPath=(id:string,colour?:string,size?:string)=>{
  const query=new URLSearchParams({...(colour?{color:slug(colour)}:{}),...(size?{size:slug(size)}:{})}).toString();
  return '/products/'+encodeURIComponent(id)+(query?'?'+query:'');
};

export const heycupieShop=(origin=heycupieOrigin):DemoShop=>({code:heycupieCode,name:'HeyCupie',formerly:'dalat-knit',items:revision=>products.flatMap(p=>p.colours.flatMap(colour=>p.sizes.map((size):SourceItem=>({
  ma_san_pham:p.id,ma_bien_the:[p.id,slug(colour.name),slug(size)].join('-'),ten:[p.name,colour.name,...(size==='F'?[]:[size])].join(' '),ten_san_pham:p.name,
  gia_ban:String(p.price),tien_te:'VND',ton_kho:colour.out?.includes(size)?'tam_het':'con_hang',url:origin+productPath(p.id,colour.name,size),anh:origin+'/images/'+colour.photo+'.jpg',
  ...demoRating(heycupieCode,p.id),revision,danh_muc:p.category,thuoc_tinh:{mau:colour.name,kich_co:size},
  dac_diem:{loai:p.type,dip:p.occasions,mua:p.season,doi_tuong:p.audience,chat_lieu:p.material,dang:p.fit,mo_ta:p.text},
  giao_hang:{phi:String(shipping.fee),ngay_toi_thieu:2,ngay_toi_da:4}}))))});
