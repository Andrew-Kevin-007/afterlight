const menu=document.querySelector('#menu');
const navigation=document.querySelector('#navigation');
const app=document.querySelector('.app');
const narrow=matchMedia('(max-width: 900px)');

function currentPage(){
  const path=location.pathname.replace(/\/$/,'');
  const links=[...navigation.querySelectorAll('a')];
  const candidates=links.filter(a=>a.pathname===path);
  const active=candidates.find(a=>a.hash===location.hash)??candidates.find(a=>!a.hash);
  for(const a of links){
    if(a===active)a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
}

if(app){
  const close=document.querySelector('#hideNav');
  const sheet=document.querySelector('.sheet');
  function sidebar(open,focus=true){
    const drawer=open&&narrow.matches;
    app.classList.toggle('collapsed',!open);
    app.classList.toggle('drawer',drawer);
    navigation.hidden=!open;
    sheet.inert=drawer;
    menu.setAttribute('aria-expanded',String(open));
    if(focus)(open?close:menu).focus();
  }
  menu.onclick=()=>sidebar(true);
  close.onclick=()=>sidebar(false);
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&app.classList.contains('drawer'))sidebar(false);
  });
  document.addEventListener('click',event=>{
    if(!app.classList.contains('drawer')||menu.contains(event.target))return;
    if(!navigation.contains(event.target)||event.target.closest('a'))sidebar(false);
  });
  narrow.addEventListener('change',()=>sidebar(!narrow.matches,false));
  sidebar(!narrow.matches,false);
  const guide=document.querySelector('.help-link');
  guide.hash=document.body.classList.contains('review')?'verification':'model';
}else{
  const mast=document.querySelector('.mast');
  const resources=document.querySelector('.resources');
  const toggle=open=>{
    mast.classList.toggle('expanded',open);
    menu.setAttribute('aria-expanded',String(open));
    if(!open)resources.open=false;
  };
  menu.onclick=()=>toggle(!mast.classList.contains('expanded'));
  document.querySelector('#dismiss').onclick=()=>document.querySelector('#notice').hidden=true;
  document.addEventListener('click',event=>{
    if(!resources.contains(event.target))resources.open=false;
    if(!mast.contains(event.target)||event.target.closest('a'))toggle(false);
  });
  document.addEventListener('keydown',event=>{
    if(event.key!=='Escape')return;
    if(resources.open){
      resources.open=false;
      resources.querySelector('summary').focus();
    }else if(mast.classList.contains('expanded')){
      toggle(false);
      menu.focus();
    }
  });
  mast.addEventListener('focusout',event=>{
    if(event.relatedTarget&&!mast.contains(event.relatedTarget))toggle(false);
  });
  const pinned=()=>mast.classList.toggle('pinned',scrollY>document.querySelector('#notice').offsetHeight);
  addEventListener('scroll',pinned,{passive:true});
  narrow.addEventListener('change',()=>toggle(false));
  pinned();
}

const help=document.querySelector('#topics');
function filterTopics(){
  const topics=[...document.querySelectorAll('#main details')];
  const query=help.value.trim().toLowerCase();
  for(const item of topics)item.hidden=!item.textContent.toLowerCase().includes(query);
  document.querySelector('#noMatch').hidden=topics.some(item=>!item.hidden);
  const popular=document.querySelector('#popular');
  if(popular)popular.hidden=!!query;
}
function openQuestion(){
  const target=document.getElementById(location.hash.slice(1));
  if(target?.tagName!=='DETAILS')return;
  if(help){
    help.value='';
    filterTopics();
  }
  target.open=true;
  target.scrollIntoView({block:'start'});
}
if(help){
  document.querySelectorAll('a[href^="#"]').forEach(link=>{
    link.addEventListener('click',()=>{
      if(link.hash===location.hash)openQuestion();
    });
  });
  help.oninput=filterTopics;
  document.querySelectorAll('[data-search]').forEach(button=>{
    button.onclick=()=>{
      help.value=button.dataset.search;
      filterTopics();
      help.focus();
    };
  });
}
addEventListener('hashchange',()=>{currentPage();openQuestion();});
currentPage();
openQuestion();
