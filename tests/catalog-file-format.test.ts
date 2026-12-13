import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileLimits,mapFileRow,parseCsv,templateColumns,toCsv,wholeVnd,FileColumnsSchema} from '../packages/contracts/catalog-file.ts';

const fails=(input:Buffer|string,code:string)=>assert.throws(()=>parseCsv(input),(e:Error)=>e.message===code,code);

test('CSV files are read as RFC 4180 with either separator, BOM, quotes and Vietnamese text',async()=>{
  for(const [text,eol] of [['a;b,c;"d;""e"""','\n'],['a,b;c,"d,""e"""','\r\n']] as const){
    const s=text.startsWith('a;')?';':',';
    const file=parseCsv('﻿'+['x','y','z'].join(s)+eol+text+eol+eol+['Áo','"hai'+eol+'dòng"','Đen'].join(s));
    assert.deepEqual(file.headers,['x','y','z']);
    assert.deepEqual(file.rows.map(r=>r.cells),[['a',s===';'?'b,c':'b;c',`d${s}"e"`],['Áo','hai'+eol+'dòng','Đen']]);
    // The blank line keeps its number, and the break inside quotes does not add one.
    assert.deepEqual(file.rows.map(r=>r.row),[2,4]);
  }
  const template=parseCsv(await readFile('docs/templates/catalog-template.csv'));
  assert.equal(template.rows.length,2);
  for(const r of template.rows)assert.deepEqual(mapFileRow(template.headers,r.cells,templateColumns).errors,[]);
  assert.deepEqual(parseCsv('a,b\n1\n1,2,3\n1,2').errors,[{row:2,code:'wrong_column_count'},{row:3,code:'wrong_column_count'}]);
});

test('file limits and malformed files are refused as a whole',()=>{
  fails('','header_required');fails('\n1,2','header_required');fails('a,b','file_empty');fails('a,b\n','file_empty');
  fails('a,a\n1,2','invalid_header');fails('a,b\n"1,2','malformed_quotes');fails('a,b\n"1"x,2','malformed_quotes');fails('a,b\n1"x,2','malformed_quotes');
  fails(Buffer.from([0x61,0x0a,0xc3,0x28]),'file_encoding');fails(Buffer.from('a,b\n1,2','utf16le'),'file_encoding');
  fails(Array(101).fill(0).map((_,i)=>'c'+i).join(',')+'\n','too_many_columns');
  const rows=(n:number)=>'a,b\n'+'1,2\n'.repeat(n);
  assert.equal(parseCsv(rows(fileLimits.rows)).rows.length,10000);
  fails(rows(fileLimits.rows+1),'too_many_rows');
  fails(Buffer.alloc(fileLimits.bytes+1,0x61),'file_too_large');
  assert.deepEqual(parseCsv('a,b\n'+'x'.repeat(8192)+',2\n1,2').errors,[{row:2,code:'row_too_long'}]);
});

test('prices accept thousands grouping only where no decimal reading is possible',()=>{
  for(const [text,value] of [['0','0'],['150000','150000'],['150.000','150000'],['150,000','150000'],['1.500.000','1500000'],['1,500,000','1500000']])assert.equal(wholeVnd(text!),value);
  for(const text of ['','1.5','150.00','150,00','1.500,00','1,500.00','1.500,000','1500.000','0.500','0150','-1','1 500','150000đ','1e5','1.50.000','٣'])assert.equal(wholeVnd(text),undefined,text);
});

test('each row problem names its field, and a row with an ID keeps it for quarantine',()=>{
  const map=FileColumnsSchema.parse({columns:{ma_san_pham:'SP',ma_bien_the:'SKU',ten:'Tên',gia_ban:'Giá',ton_kho:'Kho',url:'Link',anh:'Ảnh',mau:'Màu'},inStock:'Còn',outOfStock:'Hết'});
  const headers=['SKU','SP','Tên','Giá','Kho','Link','Ảnh','Màu'];
  const good=['v1','p1','Áo','150.000','còn','https://a.example/p','https://a.example/i','Đỏ'];
  const run=(change:Record<number,string>={})=>mapFileRow(headers,good.map((c,i)=>change[i]??c),map);
  assert.deepEqual(run(),{id:'v1',errors:[],item:{ma_san_pham:'p1',ma_bien_the:'v1',ten:'Áo',gia_ban:'150000',tien_te:'VND',ton_kho:'con_hang',
    url:'https://a.example/p',anh:'https://a.example/i',thuoc_tinh:{mau:'Đỏ'}}});
  assert.deepEqual(run({3:'1.5',4:'maybe'}),{id:'v1',errors:[{field:'gia_ban',code:'invalid_price'},{field:'ton_kho',code:'unknown_stock_label'}]});
  assert.deepEqual(run({0:''}),{errors:[{field:'ma_bien_the',code:'missing_value'}]});
  assert.deepEqual(run({5:'http://a.example/p'}).errors,[{field:'url',code:'https_required'}]);
  assert.deepEqual(run({5:'not a link',7:'x'.repeat(41)}).errors.map(e=>e.field).sort(),['mau','url']);
  assert.equal(FileColumnsSchema.safeParse({...map,outOfStock:'CÒN'}).success,false);
});

test('exported cells cannot run as formulas and read back unchanged otherwise',()=>{
  const csv=toCsv([['=1+1','+1','-1','@x','\tx','\rx','a"b','a,b','Áo']]);
  assert.equal(csv,"﻿'=1+1,'+1,'-1,'@x,'\tx,\"'\rx\",\"a\"\"b\",\"a,b\",Áo\r\n");
});
