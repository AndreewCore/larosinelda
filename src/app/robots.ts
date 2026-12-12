import type { MetadataRoute } from "next";
import { buildRobots } from "@/shared/seo";

/** /robots.txt — disallows only the staff and API areas; public pages stay crawlable so their noindex is read (D-031). */
export default function robots(): MetadataRoute.Robots {
  return buildRobots();
}
