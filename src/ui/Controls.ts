import { icon } from './icons';

export function controls(root: HTMLElement, onClose: () => void = () => {}) {
  const modal = root.querySelector<HTMLElement>('#modal-root')!;
  modal.classList.add('open');
  modal.innerHTML = `<div class="modal-backdrop"></div>
    <section class="modal controls-modal" role="dialog" aria-modal="true" aria-labelledby="controls-title">
      <div class="modal-heading">
        <div><span class="eyebrow">FULL BODY FLIGHT / 02</span><h2 id="controls-title">How to play<span>.</span></h2></div>
        <button class="icon-button close-modal" aria-label="Close how to play">${icon('close', 22)}</button>
      </div>
      <p class="persian-instruction" lang="fa" dir="rtl">شانه‌هات رو به چپ و راست کج کن یا حرکت بده، بدنت رو کمی بالا و پایین ببر تا ارتفاع تغییر کنه، و با مشت کردن هر دست توربو بزن!</p>
      <div class="steps">
        <article><span class="step-number">01</span><div class="step-illustration">${icon('camera', 43)}<i></i>${icon('body', 43)}</div><h3>0.5s Body Lock</h3><p>Just stand comfortably in view for 0.5 seconds. Your shoulder center, tilt &amp; height lock automatically.</p></article>
        <article><span class="step-number">02</span><div class="step-illustration">${icon('arrow-left', 29)}${icon('body', 43)}${icon('arrow', 29)}</div><h3>Lean &amp; Rise / Dip</h3><p>Tilt or shift your shoulders left/right to bank &amp; steer. Rise slightly to climb, dip slightly to dive.</p></article>
        <article><span class="step-number">03</span><div class="step-illustration">${icon('bolt', 38)}${icon('hand', 40)}</div><h3>Fist = Pure Speed</h3><p>Close either fist anytime for Boost! Pass through rings while boosting for Overdrive surge.</p></article>
      </div>
      <div class="safety-note">${icon('info', 18)} Keyboard fallback: A / D or ← / → to steer; W / S or ↑ / ↓ for altitude; Shift for Boost. Switch themes (Alpine / Sunset / Twilight) in Settings!</div>
      <div class="modal-footer"><span>BODY STEER + HEIGHT · HAND SPEED ONLY</span><button class="primary-button compact close-modal">GOT IT ${icon('check', 17)}</button></div>
    </section>`;
  modal.querySelectorAll('.close-modal,.modal-backdrop').forEach(el => el.addEventListener('click', () => {
    modal.classList.remove('open');
    modal.innerHTML = '';
    onClose();
  }));
}
