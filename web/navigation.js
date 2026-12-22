const header = document.querySelector('.mast');
const resources = document.getElementById('resources');
function updateHeader() {
  header.classList.toggle('scrolled', scrollY > 0);
  header.classList.toggle('past-hero', scrollY > 375);
}
addEventListener('scroll', updateHeader, {passive:true});
updateHeader();
resources.addEventListener('click', e => {
  if (e.target.closest('a')) resources.hidePopover();
});
