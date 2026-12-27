'use strict';
const $ = id => document.getElementById(id);
const names = {all:'すべて',web:'Web',video:'動画',image:'画像'};
const drafts = new Map();
let catalog = [], key, current, filter = 'all', clip, frame, observer, timer, scrollTop = 0;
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
async function read(path, secret, signal, size) {
  const response = await fetch('./'+path,{cache:'no-store',signal,credentials:'omit',redirect:'error'});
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
  showCards();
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
$('query').oninput=showCards;
function searchable(s) {
  return s.normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-96));
}
function showCards() {
  const dates = [...new Set(catalog.filter(i=>!i.sample).map(i=>i.date))].sort().reverse();
  const recent = dates.length > 1 ? dates.slice(0,2) : [];
  const choices = [['all',names.all], ...recent.map(day=>[day,day.slice(5).replace('.','/')])];
  for (const [type,name] of Object.entries(names)) {
    if (type !== 'all' && catalog.some(i=>i.type===type)) choices.push([type,name]);
  }
  if (!choices.some(([value])=>value===filter)) filter='all';
  const words=searchable($('query').value.trim()).split(/\s+/).filter(Boolean);
  const visible = catalog.filter(i=>(filter==='all'||i.type===filter||(!i.sample&&i.date===filter))
    && words.every(w=>searchable([i.title,i.version,i.id,i.date,i.keywords||''].join(' ')).includes(w)));
  $('total').textContent = visible.length;
  $('filters').replaceChildren();
  for (const [value,label] of choices) {
    const b = button(label,()=>{filter=value;showCards()});
    selected(b,filter===value);
    $('filters').append(b);
  }
  $('cards').replaceChildren();
  for (const item of visible) {
    const b = button(null,()=>enter(item),'card');
    const preview = node('div',null,'cover');
    const img = node('img');
    img.alt = '';
    img.loading = 'lazy';
    img.src = item.poster || './cover.svg';
    const tag = node('span',names[item.type],'tag');
    tag.prepend(icon(item.type==='video'?'film':item.type));
    preview.append(img,tag);
    if(item.type==='video') preview.append(node('span',null,'play'),node('span',time(item.duration),'duration'));
    const caption = node('div',null,'caption');
    const label = node('div');
    const mb = (item.bytes / 1e6);
    label.append(node('strong',item.title),node('div',[item.version,item.date,(mb<.1?'<0.1':mb.toFixed(1))+' MB'].join('  ·  '),'meta'));
    caption.append(label,icon('arrow'));
    b.append(preview,caption);
    $('cards').append(b);
  }
  $('guide').textContent = visible.length ? '作品を開くと、見ている箇所に指示を残せます。' : '該当する作品がありません。日付や検索語を変えてください。';
}
async function enter(item) {
  scrollTop=window.scrollY;
  history.pushState({view:true},'',location.pathname);
  current = item;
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
    const data = await read(item.file,key,request.signal,item.bytes);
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
