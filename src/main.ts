import './style.css';
import { startStudio } from './studio';
import { startGame } from './game';
const canvas = document.getElementById('c') as HTMLCanvasElement;
if (location.hash === '#studio') startStudio(canvas); else startGame(canvas);
addEventListener('hashchange', () => location.reload());
