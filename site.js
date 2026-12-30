// Install button, and the six marks struck one after the other. No tracking.
const app = document.body.dataset.app, get = document.getElementById('get');
let ready = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); ready = e; });
get.addEventListener('click', async e => {
  if (ready) {
    e.preventDefault();
    ready.prompt();
    const { outcome } = await ready.userChoice;
    ready = null;
    if (outcome === 'accepted') return;
    location.href = app;
  } else if (/iphone|ipad|ipod/i.test(navigator.userAgent) && !navigator.standalone) {
    e.preventDefault();                       // iPhones have no install button: show the three steps
    document.getElementById('install').scrollIntoView();
  }
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register(app.replace(/app\/$/, '') + 'sw.js').catch(() => {});

const six = document.querySelector('.six ul');
if (six && 'IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const marks = [...six.children];
  if (six.getBoundingClientRect().top > innerHeight) {
    marks.forEach(li => li.classList.add('off'));
    new IntersectionObserver((en, ob) => {
      if (!en.some(x => x.isIntersecting)) return;
      ob.disconnect();
      marks.forEach((li, i) => setTimeout(() => { li.classList.remove('off'); li.classList.add('hit'); }, 150 + i * 140));
    }, { threshold: .2 }).observe(six);
  }
}
