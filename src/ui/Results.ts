import { icon } from './icons';
import { formatRaceTime, loadLeaderboard, saveLeaderboardEntry } from '../gameplay/RaceState';
import type { LeaderboardEntry, RaceResult } from '../gameplay/RaceState';

const escape = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));

function renderBoard(entries: LeaderboardEntry[]) {
  if (!entries.length) return '<p class="board-empty">No saved pilots yet — claim #1!</p>';
  return `<ol class="board-list">${entries.slice(0, 5).map((e, idx) =>
    `<li><span class="b-rank">#${idx + 1}</span><b class="b-name">${escape(e.name)}</b><span class="b-grade">${e.grade}</span><span class="b-score">${String(e.score).padStart(4, '0')}</span><span class="b-time">${formatRaceTime(e.time)}</span></li>`,
  ).join('')}</ol>`;
}

export function results(root: HTMLElement, result: RaceResult, playAgain: () => void, menu: () => void) {
  const modal = root.querySelector<HTMLElement>('#modal-root')!;
  modal.classList.add('open');
  const board = loadLeaderboard();

  modal.innerHTML = `<div class="modal-backdrop"></div>
    <section class="modal result-modal" role="dialog" aria-modal="true" aria-labelledby="result-title">
      <div class="result-top">
        <div class="result-medal ${result.rating.toLowerCase()}">
          <b class="grade-letter">${result.grade}</b>
          <span>${result.rating}</span>
        </div>
        <div class="result-head-copy">
          <span class="eyebrow">RACE COMPLETE ${result.isPersonalBest ? '· ★ NEW PERSONAL BEST!' : '/ 02'}</span>
          <h2 id="result-title">Beautiful flying<span>.</span></h2>
          <p class="result-stats-line">Accuracy <b>${result.accuracy}%</b> · Peak Speed <b>${result.peakSpeed.toFixed(1)} m/s</b> · Max Streak <b>${result.maxStreak}</b></p>
        </div>
        <div class="final-score compact-score">
          <span>FINAL SCORE</span>
          <strong id="animated-score">0000</strong>
        </div>
      </div>

      <div class="result-columns">
        <div class="result-breakdown">
          <h3>SCORE BREAKDOWN</h3>
          <div class="breakdown-row"><span>Rings Base (${result.rings}/10)</span><b>+${result.ringScore}</b></div>
          <div class="breakdown-row"><span>Precision (${result.perfects} Perfect · ${result.greats} Great)</span><b>+${result.precisionBonus}</b></div>
          <div class="breakdown-row"><span>Combo Multiplier (Max ${result.maxStreak})</span><b>+${result.comboBonus}</b></div>
          <div class="breakdown-row"><span>Gold ×2 + Turbo Rings (${result.turboRings})</span><b>+${result.goldBonus + result.turboBonus}</b></div>
          <div class="breakdown-row"><span>Energy Orbs (${result.orbs}/8)</span><b>+${result.orbScore}</b></div>
          <div class="breakdown-row"><span>Clean Run Bonus</span><b>+${result.cleanRunBonus}</b></div>
          <div class="breakdown-row"><span>Time Bonus (${formatRaceTime(result.time)})</span><b>+${result.timeBonus}</b></div>
        </div>

        <div class="leaderboard-box">
          <h3>LOCAL LEADERBOARD · TOP 5</h3>
          <div id="leaderboard-content">${renderBoard(board)}</div>
          <form class="board-save" id="board-save-form">
            <input type="text" id="pilot-name" maxlength="18" placeholder="Your name · نام بازیکن" autocomplete="off">
            <button type="submit" class="secondary-button compact">SAVE</button>
          </form>
        </div>
      </div>

      <div class="result-actions">
        <button class="primary-button" id="play-again">${icon('reset', 18)} PLAY AGAIN</button>
        <button class="secondary-button" id="main-menu">${icon('home', 18)} MAIN MENU</button>
      </div>
    </section>`;

  modal.querySelector('#play-again')!.addEventListener('click', playAgain);
  modal.querySelector('#main-menu')!.addEventListener('click', menu);

  const form = modal.querySelector<HTMLFormElement>('#board-save-form')!;
  form.addEventListener('submit', e => {
    e.preventDefault();
    const input = modal.querySelector<HTMLInputElement>('#pilot-name')!;
    const updated = saveLeaderboardEntry(input.value, result);
    modal.querySelector<HTMLElement>('#leaderboard-content')!.innerHTML = renderBoard(updated);
    form.innerHTML = '<span class="board-saved">✓ Score saved to local leaderboard!</span>';
  });

  const el = modal.querySelector<HTMLElement>('#animated-score')!;
  const start = performance.now();
  let frame = 0;
  const tick = (now: number) => {
    if (!el.isConnected) return;
    const t = Math.min(1, (now - start) / 900);
    el.textContent = String(Math.round(result.finalScore * (1 - Math.pow(1 - t, 3)))).padStart(4, '0');
    if (t < 1) frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  modal.dataset.animation = String(frame);
}
