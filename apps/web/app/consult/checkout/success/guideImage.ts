import type { Lang } from "@/lib/i18n/patient";
import type { Guide } from "./VisitGuide";

// Only public clinic and guide text belongs in the image. Never capture the checkout page.
export type GuideImageProps = { guide: Guide; lang: Lang; clinicName: string; phone: string };

export function createGuideImage({ guide, lang, clinicName, phone }: GuideImageProps): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.lang = lang;
  canvas.width = 1080;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas unavailable");
  const ctx = context;

  const ink = "#2a1f22";
  const accent = "#853f56";
  const blush = "#f8edf0";
  const family = 'system-ui, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
  const margin = 60;
  const right = canvas.width - margin;
  let y = 0;

  // Measure first so the PNG fits the current language and the phone's installed fonts.
  const layout = (paint: boolean) => {
    y = 0;
    ctx.textBaseline = "middle";
    function band(height: number) {
      if (!paint) return;
      ctx.fillStyle = accent;
      ctx.fillRect(0, y, canvas.width, height);
    }
    function dot(x: number, radius: number, color: string) {
      if (!paint) return;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y + 32, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    function text(value: string, x: number, size: number, weight: number, color: string, end = right) {
      ctx.font = `${weight} ${size}px ${family}`;
      const lineHeight = Math.round(size * 1.46);
      const tokens = value.match(lang === "zh" ? /[a-zA-Z0-9]+|./gu : /\S+\s*/g) ?? [];
      // Keep the final short word with its neighbour when possible.
      if (lang !== "zh" && tokens.length > 2 && tokens[tokens.length - 1].length <= 6) {
        const pair = tokens.slice(-2).join("");
        if (ctx.measureText(pair).width <= end - x) tokens.splice(-2, 2, pair);
      }
      let line = "";
      function flush() {
        if (paint) {
          ctx.fillStyle = color;
          ctx.fillText(line.trim(), x, y + lineHeight / 2, end - x);
        }
        y += lineHeight;
        line = "";
      }
      for (const token of tokens) {
        if (line && ctx.measureText((line + token).trim()).width > end - x && !/^[，。）、]/.test(token)) flush();
        line += token;
      }
      if (line) flush();
    }

    band(12);
    y = 53;
    text(clinicName, margin, 36, 700, accent);
    y += 14;
    text(guide.title, margin, 64, 750, ink);
    y += 16;
    for (const [index, [title, description]] of guide.items.entries()) {
      y += 32;
      dot(92, 32, accent);
      if (paint) {
        ctx.font = `700 38px ${family}`;
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.fillText(String(index + 1), 92, y + 32);
        ctx.textAlign = "left";
      }
      text(title, 152, 46, 700, ink);
      y += 5;
      text(description, 152, 42, 450, "#493d41");
    }
    y += 42;
    const insetTop = y;
    y += 30;
    text(guide.ahead, 92, 40, 550, accent, right - 32);
    y += 30;
    if (paint) {
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = blush;
      ctx.fillRect(margin, insetTop, right - margin, y - insetTop);
      ctx.globalCompositeOperation = "source-over";
    }
    y += 48;
    text(guide.parking, margin, 58, 750, ink);
    for (const note of guide.parkingNotes) {
      y += 20;
      dot(73, 9, accent);
      text(note, 110, 42, 450, "#493d41");
    }
    y += 54;
    band(canvas.height - y);
    y += 34;
    text(guide.contact, margin, 36, 550, "#f8e7ed");
    text(phone, margin, 54, 700, "#ffffff");
    return y + 34;
  };

  canvas.height = layout(false);
  layout(true);
  ctx.globalCompositeOperation = "destination-over";
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG encoding failed")), "image/png");
  });
}
