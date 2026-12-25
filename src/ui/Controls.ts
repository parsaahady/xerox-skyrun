import { icon } from './icons';

export function controls(root: HTMLElement, onClose: () => void = () => {}) {
  const modal = root.querySelector<HTMLElement>('#modal-root')!;
  modal.classList.add('open');
  modal.innerHTML = `<div class="modal-backdrop"></div>
    <section class="modal controls-modal" role="dialog" aria-modal="true" aria-labelledby="controls-title">
      <div class="modal-heading">
        <div><span class="eyebrow">THREE EASY STEPS / 02</span><h2 id="controls-title">How to play<span>.</span></h2></div>
        <button class="icon-button close-modal" aria-label="Close how to play">${icon('close', 22)}</button>
      </div>
      <p class="persian-instruction" lang="fa" dir="rtl">بدنت رو به چپ و راست ببر، با دستِ بالا ارتفاع رو تنظیم کن و برای توربو دستت رو مشت کن!</p>
      <div class="steps">
        <article><span class="step-number">01</span><div class="step-illustration">${icon('camera', 43)}<i></i>${icon('body', 43)}</div><h3>Instant 0.5s lock</h3><p>Stand in view and raise either hand. If both hands show, the higher raised hand auto-locks.</p></article>
        <article><span class="step-number">02</span><div class="step-illustration">${icon('arrow-left', 29)}${icon('hand', 43)}${icon('arrow', 29)}</div><h3>Steer &amp; match height</h3><p>Body leans or steps steer left/right. Raise or lower your locked hand to hit high and low rings.</p></article>
        <article><span class="step-number">03</span><div class="step-illustration">${icon('bolt', 38)}${icon('target', 38)}${icon('flag', 38)}</div><h3>Fist for turbo</h3><p>Close your fist for instant turbo speed to beat the Gold time. Collect all 10 rings, then finish.</p></article>
      </div>
      <div class="safety-note">${icon('info', 18)} Forward flight is automatic. Keyboard fallback: A / D or ← / → to steer; W / S or ↑ / ↓ for altitude; Shift for turbo. All AI runs 100% locally.</div>
      <div class="modal-footer"><span>PARALLEL LOW-LATENCY TRACKING · LOCAL ONLY</span><button class="primary-button compact close-modal">GOT IT ${icon('check', 17)}</button></div>
    </section>`;
  modal.querySelectorAll('.close-modal,.modal-backdrop').forEach(el => el.addEventListener('click', () => {
    modal.classList.remove('open');
    modal.innerHTML = '';
    onClose();
  }));
}
