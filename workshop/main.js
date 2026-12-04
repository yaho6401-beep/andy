import {SCENTS,GROUPS,FAMILIES,DEFAULT_TARGET,MAX_SCENTS,validateRecipe,blendRecipe,createRecord,readRecords,saveRecord,deleteRecord,RECORD_KEY} from './model.js';
import {Account} from '../member-account.js';
const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const selected=new Map();let result=null,records=[],savedId=null,saving=false,deleteArmed=null;
let notePhoto=null, photoOwner=null, readingPhoto=false;
function syncChoices(){
 for(const input of document.querySelectorAll('.scent-choice input')){
  input.checked=selected.has(input.value);
  input.closest('label').querySelector('span').textContent=input.checked?'선택했어요':'선택하기';
 }
}
async function preparePhoto(file){
 if(file.size>25_000_000)throw Error('25MB 이하의 사진을 골라 주세요.');
 const bitmap=await createImageBitmap(file);
 try{
  const canvas=document.createElement('canvas');
  const scale=Math.min(1,2400/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  for(const quality of [.88,.76,.64,.5]){
   const encoded=canvas.toDataURL('image/jpeg',quality);
   if(encoded.length<=1_000_000)return encoded;
  }
  throw Error('사진 용량이 너무 커요. 양식 한 장만 화면에 들어오게 다시 찍어 주세요.');
 }finally{bitmap.close();}
}
function resetPhoto(){
 notePhoto=null;photoOwner=null;$('note-photo').value='';$('photo-preview').hidden=true;$('note-preview').removeAttribute('src');$('photo-status').textContent='';
}
$('photo-consent').onchange=()=>{
 if(!$('photo-consent').checked)resetPhoto();
 $('note-photo').disabled=readingPhoto||!$('photo-consent').checked;
};
$('note-photo').onchange=async event=>{
 const file=event.target.files[0];
 if(!file||readingPhoto||!$('photo-consent').checked)return;
 readingPhoto=true;event.target.disabled=true;$('photo-consent').disabled=true;updateTotal();
 $('photo-status').textContent='노트에서 향료 번호와 방울 수를 읽고 있어요…';
 try{
  const owner=await Account.require('조향 노트 사진을 불러오려면 로그인해 주세요.');
  if(!owner)throw Error('로그인 후 사진을 다시 선택해 주세요.');
  const photo=await preparePhoto(file);
  const data=await Account.api('recognize-note',{photo});
  if(owner.id!==Account.profile?.id)throw Error('로그인 계정이 바뀌었어요. 사진을 다시 올려 주세요.');
  if(data.rows.length>MAX_SCENTS)throw Error('8개보다 많은 향이 읽혔어요. 사진을 다시 찍거나 직접 입력해 주세요.');
  selected.clear();
  for(const row of data.rows)selected.set(row.code,row.drops??'');
  const sum=data.rows.reduce((total,row)=>total+(row.drops??0),0);
  $('target-total').value=data.total??(sum||DEFAULT_TARGET);
  notePhoto=photo;photoOwner=owner.id;$('note-preview').src=photo;$('photo-preview').hidden=false;
  syncChoices();drawDropRows();
  const uncertain=data.rows.filter(row=>row.uncertain||row.drops===null).map(row=>row.code);
  $('photo-status').textContent=['사진에서 '+data.rows.length+'개 향을 읽었어요. 아래 방울 수를 원본과 비교해 주세요.',uncertain.length?'확인할 번호 '+uncertain.join(', '):'',data.total!==null&&data.total!==sum?'종이 총량과 읽은 방울 수 합계가 달라요.':''].filter(Boolean).join(' ');
  if(!uncertain.length&&data.total===sum&&validateRecipe(recipe()).valid)makeBlend();
 }catch(error){$('photo-status').textContent=error.message||'사진을 읽을 수 없어요. 다시 시도해 주세요.';}
 finally{readingPhoto=false;event.target.value='';$('photo-consent').disabled=false;event.target.disabled=!$('photo-consent').checked;updateTotal();}
};
const recipe=()=>({version:1,kind:'individual',base:null,targetTotal:$('target-total').value,ingredients:[...selected].map(([code,drops])=>({code,drops}))});
const pct=(n,total)=>Math.round(n/total*1000)/10;
function storageError(error){return error.message||'저장하지 못했어요. 잠시 후 다시 시도해 주세요.';}
async function refreshRecords(){if(!Account.profile){records=[];$('record-count').textContent='0';renderRecords();return;}try{records=await Account.records('blending');$('records-status').textContent='';$('record-count').textContent=records.length;}catch(error){$('records-status').textContent=storageError(error);$('record-count').textContent='—';}renderRecords();}
function drawChoices(){
 $('scent-groups').innerHTML=GROUPS.map(g=>`<fieldset class="scent-group"><legend><b>${g.label}</b> ${g.title}</legend><p>${g.description}</p><div class="scent-grid">${SCENTS.filter(s=>s.note===g.note).map(s=>`<label class="scent-choice"><input type="checkbox" value="${s.code}" aria-label="${s.code} 선택"><strong>${s.code}</strong><span>선택하기</span></label>`).join('')}</div></fieldset>`).join('');
}
function drawDropRows(){
 $('drop-rows').innerHTML=SCENTS.filter(s=>selected.has(s.code)).map(s=>`<div class="drop-row"><label class="drop-name" for="drops-${s.code}"><strong>${s.code}</strong><small>${esc(s.character)}</small></label><div class="stepper"><button type="button" data-step="-1" data-code="${s.code}" aria-label="${s.code} 한 방울 줄이기">−</button><input id="drops-${s.code}" type="number" inputmode="numeric" min="1" max="9999" step="1" data-drops="${s.code}" aria-label="${s.code} 방울 수" value="${esc(selected.get(s.code))}" required><button type="button" data-step="1" data-code="${s.code}" aria-label="${s.code} 한 방울 늘리기">＋</button><span>방울</span></div></div>`).join('')||'<p class="empty-note">위에서 향을 선택하면 방울 수 입력칸이 열려요.</p>';
 updateTotal();
}
function updateTotal(){const v=validateRecipe(recipe());$('selected-count').textContent=v.count+' / 8개';$('total-output').textContent=v.total+' / '+(v.target??'—')+' 방울';$('total-progress').max=v.target||1;$('total-progress').value=Math.min(v.target||1,v.total);document.querySelector('.mix-footer').classList.toggle('is-over',v.target!==null&&v.total>v.target);$('blend-button').disabled=readingPhoto||!v.valid;$('recipe-status').textContent=v.valid?'딱 맞아요. 이제 나의 향을 상상해볼까요?':v.errors[0];}
async function showView(view,focus=true){
 const saved=view==='records';if(saved&&!await Account.require('나의 조향 기록은 로그인 후 열 수 있어요.'))return;$('mix-view').hidden=saved;$('records-view').hidden=!saved;$('mix-tab').setAttribute('aria-pressed',String(!saved));$('records-tab').setAttribute('aria-pressed',String(saved));
 if(saved)refreshRecords();if(focus){const target=saved?$('records-title'):result&&!$('result').hidden?$('result-title'):$('choose-title');target.focus({preventScroll:true});target.scrollIntoView({block:'start',behavior:'smooth'});}
 if((location.hash==='#records')!==saved)history.replaceState(null,'',saved?'#records':location.pathname);
}
function editRecipe(){result=null;savedId=null;$('recipe-editor').hidden=false;$('result').hidden=true;$('save-status').textContent='';$('save-button').disabled=false;$('perfume-name').readOnly=false;updateTotal();showView('mix');}
function tableHTML(blend){return `<div class="recipe-table-wrap"><table class="recipe-table"><caption>나의 조합표 · 총 ${blend.totalDrops}방울</caption><thead><tr><th scope="col">향 번호 · 이름</th><th scope="col">역할</th><th scope="col">방울</th><th scope="col">비율</th></tr></thead><tbody>${blend.ingredients.map(s=>`<tr><td><span class="code">${s.code}</span> ${esc(s.name)}</td><td>${GROUPS.find(g=>g.note===s.note).title}</td><td>${s.drops}</td><td>${pct(s.drops,blend.totalDrops)}%</td></tr>`).join('')}</tbody><tfoot><tr><td colspan="2">목표와 일치</td><td>${blend.totalDrops}</td><td>100%</td></tr></tfoot></table></div>`;}
function chartHTML(blend){return `<h3>시작 · 중심 · 여운의 비율</h3><div class="note-bar" aria-hidden="true">${GROUPS.map((g,i)=>`<span style="width:${pct(blend.noteTotals[g.note],blend.totalDrops)}%;--note-color:${['#b6bf93','#caa6b6','#bca17d'][i]}"></span>`).join('')}</div><div class="note-legend">${GROUPS.map(g=>`<span>${g.label} ${pct(blend.noteTotals[g.note],blend.totalDrops)}%</span>`).join('')}</div><div class="family-list">${blend.families.map(f=>`<span style="--family:${f.color}">${f.name} ${pct(f.drops,blend.totalDrops)}%</span>`).join('')}</div>${tableHTML(blend)}`;}
function bottleHTML(blend){return `<div class="blend-visual" style="--accent:${blend.accent}38"><svg viewBox="0 0 180 240" role="img" aria-label="${esc(blend.mood)} 분위기를 상상하는 향수병"><defs><linearGradient id="scent-liquid" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${blend.color}" stop-opacity=".58"/><stop offset="1" stop-color="${blend.accent}" stop-opacity=".85"/></linearGradient><linearGradient id="scent-glass"><stop stop-color="#fff" stop-opacity=".85"/><stop offset=".3" stop-color="#fff" stop-opacity=".2"/><stop offset="1" stop-color="#fff" stop-opacity=".6"/></linearGradient></defs><rect x="65" y="20" width="50" height="31" rx="5" fill="#404c3c"/><rect x="74" y="50" width="32" height="18" fill="#bcab82"/><rect x="29" y="66" width="122" height="148" rx="20" fill="url(#scent-glass)" stroke="#c7c4b3" stroke-width="1.5"/><path d="M35 100H145V192Q145 208 130 208H50Q35 208 35 192Z" fill="url(#scent-liquid)"/><path d="M40 86V185" stroke="#fff" stroke-width="4" opacity=".65" stroke-linecap="round"/><rect x="47" y="121" width="86" height="56" rx="2" fill="#fffdf2" opacity=".9"/><text x="90" y="142" text-anchor="middle" fill="#53614c" font-size="10" font-family="Georgia,serif">YOUR STORY</text><text x="90" y="160" text-anchor="middle" fill="#8d8066" font-size="8">책과향기</text><ellipse cx="90" cy="224" rx="61" ry="5" fill="#7b7565" opacity=".09"/></svg></div>`;}
function makeBlend(){
 try{result=blendRecipe(recipe());}catch(error){$('recipe-status').textContent=error.message;return;}
 $('photo-result-reminder').hidden=!notePhoto;
 savedId=null;$('recipe-editor').hidden=true;$('result').hidden=false;$('blend-visual').innerHTML=bottleHTML(result);$('blend-description').innerHTML=result.description.map(line=>'<p>'+esc(line)+'</p>').join('');$('blend-chart').innerHTML=chartHTML(result);$('perfume-name').value='';$('perfume-name').readOnly=false;$('save-button').disabled=false;$('save-button').innerHTML='나의 조향 기록에 저장 <span>＋</span>';$('save-status').textContent='';$('result-title').focus({preventScroll:true});$('result').scrollIntoView({block:'start',behavior:'smooth'});
}
function renderRecords(){
 $('record-list').innerHTML=records.length?records.map(r=>`<article class="record-card" style="--record-color:${FAMILIES[r.families?.[0]?.id]?.color||'#bdad96'}"><div class="record-meta"><time datetime="${esc(r.createdAt)}">${esc(new Intl.DateTimeFormat('ko-KR',{year:'numeric',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(r.createdAt)))}</time><span>${r.ingredients.length}가지 · ${r.totalDrops||r.targetTotal}방울</span></div><h3>${esc(r.name)}</h3>${r.description.map(line=>'<p>'+esc(line)+'</p>').join('')}<details><summary>향 번호·이름과 방울 수 보기</summary>${tableHTML(blendRecipe(r))}</details><div class="record-actions"><button type="button" class="text-button" data-reuse-record="${esc(r.id)}">이 조합으로 다시 조향하기 ↗</button><button type="button" class="text-button" data-delete-record="${esc(r.id)}">${deleteArmed===r.id?'한 번 더 누르면 삭제돼요':'삭제'}</button></div></article>`).join(''):'<div class="record-empty"><p>아직 저장한 조향 기록이 없어요.<br>마음에 든 향을 골라 첫 한 병을 남겨보세요.</p><button type="button" class="text-button" data-first-recipe>첫 조향 시작하기 ↗</button></div>';
}
$('scent-groups').addEventListener('change',event=>{const input=event.target;if(input.type!=='checkbox')return;if(input.checked){if(selected.size>=MAX_SCENTS){input.checked=false;$('selection-status').textContent='최대 8개까지 선택할 수 있어요. 다른 향을 고르려면 하나를 먼저 해제해주세요.';return;}selected.set(input.value,'');}else selected.delete(input.value);$('selection-status').textContent='';input.closest('label').querySelector('span').textContent=input.checked?'선택했어요':'선택하기';drawDropRows();});
$('drop-rows').addEventListener('input',event=>{const code=event.target.dataset.drops;if(!selected.has(code))return;selected.set(code,event.target.value);updateTotal();});
$('drop-rows').addEventListener('click',event=>{const button=event.target.closest('[data-step]');if(!button)return;const code=button.dataset.code,current=Number(selected.get(code))||0,value=Math.max(1,Math.min(9999,current+Number(button.dataset.step)));selected.set(code,String(value));$('drops-'+code).value=value;updateTotal();});
$('target-total').addEventListener('input',updateTotal);$('blend-button').addEventListener('click',makeBlend);
$('mix-tab').onclick=()=>showView('mix');$('records-tab').onclick=()=>showView('records');$('view-saved').onclick=()=>showView('records');$('edit-recipe').onclick=editRecipe;
$('new-recipe').onclick=()=>{resetPhoto();selected.clear();$('target-total').value=DEFAULT_TARGET;document.querySelectorAll('.scent-choice input').forEach(input=>{input.checked=false;input.closest('label').querySelector('span').textContent='선택하기';});drawDropRows();editRecipe();};
$('name-form').addEventListener('submit',async event=>{
 event.preventDefault();if(!result||saving||$('save-button').disabled)return;saving=true;$('save-button').disabled=true;
 try{const record=createRecord(result,$('perfume-name').value,savedId?{id:savedId}:{});savedId=record.id;if(notePhoto&&photoOwner!==Account.profile?.id)throw Error('사진을 올린 계정으로 다시 로그인해 주세요.');const stored=await Account.save('blending',notePhoto?{...record,notePhoto}:record);records=[stored,...records.filter(r=>r.id!==stored.id)];$('record-count').textContent=records.length;$('save-status').textContent='저장했어요. 나의 조향 기록에서 다시 볼 수 있어요.';$('save-button').innerHTML='저장 완료 <span>✓</span>';$('perfume-name').readOnly=true;}
 catch(error){$('save-status').textContent=storageError(error);$('save-button').disabled=false;}finally{saving=false;}
});
$('record-list').addEventListener('click',async event=>{
 if(event.target.closest('[data-first-recipe]')){showView('mix');return;}
 const reuse=event.target.closest('[data-reuse-record]'),remove=event.target.closest('[data-delete-record]');
 if(reuse){const record=records.find(r=>r.id===reuse.dataset.reuseRecord);if(!record)return;resetPhoto();selected.clear();for(const s of record.ingredients)selected.set(s.code,String(s.drops));$('target-total').value=record.targetTotal;document.querySelectorAll('.scent-choice input').forEach(input=>{input.checked=selected.has(input.value);input.closest('label').querySelector('span').textContent=input.checked?'선택했어요':'선택하기';});drawDropRows();editRecipe();}
 if(remove){const id=remove.dataset.deleteRecord;if(deleteArmed!==id){deleteArmed=id;renderRecords();document.querySelector(`[data-delete-record="${CSS.escape(id)}"]`)?.focus({preventScroll:true});return;}try{await Account.remove('blending',id);records=records.filter(r=>r.id!==id);deleteArmed=null;$('record-count').textContent=records.length;$('records-status').textContent='기록을 삭제했어요.';renderRecords();}catch(error){$('records-status').textContent=storageError(error);}}
});
window.addEventListener('storage',event=>{if(event.key===RECORD_KEY)refreshRecords();});window.addEventListener('hashchange',()=>showView(location.hash==='#records'?'records':'mix',false));
Account.subscribe(()=>refreshRecords());
const legacyImport=document.createElement('button');legacyImport.type='button';legacyImport.className='text-button';legacyImport.textContent='이 기기의 이전 조향 기록 가져오기 ↗';$('records-status').before(legacyImport);legacyImport.onclick=async()=>{try{if(!await Account.require())return;const ids=new Set(records.map(r=>r.id)),old=readRecords(localStorage).filter(r=>!ids.has(r.id)).slice(0,20);if(!old.length){$('records-status').textContent='가져올 이전 기록이 없어요.';return;}if(!confirm('이 기기의 이전 조향 기록 '+old.length+'개를 내 계정에 가져올까요? 본인 기록인지 확인해 주세요.'))return;for(const r of old)await Account.save('blending',r);await refreshRecords();$('records-status').textContent='이전 기록을 가져왔어요. 원본은 이 기기에 그대로 남아 있습니다.';}catch(e){$('records-status').textContent=e.message;}};
drawChoices();drawDropRows();refreshRecords();showView(location.hash==='#records'?'records':'mix',false);
