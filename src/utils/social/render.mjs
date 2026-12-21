import sharp from "sharp";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(import.meta.url);
const assets = resolve("src/assets");
const svg = (size, body) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="300" height="300">${body}</svg>`,
  );

function artwork(icon, ink) {
  if (icon === "azure") return `${assets}/social/azure.svg`;
  if (icon === "hub") return `${assets}/images/favicon.svg`;
  if (icon === "github")
    return svg(
      24,
      require("@iconify-json/simple-icons").icons.icons.github.body.replaceAll(
        "currentColor",
        "#ffffff",
      ),
    );
  if (icon.startsWith("ph:"))
    return svg(
      256,
      require("@iconify-json/ph").icons.icons[icon.slice(3)].body.replaceAll(
        "currentColor",
        ink,
      ),
    );
  return resolve(`assets-reference/microsoft-cloud-icons/${icon}.png`);
}

// Measure the actual glyphs, including wrapping, before compositing. This keeps
// long exam names readable and independent of the build machine's default font.
async function text(value, size, color, width, height, bold = false) {
  const escaped = value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  for (let n = size; n >= 20; n -= 3) {
    const image = sharp({
      text: {
        text: `<span foreground="${color}">${escaped}</span>`,
        font: `Liberation Sans ${bold ? "Bold" : "Regular"} ${n}`,
        fontfile: `${assets}/social/LiberationSans-${bold ? "Bold" : "Regular"}.ttf`,
        width,
        wrap: "word-char",
        rgba: true,
      },
    });
    const meta = await image.metadata();
    if (meta.height <= height && meta.width <= width)
      return {
        input: await image.png().toBuffer(),
        width: meta.width,
        height: meta.height,
      };
  }
  throw new Error(`Social preview text does not fit: ${value}`);
}

const icons = new Map();
function resized(source, width) {
  const key = `${source}:${width}`;
  if (!icons.has(key))
    icons.set(
      key,
      sharp(source, { density: 200 }).resize({ width }).png().toBuffer(),
    );
  return icons.get(key);
}

export async function renderCard(card) {
  const { ink, headline, subtitle, links, label, icon, title } = card;
  const background =
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <rect width="1200" height="630" fill="#091523"/>
    <path d="M66 132H1134M66 510H1134" stroke="#354553" stroke-width="2"/>
    <path d="M1094 585l37-37m-33 0h33v33" fill="none" stroke="${ink}" stroke-width="5"/>
  </svg>`);
  const layers = [];
  const place = ({ input }, left, top) =>
    layers.push({ input, left, top: Math.round(top) });
  place(
    { input: await resized(`${assets}/images/logo_dark.svg`, 218) },
    60,
    43,
  );
  const domain = await text("msfthub.com", 26, "#aabed0", 240, 35);
  place(domain, 1134 - domain.width, 71 - domain.height / 2);
  place({ input: await resized(artwork(icon, ink), 286) }, 832, 169);
  const eyebrow = await text(
    label
      .toUpperCase()
      .split(" ")
      .map((w) => [...w].join("\u200a"))
      .join("  "),
    25,
    ink,
    740,
    34,
    true,
  );
  const main = await text(
    headline || title,
    headline ? 172 : 76,
    "#ffffff",
    742,
    headline ? 140 : 210,
    true,
  );
  const sub = headline ? await text(subtitle, 47, "#eef5fa", 738, 95) : null;
  const y =
    321 - (eyebrow.height + 36 + main.height + (sub ? 36 + sub.height : 0)) / 2;
  place(eyebrow, 66, y);
  place(main, headline ? 57 : 65, y + eyebrow.height + 36);
  if (sub) place(sub, 65, y + eyebrow.height + main.height + 72);
  let x = 66;
  const labels = links.map(([name], index) =>
    name === "Labs"
      ? "Hands-on labs"
      : name === "Study materials" && index === 0
        ? "Study guide"
        : name,
  );
  for (const [index, name] of labels.entries()) {
    if (index) {
      layers.push({
        input: Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="28"><rect width="2" height="28" fill="#52687a"/></svg>',
        ),
        left: x + 32,
        top: 556,
      });
      x += 66;
    }
    const line = await text(name, 29, "#c4d4e3", 320, 36);
    place(line, x, 570 - line.height / 2);
    x += line.width;
  }
  return sharp(background).composite(layers).png().toBuffer();
}
