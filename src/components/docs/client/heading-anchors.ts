// A small button after each heading that copies the link to its section. The heading itself stays plain text.
const ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.07.07l1.42-1.42a5 5 0 0 0-7.07-7.07L10.6 6.4"/><path d="M14 11a5 5 0 0 0-7.07-.07l-1.42 1.42a5 5 0 1 0 7.07 7.07l.82-.82"/></svg>';
const NOTE_SHOWN_MS = 2000;

let liveRegion: HTMLElement | null = null;

function announce(message: string) {
  if (!liveRegion || !liveRegion.isConnected) {
    liveRegion = document.createElement("div");
    liveRegion.setAttribute("aria-live", "polite");
    Object.assign(liveRegion.style, {
      position: "absolute",
      width: "1px",
      height: "1px",
      padding: "0",
      margin: "-1px",
      overflow: "hidden",
      clipPath: "inset(50%)",
      whiteSpace: "nowrap",
      border: "0",
    });
    document.body.appendChild(liveRegion);
  }

  liveRegion.textContent = "";
  liveRegion.textContent = message;
}

async function copyLink(button: HTMLButtonElement, id: string) {
  const url = new URL(`#${encodeURIComponent(id)}`, location.href).href;
  let note = "Link copied";
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    // the browser gives no access to the clipboard
    history.replaceState(null, "", url);
    note = "The address bar has the link";
  }
  announce(note);
  button.dataset.note = note;
  setTimeout(() => {
    delete button.dataset.note;
  }, NOTE_SHOWN_MS);
}

export function headingAnchors(): void {
  document
    .querySelectorAll<HTMLElement>(".docs-content :is(h2, h3, h4)[id]")
    .forEach((heading) => {
      if (heading.hasAttribute("data-heading-anchor-ready")) return;
      heading.setAttribute("data-heading-anchor-ready", "true");

      // the old wording of a task is a line of its own below the heading's text (CourseVersions.astro)
      const was = heading.querySelector(":scope > .course-was");
      if (was) was.id = `heading-was:${heading.id}`;
      const text = document.createElement("span");
      text.id = `heading-text:${heading.id}`;
      text.append(...[...heading.childNodes].filter((node) => node !== was));
      // the name of the heading is its text, without the name of the button in it
      heading.setAttribute(
        "aria-labelledby",
        was ? `${text.id} ${was.id}` : text.id,
      );

      const button = document.createElement("button");
      button.type = "button";
      button.className = "heading-anchor";
      button.title = "Copy link";
      button.setAttribute(
        "aria-label",
        `Copy link to ${text.textContent?.trim() ?? "this section"}`,
      );
      button.innerHTML = ICON;
      button.addEventListener("click", () => void copyLink(button, heading.id));

      heading.prepend(text, button);
    });
}
