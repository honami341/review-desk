'use strict';
const $ = id => document.getElementById(id);
const names = {web:'Web',video:'動画',image:'画像'};
const drafts = new Map();
let catalog = [], key, current, filter = 'work', clip, frame, observer, timer, scrollTop = 0;
let loading, mediaURL, mode, targeting, place, draft;
const decoder = new TextDecoder();
const encoder = new TextEncoder();

function node(tag, label, cls) {
  const e = document.createElement(tag);
  if (label != null) e.textContent = label;
  if (cls) e.className = cls;
  return e;
}
function icon(id) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  const use = document.createElementNS(svg.namespaceURI,'use');
  use.setAttribute('href','#' + id);
  svg.append(use);
  return svg;
}
function button(label, fn, cls) {
  const b = node('button',label,cls);
  b.onclick = fn;
  return b;
}
function selected(b, value) {
  b.classList.toggle('active',value);
  b.setAttribute('aria-pressed',String(value));
}
function say(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => $('toast').hidden = true,3000);
}
function time(sec) {
  const n = Math.floor(sec || 0);
  return Math.floor(n/60) + ':' + String(n%60).padStart(2,'0');
}
async function read(path, secret, signal, size, storage) {
  if (storage && storage!=='media-v1') throw Error('storage');
  const opts={cache:'no-store',signal,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'};
  let response;
  if(storage==='media-v1'){
    if(!/^objects\/[a-f0-9]{32}\.bin$/.test(path)) throw Error('file');
    const url='https://raw.githubusercontent.com/honami341/review-desk/main/media/'+path;
    response=await fetch(url,opts);
    if (!response.ok && !signal.aborted) response=await fetch(url+'?retry=1',opts);
  }else {
    response=await fetch('./'+path,opts);
    if(response.status===404 && size && !signal.aborted) return read(path,secret,signal,size,'media-v1');
  }
  if (!response.ok) throw Error('network');
  let data;
  if(size && response.body?.getReader) {
    const reader=response.body.getReader();
    data=new Uint8Array(size+28);
    let count=0;
    for(;;){
      const {done,value}=await reader.read();
      if(done) break;
      data.set(value,count);
      count+=value.byteLength;
      if(!signal.aborted) $('stage').textContent='読み込み中　'+Math.round(count/data.length*100)+'%';
    }
    if(count!==data.length) throw Error('Incomplete file');
  } else data = new Uint8Array(await response.arrayBuffer());
  return crypto.subtle.decrypt({name:'AES-GCM',iv:data.subarray(0,12),additionalData:encoder.encode(path)},secret,data.subarray(12));
}
async function refresh(secret) {
  const info = JSON.parse(decoder.decode(await read('desk.bin',secret)));
  if (info.format !== 1) throw Error('format');
  catalog = info.items;
  key = secret;
  $('gate').hidden = true;
  $('shelf').hidden = false;
  setupShelf();
}
async function unlock(link) {
  const token = link.trim().split('#k=').at(-1);
  $('key').value = '';
  $('notice').textContent = '作品を読み込んでいます…';
  try {
    if (!/^[\w-]{43}$/.test(token)) throw Error('link');
    const bytes = Uint8Array.from(atob(token.replaceAll('-','+').replaceAll('_','/')+'='),c=>c.charCodeAt(0));
    const secret = await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['decrypt']);
    await refresh(secret);
  } catch(e) {
    $('notice').textContent = e.message === 'network' || e.name === 'TypeError'
      ? '読み込めませんでした。通信状態を確認し、少し待ってから入口を開き直してください。'
      : '鍵が一致しません。非公開の入口から最新のリンクを開き直してください。';
  }
}
function takeKey() {
  if (!location.hash.startsWith('#k=')) return;
  const fragment = location.hash;
  history.replaceState(null,'',location.pathname);
  unlock(fragment);
}
$('unlock').onclick = () => unlock($('key').value);
$('key').onkeydown = e => {if(e.key === 'Enter') $('unlock').click()};
$('refresh').onclick = async () => {
  $('refresh').disabled = true;
  try {await refresh(key); say('一覧を更新しました')} catch {say('一覧を更新できませんでした')}
  finally {$('refresh').disabled = false}
};
const groups = {
  work:['作品','作品動画'], material:['素材','素材動画'], test:['検証','検証動画'],
  web:['Web','Web'], image:['画像','画像'], all:['すべて','すべて']
};
function groupOf(item) {
  if(item.type!=='video') return item.type;
  if(item.sample) return 'demo';
  return ['work','material','test'].includes(item.category) ? item.category : 'work';
}

// Only random object identifiers are persisted. No titles, keys or links.
const prefix = 'review-desk:star:v1:';
const saved = new Set();
const stars = new Map();
let savedOnly=false, previous, temporary=false;
function loadStars() {
  if(temporary) return;
  try {
    const stored = new Set(catalog.filter(i=>localStorage.getItem(prefix+i.file)==='1').map(i=>i.file));
    saved.clear();
    for(const id of stored) saved.add(id);
  } catch { temporary=true }
}
function mark(b,item) {
  const on=saved.has(item.file);
  b.setAttribute('aria-pressed',String(on));
  b.title=on?'お気に入りから外す':'お気に入りに追加';
  b.setAttribute('aria-label',b.title+'　'+item.title+' '+item.version);
}
function updateSaved() {
  const n=saved.size;
  selected($('favorites'),savedOnly);
  $('savedCount').textContent=n || '';
  $('savedHint').hidden=!savedOnly && !temporary;
  $('savedHint').textContent=temporary
    ? '端末に保存できないため、お気に入りはこのタブを閉じると消えます。'
    : 'お気に入りはこのブラウザに保存されます。';
  if(current) mark($('saveCurrent'),current);
}
function toggleStar(item) {
  const id=item.file;
  const adding=!saved.has(id);
  if(adding) saved.add(id); else saved.delete(id);
  if(!temporary) {
    try {
      if(adding) localStorage.setItem(prefix+id,'1');
      else localStorage.removeItem(prefix+id);
    } catch { temporary=true }
  }
  if(savedOnly) showCards();
  else {
    if(stars.has(id)) mark(stars.get(id),item);
    updateSaved();
  }
  const message=adding?'お気に入りに追加しました':'お気に入りから外しました';
  if(temporary) say(message+'（このタブのみ）');
  else $('saveStatus').textContent=item.title+'を'+message;
}
function syncStars() {
  if(!key||temporary) return;
  loadStars();
  if(savedOnly) showCards();
  else {
    for(const i of catalog) if(stars.has(i.file)) mark(stars.get(i.file),i);
    updateSaved();
  }
}
window.addEventListener('storage',e=>{if(!e.key||e.key.startsWith(prefix)) syncStars()});
window.addEventListener('pageshow',e=>{if(e.persisted) syncStars()});
$('saveCurrent').onclick=()=>{if(current) toggleStar(current)};
$('favorites').onclick=()=>{
  if(!savedOnly){
    previous={filter,day:$('day').value,query:$('query').value};
    filter='all';
    $('day').value='';
    $('query').value='';
  }else{
    filter=previous.filter;
    $('day').value=previous.day;
    $('query').value=previous.query;
  }
  savedOnly=!savedOnly;
  showCards();
};
$('query').oninput=showCards;
$('day').onchange=showCards;
function setupShelf() {
  loadStars();
  const dates=[...new Set(catalog.filter(i=>!i.sample).map(i=>i.date))].sort().reverse();
  const fullYear=new Set(dates.map(d=>d.slice(0,4))).size>1;
  const day=$('day'), old=day.value;
  day.replaceChildren(new Option('全期間',''));
  for(const d of dates) day.add(new Option((fullYear?d:d.slice(5)).replaceAll('.','/'),d));
  if(dates.includes(old)) day.value=old;
  const choices=Object.keys(groups).filter(name=>name==='all'||catalog.some(i=>groupOf(i)===name));
  if(!choices.includes(filter)) filter='all';
  $('filters').replaceChildren();
  for(const value of choices) {
    const b=button(groups[value][0],()=>{filter=value;showCards()});
    b.dataset.group=value;
    $('filters').append(b);
  }
  showCards();
}
function searchable(s) {
  return s.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96));
}
function showCards() {
  const words=searchable($('query').value.trim()).split(/\s+/).filter(Boolean);
  const day=$('day').value;
  const visible=catalog.filter(i=>(!savedOnly||saved.has(i.file))
    && (filter==='all'||groupOf(i)===filter)
    && (!day||(!i.sample&&i.date===day))
    && words.every(w=>searchable([i.title,i.version,i.id,i.date,i.keywords||''].join(' ')).includes(w)));
  updateSaved();
  $('sectionName').textContent=savedOnly&&filter==='all'?'登録済み':groups[filter][1];
  $('total').textContent=visible.length;
  for(const b of $('filters').children) selected(b,b.dataset.group===filter);
  const list=document.createDocumentFragment();
  stars.clear();
  for(const item of visible) {
    const entry=node('article',null,'entry');
    const b=button(null,()=>enter(item),'card');
    const preview=node('div',null,'cover');
    const img=node('img');
    img.alt='';
    img.loading=list.childElementCount<2?'eager':'lazy';
    img.src=item.poster||'./cover.svg';
    const group=groupOf(item);
    const tag=node('span',item.sample?'見本・'+names[item.type]:groups[group][0],'tag '+group);
    preview.append(img);
    if(item.type==='video') preview.append(node('span',time(item.duration),'duration'));
    const caption=node('div',null,'caption');
    const label=node('div');
    const mb=item.bytes/1e6;
    const meta=node('div',null,'meta');
    meta.append(tag,node('span',[item.version,item.date,(mb<.1?'<0.1':mb.toFixed(1))+' MB'].join('  ·  ')));
    label.append(node('strong',item.title),meta);
    caption.append(label);
    b.append(preview,caption);
    const star=button(null,()=>toggleStar(item),'round save');
    star.append(icon('star'));
    mark(star,item);
    stars.set(item.file,star);
    entry.append(b,star);
    list.append(entry);
  }
  $('cards').replaceChildren(list);
  $('guide').textContent=visible.length ? '作品を開くと、見ている箇所に指示を残せます。'
    : savedOnly&&!saved.size ? '一覧か再生画面の☆をタップすると、ここに追加できます。'
    : '該当する作品がありません。種類、日付、検索語を変えてください。';
}
async function enter(item) {
  scrollTop=window.scrollY;
  history.pushState({view:true},'',location.pathname);
  current = item;
  mark($('saveCurrent'),item);
  const request = loading = new AbortController();
  $('home').hidden = true;
  $('viewer').hidden = false;
  $('work').textContent = item.title;
  $('version').textContent = item.version;
  $('stage').textContent = '読み込み中…';
  $('write').disabled = true;
  place = '';
  draft = drafts.get(item.file) || {notes:[],text:'',kind:'修正',at:''};
  drafts.set(item.file,draft);
  setCount();
  try {
    if (!/^objects\/[a-f0-9]{32}\.bin$/.test(item.file)) throw Error('file');
    const data = await read(item.file,key,request.signal,item.bytes,item.storage);
    if (request.signal.aborted) return;
    $('stage').replaceChildren();
    if (item.type==='web') site(decoder.decode(data));
    else {
      mediaURL = URL.createObjectURL(new Blob([data],{type:item.mime}));
      if (item.type==='video') movie(mediaURL);
      else picture(mediaURL);
    }
    $('write').disabled = false;
  } catch {
    if (!request.signal.aborted) $('stage').textContent='開けませんでした。一覧を更新してください。';
  }
}
function leave() {
  loading?.abort();
  if ($('sheet').open) $('sheet').close();
  observer?.disconnect();
  if (clip) {clip.onerror=null; clip.pause(); clip.removeAttribute('src'); clip.load()}
  if (mediaURL) URL.revokeObjectURL(mediaURL);
  $('stage').replaceChildren();
  $('stage').className = '';
  $('controls').replaceChildren();
  $('viewer').hidden = true;
  $('home').hidden = false;
  $('toast').hidden = true;
  mediaURL = clip = frame = current = observer = draft = null;
  window.scrollTo(0,scrollTop);
}
$('return').onclick = ()=> history.back();
window.addEventListener('popstate',()=>{if(current) leave()});
window.addEventListener('hashchange',takeKey);
window.addEventListener('keydown',e=>{
  if(e.key === 'Escape' && current && !$('sheet').open) history.back();
});
function movie(url) {
  $('stage').className = 'movie';
  const v = clip = node('video');
  v.controls = true;
  v.playsInline = true;
  v.preload = 'metadata';
  v.poster = current.poster || '';
  v.src = url;
  const clock = node('output', '0:00');
  const speed = button('1×',()=>{
    v.playbackRate = ({1:1.25,1.25:1.5,1.5:2,2:0.75})[v.playbackRate]||1;
    speed.textContent = v.playbackRate+'×';
  });
  speed.setAttribute('aria-label','再生速度を変更');
  v.ontimeupdate = ()=> {clock.textContent=time(v.currentTime)};
  v.onerror = ()=>{if(v===clip) say('この端末では動画を再生できませんでした')};
  $('stage').append(v);
  if (current.strip) {
    const scenes=node('section',null,'scenes');
    scenes.append(node('h3','場面を選ぶ'));
    const grid=node('div',null,'frames');
    for(let i=0;i<6;i++) {
      const t=current.duration*i/6;
      const b=button(null,()=>{v.pause();v.currentTime=t});
      b.setAttribute('aria-label',time(t)+' に移動');
      b.style.backgroundImage='url("'+current.strip+'")';
      b.style.backgroundPosition=(i%3*50)+'% '+(i<3?0:100)+'%';
      b.append(node('span',time(t)));
      grid.append(b);
    }
    scenes.append(grid,node('p','場面をタップすると、そこで一時停止します。'));
    $('stage').append(scenes);
    v.addEventListener('loadedmetadata',()=>{
      if(current && v===clip && v.videoWidth>=v.videoHeight) $('stage').classList.add('wide');
    });
    v.addEventListener('timeupdate',()=>{
      if(v!==clip) return;
      const now=Math.min(5,Math.floor(6*v.currentTime/current.duration));
      Array.from(grid.children).forEach((b,i)=>selected(b,now===i));
    });
  }
  $('controls').append(button('−5秒',()=>v.currentTime=Math.max(0,v.currentTime-5)),clock,
    button('＋5秒',()=>v.currentTime=Math.min(v.duration||0,v.currentTime+5)),speed);
}
function picture(url) {
  $('stage').className = 'picture';
  const img = node('img');
  img.alt = current.title;
  img.src = url;
  $('stage').append(img);
  const zoom = button('拡大',()=>{
    const big = !img.style.width;
    img.style.width = big?'200%':'';
    img.style.maxWidth = big?'none':'';
    zoom.textContent = big?'全幅に戻す':'拡大';
  });
  $('controls').append(zoom,button('場所を指定',()=>{targeting=true;say('画像の気になる場所をタップ')}));
  targeting = false;
  img.onclick=e=>{
    if(!targeting) return;
    targeting = false;
    place='画像の左から'+Math.round(100*e.offsetX/img.width)+'%、上から'+Math.round(100*e.offsetY/img.height)+'%';
    compose();
  };
}
// Runs inside the isolated mock. Only a short text anchor and pixel coordinates leave the frame.
function locator() {
  let active=false;
  addEventListener('message',e=>{
    if(e.source===parent && typeof e.data?.pin==='boolean') {
      active=e.data.pin;
      document.documentElement.style.cursor=active?'crosshair':'';
    }
  });
  addEventListener('click',e=>{
    const link=e.target.closest('a');
    if (link && !(link.getAttribute('href')||'').startsWith('#')) e.preventDefault();
    if(!active) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const t=e.target.closest('h1,h2,h3,p,a,button,figcaption') ||
      e.target.closest('section,article,header,footer')?.querySelector('h1,h2,h3') || e.target;
    const anchor=(t.innerText||t.alt||'').replace(/\s+/g,' ').trim().slice(0,34);
    parent.postMessage({pin:[Math.round(e.pageX),Math.round(e.pageY),innerWidth,anchor]},'*');
  },true);
}
window.addEventListener('message',e=>{
  if (!frame || e.source!==frame.contentWindow || !targeting) return;
  const point=e.data?.pin;
  if (!Array.isArray(point) || point.length!==4 || !point.slice(0,3).every(Number.isFinite) || typeof point[3]!=='string') return;
  const [x,y,w,label]=point;
  place=mode+'・幅'+w+'px / 左から'+x+'px、上から'+y+'px'+(label?' / '+label.slice(0,34):'');
  $('pinButton').click();
  compose();
});
function site(html) {
  const f = frame = node('iframe');
  f.setAttribute('sandbox','allow-scripts');
  f.setAttribute('referrerpolicy','no-referrer');
  f.title=current.title;
  const policy = "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; media-src data: blob:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'";
  const guard='<meta http-equiv="Content-Security-Policy" content="'+policy+'"><script>('+locator.toString()+')();</script>';
  const documentHTML='<!doctype html><meta charset="utf-8">'+guard+html.replace(/<!doctype[^>]*>/i,'');
  mediaURL=URL.createObjectURL(new Blob([documentHTML],{type:'text/html;charset=utf-8'}));
  f.src=mediaURL;
  $('stage').append(f);
  const mobile=button('スマホ',()=>switchTo('スマホ'));
  const desktop=button('PC',()=>switchTo('PC'));
  targeting=false;
  const pin=button('場所を指定',()=>{
    targeting=!targeting;
    pin.textContent=targeting?'指定をやめる':'場所を指定';
    pin.prepend(icon('pin'));
    selected(pin,targeting);
    f.contentWindow.postMessage({pin:targeting},'*');
    if(targeting) say('気になる場所をタップ');
    else $('toast').hidden=true;
  });
  pin.id='pinButton';
  pin.prepend(icon('pin'));
  const resize=()=>{
    const w=$('stage').clientWidth;
    const target=mode==='PC'?1440:Math.min(430,w);
    const scale=Math.min(1,w/target);
    f.style.width=target+'px';
    f.style.height=Math.ceil($('stage').clientHeight/scale)+'px';
    f.style.transform='scale('+scale+') translateX(-50%)';
  };
  function switchTo(m) {
    mode=m;
    selected(mobile,m==='スマホ');
    selected(desktop,m==='PC');
    resize();
  }
  $('controls').append(mobile,desktop,pin);
  switchTo('スマホ');
  observer=new ResizeObserver(resize);
  observer.observe($('stage'));
}

function setCount() {
  const n = draft.notes.length + (draft.text.trim()||draft.kind==='OK'?1:0);
  $('count').textContent = n || '';
  $('writeLabel').textContent = n?'指示を確認・追加':current.type==='video'?'この秒数で指示を書く':'指示を書く';
}
function changeKind(kind) {
  draft.kind=kind;
  for(const b of $('choice').children) selected(b,b.dataset.kind===kind);
  $('note').placeholder = {修正:'どう変えたいですか？',質問:'確認したいことは？',OK:'そのまま進めてよければ、空欄でOKです。'}[kind];
}
for(const b of $('choice').children) b.onclick=()=>changeKind(b.dataset.kind);
function drawNotes() {
  $('notes').replaceChildren();
  draft.notes.forEach((n,i)=>{
    const row = node('div',null,'memo');
    const text = node('div');
    text.append(node('small',n.kind+'　'+n.at),node('span',n.text||'このままでOK'));
    const remove=button(null,()=>{draft.notes.splice(i,1);drawNotes();setCount()},'round');
    remove.setAttribute('aria-label','指示を削除');
    remove.append(icon('close'));
    row.append(text,remove);
    $('notes').append(row);
  });
}
function compose() {
  clip?.pause();
  const at = place || (clip ? time(clip.currentTime)+'（'+clip.currentTime.toFixed(1)+'秒）' : frame ? mode+'・幅'+frame.clientWidth+'px' : '画像全体');
  if ((draft.text.trim() || draft.kind==='OK') && draft.at && draft.at!==at) saveNote();
  draft.at=at;
  place='';
  $('context').textContent=draft.at;
  $('note').value=draft.text;
  $('msg').textContent='';
  $('clear').hidden=!draft.exported;
  drawNotes();
  changeKind(draft.kind);
  $('sheet').showModal();
  $('sheet').scrollTop=0;
}
$('write').onclick=compose;
$('closeSheet').onclick=()=>$('sheet').close();
$('note').oninput=()=>{draft.text=$('note').value;setCount()};
function noteNow() {
  if (!draft.text.trim() && draft.kind!=='OK') return null;
  return {at:draft.at,kind:draft.kind,text:draft.text.trim()};
}
function saveNote() {
  const n=noteNow();
  if (!n) {
    $('msg').textContent='内容を入力するか、OKを選んでください。';
    return false;
  }
  draft.notes.push(n);
  draft.text='';
  draft.kind='修正';
  setCount();
  return true;
}
$('append').onclick=()=>{if(saveNote()){$('sheet').close();say('下書きに追加しました')}};
$('sheet').onclose=()=>{if(draft)setCount()};
$('clear').onclick=()=>{
  if(!confirm('この作品の下書きを消しますか？')) return;
  draft.notes=[];
  draft.text='';
  draft.kind='修正';
  draft.exported=false;
  $('sheet').close();
};
function message() {
  const notes=[...draft.notes,noteNow()].filter(Boolean);
  if(!notes.length) {
    $('msg').textContent='内容を入力するか、OKを選んでください。';
    return;
  }
  const title='【'+(notes.some(n=>n.kind==='修正')?'修正':notes.some(n=>n.kind==='質問')?'質問':'OK')+'】'+current.title+' '+current.version;
  const body=notes.map((n,i)=>(i+1)+'. 【'+n.kind+'】'+n.at+'\n   '+(n.text||'このままでOK')).join('\n\n')+
    '\n\n作品ID '+current.id+' / '+current.version+' / '+current.date;
  return {title,body};
}
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    $('msg').textContent='コピーしました。チャットにも貼り付けられます。';
    draft.exported=true;
    $('clear').hidden=false;
  } catch {
    $('msg').textContent='長押しでコピーしてください。';
    const field=node('textarea');
    field.readOnly=true;
    field.value=text;
    $('msg').append(field);
    field.select();
  }
}
$('copyText').onclick=()=>{
  const m=message();
  if(m) copy(m.title+'\n'+m.body);
};
$('issue').onclick=()=>{
  const m=message();
  if(!m) return;
  const url=new URL('https://github.com/honami341/review-inbox/issues/new');
  url.searchParams.set('title',m.title);
  url.searchParams.set('body',m.body);
  if(url.href.length>7000) {
    url.searchParams.delete('body');
    $('msg').textContent='長文のため「コピー」を押し、GitHubの本文に貼り付けてください。';
    const link=node('a',' 本文を貼りに行く ↗');
    link.href=url.href;
    link.target='_blank';
    link.rel='noreferrer';
    link.style.textDecoration='underline';
    $('msg').append(link);
    return;
  }
  window.open(url.href,'_blank','noopener,noreferrer');
  draft.exported=true;
  $('clear').hidden=false;
  $('msg').textContent='GitHubで作成を確定してください。開けない場合はコピーしてチャットへ。';
};
takeKey();
