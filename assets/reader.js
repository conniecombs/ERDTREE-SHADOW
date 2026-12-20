/* Shared by the portal and the three static editions. Keep this file standalone. */
(() => {
  'use strict';
  const $ = (sel, host = document) => host.querySelector(sel);
  const $$ = (sel, host = document) => Array.from(host.querySelectorAll(sel));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const plain = s => String(s || '').replace(/[*\x60]/g, '').replace(/\s+/g, ' ').trim();
  const book = window.DS_DATA ? 'ds' : window.BB_STORY ? 'bb' : window.ER_STORY ? 'er' : 'home';
  const home = book === 'home';
  const keys = ['ds','bb','er'];
  const folders = {ds:'DarkSouls', bb:'Bloodborne', er:'EldenRing', home:'conniecombs.github.io'};
  const projects = {ds:'FIRSTFLAME/', bb:'bloodborne-codex/', er:'ERDTREE-SHADOW/', home:''};
  const names = {ds:'Dark Souls',bb:'Bloodborne',er:'Elden Ring',home:'The Archives'};
  const games = {ds:['Dark Souls','Dark Souls II','Dark Souls III'],bb:['Bloodborne'],er:['Elden Ring']};
  const expansions = {ds:['Artorias of the Abyss','Crown of the Sunken King','Crown of the Old Iron King','Crown of the Ivory King','Ashes of Ariandel','The Ringed City'],bb:['The Old Hunters'],er:['Shadow of the Erdtree']};
  const maxEra = {ds:9,bb:7,er:7};
  const disk = location.protocol === 'file:';
  const siblings = disk || Object.values(folders).some(f => location.pathname.split('/').includes(f));
  const hosted = 'https://conniecombs.github.io/';
  const local = k => '../' + folders[k] + '/index.html';
  function url(k, hash='') {
    if (!folders[k] || (hash && !hash.startsWith('#'))) return '#';
    if (k === book && hash) return hash;
    if (siblings && (!home || $('#links')?.value !== 'web')) return local(k) + hash;
    return hosted + projects[k] + hash;
  }
  function route(k, kind, id, era='', line='') {
    const v = encodeURIComponent(id);
    if (k==='er') return '#' + kind + '/' + (era ? era+'/' : '') + v + (line ? '/'+line : '');
    const field = {items:k==='ds'?'item':'id',story:'chapter',dialogue:'speaker'}[kind] || 'id';
    return '#' + kind + '?' + (k==='bb' && era ? 'era='+era+'&' : '') + field + '=' + v + (line ? '&line='+line : '');
  }
  const data = key => window.DS_DATA?.[key] || window[book.toUpperCase()+'_'+key.toUpperCase()];
  const main = $('main');
  document.body.dataset.archive = book;
  const panel = document.createElement('dialog');
  panel.className = 'ar-panel'; panel.setAttribute('aria-labelledby','ar-heading');
  panel.innerHTML = '<div class="ar-hd"><h2 id="ar-heading"></h2><button type="button" aria-label="Close panel" data-ar-close>Close ×</button></div><div class="ar-in"></div>';
  const body = $('.ar-in',panel);
  const toast = document.createElement('div'); toast.className='ar-status'; toast.setAttribute('role','status');
  document.body.append(panel,toast);
  let timer;
  function say(message) {
    if (panel.open) panel.append(toast); else document.body.append(toast);
    toast.textContent=message; toast.hidden=false;
    clearTimeout(timer); timer=setTimeout(()=>toast.hidden=true,3200);
  }
  panel.addEventListener('close',()=>{body.replaceChildren(); document.body.append(toast); toast.hidden=true; panel.removeAttribute('data-view')});
  panel.addEventListener('click',e=>{
    if (e.target.closest('[data-ar-close]') || e.target.closest('a[href]:not([target])')) panel.close();
    if (e.target===panel) {
      const r=panel.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) panel.close();
    }
  });
  panel.addEventListener('keydown',e=>e.stopPropagation());
  function show(title,html,view='') {
    panel.dataset.view=view;
    $('#ar-heading',panel).textContent=title;
    body.innerHTML=html;
    if (!panel.open) panel.showModal();
    panel.scrollTop=0; body.scrollTop=0;
  }
  const btn=(tool,label,attrs='')=>`<button type="button" data-tool="${tool}" ${attrs}>${esc(label)}</button>`;
  const external=(href,label)=>`<a target="_blank" rel="noopener noreferrer" href="${esc(href)}">${esc(label)} ↗</a>`;
  const link=(k,h,label)=>`<a href="${esc(url(k,h))}">${esc(label)}</a>`;

  // Separate lists avoid overwriting another tab's notes when progress changes.
  const cache=new Map();
  let volatile=false;
  function read(key,fallback) {
    try {
      const value=volatile ? cache.get(key) : localStorage.getItem('fbg.2.'+key);
      return value ? JSON.parse(value) : fallback;
    } catch { return fallback }
  }
  function save(key,value) {
    const text=JSON.stringify(value);
    cache.set(key,text);
    try { localStorage.setItem('fbg.2.'+key,text); return true }
    catch { volatile=true; say('Browser storage is unavailable. Changes last only in this tab.'); return false }
  }
  let prefs=read('spoilers',{enabled:false,books:{}});
  const settings=k=>prefs.books[k] || {games:[],dlc:[],era:0};
  const complete=k=>!prefs.enabled || (settings(k).era>=maxEra[k] && games[k].every(g=>settings(k).games.includes(g)) && expansions[k].every(d=>settings(k).dlc.includes(d)));
  const protectedBook=k=>k==='home' ? keys.some(v=>!complete(v)) : !complete(k);
  function allowed(k,era,c) {
    if (complete(k)) return true;
    const p=settings(k), dlc=c.dlc;
    const required=c.games?.length?c.games:[games[k][k==='ds' ? (era<=3?0:era<=5?1:2) : 0]];
    const releases=c.dlcs?.length ? c.dlcs : [dlc];
    return era<=p.era && required.every(g=>p.games.includes(g)) && releases.every(d=>
      d==='Both' ? expansions[k].every(a=>p.dlc.includes(a)) : !expansions[k].includes(d) || p.dlc.includes(d));
  }
  function spoilerSettings() {
    show('Spoiler controls',`<form id="ar-spoilers"><label class="ar-check"><input type="checkbox" name="enabled" ${prefs.enabled?'checked':''}> Protect unfinished stories</label>
      <p>Choose which games and expansions you have finished. Set the last era you want to see in each chronicle. The timeline shows chapters in your selected releases up to that point. Other pages stay closed until you reveal them or finish that codex.</p>
      <p>Chapters can refer to later events. These controls filter whole entries, not individual sentences.</p>
      <div class="ar-grid">${keys.map(k=>`<fieldset><legend>${names[k]}</legend>
        ${['games','dlc'].map(prop=>(prop==='games'?games[k]:expansions[k]).map(t=>`<label><input type="checkbox" name="${k}-${prop}" value="${esc(t)}" ${settings(k)[prop].includes(t)?'checked':''}> ${esc(t)}</label>`).join('')).join('')}
        <label>Read through<select name="${k}-era">${Array.from({length:maxEra[k]+1},(_,i)=>`<option value="${i}" ${i===settings(k).era?'selected':''}>${i?'Era '+i:'No eras yet'}</option>`).join('')}</select></label>
        <button type="button" data-finish="${k}">Mark all complete</button></fieldset>`).join('')}</div>
        <div class="ar-actions"><button type="submit">Save settings</button></div></form>`);
    const form=$('form',body);
    $$('[data-finish]',form).forEach(b=>b.onclick=()=>{const f=b.closest('fieldset'); $$('input',f).forEach(c=>c.checked=true);$('select',f).value=maxEra[b.dataset.finish]});
    form.onsubmit=e=>{
      e.preventDefault();const fields=new FormData(form);
      prefs={enabled:fields.has('enabled'),books:{}};
      for(const k of keys) prefs.books[k]={era:Number(fields.get(k+'-era')),games:fields.getAll(k+'-games'),dlc:fields.getAll(k+'-dlc')};
      const saved=save('spoilers',prefs);panel.close(); revealHash=null;refresh();
      window.dispatchEvent(new Event('archivepreferences'));
      if(!saved)setTimeout(()=>say('Settings apply to this tab only.'),100);
    };
  }
  const cleanText=s=>plain(s).replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g,(_,key,label)=>label||key);
  const short=s=>s.length<=345?s:s.slice(0,340).replace(/\s\S*$/,'')+'…';
  function reference(k,ref) {
    const item=ref.item_id || (ref.kind==='item'&&ref.record_id);
    const speaker=ref.speaker_id || (ref.kind==='dialogue'&&ref.record_id);
    if(item)return link(k,route(k,'items',item),ref.source);
    if(!speaker)return esc(ref.source);
    const first=ref.line_start ?? ref.line_ids?.[0], last=ref.line_end ?? ref.line_ids?.at(-1);
    let h=route(k,'dialogue',speaker,'',first);
    if(k!=='er' && last && last!==first)h+='&end='+last;
    return link(k,h,ref.source)+(ref.cut||ref.is_cut?' · Cut content':'');
  }
  function timeline(start=home?'ds':book) {
    const choices=home?keys:[book];
    show('Chronicle timeline',`<div class="ar-actions">${choices.map(k=>btn('timeline',names[k],`data-k="${k}" aria-pressed="${k===start}"`)).join('')}${btn('spoilers','Spoiler controls')}</div>
      <label class="ar-field">Find an event or person<input type="search" id="ar-event" placeholder="Filter chapters"></label>
      <div id="ar-eras"></div>`,'timeline');
    const timeline=home?window.PORTAL_DATA.books[start]:data('story');
    const people=home ? new Map(Object.entries(timeline.people)) : new Map();
    if(!home) for(const ch of data('characters').characters) for(const label of [ch.name,ch.id,...(ch.aliases||[])]) if(label && !people.has(label.toLowerCase()))people.set(label.toLowerCase(),ch.id);
    const seen=read('finished',[]);
    const render=()=>{
      const q=$('#ar-event').value.trim().toLowerCase();
      let n=0;
      const html=timeline.eras.map((e,i)=>{
        const chapters=e.chapters.map((c,j)=>{
          if(!allowed(start,i+1,{...c,dlc:c.dlc||e.dlc}))return '';
          const figures=c.key_figures || [];
          if(q && ![c.title,e.title,c.summary,...figures].join(' ').toLowerCase().includes(q))return '';
          const hash=route(start,'story',c.id,e.id);
          const refs=c.citations || [];
          n++;
          return `<details class="ar-event"><summary><small>${seen.includes(start+'/'+c.id)?'Read · ':''}${i+1}.${j+1}</small> ${esc(c.title.replace(/^Chapter \S+ — /,''))}</summary>
            <p>${esc(short(cleanText(c.summary||c.content||c.subtitle)))}</p><div class="ar-links">${figures.map(f=>{const id=people.get(f.toLowerCase());return id?link(start,route(start,'characters',id),f):link(start,'#search?q='+encodeURIComponent(f),f)}).join(' · ')}</div>
            ${refs.slice(0,2).map(ref=>`<blockquote>${esc(short(plain(ref.quote)))}<cite>${reference(start,ref)}</cite></blockquote>`).join('')}
            ${link(start,hash,'Read chapter and sources →')}</details>`;
        }).join('');
        return chapters?`<section class="ar-era"><h3>Era ${i+1} · ${esc(e.title)}</h3>${chapters}</section>`:'';
      }).join('');
      $('#ar-eras').innerHTML=`<p role="status">${n} chapters${complete(start)?'':' · Spoiler controls active'}</p>`+html;
    };
    $('#ar-event').oninput=render;render();
  }
  function relations(){
    const graph=data('world').lineage_graph;
    const nodes=new Map(graph.nodes.map(n=>[n.id,n]));
    const characters=new Set(data('characters').characters.map(x=>x.id));
    const label=id=>nodes.get(id)?.label || nodes.get(id)?.name || id;
    function node(id) {
      const n=nodes.get(id),cid=n?.char_id||id;
      if(characters.has(cid))return link(book,route(book,'characters',cid),label(id));
      if(n?.god_id)return link(book,'#world/gods/'+n.god_id,label(id));
      return esc(label(id));
    }
    show('Relationship index','<label class="ar-field">Find a name or relationship<input type="search" id="ar-relation" placeholder="Filter connections"></label><div id="ar-pairs"></div>');
    const render=()=>{
      const q=$('#ar-relation').value.toLowerCase();
      const results=graph.edges.map(e=>{
        const a=e.source||e.from, b=e.target||e.to;
        if(![label(a),label(b),e.relation].join(' ').toLowerCase().includes(q))return '';
        const inferred=e.disputed || /interpret|inferred|unresolved|strongly supported|theory|disputed/i.test(e.evidence||e.relation);
        return `<div class="ar-pair ${inferred?'ar-inferred':''}"><b>${node(a)}</b><span>${esc(e.relation)}${inferred?'<small> · '+esc(e.evidence||'Interpretation')+'</small>':''}</span><b>${node(b)}</b></div>`;
      }).filter(Boolean);
      $('#ar-pairs').innerHTML=`<p role="status">${results.length} connections</p>`+results.join('');
    };
    $('#ar-relation').oninput=render;render();
  }
  function gallery(k=home?'ds':book,active=0) {
    const all=window.ARCHIVE_MEDIA;
    const {images,trailers}=all[k];
    const image=images[active];
    const open=complete(k);
    show('Official gallery',`<div class="ar-actions">${Object.keys(all).map(x=>btn('gallery',names[x],`data-k="${x}" aria-pressed="${k===x}"`)).join('')}</div>
    <div id="ar-media">${open?'':'<p>Gallery images and trailers may reveal later areas or bosses. <button data-uncover>Show this gallery</button></p>'}</div>`,'gallery');
    function render(){
      const selected=$('#ar-media');
      selected.innerHTML=`<figure><img src="${image.file}" alt="${esc(image.alt)}"><figcaption><strong>${esc(image.game)}</strong> · ${esc(image.alt)}<br>Screenshot from ${external(image.source,k==='bb'?'PlayStation Store':'Steam')} · ${external(image.original,'Original image')}</figcaption></figure>
        <div class="ar-strip">${images.map((m,i)=>`<button data-still="${i}" aria-label="${esc(m.alt)}" aria-pressed="${i===active}"><img src="${m.file}" alt=""></button>`).join('')}</div>
        <h3>Official trailers</h3><p>Videos connect to YouTube only when selected. Offline copies include the stills.</p><div id="ar-video"></div>
        ${trailers.map(t=>`<div class="ar-trailer"><button type="button" data-watch="${t.id}">▷ ${esc(t.game)} · ${esc(t.title)}</button> ${external('https://www.youtube.com/watch?v='+t.id,t.channel)}</div>`).join('')}
        <p>Game footage and screenshots © their respective publishers.</p>`;
      $$('[data-still]',body).forEach(b=>b.onclick=()=>{gallery(k,Number(b.dataset.still));$('[data-still="'+b.dataset.still+'"]',body).focus({preventScroll:true})});
      $$('[data-watch]',body).forEach(b=>b.onclick=()=>{
        const v=trailers.find(t=>t.id===b.dataset.watch);
        const video=$('#ar-video');
        const player=document.createElement('iframe');
        player.title=v.game+' · '+v.title;
        player.allow='fullscreen; encrypted-media; picture-in-picture';
        player.referrerPolicy='strict-origin-when-cross-origin';
        player.src='https://www.youtube-nocookie.com/embed/'+v.id;
        video.replaceChildren(player);
        const info=document.createElement('p');
        info.innerHTML=`If playback is unavailable here, ${external('https://www.youtube.com/watch?v='+v.id,'watch on '+v.channel)}.`;
        video.append(info);
        video.scrollIntoView({block:'nearest'});player.focus({preventScroll:true});
      });
    }
    if(open)render();else $('[data-uncover]').onclick=render;
  }
  function evidence(){
    show('How to read the evidence',`<p>Each label describes the support for a claim. Follow a citation to compare the argument with the original text in context.</p>
      <dl>${Object.entries({'Confirmed':'The released text or scene directly states or shows this detail.', 'Strongly supported':'Independent details converge on this reading, with a step of inference.',Interpretation:'An argument drawn from the text. Other readings are possible.', Unresolved:'The sources leave competing explanations open.', 'Cut content':'The record is marked unused. It can illuminate development history but does not establish an event in the released story.'}).map(([a,b])=>`<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>
      <p>Numbers marked FMG identify entries in the game text tables. A shared name may have several versions, so compare the game, speaker and ID before quoting a source. English translations and editorial glosses may differ.</p>`);
  }
  function sourceOf(el) {
    const chapter=el?.closest('[data-archive-chapter]')?.dataset.archiveChapter;
    const ending=el?.closest('[data-archive-ending]')?.dataset.archiveEnding;
    const mystery=el?.closest('[data-archive-mystery]')?.dataset.archiveMystery;
    const item=el?.closest('[data-archive-item]')?.dataset.archiveItem;
    const line=el?.closest('[data-archive-line]')?.dataset.archiveLine;
    let h=location.hash||'#overview',title=document.title,desc='',record;
    if(chapter) {
      const era=data('story').eras.find(e=>e.chapters.some(c=>c.id===chapter));
      record=era?.chapters.find(c=>c.id===chapter);
      if(record)h=route(book,'story',chapter,era.id);
    } else if(ending||mystery){
      const pool=ending?data('endings').endings:data('story').mysteries_resolved;
      record=pool.find(e=>e.id===(ending||mystery));
      h=route(book,ending?'endings':'mysteries',ending||mystery);
    } else if(item) {
      const items=data('items');
      record=items.items.find(x=>x.id===item)||items.loading_screens?.find(x=>x.id===item);
      h=route(book,'items',item);
    } else if(line) {
      const speaker=el.closest('[data-archive-line]').dataset.archiveSpeaker || (book==='er'?h.split('/')[1]:new URLSearchParams(h.split('?')[1]).get('speaker'));
      const speakers=data('dialogue').speakers;
      const lookup=p=>p.sections.flatMap(s=>s.lines).find(l=>String(l.fmg_id)===line);
      const sp=speakers.find(p=>p.speaker_id===speaker && lookup(p))||speakers.find(lookup);
      if(sp){
        const row=lookup(sp);
        title=(sp.speaker_name||sp.name)+' · '+line;
        desc=row.text+(row.notes?' — '+row.notes:'');
        h=route(book,'dialogue',sp.speaker_id,'',line);
      }
    } else {
      const heading=$('h1',main);
      title=heading?.textContent.trim() || names[book];
      const id=book==='er'?h.split('/')[1]:new URLSearchParams(h.split('?')[1]).get('id');
      if(h.startsWith('#characters')&&id)record=data('characters').characters.find(x=>x.id===id);
      const showing=$$('[data-archive-chapter],[data-archive-ending],[data-archive-mystery]',main).find(a=>a.getBoundingClientRect().top<innerHeight*0.65 && a.getBoundingClientRect().bottom>100);
      if(showing)return sourceOf(showing);
    }
    if(record){
      title=[record.name||record.title,record.variant_label].filter(Boolean).join(' · ');
      desc=plain(record.caption||record.answer_short||record.summary||record.content||record.info||record.text).slice(0,2500);
    }
    return {k:book,h,title,desc,at:Date.now(),y:Math.round(scrollY)};
  }
  const keyOf=r=>r.k+':'+r.h;
  const entryLink=(r,label)=>link(r.k,r.h,label||r.title);
  function shelfButtons(subject,mode='article'){
    const group=document.createElement('div'); group.className='ar-actions ar-source';
    const tools=mode==='line'?[['clip','Compare'],['share','Link']]:[['pin','Bookmark'],['note','Note'],['clip','Compare'],['share','Copy link']];
    if(mode==='chapter')tools.push(['finish',read('finished',[]).includes(book+'/'+subject.dataset.archiveChapter)?'Mark unread':'Mark read']);
    group.innerHTML=tools.map(([k,v])=>btn(k,v)).join('');
    if(mode==='line'||mode==='item'){
      group.addEventListener('click',e=>{
        const b=e.target.closest('button');
        if(b){e.stopPropagation();act(b,subject)}
      });
      subject.append(group);
    } else {
      const heading=$('h2,h3,h4',subject);
      if(heading)heading.after(group);else subject.prepend(group);
    }
  }
  function remember(row){
    const list=read('pins',[]);
    const idx=list.findIndex(x=>keyOf(x)===keyOf(row));
    if(idx>=0)list.splice(idx,1);else list.unshift(row);
    if(save('pins',list))say(idx>=0?'Bookmark removed':'Saved to My library');
  }
  function note(row) {
    const id=keyOf(row),old=read('notes',{}),initial=old[id]?.text||'';
    show('Research note',`<p>${esc(row.title)}</p><form><label class="ar-field">Private note<textarea rows="8" maxlength="12000" placeholder="What did you notice?">${esc(initial)}</textarea></label>
      <div class="ar-actions"><button type="submit">Save note</button>${initial?'<button type="button" data-remove>Delete note</button>':''}</div>
      <p>Saved in this browser on this device. Export a backup from My library before clearing browser data.</p></form>`);
    const form=$('form',body),area=$('textarea',body);area.focus();
    form.onsubmit=e=>{
      e.preventDefault();const value=area.value.trim();
      if(!value){say('Write a note before saving.');return}
      const all=read('notes',{});
      all[id]={row,text:value};
      if(save('notes',all)){panel.close();setTimeout(()=>say('Note saved'),30)}
    };
    if(initial)$('[data-remove]',body).onclick=()=>{
      if(!confirm('Delete this note from this browser?'))return;
      const all=read('notes',{});delete all[id];save('notes',all);library('notes');
    };
  }
  function clip(r){
    const list=read('clips',[]).filter(x=>keyOf(x)!==keyOf(r));
    if(list.length>=3){compare('Remove a source first to add another.');return}
    save('clips',[...list,r]);compare();
  }
  function compare(message=''){
    const rows=read('clips',[]);
    show('Compare sources',`<p>${esc(message||'Add up to three passages, items or chapters. Close this panel to keep browsing with your selection saved.')}</p>
      <div class="ar-compare">${rows.map((r,i)=>`<article><small>${names[r.k]}</small><h3>${entryLink(r)}</h3><p>${esc(r.desc||'Open the source to read this entry.')}</p><button data-drop="${i}">Remove</button></article>`).join('')}</div>
      <div class="ar-actions">${btn('library','My library')}<button data-ar-close>Continue reading</button></div>`);
    $$('[data-drop]',body).forEach(b=>b.onclick=()=>{rows.splice(+b.dataset.drop,1);save('clips',rows);compare()});
  }
  function library(tab='pins') {
    const notes=read('notes',{});
    const rows=tab==='notes'?Object.values(notes).map(v=>v.row):read(tab,[]);
    const history=read('history',[]), finished=read('finished',[]);
    show('My library',`<div class="ar-actions">${Object.entries({pins:'Bookmarks',notes:'Notes',history:'Reading history'}).map(([t,v])=>btn('library',v,`data-tab="${t}" aria-pressed="${tab===t}"`)).join('')}${btn('compare','Compare ('+read('clips',[]).length+')')}</div>
      <p>${finished.length} chapters marked read. ${history.length?'<button data-resume>Resume reading</button>':''}</p>
      ${rows.map((r,i)=>`<div class="ar-entry"><small>${names[r.k]}</small><div>${entryLink(r,protectedBook(r.k)?'Open saved page':r.title)}
        ${tab==='notes'&&!protectedBook(r.k)?`<p>${esc(notes[keyOf(r)].text)}</p>`:''}</div>
        <button data-entry="${i}">${tab==='notes'?'Edit':tab==='pins'?'Remove':'Resume'}</button></div>`).join('')||'<p>Nothing here yet. Bookmark a page or add a note as you read.</p>'}
      <div class="ar-actions"><button id="ar-export">Export library</button>${tab==='history'?'<button id="ar-clear">Clear history</button>':''}</div>
      <p>Your notes and progress stay in browser storage. Use the local server or the published site for one library across codices. Browsers may keep separate storage for each local file.</p>`);
    function resume(r){
      const target=url(r.k,r.h);
      if(r.k===book && location.hash===r.h){panel.close();scrollTo(0,r.y);return}
      try{sessionStorage.setItem('fbg.resume',JSON.stringify(r))}catch{}
      panel.close();location.href=target;
    }
    if(history.length)$('[data-resume]').onclick=()=>resume(history[0]);
    $$('[data-entry]',body).forEach(b=>b.onclick=()=>{
      const r=rows[b.dataset.entry];
      if(tab==='notes')note(r);
      else if(tab==='pins'){remember(r);library()}
      else resume(r);
    });
    if($('#ar-clear'))$('#ar-clear').onclick=()=>{save('history',[]);library('history')};
    $('#ar-export').onclick=()=>{
      const file=new Blob([JSON.stringify({bookmarks:read('pins',[]),notes,history,finished,comparison:read('clips',[])},null,2)],{type:'application/json'});
      const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download='archive-library.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
    };
  }
  async function share(h) {
    const address=new URL(h,location.href).href;
    try{await navigator.clipboard.writeText(address);say('Link copied')}
    catch {prompt('Copy this link',address)}
  }
  let revealHash=null, gate, toolbar, tools, lastHash='', currentPage, scrollTimer;
  function act(button,subject=button) {
    const kind=button.dataset.tool, k=button.dataset.k;
    if(kind==='timeline')timeline(k);
    if(kind==='gallery')gallery(k);
    if(kind==='library')library(button.dataset.tab);
    if(kind==='evidence')evidence();
    if(kind==='spoilers')spoilerSettings();
    if(kind==='compare')compare();
    if(kind==='relations')relations();
    if(kind==='note')note(sourceOf(subject));
    if(kind==='pin')remember(sourceOf(subject));
    if(kind==='clip')clip(sourceOf(subject));
    if(kind==='share')share(home?location.href:sourceOf(subject).h);
    if(kind==='finish'){
      const id=book+'/'+subject.closest('[data-archive-chapter]').dataset.archiveChapter;
      const seen=new Set(read('finished',[]));
      if(seen.has(id))seen.delete(id);else seen.add(id);
      save('finished',[...seen]);button.textContent=seen.has(id)?'Mark unread':'Mark read';
    }
    if(kind==='focus'){
      const active=document.body.classList.toggle('ar-focus');
      $('#ar-exit').hidden=!active;
      button.setAttribute('aria-pressed',String(active));
      if(active)$('#ar-exit').focus({preventScroll:true});
    }
    if(kind==='reveal'){revealHash=location.hash; refresh()}
    if(kind==='menu'){
      show('Reading tools',`<div class="ar-actions">${btn('timeline','Timeline')+btn('relations','Relationships')+btn('gallery','Official gallery')+btn('spoilers','Spoiler controls')+btn('evidence','Evidence guide')}</div>
        <h3>On this page</h3><div class="ar-actions">${btn('pin','Bookmark')+btn('note','Write a note')+btn('share','Copy link')+btn('focus','Reading mode')+btn('compare','Compare sources')}</div>
        <h3>Switch archives</h3><div class="ar-actions">${['home',...keys].map(key=>link(key,'',names[key])).join('')}</div>`);
    }
  }
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-tool]');
    if(!b)return;
    if(panel.contains(b) && b.dataset.tool==='focus')panel.close();
    act(b);
  });
  function progress() {
    if(home||main.classList.contains('ar-hidden'))return;
    const proportion=scrollY/Math.max(1,document.documentElement.scrollHeight-innerHeight);
    $('#ar-progress').value=Math.min(100,Math.round(Math.max(0,proportion)*100));
  }
  function persist(){
    if(!currentPage)return;
    const list=read('history',[]).filter(x=>keyOf(x)!==keyOf(currentPage));
    save('history',[currentPage,...list].slice(0,75));
  }
  function renderGate() {
    const protect=protectedBook(book)&&revealHash!==location.hash;
    const chapter=$$('[data-archive-chapter]',main);
    let readable=false;
    const eras=data('story').eras;
    for(const el of chapter) {
      const id=el.dataset.archiveChapter;
      const i=eras.findIndex(e=>e.chapters.some(c=>c.id===id));
      const c=eras[i]?.chapters.find(x=>x.id===id);
      const ok=c && allowed(book,i+1,{...c,dlc:c.dlc||eras[i].dlc});
      if(ok)readable=true;
      el.classList.toggle('ar-hidden',protect&&!ok);
    }
    const partial=protect&&readable&&location.hash.startsWith('#story');
    main.classList.toggle('ar-limited',partial);
    // In protected mode hide the unfiltered TOC, era commentary and cross-links.
    $$('.ar-branch,.ar-omit',main).forEach(n=>n.classList.remove('ar-branch','ar-omit'));
    if(partial){
      for(const el of chapter){
        for(let p=el.parentElement;p&&p!==main;p=p.parentElement)p.classList.add('ar-branch');
      }
      for(const el of [main,...$$('.ar-branch',main)]){
        for(const child of el.children)if(!child.matches('.ar-branch,[data-archive-chapter]'))child.classList.add('ar-omit');
      }
    }
    const block=protect&&!partial;
    main.classList.toggle('ar-hidden',block);
    for (const el of $$('#source-drawer,#detail-drawer,#drawer-backdrop,.drawer-overlay'))el.classList.toggle('ar-hidden',block);
    gate.hidden=!protect;
    if(protect){
      gate.innerHTML=`<h2>${partial?'Reading selected chapters':'Spoiler protection is on'}</h2>
      <p>${partial?'The full chapter list and era summary are hidden.':'Use the timeline to explore chapters up to your chosen milestone. This page may include later events.'}</p>
      <div class="ar-actions">${btn('timeline','Open timeline')+btn('spoilers','Edit progress')+btn('reveal','Reveal this page')}</div>`;
    }
  }
  function decorate(){
    for(const el of $$('[data-archive-chapter],[data-archive-ending],[data-archive-mystery]',main)){
      if(!$('.ar-source',el))shelfButtons(el,el.hasAttribute('data-archive-chapter')?'chapter':'article');
    }
    for(const el of $$('[data-archive-item]'))if(!$('.ar-source',el))shelfButtons(el,'item');
    for(const el of $$('[data-archive-line]'))if(!$('.ar-source',el))shelfButtons(el,'line');
    if(location.hash.startsWith('#lineage')&&!$('#ar-index',main)) {
      const h=$('h1',main);
      if(h)h.insertAdjacentHTML('afterend','<div class="ar-actions" id="ar-index">'+btn('relations','Search relationships')+'</div>');
    }
    if(location.hash.startsWith('#story')&&!$('#ar-story',main)){
      const h=$('h1',main);
      if(h)h.insertAdjacentHTML('afterend','<div class="ar-actions" id="ar-story">'+btn('timeline','Explore the timeline')+'</div>');
    }
    if(!location.hash||location.hash.startsWith('#overview')){
      const h=$('h1',main),photo=window.ARCHIVE_MEDIA?.[book]?.images[0];
      if(h&&photo&&!$('#ar-plate',main))h.insertAdjacentHTML('afterend',`<button type="button" data-tool="gallery" id="ar-plate"><img src="${photo.file}" alt="${esc(photo.alt)}"><span>View screenshots &amp; trailers ↗</span></button>`);
    }
  }
  function refresh(){
    for(const b of $$('[data-tool="spoilers"]'))b.setAttribute('aria-pressed',String(prefs.enabled));
    if(home)return;
    decorate();renderGate();progress();
    const hash=location.hash||'#overview';
    const heading=$('h1',main);
    if(!heading)return;
    if(lastHash===hash && !main.classList.contains('ar-hidden') && currentPage)return;
    lastHash=hash;
    if(main.classList.contains('ar-hidden')){document.title=names[book]+' · Spoiler protection';currentPage=null;return}
    const entry=sourceOf(null);
    const name=hash.match(/^#([^/?]+)/)?.[1];
    const item=$('[data-archive-item]');
    if(item && name==='items')Object.assign(entry,sourceOf(item));
    const selected=$$('[data-archive-chapter],[data-archive-mystery],[data-archive-ending]',main).find(e=>hash.includes(e.dataset.archiveChapter||e.dataset.archiveMystery||e.dataset.archiveEnding));
    if(selected)Object.assign(entry,sourceOf(selected));
    if(selected || (item && name==='items'))document.title=entry.title+' · '+names[book]+' | The Archives';
    currentPage=null;
    if(name!=='overview' && name!=='search') {
      currentPage={...entry,h:hash,desc:'',y:0};persist();
    }
    try{
      const r=JSON.parse(sessionStorage.getItem('fbg.resume')||'null');
      if(r&&r.k===book&&r.h===hash) {
        sessionStorage.removeItem('fbg.resume');
        setTimeout(()=>{if(location.hash===r.h)scrollTo({top:r.y,behavior:'instant'})},380);
      }
    }catch{}
  }
  function init(){
    if(home){refresh();return}
    toolbar=document.createElement('div');toolbar.className='ar-bar';
    toolbar.innerHTML=`<a href="${url('home')}" class="ar-home">‹ Archives</a>
      <span class="ar-wide">${btn('timeline','Timeline')+btn('gallery','Gallery')+btn('spoilers','Spoilers')+btn('focus','Reading mode')}</span>
      ${btn('library','My library')+btn('menu','Tools')}</div>`;
    gate=document.createElement('div');gate.className='ar-gate';gate.hidden=true;
    main.before(toolbar,gate);
    document.body.insertAdjacentHTML('beforeend','<progress max="100" value="0" aria-label="Page reading progress" id="ar-progress"></progress><button id="ar-exit" data-tool="focus" hidden>Exit reading mode ×</button>');
    let queued=false;
    function schedule(){
      if(queued)return;
      queued=true;
      requestAnimationFrame(()=>{queued=false;refresh()});
    }
    const observer=new MutationObserver(changes=>{
      if(changes.some(change=>[...change.addedNodes].some(n=>n.nodeType===1 && !n.matches('.ar-source,.ar-actions,[data-tool]'))))schedule();
    });
    for(const host of [main,...$$('#source-drawer,#detail-drawer')])observer.observe(host,{childList:true,subtree:true});
    window.addEventListener('hashchange',()=>{revealHash=null;schedule()});
    window.addEventListener('scroll',()=>{
      progress();if(!currentPage)return;
      currentPage.y=Math.round(scrollY);
      clearTimeout(scrollTimer);scrollTimer=setTimeout(persist,400);
    },{passive:true});
    window.addEventListener('pagehide',persist);
    refresh();
  }
  addEventListener('storage',e=>{if(e.key==='fbg.2.spoilers'){prefs=read('spoilers',prefs);revealHash=null;refresh();dispatchEvent(new Event('archivepreferences'))}});
  window.Archive={esc,url,route,names,btn,link,complete,allowed,protectedBook,share,read,save,say,clip};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
