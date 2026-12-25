import {provinceOf,provinces} from './vn-places.ts';

const escape=(value:string)=>value.replace(/[&<>"]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[char]!);
const options=(rows:readonly {code:string;name:string}[],chosen:string|undefined,empty:string)=>`<option value="">${escape(empty)}</option>`+rows.map(row=>`<option value="${row.code}"${row.code===chosen?' selected':''}>${escape(row.name)}</option>`).join('');
export const wardsOf=(province:string)=>provinceOf(province)?.wards.map(([code,name])=>({code,name}))??[];
// Two ordinary lists that work without a script. The script below turns them into search boxes and loads the communes of the chosen province.
export const provinceSelect=(name:string,chosen:string|undefined,empty:string,more='')=>`<select id="${name}" name="${name}" data-search data-wards="ward" ${more}>${options(provinces,chosen,empty)}</select>`;
export const wardSelect=(name:string,province:string|undefined,chosen:string|undefined,empty:string,more='')=>`<select id="${name}" name="${name}" data-search ${more}>${options(province?wardsOf(province):[],chosen,empty)}</select>`;

export const placePickerStyle=`.picker{position:relative}.picker ul{position:absolute;z-index:20;left:0;right:0;top:100%;margin:4px 0 0;padding:4px;list-style:none;max-height:16rem;overflow:auto;background:#fff;border:1px solid #9aa3b2;border-radius:8px;box-shadow:0 8px 24px #14213d26}.picker li{padding:10px 12px;border-radius:6px;cursor:pointer;margin:0}.picker li[aria-selected=true]{background:#e9eefb}.picker li.none{color:#5b6678;cursor:default}`;
export const placePickerScript=String.raw`(function(){'use strict';
function plain(t){return t.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[đĐ]/g,'d').toLowerCase().trim()}
var vi=document.documentElement.lang!=='en';
function enhance(select){
  var box=document.createElement('div'),input=document.createElement('input'),list=document.createElement('ul'),at=-1,rows=[];
  box.className='picker';input.type='text';input.id=select.id+'-search';input.autocomplete='off';input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-expanded','false');input.setAttribute('aria-controls',select.id+'-list');
  input.placeholder=select.options[0]?select.options[0].textContent:'';input.required=select.required;select.required=false;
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
// The delivery fee and the total follow the chosen address. The server works both out again when the order is placed.
var quote=document.querySelector('form[data-quote]');
if(quote){
  var ward=quote.querySelector('select[name=ward]'),province=quote.querySelector('select[name=province]'),ask=0;
  ward.addEventListener('change',function(){
    var mine=++ask;
    if(!ward.value){document.querySelectorAll('[data-fee],[data-total]').forEach(function(e){e.textContent=e.dataset.empty});document.querySelectorAll('[data-reach]').forEach(function(e){e.hidden=true});return}
    fetch(quote.dataset.quote+'?province='+province.value+'&ward='+ward.value,{headers:{accept:'application/json'}}).then(function(r){if(!r.ok)throw new Error();return r.json()}).then(function(d){if(mine!==ask)return;
      d.groups.forEach(function(g){var c=document.getElementById('group-'+g.id);if(!c)return;c.querySelector('[data-fee]').textContent=g.fee;c.querySelector('[data-total]').textContent=g.total;c.querySelector('[data-reach]').hidden=g.covered});
      var all=document.querySelector('[data-grand]');if(all)all.textContent=d.total}).catch(function(){});
  });
}
document.querySelectorAll('form').forEach(function(f){f.addEventListener('submit',function(e){if(f.dataset.sent){e.preventDefault();return}f.dataset.sent='1';setTimeout(function(){delete f.dataset.sent},8000)})});
window.addEventListener('pageshow',function(){document.querySelectorAll('form[data-sent]').forEach(function(f){delete f.dataset.sent})});
})();`;
