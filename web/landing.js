const el = id => document.getElementById(id);
const video = document.querySelector('.film video');
const button = el('motion');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const motion = enabled => {
  document.body.classList.toggle('moving', enabled);
  button.textContent = enabled ? 'Ⅱ' : '▶';
  button.setAttribute('aria-label', (enabled ? 'Pause' : 'Play') + ' product film and motion');
};
if (matchMedia('(max-width:650px)').matches) video.poster = '/console-tour-phone.webp';
function play() {
  video.play().catch(() => motion(false));
}
video.onplaying = () => motion(true);
video.onpause = () => motion(false);
button.onclick = () => video.paused ? play() : video.pause();
reduce.onchange = () => { if (reduce.matches) video.pause(); };
if (!reduce.matches && !navigator.connection?.saveData) play();
video.ontimeupdate = () => {
  const time = video.currentTime;
  const recovery = time >= 4.4 && time < 9.2;
  document.querySelector('.overlay').classList.toggle('shown', time > 1.45 && time < 9.2);
  el('clipTitle').textContent = recovery ? 'Post-quantum recovery' : 'Key handover';
  el('clipCopy').textContent = recovery
    ? 'The contract released 10 XLM. The new address could now pay 8 XLM, more than its starting balance of 5.'
    : 'The old key lost permission. The backup paid 2.75 XLM from the same address.';
};
const choices = [
  ['Test a recovery plan',el('description').textContent,'Try the live demo','/demo'],
  ['Sign with a wallet','Review a transaction from an app and sign it with your Stellar wallet.','Explore Varial','https://varialwallet.com/'],
  ['Build a transaction','Choose operations and parameters, inspect the envelope and sign a Stellar transaction.','Open Stellar Lab','https://lab.stellar.org/'],
  ['Require more approvals','Add multisignature protection and review transactions with an additional signer.','Explore LOBSTR Vault','https://vault.lobstr.co/'],
];
const logos = [...document.querySelectorAll('.brands button')];
logos.forEach((logo, i) => {
  logo.onclick = () => {
    logos.forEach(b => b.setAttribute('aria-pressed', String(b === logo)));
    el('toolLogo').src = logo.querySelector('img').src;
    el('toolName').textContent = logo.getAttribute('aria-label');
    const [task, description, action, href] = choices[i];
    el('task').textContent = task;
    el('description').textContent = description;
    el('toolLink').textContent = action + ' ↗';
    el('toolLink').href = href;
  };
});
