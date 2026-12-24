import { icon } from './icons';
import { formatRaceTime } from '../gameplay/RaceState';
import type { RaceResult } from '../gameplay/RaceState';

export function results(root: HTMLElement, result: RaceResult, playAgain: () => void, menu: () => void) {
  const modal = root.querySelector<HTMLElement>('#modal-root')!; modal.classList.add('open');
  modal.innerHTML = `<div class="modal-backdrop"></div><section class="modal result-modal" role="dialog" aria-modal="true" aria-labelledby="result-title"><div class="result-medal ${result.rating.toLowerCase()}">${icon('flag',38)}<span>${result.rating}</span></div><span class="eyebrow">RACE COMPLETE / 01</span><h2 id="result-title">Beautiful flying<span>.</span></h2><p>You made it through the valley.</p><div class="final-score"><span>FINAL SCORE</span><strong id="animated-score">0000</strong></div><div class="result-grid"><div><span>TOTAL TIME</span><b>${formatRaceTime(result.time)}</b></div><div><span>RINGS</span><b>${result.rings} / 10</b></div><div><span>RING SCORE</span><b>${result.ringScore}</b></div><div><span>TIME BONUS</span><b>+${result.timeBonus}</b></div></div><div class="result-actions"><button class="primary-button" id="play-again">${icon('reset',18)} PLAY AGAIN</button><button class="secondary-button" id="main-menu">${icon('home',18)} MAIN MENU</button></div></section>`;
  modal.querySelector('#play-again')!.addEventListener('click', playAgain); modal.querySelector('#main-menu')!.addEventListener('click', menu);
  const el = modal.querySelector<HTMLElement>('#animated-score')!; const start = performance.now(); let frame = 0;
  const tick = (now: number) => { if (!el.isConnected) return; const t = Math.min(1, (now - start) / 950); el.textContent = String(Math.round(result.finalScore * (1 - Math.pow(1 - t, 3)))).padStart(4, '0'); if (t < 1) frame = requestAnimationFrame(tick); };
  frame = requestAnimationFrame(tick); modal.dataset.animation = String(frame);
}
