import {z} from 'zod';
import {AppError} from './errors.ts';
import {mapItem,SourceItemSchema,type SourceItem} from './catalog.ts';

// CSV catalogs (P1-06). Pure functions: nothing here reads a database or decides what is imported.
export const fileLimits={bytes:10*1024*1024,rows:10000,columns:100,rowBytes:8192} as const;
const required=['ma_san_pham','ma_bien_the','ten','gia_ban','ton_kho','anh'] as const;
const optional=['url','ten_san_pham','danh_muc','kich_co','mau'] as const;
export const fileFields=[...required,...optional] as const;
export type FileField=typeof fileFields[number];
const header=z.string().min(1).max(200),label=z.string().trim().min(1).max(80);
export const FileColumnsSchema=z.strictObject({
  columns:z.strictObject({...Object.fromEntries(required.map(f=>[f,header])) as Record<typeof required[number],typeof header>,
    ...Object.fromEntries(optional.map(f=>[f,header.optional()])) as Record<typeof optional[number],z.ZodOptional<typeof header>>}),
  inStock:label,outOfStock:label
}).refine(m=>m.inStock.toLowerCase()!==m.outOfStock.toLowerCase(),'Stock labels must differ');
export type FileColumns=z.infer<typeof FileColumnsSchema>;
export const templateColumns:FileColumns={columns:Object.fromEntries(fileFields.map(f=>[f,f])) as Record<FileField,string>,inStock:'con_hang',outOfStock:'tam_het'};

export type FileError={row:number;field?:string;code:string};
// row: the spreadsheet's own row number, the header being row 1. Quoted line breaks do not shift it.
export type ParsedFile={headers:string[];rows:{row:number;cells:string[]}[];errors:FileError[]};

export function parseCsv(input:Buffer|string):ParsedFile{
  let text:string;
  if(Buffer.byteLength(input)>fileLimits.bytes)throw new AppError('file_too_large',413);
  try{text=typeof input==='string'?input:new TextDecoder('utf-8',{fatal:true}).decode(input)}catch{throw new AppError('file_encoding')}
  if(text.charCodeAt(0)===0xfeff)text=text.slice(1);
  if(/[\0\p{Surrogate}]/u.test(text))throw new AppError('file_encoding');
  const delimiter=detect(text);
  const result:ParsedFile={headers:[],rows:[],errors:[]};
  let cells:string[]=[],cell='',quoted=false,closed=false,start=0,row=0;
  const endRow=(end:number)=>{
    cells.push(cell);cell='';closed=false;
    const raw=text.slice(start,end);
    row++;
    if(row===1){
      const names=cells.map(c=>c.trim()),named=names.filter(Boolean);
      if(!named.length)throw new AppError('header_required');
      if(names.length>fileLimits.columns)throw new AppError('too_many_columns');
      if(named.some(n=>n.length>200)||new Set(named).size!==named.length)throw new AppError('invalid_header');
      result.headers=names;
    }else if(cells.some(c=>c.trim())){
      // A spreadsheet saves formatted empty rows as separators only. Every other row counts, including a malformed one, so the limit matches what the person sees in the file.
      if(result.rows.length+result.errors.length>=fileLimits.rows)throw new AppError('too_many_rows');
      if(Buffer.byteLength(raw)>fileLimits.rowBytes)result.errors.push({row,code:'row_too_long'});
      else if(cells.length!==result.headers.length)result.errors.push({row,code:'wrong_column_count'});
      else result.rows.push({row,cells:cells.map(c=>c.trim())});
    }
    cells=[];
  };
  for(let i=0;i<text.length;i++){
    const ch=text[i]!;
    if(quoted){
      if(ch!=='"')cell+=ch;
      else if(text[i+1]==='"'){cell+='"';i++}
      else{quoted=false;closed=true}
    }else if(ch==='"'){
      if(cell||closed)throw new AppError('malformed_quotes');
      quoted=true;
    }else if(ch===delimiter){
      cells.push(cell);cell='';closed=false;
      if(cells.length>fileLimits.columns)throw new AppError('too_many_columns');
    }else if(ch==='\n'||ch==='\r'){
      endRow(i);
      if(ch==='\r'&&text[i+1]==='\n')i++;
      start=i+1;
    }else if(closed)throw new AppError('malformed_quotes');
    else cell+=ch;
  }
  if(quoted)throw new AppError('malformed_quotes');
  if(start<text.length)endRow(text.length);
  if(!result.headers.length)throw new AppError('header_required');
  if(!result.rows.length&&!result.errors.length)throw new AppError('file_empty');
  return result;
}
function detect(text:string){
  let commas=0,semicolons=0,quoted=false;
  for(const ch of text){
    if(ch==='"')quoted=!quoted;
    else if(quoted)continue;
    else if(ch==='\n'||ch==='\r')break;
    else if(ch===',')commas++;
    else if(ch===';')semicolons++;
  }
  return semicolons>commas?';':',';
}

// Whole VND only. A separator is accepted when it can only be thousands grouping: 150.000 and 1,500,000, never 1.5, 150,00 or 1.500,00.
export function wholeVnd(text:string){
  if(/^(0|[1-9]\d{0,14})$/.test(text))return text;
  if(/^[1-9]\d{0,2}(\.\d{3}){1,4}$/.test(text)||/^[1-9]\d{0,2}(,\d{3}){1,4}$/.test(text))return text.replace(/[.,]/g,'');
  return undefined;
}

export type FileRow=Omit<SourceItem,'revision'>;
// Every problem of the row is reported, each with the field to fix.
export function mapFileRow(headers:string[],cells:string[],map:FileColumns):{id?:string;item?:FileRow;errors:{field:string;code:string}[]}{
  const value=(field:FileField)=>{const name=map.columns[field];return name===undefined?'':cells[headers.indexOf(name)]??''};
  const errors:{field:string;code:string}[]=[];
  const found=SourceItemSchema.shape.ma_bien_the.safeParse(value('ma_bien_the'));
  const price=wholeVnd(value('gia_ban')),stock=value('ton_kho').toLowerCase();
  const ton_kho=stock===map.inStock.toLowerCase()?'con_hang':stock===map.outOfStock.toLowerCase()?'tam_het':undefined;
  if(value('gia_ban')&&price===undefined)errors.push({field:'gia_ban',code:'invalid_price'});
  if(value('ton_kho')&&!ton_kho)errors.push({field:'ton_kho',code:'unknown_stock_label'});
  for(const field of required)if(!value(field))errors.push({field,code:'missing_value'});
  const options={...(value('kich_co')?{kich_co:value('kich_co')}:{}),...(value('mau')?{mau:value('mau')}:{})};
  const row={ma_san_pham:value('ma_san_pham'),ma_bien_the:value('ma_bien_the'),ten:value('ten'),gia_ban:price??'0',tien_te:'VND' as const,
    ...Object.fromEntries(['rating','review_count','rating_updated_at'].filter(key=>headers.includes(key)).map(key=>[key,cells[headers.indexOf(key)]])),
    ton_kho:ton_kho??'tam_het' as const,anh:value('anh'),...(value('url')?{url:value('url')}:{}),
    ...(value('ten_san_pham')?{ten_san_pham:value('ten_san_pham')}:{}),...(value('danh_muc')?{danh_muc:value('danh_muc')}:{}),
    ...(Object.keys(options).length?{thuoc_tinh:options}:{})};
  return checked(row,found.success?found.data:undefined,errors);
}
// A row of a JSON feed already uses the contract's own fields (docs/RETAILER_CONTRACT.md). Its revision is not used: the feed is dated as a whole.
export function mapJsonRow(input:unknown):ReturnType<typeof mapFileRow>{
  const row=input&&typeof input==='object'&&!Array.isArray(input)?input as Record<string,unknown>:{};
  const found=SourceItemSchema.shape.ma_bien_the.safeParse(row.ma_bien_the);
  return checked(row,found.success?found.data:undefined,[...required,'tien_te'].filter(field=>row[field]===undefined).map(field=>({field,code:'missing_value'})));
}
function checked(row:Record<string,unknown>,id:string|undefined,errors:{field:string;code:string}[]):ReturnType<typeof mapFileRow>{
  const parsed=SourceItemSchema.safeParse({...row,revision:0});
  if(!parsed.success)for(const issue of parsed.error.issues){
    const field=String(issue.path.at(-1)??'');
    if(!errors.some(e=>e.field===field))errors.push({field,code:'invalid_value'});
  }else try{mapItem(parsed.data)}catch{
    // The schema accepts http links. Only HTTPS without credentials can be shown to shoppers.
    for(const field of ['url','anh'] as const){const address=parsed.data[field],u=address===undefined?undefined:URL.parse(address);if(address!==undefined&&(u?.protocol!=='https:'||u.username||u.password))errors.push({field,code:'https_required'})}
    if(wholeVnd(parsed.data.gia_ban)!==parsed.data.gia_ban)errors.push({field:'gia_ban',code:'invalid_price'});
    if(!errors.length)errors.push({field:'',code:'invalid_value'});
  }
  const {revision:_,...item}=parsed.success?parsed.data:{revision:0} as SourceItem;
  return {...(id!==undefined?{id}:{}),...(errors.length?{}:{item:item as FileRow}),errors};
}

// A cell that a spreadsheet would run as a formula is prefixed, then quoted as usual.
export function toCsv(rows:(string|number|undefined)[][]){
  return '﻿'+rows.map(row=>row.map(value=>{
    let text=String(value??'');
    if(/^[=+\-@\t\r]/.test(text))text="'"+text;
    return /[",;\r\n]/.test(text)?'"'+text.replaceAll('"','""')+'"':text;
  }).join(',')).join('\r\n')+'\r\n';
}
