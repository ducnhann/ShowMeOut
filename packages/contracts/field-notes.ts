// One script for the Portal and the web agent. The browser still decides which box is wrong; this says so in our own words and look
// instead of the browser's grey bubble. It is served as a file, so a page that shows it needs `script-src 'self'`.
export const fieldNotesScript=String.raw`(()=>{
const vi=document.documentElement.lang!=='en',say=(en,vn)=>vi?vn:en;
const style=document.createElement('style');
style.textContent='.field-note{position:fixed;inset:auto;margin:0;z-index:99;box-sizing:border-box;width:max-content;max-width:min(340px,calc(100vw - 24px));padding:13px 16px 13px 52px;border:1px solid light-dark(#f0b9a8,#8a4a3a);border-radius:16px;overflow:visible;background:light-dark(#fff,#2b211e);color:light-dark(#33211c,#fbe9e3);font:600 15px/1.45 system-ui,sans-serif;text-align:left;box-shadow:0 18px 44px rgba(20,30,24,.24);pointer-events:none}'+
 '.field-note::before{content:"!";position:absolute;left:14px;top:12px;width:26px;height:26px;border-radius:50%;background:#e2502f;color:#fff;font:800 16px/26px system-ui,sans-serif;text-align:center}'+
 '.field-note::after{content:"";position:absolute;left:var(--tip,24px);top:-7px;width:12px;height:12px;background:inherit;border:solid light-dark(#f0b9a8,#8a4a3a);border-width:1px 0 0 1px;transform:rotate(45deg)}.field-note.over::after{top:auto;bottom:-7px;transform:rotate(225deg)}'+
 '.field-note small{display:block;margin-top:2px;font-weight:500;font-size:13px;opacity:.8}'+
 '[data-field-wrong]{border-color:#e2502f!important;outline:3px solid rgba(226,80,47,.28)!important;outline-offset:1px}'+
 '@media(prefers-reduced-motion:no-preference){.field-note{animation:field-note .26s cubic-bezier(.23,1,.32,1)}@keyframes field-note{from{opacity:0;transform:translateY(-8px) scale(.96)}}}';
document.head.append(style);
const number=text=>Number(text).toLocaleString(vi?'vi-VN':'en-US');
function wording(field){
 const v=field.validity,kind=field.type;
 if(v.customError)return field.validationMessage;
 if(v.valueMissing){
  if(kind==='checkbox')return say('Tick this box to continue.','Bạn đánh dấu ô này để tiếp tục nhé.');
  if(kind==='radio'||field.tagName==='SELECT')return say('Choose one option.','Bạn chọn một mục nhé.');
  if(kind==='file')return say('Choose a file.','Bạn chọn một tệp nhé.');
  return say('This box is still empty.','Ô này còn trống, bạn điền giúp nhé.');
 }
 if(field.title&&(v.patternMismatch||v.typeMismatch))return field.title;
 if(v.typeMismatch&&kind==='email')return say('Enter a full email address, such as name@example.com.','Email chưa đúng, ví dụ: ten@example.com.');
 if(v.typeMismatch&&kind==='url')return say('Enter a full web address, such as https://example.com.','Địa chỉ web chưa đúng, ví dụ: https://example.com.');
 if(v.tooShort)return say('Enter at least '+field.minLength+' characters.','Bạn nhập ít nhất '+field.minLength+' ký tự nhé.');
 if(v.tooLong)return say('Enter at most '+field.maxLength+' characters.','Bạn nhập tối đa '+field.maxLength+' ký tự nhé.');
 if(kind==='number'){
  if(v.badInput)return say('Enter a number.','Bạn nhập một số nhé.');
  if(v.stepMismatch){const step=field.step&&field.step!=='any'?Number(field.step):1;return step===1?say('Enter a whole number.','Bạn nhập số nguyên nhé.'):say('Enter a multiple of '+number(step)+'.','Bạn nhập số tròn '+number(step)+' nhé.');}
  if(field.min!==''&&field.max!=='')return say('Enter a number from '+number(field.min)+' to '+number(field.max)+'.','Bạn nhập số từ '+number(field.min)+' đến '+number(field.max)+' nhé.');
  if(v.rangeUnderflow)return say('Enter '+number(field.min)+' or more.','Bạn nhập từ '+number(field.min)+' trở lên nhé.');
  if(v.rangeOverflow)return say('Enter '+number(field.max)+' or less.','Bạn nhập tối đa '+number(field.max)+' nhé.');
 }
 return say('This does not look right. Please check it.','Ô này chưa đúng, bạn xem lại nhé.');
}
let note,at,waiting=[];
function place(){
 if(!note)return;
 const box=at.getBoundingClientRect(),width=note.offsetWidth,height=note.offsetHeight,left=Math.max(12,Math.min(box.left,innerWidth-width-12));
 const over=box.bottom+height+16>innerHeight&&box.top>height+16;
 note.classList.toggle('over',over);
 note.style.left=left+'px';note.style.top=(over?box.top-height-12:box.bottom+12)+'px';
 note.style.setProperty('--tip',Math.max(14,Math.min(width-28,box.left-left+18))+'px');
}
function hide(){note?.remove();note=undefined;}
function clear(field){field.removeAttribute('data-field-wrong');if(field.getAttribute('aria-describedby')==='field-note')field.removeAttribute('aria-describedby');}
function show(){
 const fields=waiting;waiting=[];
 document.querySelectorAll('[data-field-wrong]').forEach(clear);
 hide();
 const first=fields[0];if(!first)return;
 fields.forEach(field=>field.setAttribute('data-field-wrong',''));
 // A box inside a closed part of the page cannot take the focus until that part is open.
 for(let part=first.closest('details');part;part=part.parentElement?.closest('details'))part.open=true;
 const seen=first.getBoundingClientRect();
 if(seen.top<80||seen.bottom+100>innerHeight)first.scrollIntoView({block:'center'});
 first.focus({preventScroll:true});
 at=first;note=document.createElement('div');note.id='field-note';note.className='field-note';note.setAttribute('role','alert');
 note.append(wording(first));
 if(fields.length>1){const more=document.createElement('small');more.textContent=say((fields.length-1)+' more to check below.','Còn '+(fields.length-1)+' ô nữa cần xem lại.');note.append(more);}
 first.after(note);
 // The top layer keeps it above an open dialog and outside any box that would cut it.
 if(note.showPopover){note.popover='manual';note.showPopover();}
 if(!first.hasAttribute('aria-describedby'))first.setAttribute('aria-describedby','field-note');
 place();
}
document.addEventListener('invalid',event=>{event.preventDefault();if(!waiting.length)setTimeout(show);if(!waiting.includes(event.target))waiting.push(event.target);},true);
document.addEventListener('input',event=>{const field=event.target;if(!field.hasAttribute?.('data-field-wrong'))return;if(field.validity.valid){clear(field);if(field===at)hide();}},true);
document.addEventListener('submit',()=>{document.querySelectorAll('[data-field-wrong]').forEach(clear);hide();},true);
document.addEventListener('keydown',event=>{if(event.key==='Escape')hide();});
document.addEventListener('focusout',event=>{if(event.target===at)hide();});
addEventListener('scroll',place,{capture:true,passive:true});addEventListener('resize',place);
})();
`;
