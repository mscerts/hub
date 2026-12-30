import type { APIRoute } from "astro";
import { getExamCalendar } from "@utils/news";

// The dates that calendar apps subscribe to. The address is part of their subscriptions.
export const GET: APIRoute = async ({ site }) =>
  new Response(await getExamCalendar(site), {
    headers: { "Content-Type": "text/calendar; charset=utf-8" },
  });
