import { Language } from './types';

export interface ResultCardData {
  lang: Language;
  homeName: string;
  awayName: string;
  homeColor: string;
  awayColor: string;
  homeGoals: number;
  awayGoals: number;
  penHome?: number;
  penAway?: number;
  verdict: string;
  managerName: string;
  coinsEarned: number | null;
  possessionHome: number;
  shotsHome: number;
  shotsAway: number;
  dateLabel: string;
}

const W = 1080;
const H = 1350;

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawShield(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  const s = size / 64;
  ctx.save();
  ctx.translate(cx - 32 * s, cy - 32 * s);
  ctx.scale(s, s);
  const grad = ctx.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, '#10b981');
  grad.addColorStop(1, '#065f46');
  ctx.beginPath();
  ctx.moveTo(32, 3);
  ctx.lineTo(56, 10);
  ctx.lineTo(56, 30);
  ctx.quadraticCurveTo(56, 48, 32, 61);
  ctx.quadraticCurveTo(8, 48, 8, 30);
  ctx.lineTo(8, 10);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#facc15';
  ctx.stroke();
  // Ball
  ctx.beginPath();
  ctx.arc(32, 36, 13, 0, Math.PI * 2);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#0f172a';
  ctx.stroke();
  ctx.beginPath();
  const pts: [number, number][] = [[32, 29], [38, 33.5], [35.7, 40.5], [28.3, 40.5], [26, 33.5]];
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  // Star
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 6.4 : 2.7;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = 32 + r * Math.cos(a);
    const y = 15 + r * Math.sin(a);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = '#facc15';
  ctx.fill();
  ctx.restore();
}

/** Draws the shareable 1080×1350 result card onto a fresh canvas. */
export function drawResultCard(data: ResultCardData): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const ar = data.lang === 'ar';
  ctx.direction = ar ? 'rtl' : 'ltr';
  ctx.textAlign = 'center';
  const font = (weight: number, size: number) =>
    `${weight} ${size}px Cairo, "Segoe UI", system-ui, sans-serif`;

  // Pitch-gradient background with mowing stripes
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0b2e1f');
  bg.addColorStop(0.55, '#065f46');
  bg.addColorStop(1, '#04150e');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  for (let i = 0; i < 6; i += 2) ctx.fillRect((W / 6) * i, 0, W / 6, H);
  // Centre circle + halfway line
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(W / 2, H * 0.58, 250, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, H * 0.58);
  ctx.lineTo(W, H * 0.58);
  ctx.stroke();

  // Brand header
  drawShield(ctx, W / 2, 150, 150);
  ctx.fillStyle = '#ffffff';
  ctx.font = font(800, 64);
  ctx.fillText(ar ? 'ملعب الأبطال 3D' : 'Champions Pitch 3D', W / 2, 285);
  ctx.fillStyle = '#6ee7b7';
  ctx.font = font(700, 34);
  ctx.fillText(ar ? 'Champions Pitch 3D' : 'ملعب الأبطال 3D', W / 2, 335);

  ctx.fillStyle = '#facc15';
  ctx.font = font(800, 44);
  ctx.fillText(data.verdict, W / 2, 430);

  // Score panel
  roundRect(ctx, 70, 480, W - 140, 380, 36);
  ctx.fillStyle = 'rgba(2,12,8,0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(250,204,21,0.5)';
  ctx.lineWidth = 3;
  ctx.stroke();

  const colHome = ar ? W * 0.74 : W * 0.26;
  const colAway = ar ? W * 0.26 : W * 0.74;
  const kit = (x: number, color: string) => {
    roundRect(ctx, x - 70, 545, 140, 34, 10);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();
  };
  kit(colHome, data.homeColor);
  kit(colAway, data.awayColor);
  ctx.fillStyle = '#ffffff';
  ctx.font = font(800, 46);
  ctx.fillText(data.homeName, colHome, 655, 360);
  ctx.fillText(data.awayName, colAway, 655, 360);

  ctx.font = '800 150px "JetBrains Mono", monospace';
  ctx.fillText(`${data.homeGoals} - ${data.awayGoals}`, W / 2, 800);
  if (data.penHome !== undefined && data.penAway !== undefined) {
    ctx.fillStyle = '#facc15';
    ctx.font = font(700, 36);
    ctx.fillText(
      ar ? `ركلات الترجيح: ${data.penHome} - ${data.penAway}` : `Penalties: ${data.penHome} - ${data.penAway}`,
      W / 2,
      845,
    );
  }

  // Stats row
  const stats: [string, string][] = [
    [ar ? 'الاستحواذ' : 'Possession', `${data.possessionHome}% - ${100 - data.possessionHome}%`],
    [ar ? 'التسديدات' : 'Shots', `${data.shotsHome} - ${data.shotsAway}`],
    [ar ? 'المدرب' : 'Manager', data.managerName],
  ];
  stats.forEach(([label, value], i) => {
    const x = W * (0.22 + i * 0.28);
    ctx.fillStyle = '#a7f3d0';
    ctx.font = font(600, 30);
    ctx.fillText(label, x, 960);
    ctx.fillStyle = '#ffffff';
    ctx.font = font(800, 40);
    ctx.fillText(value, x, 1015, 280);
  });

  if (data.coinsEarned !== null) {
    roundRect(ctx, W / 2 - 220, 1060, 440, 72, 36);
    ctx.fillStyle = 'rgba(250,204,21,0.16)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(250,204,21,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.font = font(800, 38);
    ctx.fillText(ar ? `+${data.coinsEarned} عملة` : `+${data.coinsEarned} coins`, W / 2, 1108);
  }

  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.font = font(600, 30);
  ctx.fillText(data.dateLabel, W / 2, 1235);
  ctx.fillStyle = '#6ee7b7';
  ctx.font = font(700, 32);
  ctx.fillText(
    ar ? 'العب دوريك الموسمي واصعد للدرجة الأولى!' : 'Play your season league and earn promotion!',
    W / 2,
    1290,
  );
  return canvas;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png');
  });
}

export async function saveResultCardPng(data: ResultCardData): Promise<void> {
  const blob = await canvasToBlob(drawResultCard(data));
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `champions-pitch-3d-result-${data.homeGoals}-${data.awayGoals}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Shares the PNG via the Web Share API when available; falls back to saving. */
export async function shareResultCardPng(data: ResultCardData): Promise<'shared' | 'saved'> {
  const blob = await canvasToBlob(drawResultCard(data));
  const file = new File([blob], 'champions-pitch-3d-result.png', { type: 'image/png' });
  const nav = navigator as Navigator & {
    canShare?: (d: { files: File[] }) => boolean;
    share?: (d: { files: File[]; title: string; text: string }) => Promise<void>;
  };
  if (nav.canShare?.({ files: [file] }) && nav.share) {
    await nav.share({
      files: [file],
      title: data.lang === 'ar' ? 'ملعب الأبطال 3D' : 'Champions Pitch 3D',
      text: `${data.homeName} ${data.homeGoals} - ${data.awayGoals} ${data.awayName}`,
    });
    return 'shared';
  }
  await saveResultCardPng(data);
  return 'saved';
}
