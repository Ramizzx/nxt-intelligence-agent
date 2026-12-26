import type { Story } from "@nxt/schemas";

export const cardFormats = {
  linkedin: { label: "LinkedIn square", width: 1200, height: 1200 },
  x: { label: "X landscape", width: 1600, height: 900 },
} as const;

export type CardFormat = keyof typeof cardFormats;

export function cardContent(story: Story) {
  const candidates = [
    { label: "What changed", text: story.sections.what.simple, field: "simple.what" },
    { label: "How it works", text: story.sections.how.simple, field: "simple.how" },
    { label: "Why it matters", text: story.sections.why.simple, field: "simple.why" },
    { label: "What to check", text: story.sections.limits.simple, field: "simple.limits" },
    { label: "Key takeaway", text: story.takeaway?.simple, field: "simple.takeaway" },
    { label: "What you can do", text: story.sections.action.simple, field: "simple.action" },
  ];
  const seen = new Set<string>();
  const insights = candidates.flatMap(({ text, ...item }) => {
    if (!text || seen.has(text.toLowerCase())) return [];
    seen.add(text.toLowerCase());
    return [{ ...item, text }];
  });
  if (insights.length < 3)
    insights.push({
      label: "Original reporting",
      text: `See the source from ${story.sources[0].publisher} for the original context.`,
      field: "sources",
    });
  if (insights.length < 3)
    insights.push({
      label: "Edition date",
      text: `This story is dated ${story.published_at}.`,
      field: "date",
    });
  const selected = insights.slice(0, 3);
  const attributed = new Set(
    selected.flatMap(({ field }) => {
      const ids = story.evidence?.fields[field] ?? [];
      return (
        story.evidence?.claims.flatMap((claim) =>
          ids.includes(claim.id) ? claim.source_urls.slice(0, 1) : [],
        ) ?? []
      );
    }),
  );
  const sources = [
    ...new Set(
      story.sources
        .filter((source) => !attributed.size || attributed.has(source.url))
        .map((source) => source.publisher),
    ),
  ];
  return {
    headline: story.title,
    category: story.category,
    date: story.published_at,
    insights: selected,
    sources,
  };
}

type CardContent = ReturnType<typeof cardContent>;

function wrap(context: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.trim().split(/\s+/)) {
    const next = line ? line + " " + word : word;
    if (line && context.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function writeBlock(
  context: CanvasRenderingContext2D,
  family: string,
  text: string,
  box: { x: number; y: number; width: number; height: number },
  size: number,
  weight: number,
) {
  let lines: string[];
  let gap: number;
  do {
    context.font = `${weight} ${size}px ${family}`;
    lines = wrap(context, text, box.width);
    gap = size * 1.16;
    if (
      lines.length * gap <= box.height &&
      lines.every((line) => context.measureText(line).width <= box.width)
    )
      break;
    size -= 1;
  } while (size > 8);
  lines.forEach((line, index) => context.fillText(line, box.x, box.y + index * gap, box.width));
}

export function drawSocialCard(
  canvas: HTMLCanvasElement,
  content: CardContent,
  format: CardFormat,
  family: string,
) {
  const { width, height } = cardFormats[format];
  canvas.width = width;
  canvas.height = height;
  const renderContext = canvas.getContext("2d");
  if (!renderContext) throw new Error("Card rendering is unavailable.");
  const context: CanvasRenderingContext2D = renderContext;

  const margin = 76;
  const area = width - 2 * margin;
  const square = format === "linkedin";
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.strokeStyle = "#151515";
  context.lineWidth = 2;
  context.strokeRect(26, 26, width - 52, height - 52);
  context.textBaseline = "top";
  context.fillStyle = "#111111";
  context.font = `800 66px ${family}`;
  context.fillText("NXT.", margin, 57);
  context.font = `600 24px ${family}`;
  context.textAlign = "right";
  context.fillText(content.category + " · " + content.date, width - margin, 81, area - 240);
  context.textAlign = "left";

  function rule(y: number, left = margin, right = width - margin) {
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(right, y);
    context.stroke();
  }

  rule(142);
  writeBlock(
    context,
    family,
    content.headline,
    {
      x: margin,
      y: 183,
      width: area,
      height: square ? 238 : 190,
    },
    square ? 78 : 81,
    800,
  );
  const top = square ? 437 : 403;
  const footer = height - 115;
  const interval = (footer - top) / 3;
  const columnWidth = (area - 64) / 3;
  if (!square) rule(top);

  content.insights.forEach((item, index) => {
    const x = square ? margin : margin + index * (columnWidth + 32);
    const y = square ? top + index * interval : top;
    if (square) rule(y);
    const bodyX = square ? x + 77 : x;
    if (square) {
      context.font = `600 26px ${family}`;
      context.fillStyle = "#555555";
      context.fillText(String(index + 1).padStart(2, "0"), x, y + 24);
    }
    context.font = `700 ${square ? 28 : 30}px ${family}`;
    context.fillStyle = "#111111";
    context.fillText(item.label, bodyX, y + 22);
    writeBlock(
      context,
      family,
      item.text,
      {
        x: bodyX,
        y: y + 66,
        width: square ? area - 77 : columnWidth,
        height: square ? interval - 78 : footer - top - 82,
      },
      34,
      480,
    );
  });

  rule(footer);
  context.fillStyle = "#333333";
  const source =
    (content.sources.length === 1 ? "Source · " : "Sources · ") + content.sources.join(" · ");
  writeBlock(
    context,
    family,
    source,
    { x: margin, y: footer + 29, width: area - (square ? 0 : 300), height: 53 },
    23,
    550,
  );
  if (!square) {
    context.font = `650 23px ${family}`;
    context.textAlign = "right";
    context.fillText("Know what’s next.", width - margin, footer + 29);
  }
}

export async function cardDownload(canvas: HTMLCanvasElement, fileName: string) {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("The PNG could not be created.");
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
