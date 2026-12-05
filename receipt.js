/**
 * High-DPI 1:1 ChatGPT Meme Screenshot PNG Renderer (zero emojis, pure 1:1 ChatGPT aesthetic).
 */

function wrapLines(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

export function renderMemeCard(canvas, opts) {
  const {
    theme = 'dark',
    question = 'how to boil water step by step',
    thoughtDuration = 'Thought for 0.3s',
    thoughtText = '',
    punchline = '',
    aiName = 'ChatGPT',
    modelVersion = '5.2',
    origin = '',
  } = opts;

  const isDark = theme === 'dark';
  const palette = isDark
    ? {
        bg: '#212121',
        headerBorder: 'rgba(255,255,255,0.08)',
        bubble: '#303030',
        composer: '#303030',
        composerBorder: 'rgba(255,255,255,0.1)',
        textPrimary: '#ececec',
        textSecondary: '#b4b4b4',
        textMuted: '#888888',
        thoughtLine: 'rgba(255,255,255,0.2)',
        sendBg: '#ffffff',
        sendFg: '#0d0d0d',
        badgeBg: 'rgba(255,255,255,0.07)',
        badgeFg: '#b4b4b4',
      }
    : {
        bg: '#ffffff',
        headerBorder: 'rgba(13,13,13,0.08)',
        bubble: '#f4f4f4',
        composer: '#ffffff',
        composerBorder: 'rgba(13,13,13,0.14)',
        textPrimary: '#0d0d0d',
        textSecondary: '#5d5d5d',
        textMuted: '#757575',
        thoughtLine: 'rgba(13,13,13,0.18)',
        sendBg: '#0d0d0d',
        sendFg: '#ffffff',
        badgeBg: 'rgba(13,13,13,0.05)',
        badgeFg: '#5d5d5d',
      };

  const W = 1200;
  const ctx = canvas.getContext('2d');
  const fontBase = 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

  ctx.font = `400 24px ${fontBase}`;
  const qLines = wrapLines(ctx, question, 660).slice(0, 6);
  const qBoxH = qLines.length * 34 + 36;

  ctx.font = `400 21px ${fontBase}`;
  const thoughtLines = wrapLines(ctx, thoughtText, 920).slice(0, 5);
  const thoughtH = thoughtLines.length * 30 + 12;

  ctx.font = `400 25px ${fontBase}`;
  const punchLines = wrapLines(ctx, punchline, 960).slice(0, 4);
  const punchH = punchLines.length * 36;

  const H = Math.max(660, 118 + qBoxH + 46 + 34 + thoughtH + 34 + punchH + 178);
  canvas.width = W;
  canvas.height = H;

  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, W, H);

  ctx.font = `600 26px ${fontBase}`;
  ctx.fillStyle = palette.textPrimary;
  const brandLabel = aiName.startsWith('ChatGPT') ? 'ChatGPT' : aiName;
  ctx.fillText(brandLabel, 44, 54);
  const brandW = ctx.measureText(brandLabel).width;

  ctx.font = `400 25px ${fontBase}`;
  ctx.fillStyle = palette.textSecondary;
  ctx.fillText(modelVersion, 44 + brandW + 10, 54);

  const pillText =
    String(origin || '').trim() ||
    (typeof window !== 'undefined' && window.location.host) ||
    'meatproxy.nubs.site';
  ctx.font = `500 16px ${fontBase}`;
  const pillW = ctx.measureText(pillText).width + 32;
  drawRoundRect(ctx, W - 44 - pillW, 28, pillW, 36, 18);
  ctx.fillStyle = palette.badgeBg;
  ctx.fill();
  ctx.fillStyle = palette.badgeFg;
  ctx.fillText(pillText, W - 44 - pillW + 16, 51);

  ctx.fillStyle = palette.headerBorder;
  ctx.fillRect(0, 84, W, 1);

  const threadLeft = 110;
  const threadRight = W - 110;
  let y = 126;

  ctx.font = `400 24px ${fontBase}`;
  let maxLineW = 0;
  for (const l of qLines) {
    maxLineW = Math.max(maxLineW, ctx.measureText(l).width);
  }
  const bubbleW = Math.min(720, Math.max(180, maxLineW + 52));
  const bubbleX = threadRight - bubbleW;

  drawRoundRect(ctx, bubbleX, y, bubbleW, qBoxH, 28);
  ctx.fillStyle = palette.bubble;
  ctx.fill();

  ctx.fillStyle = palette.textPrimary;
  qLines.forEach((line, idx) => {
    ctx.fillText(line, bubbleX + 26, y + 40 + idx * 34);
  });

  y += qBoxH + 44;

  ctx.font = `550 22px ${fontBase}`;
  ctx.fillStyle = palette.textSecondary;
  ctx.fillText(`${thoughtDuration}`, threadLeft, y);

  y += 22;

  ctx.fillStyle = palette.thoughtLine;
  ctx.fillRect(threadLeft + 2, y, 3, thoughtH - 6);

  ctx.font = `400 21px ${fontBase}`;
  ctx.fillStyle = palette.textSecondary;
  thoughtLines.forEach((line, idx) => {
    ctx.fillText(line, threadLeft + 24, y + 24 + idx * 30);
  });

  y += thoughtH + 34;

  ctx.font = `400 25px ${fontBase}`;
  ctx.fillStyle = palette.textPrimary;
  punchLines.forEach((line, idx) => {
    ctx.fillText(line, threadLeft, y + 24 + idx * 36);
  });

  const compY = H - 122;
  const compW = threadRight - threadLeft;
  drawRoundRect(ctx, threadLeft, compY, compW, 64, 32);
  ctx.fillStyle = palette.composer;
  ctx.fill();
  ctx.strokeStyle = palette.composerBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.font = `400 21px ${fontBase}`;
  ctx.fillStyle = palette.textMuted;
  ctx.fillText('Ask anything', threadLeft + 26, compY + 39);

  const sendCx = threadRight - 34;
  const sendCy = compY + 32;
  ctx.beginPath();
  ctx.arc(sendCx, sendCy, 20, 0, Math.PI * 2);
  ctx.fillStyle = palette.sendBg;
  ctx.fill();

  ctx.strokeStyle = palette.sendFg;
  ctx.lineWidth = 2.8;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(sendCx, sendCy + 8);
  ctx.lineTo(sendCx, sendCy - 8);
  ctx.moveTo(sendCx - 7, sendCy - 1);
  ctx.lineTo(sendCx, sendCy - 8);
  ctx.lineTo(sendCx + 7, sendCy - 1);
  ctx.stroke();

  ctx.font = `400 17px ${fontBase}`;
  ctx.fillStyle = palette.textMuted;
  const footerText =
    'ChatGPT can make mistakes. Asking your friend instead of typing 5 words is a bigger one.';
  const footerW = ctx.measureText(footerText).width;
  ctx.fillText(footerText, (W - footerW) / 2, H - 24);
}

export function downloadMemeCanvas(canvas) {
  const link = document.createElement('a');
  link.download = `meatproxy-${Date.now()}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export async function copyMemeCanvas(canvas) {
  if (!navigator.clipboard || typeof window.ClipboardItem === 'undefined') {
    return false;
  }
  try {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return false;
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}
