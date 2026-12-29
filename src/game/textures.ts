import * as THREE from 'three';

/**
 * Procedural CanvasTexture generators for the 3D FIFA pitch, match ball,
 * player back-numbered jerseys, stadium LED ad boards, and soft contact shadows.
 */

export function createPitchTexture(
  maxAnisotropy: number,
  compact = false,
): THREE.CanvasTexture {
  const w = compact ? 1024 : 1536;
  const h = compact ? 680 : 1020;
  const scale = w / 2048;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Base deep lush stadium turf
  ctx.fillStyle = '#1f6e33';
  ctx.fillRect(0, 0, w, h);

  // Pitch inner bounds in texture space (leaving turf apron around touchlines)
  const padX = 110 * scale;
  const padY = 95 * scale;
  const pitchW = w - padX * 2;
  const pitchH = h - padY * 2;

  // Alternating FIFA mowed grass stripes (18 crisp bands)
  const stripeCount = 18;
  const stripeW = pitchW / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#27823d' : '#1f7033';
    ctx.fillRect(padX + i * stripeW, padY, stripeW + 1, pitchH);
  }

  // Subtle horizontal cross-cut stadium sheen
  for (let j = 0; j < 10; j++) {
    ctx.fillStyle = j % 2 === 0 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.02)';
    ctx.fillRect(padX, padY + (pitchH / 10) * j, pitchW, pitchH / 10);
  }

  // Fine organic grass grain specks
  const grainCount = compact ? 4500 : 10000;
  for (let i = 0; i < grainCount; i++) {
    const gx = Math.random() * w;
    const gy = Math.random() * h;
    ctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(8,30,12,0.045)';
    ctx.fillRect(gx, gy, 2, 2);
  }

  // Subtle wear around goal mouths and center spot
  const drawWear = (cx: number, cy: number, rx: number, ry: number) => {
    const grad = ctx.createRadialGradient(cx, cy, 4 * scale, cx, cy, rx);
    grad.addColorStop(0, 'rgba(130, 118, 66, 0.22)');
    grad.addColorStop(1, 'rgba(130, 118, 66, 0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawWear(padX + 26 * scale, h / 2, 70 * scale, 95 * scale);
  drawWear(w - padX - 26 * scale, h / 2, 70 * scale, 95 * scale);

  // Crisp FIFA white lines
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.94)';
  ctx.fillStyle = 'rgba(248, 250, 252, 0.96)';
  ctx.lineWidth = Math.max(3, 6 * scale);
  ctx.lineCap = 'square';

  // Outer boundary
  ctx.strokeRect(padX, padY, pitchW, pitchH);

  // Halfway line
  ctx.beginPath();
  ctx.moveTo(w / 2, padY);
  ctx.lineTo(w / 2, padY + pitchH);
  ctx.stroke();

  // Center circle (9.15m scaled to 105m length)
  const centerR = (9.15 / 105) * pitchW;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, centerR, 0, Math.PI * 2);
  ctx.stroke();

  // Center spot
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, Math.max(3.5, 7 * scale), 0, Math.PI * 2);
  ctx.fill();

  // Penalty areas (16.5m x 40.32m on 105m x 68m)
  const penW = (16.5 / 105) * pitchW;
  const penH = (40.32 / 68) * pitchH;
  const penTop = h / 2 - penH / 2;

  // 6-yard goal areas (5.5m x 18.32m)
  const sixW = (5.5 / 105) * pitchW;
  const sixH = (18.32 / 68) * pitchH;
  const sixTop = h / 2 - sixH / 2;

  // Penalty spots (11m)
  const spotDist = (11 / 105) * pitchW;
  const spotR = Math.max(3, 6 * scale);

  // Left penalty box & 6-yard box
  ctx.strokeRect(padX, penTop, penW, penH);
  ctx.strokeRect(padX, sixTop, sixW, sixH);
  ctx.beginPath();
  ctx.arc(padX + spotDist, h / 2, spotR, 0, Math.PI * 2);
  ctx.fill();

  // Left penalty arc (outside 18-yard box)
  const arcHalfAngle = Math.acos((penW - spotDist) / centerR);
  ctx.beginPath();
  ctx.arc(padX + spotDist, h / 2, centerR, -arcHalfAngle, arcHalfAngle);
  ctx.stroke();

  // Right penalty box & 6-yard box
  ctx.strokeRect(padX + pitchW - penW, penTop, penW, penH);
  ctx.strokeRect(padX + pitchW - sixW, sixTop, sixW, sixH);
  ctx.beginPath();
  ctx.arc(padX + pitchW - spotDist, h / 2, spotR, 0, Math.PI * 2);
  ctx.fill();

  // Right penalty arc
  ctx.beginPath();
  ctx.arc(
    padX + pitchW - spotDist,
    h / 2,
    centerR,
    Math.PI - arcHalfAngle,
    Math.PI + arcHalfAngle,
  );
  ctx.stroke();

  // 4 Corner arcs
  const cornerR = 22 * scale;
  ctx.beginPath();
  ctx.arc(padX, padY, cornerR, 0, Math.PI / 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(padX + pitchW, padY, cornerR, Math.PI / 2, Math.PI);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(padX + pitchW, padY + pitchH, cornerR, Math.PI, Math.PI * 1.5);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(padX, padY + pitchH, cornerR, Math.PI * 1.5, Math.PI * 2);
  ctx.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(maxAnisotropy, 4);
  texture.needsUpdate = true;
  return texture;
}

export function createBallTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const s = size / 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Crisp bright tournament leather base
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, size, size);

  // Subtle stitched seam grid
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 8; i++) {
    ctx.beginPath();
    ctx.moveTo((size / 8) * i, 0);
    ctx.lineTo((size / 8) * i, size);
    ctx.stroke();
  }

  // Classic dark geometric match ball pentagon patches so spin is unmistakably visible
  const drawPentagon = (cx: number, cy: number, r: number, fill: string, stroke: string) => {
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5 - Math.PI / 2;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  };

  const positions = [
    [64, 96],
    [192, 96],
    [320, 96],
    [448, 96],
    [128, 256],
    [256, 256],
    [384, 256],
    [0, 256],
    [512, 256],
    [64, 416],
    [192, 416],
    [320, 416],
    [448, 416],
  ];

  positions.forEach(([x, y], idx) => {
    drawPentagon(
      x * s,
      y * s,
      36 * s,
      idx % 3 === 0 ? '#0f172a' : '#1e293b',
      idx % 2 === 0 ? '#f59e0b' : '#38bdf8',
    );
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(maxAnisotropy, 4);
  texture.needsUpdate = true;
  return texture;
}

/**
 * Jersey fabric wrapped around the chest cylinder. UV layout (playerMesh
 * leaves the chest unrotated): u=0 / u=1 seam = front centre (+Z),
 * u=0.25 / u=0.75 = the two sides, u=0.5 = back centre (-Z). So the big
 * number and B9 mark go at u=0.5 (back), the crest and small number flank
 * the front seam, and the side stripes sit under the arms. Canvas top is
 * the collar (flipY), canvas bottom is the hem.
 */
export function createJerseyTexture(
  primaryColor: string,
  secondaryColor: string,
  jerseyNumber: number,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const num = String(jerseyNumber);

  // Primary fabric fill
  ctx.fillStyle = primaryColor;
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical jacquard athletic pinstripes
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  for (let x = 0; x < w; x += 32) {
    ctx.fillRect(x, 0, 13, h);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.05)';
  for (let x = 16; x < w; x += 32) {
    ctx.fillRect(x, 0, 7, h);
  }

  // Soft cylindrical shading: darker at the sides, lit front and back,
  // so the torso reads as a rounded chest rather than a flat tube.
  const shade = ctx.createLinearGradient(0, 0, w, 0);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(0.25, 'rgba(0,0,0,0.2)');
  shade.addColorStop(0.5, 'rgba(0,0,0,0)');
  shade.addColorStop(0.75, 'rgba(0,0,0,0.2)');
  shade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);

  // Side accent stripes under each arm (u=0.25 and u=0.75), edged in white.
  for (const cx of [w * 0.25, w * 0.75]) {
    ctx.fillStyle = 'rgba(248,250,252,0.9)';
    ctx.fillRect(cx - 14, 0, 28, h);
    ctx.fillStyle = secondaryColor;
    ctx.fillRect(cx - 10, 0, 20, h);
  }

  // Collar band at the top with a white pinline under it.
  ctx.fillStyle = secondaryColor;
  ctx.fillRect(0, 0, w, 18);
  ctx.fillStyle = 'rgba(248,250,252,0.92)';
  ctx.fillRect(0, 18, w, 4);
  ctx.fillStyle = secondaryColor;
  ctx.fillRect(0, 26, w, 5);

  // Hem band at the bottom, mirroring the collar.
  ctx.fillRect(0, h - 14, w, 14);
  ctx.fillStyle = 'rgba(248,250,252,0.92)';
  ctx.fillRect(0, h - 18, w, 4);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const drawNumber = (x: number, y: number, fontPx: number) => {
    ctx.font = `800 ${fontPx}px "Cairo", sans-serif`;
    // Dark outline first so light-on-dark and dark-on-light both stay crisp.
    ctx.lineWidth = Math.max(4, fontPx * 0.09);
    ctx.strokeStyle = 'rgba(2,6,23,0.55)';
    ctx.strokeText(num, x, y);
    ctx.fillStyle = secondaryColor;
    ctx.fillText(num, x, y);
  };

  // Back (u=0.5): B9 mark above a big outlined number.
  ctx.font = '800 30px "Cairo", sans-serif';
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(2,6,23,0.45)';
  ctx.strokeText('B9', w * 0.5, 66);
  ctx.fillStyle = secondaryColor;
  ctx.fillText('B9', w * 0.5, 66);
  drawNumber(w * 0.5, 152, 118);

  // Front crest on the player's left chest (u≈0.10): shield in the
  // primary colour edged in the secondary colour, with a B9 inside.
  const crestX = w * 0.1;
  const crestY = 92;
  ctx.beginPath();
  ctx.moveTo(crestX - 17, crestY - 20);
  ctx.lineTo(crestX + 17, crestY - 20);
  ctx.lineTo(crestX + 17, crestY + 4);
  ctx.quadraticCurveTo(crestX + 17, crestY + 18, crestX, crestY + 24);
  ctx.quadraticCurveTo(crestX - 17, crestY + 18, crestX - 17, crestY + 4);
  ctx.closePath();
  // Primary-coloured shield edged in the secondary colour, so the B9 inside
  // (drawn in the secondary colour) never sits on a same-coloured ground.
  ctx.fillStyle = primaryColor;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = secondaryColor;
  ctx.stroke();
  ctx.font = '800 16px "Cairo", sans-serif';
  ctx.fillStyle = secondaryColor;
  ctx.fillText('B9', crestX, crestY - 1);

  // Front small number on the opposite chest (u≈0.90).
  drawNumber(w * 0.9, 92, 42);

  // Front sponsor mark centred on the seam: drawn at both canvas edges so
  // the two halves join into one word across the chest.
  ctx.font = '800 34px "Cairo", sans-serif';
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(2,6,23,0.45)';
  ctx.fillStyle = secondaryColor;
  for (const x of [0, w]) {
    ctx.strokeText('B9', x, 140);
    ctx.fillText('B9', x, 140);
  }

  // Fabric realism over the print: fine weave grain, soft vertical fold
  // shading (darker valleys, lit ridges) and gentle chest modelling so the
  // shirt reads as cloth on a body, not a printed tube. Drawn last with low
  // alpha so numbers/crest stay crisp underneath.
  const randState = { v: 987654321 };
  const rand = () => {
    randState.v = (randState.v * 1664525 + 1013904223) >>> 0;
    return randState.v / 4294967296;
  };
  for (let i = 0; i < 9000; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(rand() * w, rand() * h, 1.4, 1.4);
  }
  for (let x = 6; x < w; x += 17) {
    const fold = ctx.createLinearGradient(x - 5, 0, x + 6, 0);
    fold.addColorStop(0, 'rgba(0,0,0,0)');
    fold.addColorStop(0.45, 'rgba(0,0,0,0.10)');
    fold.addColorStop(0.62, 'rgba(255,255,255,0.07)');
    fold.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = fold;
    ctx.fillRect(x - 5, 30, 11, h - 48);
  }
  // Pectoral shading front (u≈0 and u≈1 halves) and shoulder-blade shading
  // back (u=0.5): two soft mounds each, lit above, shadowed below.
  for (const cx of [0, w, w * 0.5]) {
    for (const dx of [-34, 34]) {
      const g = ctx.createRadialGradient(cx + dx, 88, 4, cx + dx, 96, 46);
      g.addColorStop(0, 'rgba(255,255,255,0.10)');
      g.addColorStop(0.7, 'rgba(0,0,0,0.03)');
      g.addColorStop(1, 'rgba(0,0,0,0.10)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(cx + dx, 96, 40, 34, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Stitching lines beside the side stripes and under the collar band.
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);
  for (const cx of [w * 0.25, w * 0.75]) {
    for (const dx of [-17, 17]) {
      ctx.beginPath();
      ctx.moveTo(cx + dx, 34);
      ctx.lineTo(cx + dx, h - 20);
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(maxAnisotropy, 8);
  texture.needsUpdate = true;
  return texture;
}

export function createAdBoardTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 1024;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const panels = [
    { bg: '#0f172a', accent: '#10b981', text: 'ملعب الأبطال 3D' },
    { bg: '#1e3a8a', accent: '#f59e0b', text: 'كأس القمة الدولية' },
    { bg: '#064e3b', accent: '#34d399', text: 'اللعب النظيف أولاً' },
    { bg: '#7f1d1d', accent: '#fbbf24', text: 'دوري النجوم الممتاز' },
  ];

  const pw = w / panels.length;
  panels.forEach((p, idx) => {
    const x = idx * pw;
    ctx.fillStyle = p.bg;
    ctx.fillRect(x, 0, pw, h);

    ctx.fillStyle = p.accent;
    ctx.fillRect(x, 0, pw, 10);
    ctx.fillRect(x, h - 10, pw, 10);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 34px "Cairo", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(p.text, x + pw / 2, h / 2 + 2);
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.repeat.set(3, 1);
  texture.anisotropy = Math.min(maxAnisotropy, 4);
  texture.needsUpdate = true;
  return texture;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(4, 12, 6, 0.62)');
  grad.addColorStop(0.55, 'rgba(4, 12, 6, 0.28)');
  grad.addColorStop(1, 'rgba(4, 12, 6, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

export function createGoalNetTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(241, 245, 249, 0.78)';
  ctx.lineWidth = 2.5;

  const step = 16;
  for (let i = 0; i <= size; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(6, 2.5);
  texture.anisotropy = Math.min(maxAnisotropy, 4);
  texture.needsUpdate = true;
  return texture;
}
