// How the Certification Poster is drawn smaller than its real size, on its page and in the downloaded file. The
// file carries this module's own text (certification-poster.ts puts it in), so it imports nothing.

/**
 * The scale at which a poster of width x height fits one sheet of A4 or Letter paper, lying down. Standing up
 * the browser makes the page a little smaller to fit it.
 * @param {number} width
 * @param {number} height
 */
export function sheetScale(width, height) {
  return Math.min(1, 930 / width, 680 / height);
}

/**
 * Whether CSS zoom makes everything in an element smaller alike. Safari leaves lengths in rem at their full
 * size and draws no text under 9px, and in any browser a visitor can set a smallest size for text.
 */
export function zoomsEvenly() {
  const box = document.createElement("div");
  const inside = document.createElement("div");
  box.style.cssText = "position: absolute; visibility: hidden";
  inside.style.cssText = "width: 10em; height: 10rem; font-size: 1rem";
  box.append(inside);
  document.body.append(box);
  const full = box.getBoundingClientRect();
  inside.style.zoom = "0.4";
  const small = box.getBoundingClientRect();
  box.remove();
  return (
    Math.abs(small.width - full.width * 0.4) < 1 &&
    Math.abs(small.height - full.height * 0.4) < 1
  );
}

/**
 * Scales the poster with CSS zoom, which keeps its lines sharp, or, where zoom does not make everything smaller
 * alike, with a transform. A transform leaves the poster's place in the page at full size, so the box around it
 * then takes the size it is drawn at.
 * @param {HTMLElement} poster
 * @param {HTMLElement} room The box around the poster.
 */
export function posterScaler(poster, room) {
  const zooms = zoomsEvenly();
  return {
    transforms: !zooms,
    /** @param {number} scale */
    to(scale) {
      const real = scale === 1;
      if (zooms) {
        poster.style.zoom = real ? "" : String(scale);
        return;
      }
      poster.style.transform = real ? "" : `scale(${scale})`;
      room.style.width = real ? "" : `${poster.offsetWidth * scale}px`;
      room.style.height = real ? "" : `${poster.offsetHeight * scale}px`;
    },
  };
}
