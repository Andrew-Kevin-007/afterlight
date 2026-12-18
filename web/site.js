const menu=document.querySelector('#menu');
const header=document.querySelector('header');
function toggle(open){
  header.classList.toggle('expanded',open);
  menu.setAttribute('aria-expanded',String(open));
  menu.textContent=open?'Close':'Menu';
}
menu.onclick=()=>toggle(!header.classList.contains('expanded'));
header.querySelector('nav').onclick=()=>toggle(false);
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&header.classList.contains('expanded')){toggle(false);menu.focus();}
});
for(const a of header.querySelectorAll('a')){
  if(a.pathname.replace(/\/$/,'')===location.pathname.replace(/\/$/,'')&&!a.hash) a.setAttribute('aria-current','page');
}
function openQuestion(){
  const target=document.getElementById(location.hash.slice(1));
  if(target?.tagName==='DETAILS')target.open=true;
}
openQuestion();
addEventListener('hashchange',openQuestion);
const help=document.querySelector('#topics');
if(help){
  help.oninput=()=>{
    const topics=[...document.querySelectorAll('details')];
    for(const item of topics) item.hidden=!item.textContent.toLowerCase().includes(help.value.trim().toLowerCase());
    document.querySelector('#noMatch').hidden=topics.some(item=>!item.hidden);
  };
}
