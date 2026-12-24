import './style.css';
import { Game } from './game/Game';

const root=document.querySelector<HTMLElement>('#app')!;
try {new Game(root);} catch(error) {console.error(error);root.innerHTML=`<main style="height:100%;display:grid;place-content:center;text-align:center;background:#07141e;color:#e5fbf6;font-family:Arial;padding:24px"><h1 style="font-size:42px;color:#80f8de">XEROX SKYRUN</h1><p>WebGL 2 could not start. Please use Chrome or Edge with hardware acceleration enabled.</p><p style="font-size:13px;color:#9ab8c3">${error instanceof Error?error.message:'Unknown graphics error'}</p></main>`;}
