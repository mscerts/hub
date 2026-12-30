/**
 * What a YouTube playlist's own page says about it, for a playlist that oEmbed refuses: private, or its owner switched
 * embedding off. "gone" only in YouTube's own words, "ok" when the page has the playlist's title, null when it says
 * neither or gives no answer. Never throws.
 */

export const PLAYLIST_PAGE = "https://www.youtube.com/playlist";
const GONE = "The playlist does not exist.";

export async function readPlaylistPage(
  id,
  { pageUrl = PLAYLIST_PAGE, userAgent, timeoutMs, fetchImpl = fetch },
) {
  const address = new URL(pageUrl);
  address.searchParams.set("list", id);
  address.searchParams.set("hl", "en");
  try {
    const response = await fetchImpl(address, {
      headers: {
        "User-Agent": userAgent,
        "Accept-Language": "en-US,en;q=0.8",
        // YouTube's own "reject all" choice, so a European runner gets the page, not the consent screen
        Cookie: "SOCS=CAI",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      await response.body?.cancel?.();
      return null;
    }
    const html = await response.text();
    if (html.includes(GONE)) return "gone";
    const title = html.match(/property="og:title" content="([^"]*)"/)?.[1];
    // a page without a playlist is titled "undefined"
    return title && title !== "undefined" ? "ok" : null;
  } catch {
    return null;
  }
}
