export interface MemberPassExportParams {
  workspaceName: string;
  tagline?: string | null;
  logoUrl?: string | null;
  initials: string;
  firstName: string;
  perkTitle: string;
  voucherCode: string;
  cardBg: string;
  cardText: string;
  cardMuted: string;
}

const MEDIA_PATH_RE = /^\/api\/media\/[0-9a-f]{64}$/;

export function buildPassDownloadFilename(workspaceName: string, voucherCode: string): string {
  const venueSlug = workspaceName
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32) || "venue";
  const safeCode = voucherCode
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, "")
    .slice(0, 24) || "PASS";
  return `member-pass-${venueSlug}-${safeCode}.png`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) break;
    }
  }

  const consumedWords = lines.join(" ").split(/\s+/).filter(Boolean).length;
  const remaining = words.slice(consumedWords).join(" ");
  if (remaining) {
    let last = remaining;
    if (lines.length === maxLines - 1 && ctx.measureText(last).width > maxWidth) {
      while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
        last = last.slice(0, -1).trimEnd();
      }
      last = `${last}…`;
    }
    lines.push(last);
  }
  return lines.slice(0, maxLines);
}

function loadSafeImage(url: string): Promise<HTMLImageElement | null> {
  const trimmed = url.trim();
  const isSameOriginMedia = MEDIA_PATH_RE.test(trimmed);
  let isSafeHttps = false;
  if (!isSameOriginMedia) {
    try {
      isSafeHttps = new URL(trimmed).protocol === "https:";
    } catch {
      return Promise.resolve(null);
    }
  }
  if (!isSameOriginMedia && !isSafeHttps) return Promise.resolve(null);

  return new Promise((resolve) => {
    const img = new Image();
    if (!isSameOriginMedia) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = trimmed;
  });
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const boxRatio = w / h;
  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;

  if (imgRatio > boxRatio) {
    sw = img.naturalHeight * boxRatio;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = img.naturalWidth / boxRatio;
    sy = (img.naturalHeight - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

export async function renderMemberPassCanvas(
  params: MemberPassExportParams
): Promise<HTMLCanvasElement> {
  const width = 1200;
  const height = 760;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize canvas context.");
  }

  const fontSans = "Inter, system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
  const fontMono = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";

  // Card rounded clip
  drawRoundedRect(ctx, 0, 0, width, height, 48);
  ctx.save();
  ctx.clip();

  // Base gradient fill
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, params.cardBg || "#141416");
  bgGrad.addColorStop(0.55, "#1C1C21");
  bgGrad.addColorStop(1, "#0F0F12");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle architectural lighting top-right
  const glow = ctx.createRadialGradient(width * 0.88, height * 0.08, 20, width * 0.88, height * 0.08, 560);
  glow.addColorStop(0, "rgba(255, 255, 255, 0.14)");
  glow.addColorStop(0.5, "rgba(255, 255, 255, 0.04)");
  glow.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Subtle lower warm reflection
  const lowGlow = ctx.createRadialGradient(width * 0.1, height * 0.96, 10, width * 0.1, height * 0.96, 480);
  lowGlow.addColorStop(0, "rgba(234, 88, 12, 0.12)");
  lowGlow.addColorStop(1, "rgba(234, 88, 12, 0)");
  ctx.fillStyle = lowGlow;
  ctx.fillRect(0, 0, width, height);

  const padX = 72;
  const topY = 68;

  // Logo container
  const logoSize = 104;
  drawRoundedRect(ctx, padX, topY, logoSize, logoSize, 26);
  ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.lineWidth = 2;
  ctx.stroke();

  const logoImg = params.logoUrl ? await loadSafeImage(params.logoUrl) : null;
  if (logoImg) {
    ctx.save();
    drawRoundedRect(ctx, padX + 2, topY + 2, logoSize - 4, logoSize - 4, 24);
    ctx.clip();
    drawImageCover(ctx, logoImg, padX + 2, topY + 2, logoSize - 4, logoSize - 4);
    ctx.restore();
  } else {
    ctx.fillStyle = params.cardText || "#FAFAFA";
    ctx.font = `700 38px ${fontSans}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(params.initials.slice(0, 2).toUpperCase(), padX + logoSize / 2, topY + logoSize / 2 + 2);
  }

  // Venue name + tagline
  const titleX = padX + logoSize + 28;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = params.cardText || "#FAFAFA";
  ctx.font = `700 38px ${fontSans}`;
  const venueLines = wrapText(ctx, params.workspaceName, 560, 1);
  ctx.fillText(venueLines[0] || params.workspaceName, titleX, topY + 14);

  ctx.fillStyle = params.cardMuted || "#A1A1AA";
  ctx.font = `500 22px ${fontSans}`;
  const subText = (params.tagline || "Digital Member Pass").trim();
  const subLines = wrapText(ctx, subText, 560, 1);
  ctx.fillText(subLines[0] || subText, titleX, topY + 62);

  // Top-right badge pill
  const badgeText = "MEMBER PASS";
  ctx.font = `600 17px ${fontSans}`;
  const badgeW = ctx.measureText(badgeText).width + 44;
  const badgeH = 44;
  const badgeX = width - padX - badgeW;
  const badgeY = topY + 10;
  drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 22);
  ctx.fillStyle = "rgba(255, 255, 255, 0.10)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = "rgba(255, 255, 255, 0.90)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(badgeText, badgeX + badgeW / 2, badgeY + badgeH / 2 + 1);

  // Middle perk hero
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = params.cardMuted || "#A1A1AA";
  ctx.font = `600 17px ${fontSans}`;
  ctx.fillText("UNLOCKED PERK", padX, 248);

  ctx.fillStyle = params.cardText || "#FAFAFA";
  ctx.font = `700 48px ${fontSans}`;
  const perkLines = wrapText(ctx, params.perkTitle, width - padX * 2, 2);
  perkLines.forEach((line, idx) => {
    ctx.fillText(line, padX, 282 + idx * 58);
  });

  const holderY = perkLines.length > 1 ? 416 : 362;
  ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
  ctx.font = `500 24px ${fontSans}`;
  ctx.fillText(`Issued to ${params.firstName}`, padX, holderY);

  // Dashed stub divider + ticket notch cutouts
  const dividerY = 516;
  ctx.save();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
  ctx.lineWidth = 2;
  ctx.setLineDash([12, 10]);
  ctx.beginPath();
  ctx.moveTo(padX, dividerY);
  ctx.lineTo(width - padX, dividerY);
  ctx.stroke();
  ctx.restore();

  // Bottom stub: Voucher code
  ctx.fillStyle = params.cardMuted || "#A1A1AA";
  ctx.font = `600 17px ${fontSans}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("VOUCHER CODE", padX, 566);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 56px ${fontMono}`;
  ctx.fillText(params.voucherCode, padX, 600);

  // Bottom-right Active status pill
  const activeText = "ACTIVE";
  ctx.font = `600 17px ${fontSans}`;
  const activeW = ctx.measureText(activeText).width + 64;
  const activeH = 42;
  const activeX = width - padX - activeW;
  const activeY = 582;
  drawRoundedRect(ctx, activeX, activeY, activeW, activeH, 21);
  ctx.fillStyle = "rgba(16, 185, 129, 0.16)";
  ctx.fill();
  ctx.strokeStyle = "rgba(52, 211, 153, 0.35)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(activeX + 24, activeY + activeH / 2, 6, 0, Math.PI * 2);
  ctx.fillStyle = "#34D399";
  ctx.fill();

  ctx.fillStyle = "#6EE7B7";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(activeText, activeX + 40, activeY + activeH / 2 + 1);

  ctx.fillStyle = "rgba(255, 255, 255, 0.56)";
  ctx.font = `500 18px ${fontSans}`;
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.fillText("Present to your server to redeem", width - padX, 642);

  // Inner subtle border
  ctx.restore();
  drawRoundedRect(ctx, 1, 1, width - 2, height - 2, 47);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Ticket side notches drawn over edge with transparent destination-out
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.beginPath();
  ctx.arc(0, dividerY, 22, 0, Math.PI * 2);
  ctx.arc(width, dividerY, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  return canvas;
}

export async function downloadMemberPassPng(params: MemberPassExportParams): Promise<void> {
  const canvas = await renderMemberPassCanvas(params);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png", 1.0)
  );
  if (!blob) {
    throw new Error("Could not generate PNG file.");
  }

  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = buildPassDownloadFilename(params.workspaceName, params.voucherCode);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
