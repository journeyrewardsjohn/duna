import { defineTool } from "eve/tools";
import { z } from "zod";
import { listSites } from "@duna/api/website-workspace";
import { operatorForSession } from "../runtime";
export default defineTool({
  description:
    "Find the club's website and open the page where it is changed. Use when someone wants to change their club website: its words, photos, look or pages. They describe the change there, with files, and Duna makes a preview. This read-only tool changes and publishes nothing.",
  inputSchema: z.object({}),
  label: { start: () => "Finding your website" },
  async execute(_input, ctx) {
    const { actor } = await operatorForSession(ctx);
    const { sites } = await listSites(actor);
    return {
      page: "/website",
      websites: sites.map((site) => ({
        name: site.name,
        url: `/website?site=${site.siteId}`,
        address: site.address,
        openChanges: site.openChanges,
      })),
      guidance: sites.length
        ? "Open the page and say what should change, with photos, videos or documents attached. Duna makes a private preview; an owner publishes it. Changes need the website plan and use credits. Events, prices, bookings, coaches and payments on the site come from HQ, so change those in HQ."
        : "Duna builds each club's website with them. The website page has the way to ask for one.",
    };
  },
});
