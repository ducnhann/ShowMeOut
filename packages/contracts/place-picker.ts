import {provinceOf,provinces} from './vn-places.ts';

const escape=(value:string)=>value.replace(/[&<>"]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[char]!);
const options=(rows:readonly {code:string;name:string}[],chosen:string|undefined,empty:string)=>`<option value="">${escape(empty)}</option>`+rows.map(row=>`<option value="${row.code}"${row.code===chosen?' selected':''}>${escape(row.name)}</option>`).join('');
export const wardsOf=(province:string)=>provinceOf(province)?.wards.map(([code,name])=>({code,name}))??[];
// Two ordinary lists that work without a script. The script below turns them into search boxes and loads the communes of the chosen province.
export const provinceSelect=(name:string,chosen:string|undefined,empty:string,more='')=>`<select id="${name}" name="${name}" data-search data-wards="ward" ${more}>${options(provinces,chosen,empty)}</select>`;
export const wardSelect=(name:string,province:string|undefined,chosen:string|undefined,empty:string,more='')=>`<select id="${name}" name="${name}" data-search ${more}>${options(province?wardsOf(province):[],chosen,empty)}</select>`;

export const placePickerStyle=`.picker{position:relative}.picker ul{position:absolute;z-index:20;left:0;right:0;top:100%;margin:4px 0 0;padding:4px;list-style:none;max-height:16rem;overflow:auto;background:#fff;border:1px solid #9aa3b2;border-radius:8px;box-shadow:0 8px 24px #14213d26}.picker li{padding:10px 12px;border-radius:6px;cursor:pointer;margin:0}.picker li[aria-selected=true]{background:#e9eefb}.picker li.none{color:#5b6678;cursor:default}`;
const core=String.raw`(function(){'use strict';
function plain(t){return t.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[đĐ]/g,'d').toLowerCase().trim()}
var vi=document.documentElement.lang!=='en';
function enhance(select){
  var box=document.createElement('div'),input=document.createElement('input'),list=document.createElement('ul'),at=-1,rows=[];
  box.className='picker';input.type='text';input.id=select.id+'-search';input.autocomplete='off';input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-expanded','false');input.setAttribute('aria-controls',select.id+'-list');
  input.placeholder=select.options[0]?select.options[0].textContent:'';if(select.required)select.dataset.need='1';input.required=select.required;select.required=false;
  list.id=select.id+'-list';list.setAttribute('role','listbox');list.hidden=true;
  var label=document.querySelector('label[for="'+select.id+'"]');if(label)label.htmlFor=input.id;
  if(select.getAttribute('aria-describedby'))input.setAttribute('aria-describedby',select.getAttribute('aria-describedby'));
  if(select.getAttribute('aria-invalid'))input.setAttribute('aria-invalid',select.getAttribute('aria-invalid'));
  select.parentNode.insertBefore(box,select);box.append(input,list,select);select.hidden=true;
  function sync(){var o=select.options[select.selectedIndex];input.value=o&&o.value?o.textContent:'';input.disabled=select.options.length<2;input.setCustomValidity('')}
  function close(){list.hidden=true;input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');at=-1}
  function mark(i){at=i;rows.forEach(function(r,n){r.setAttribute('aria-selected',String(n===i))});if(rows[i]){input.setAttribute('aria-activedescendant',rows[i].id);rows[i].scrollIntoView({block:'nearest'})}}
  function choose(value){if(select.value!==value){select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}))}sync();close()}
  function open(all){
    var q=all?'':plain(input.value);list.textContent='';rows=[];
    Array.prototype.forEach.call(select.options,function(o){if(!o.value||q&&plain(o.textContent).indexOf(q)<0||rows.length>=80)return;
      var li=document.createElement('li');li.id=list.id+'-'+o.value;li.setAttribute('role','option');li.setAttribute('aria-selected','false');li.textContent=o.textContent;li.dataset.value=o.value;list.append(li);rows.push(li)});
    if(!rows.length){var none=document.createElement('li');none.className='none';none.textContent=vi?'Không tìm thấy':'Nothing found';list.append(none)}
    list.hidden=false;input.setAttribute('aria-expanded','true');at=-1;if(!all&&rows.length)mark(0)}
  input.addEventListener('focus',function(){input.select();open(true)});
  input.addEventListener('click',function(){if(list.hidden)open(true)});
  input.addEventListener('input',function(){open(false)});
  input.addEventListener('keydown',function(e){
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(list.hidden)open(true);if(rows.length)mark((at+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length)}
    else if(e.key==='Enter'&&!list.hidden){e.preventDefault();if(rows[at])choose(rows[at].dataset.value)}
    else if(e.key==='Escape'&&!list.hidden){e.stopPropagation();sync();close()}});
  list.addEventListener('mousedown',function(e){e.preventDefault();var li=e.target.closest('li[role=option]');if(li)choose(li.dataset.value)});
  input.addEventListener('blur',function(){var typed=plain(input.value),only=rows.filter(function(r){return plain(r.textContent)===typed});if(typed&&only.length===1)choose(only[0].dataset.value);else{if(!typed&&select.value)choose('');sync();close()}});
  select.addEventListener('places',sync);sync();
}
document.querySelectorAll('select[data-search]').forEach(enhance);
document.querySelectorAll('[data-no-script]').forEach(function(e){e.remove()});
document.querySelectorAll('select[data-wards]').forEach(function(select){
  var wards=select.form.querySelector('select[name$="'+select.dataset.wards+'"]'),turn=0;
  select.addEventListener('change',function(){
    var mine=++turn;while(wards.options.length>1)wards.remove(1);wards.value='';wards.dispatchEvent(new Event('places'));wards.dispatchEvent(new Event('change',{bubbles:true}));
    if(!select.value)return;
    fetch('/assets/places/'+select.value).then(function(r){if(!r.ok)throw new Error();return r.json()}).then(function(d){if(mine!==turn)return;
      d.wards.forEach(function(w){var o=document.createElement('option');o.value=w.code;o.textContent=w.name;wards.append(o)});wards.dispatchEvent(new Event('places'))}).catch(function(){if(mine===turn)select.form.submit&&select.dispatchEvent(new Event('places-failed'))});
  });
});
`;
// Buyer pages only: messages in the page's own look instead of the browser's, the live delivery fee, the code boxes.
const buyer=String.raw`var calm=window.matchMedia('(prefers-reduced-motion:reduce)').matches;
// A figure that changed lights up for a moment.
function put(e,t){delete e.dataset.none;if(e.textContent===t)return;e.textContent=t;if(!calm&&e.animate)e.animate([{backgroundColor:'#ffbe3d',borderRadius:'8px'},{backgroundColor:'#ffbe3d00',borderRadius:'8px'}],{duration:900,easing:'ease-out'})}
function sums(t){document.querySelectorAll('[data-grand]').forEach(function(e){put(e,t||e.dataset.empty)});document.querySelectorAll('[data-sum-note]').forEach(function(e){e.textContent=t?e.dataset.full:e.dataset.empty})}
// One message at a time, in the page's own look. fields: what it is about, each a button that leads there.
var shown;
function hush(){if(!shown)return;var old=shown;shown=null;old.classList.add('off');setTimeout(function(){old.remove()},260)}
function toast(text,fields){
  if(shown)shown.remove();
  var box=document.createElement('div'),title=document.createElement('strong'),close=document.createElement('button');box.className='toast';box.setAttribute('role','alert');box.dataset.toast='';title.textContent=text;
  close.type='button';close.className='close';close.textContent='\u00d7';close.setAttribute('aria-label',vi?'Đóng':'Close');close.addEventListener('click',hush);box.append(title);
  if(fields&&fields.length){var row=document.createElement('div');fields.forEach(function(f){var b=document.createElement('button');b.type='button';b.textContent=f.name;b.addEventListener('click',function(){reach(f.field)});row.append(b)});box.append(row)}
  box.append(close);document.body.append(box);shown=box;
}
function control(e){return document.getElementById(e.id+'-search')||e}
function reach(e){var c=control(e),fold=c.closest('details');if(fold)fold.open=true;c.scrollIntoView({block:'center',behavior:calm?'auto':'smooth'});c.focus({preventScroll:true})}
function wrongOf(e){
  if(!e.name||e.type==='hidden'||e.tagName==='BUTTON')return '';
  if((e.required||e.dataset.need)&&!e.value.trim())return e.dataset.wrong||(e.tagName==='SELECT'?(vi?'Chọn một mục.':'Choose one.'):(vi?'Bạn chưa điền ô này.':'Fill this in.'));
  if(e.tagName==='SELECT'||!e.value||e.validity.valid)return e.minLength>0&&e.value&&e.value.trim().length<e.minLength?(vi?'Viết ít nhất '+e.minLength+' ký tự.':'Write at least '+e.minLength+' characters.'):'';
  return e.dataset.wrong||(vi?'Ô này chưa đúng, bạn xem lại.':'Check this field.');
}
function mark(e,text){
  var c=control(e),id=e.id+'-wrong',p=document.getElementById(id),cells=e.closest('.cells');
  if(cells)cells.classList.toggle('bad',!!text);
  if(!text){if(p)p.remove();c.removeAttribute('aria-invalid');if(c.getAttribute('aria-describedby')===id)c.removeAttribute('aria-describedby');return}
  if(!p){p=document.createElement('p');p.id=id;p.className='wrong';var spot=e.closest('.field');if(spot)spot.append(p);else (e.closest('.count')||c).after(p)}
  p.textContent=text;c.setAttribute('aria-invalid','true');c.setAttribute('aria-describedby',id);
}
document.querySelectorAll('form').forEach(function(form){
  form.noValidate=true;
  form.addEventListener('submit',function(event){
    var bad=[];Array.prototype.forEach.call(form.elements,function(e){if(!e.name||e.type==='hidden'||e.tagName==='BUTTON')return;var text=wrongOf(e);mark(e,text);if(text)bad.push({field:e,text:text,name:nameOf(e)})});
    if(!bad.length){hush();return}
    event.preventDefault();toast(bad.length===1?bad[0].text:(vi?'Còn '+bad.length+' ô cần bạn điền':bad.length+' fields still need you'),bad.length>1?bad:[]);reach(bad[0].field);
  });
  // Once marked, a field is looked at again as it changes, never before.
  function again(event){var e=event.target;if(e.getAttribute('role')==='combobox'||!e.name)return;var c=control(e);if((c.getAttribute('aria-invalid')||(e.closest('.cells.bad')))&&!wrongOf(e)){mark(e,'');if(shown&&!form.querySelector('[aria-invalid=true]'))hush()}}
  form.addEventListener('input',again);form.addEventListener('change',again);
});
function nameOf(e){var label=document.querySelector('label[for="'+control(e).id+'"]');return label?label.textContent.trim():e.name}
document.querySelectorAll('[data-jump]').forEach(function(a){a.addEventListener('click',function(event){var e=document.getElementById(a.dataset.jump);if(e){event.preventDefault();reach(e)}})});
document.querySelectorAll('input[data-count]').forEach(function(input){
  var box=document.createElement('span');box.className='count';input.before(box);
  function step(by,text,name){var b=document.createElement('button');b.type='button';b.textContent=text;b.setAttribute('aria-label',name);b.addEventListener('click',function(){input.value=Math.min(+input.max,Math.max(+input.min,(+input.value||0)+by));input.dispatchEvent(new Event('input',{bubbles:true}))});return b}
  box.append(step(-1,'\u2212',vi?'Bớt một':'One less'),input,step(1,'+',vi?'Thêm một':'One more'));
});
if(window.matchMedia('(min-width:960px)').matches){var wideBag=document.querySelector('details.bag');if(wideBag)wideBag.open=true}
// The delivery fee and the total follow the chosen address. The server works both out again when the order is placed.
var quote=document.querySelector('form[data-quote]');
if(quote){
  var ward=quote.querySelector('select[name=ward]'),province=quote.querySelector('select[name=province]'),ask=0;
  ward.addEventListener('change',function(){
    var mine=++ask;
    if(!ward.value){document.querySelectorAll('[data-fee],[data-total]').forEach(function(e){e.textContent=e.dataset.empty;if('fee' in e.dataset)e.dataset.none=''});sums();document.querySelectorAll('[data-reach]').forEach(function(e){e.hidden=true});return}
    fetch(quote.dataset.quote+'?province='+province.value+'&ward='+ward.value,{headers:{accept:'application/json'}}).then(function(r){if(!r.ok)throw new Error();return r.json()}).then(function(d){if(mine!==ask)return;
      d.groups.forEach(function(g){var c=document.getElementById('group-'+g.id);if(!c)return;put(c.querySelector('[data-fee]'),g.fee);put(c.querySelector('[data-total]'),g.total);c.querySelector('[data-reach]').hidden=g.covered});
      sums(d.groups.some(function(g){return g.covered})?d.total:'');
      // A shop that does not deliver there must not hide in the folded order.
      if(d.groups.some(function(g){return !g.covered})){var far=document.querySelector('[data-reach]:not([hidden])'),bag=document.getElementById('bought');if(bag)bag.open=true;if(far)toast(far.textContent)}}).catch(function(){});
  });
}
// Six boxes show what the one code field holds. The order is still sent by the buyer, never by the last digit.
var cells=document.querySelector('.cells');
if(cells){
  var code=cells.querySelector('input'),boxes=[];code.removeAttribute('placeholder');cells.classList.add('live');
  for(var i=0;i<6;i++){var b=document.createElement('b');b.setAttribute('aria-hidden','true');boxes.push(b);cells.append(b)}
  var draw=function(){var digits=code.value.replace(/[^0-9]/g,'').slice(0,6);if(digits!==code.value)code.value=digits;
    var on=document.activeElement===code;boxes.forEach(function(box,n){var fresh=digits[n]&&box.textContent!==digits[n];box.textContent=digits[n]||'';box.className=(digits[n]?'has':'')+(on&&n===Math.min(digits.length,5)?' now':'')+(fresh?' pop':'')})};
  var end=function(){draw();code.setSelectionRange(code.value.length,code.value.length)};
  // A pasted code may come with words, spaces or dashes around it. The field's own length limit would cut it before it is read.
  code.addEventListener('paste',function(event){var text=event.clipboardData?event.clipboardData.getData('text'):'',found=/(^|[^0-9])([0-9]{6})(?![0-9])/.exec(text),digits=found?found[2]:text.replace(/[^0-9]/g,'').slice(0,6);
    event.preventDefault();if(!digits)return;code.value=digits;end();code.dispatchEvent(new Event('input',{bubbles:true}))});
  code.addEventListener('input',draw);code.addEventListener('blur',draw);code.addEventListener('focus',end);code.addEventListener('click',end);draw();
}
`;
// The same form is not sent twice.
const guard=String.raw`document.querySelectorAll('form').forEach(function(f){f.addEventListener('submit',function(e){if(e.defaultPrevented)return;if(f.dataset.sent){e.preventDefault();return}f.dataset.sent='1';setTimeout(function(){delete f.dataset.sent},8000)})});
window.addEventListener('pageshow',function(){document.querySelectorAll('form[data-sent]').forEach(function(f){delete f.dataset.sent})});
})();`;
export const placePickerScript=core+guard,checkoutScript=core+buyer+guard;
