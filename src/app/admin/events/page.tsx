import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { rootDb } from "@/db/client";
import { requireAdminPage } from "@/lib/guards";
import { addDays, todayIST } from "@/lib/time";
import { exportStatus, importedCounts } from "@/services/events-sync";
import { AdminPage } from "@/components/admin/page-bits";
import { EventSync } from "./event-sync";

export const metadata = { title: "Event sync" };

/** The browser export script, for the copy button (BookMyShow and SortMyScene can only be read from a real browser tab). */
function exportScript() {
  try {
    return readFileSync(resolve(/* turbopackIgnore: true */ process.cwd(), "scripts/events/browser-export.js"), "utf8");
  } catch {
    return null;
  }
}

export default async function EventSyncPage() {
  await requireAdminPage();
  const today = todayIST();
  return (
    <AdminPage
      title="Event sync"
      sub="Pull Nagpur events from BookMyShow, District, TicketWings and SortMyScene into listings. They're listing-only: the button on each event opens its booking page on that site. NagpurEvents fills in events the others don't have, linked to the organiser."
    >
      <EventSync
        defaultFrom={today}
        defaultTo={addDays(today, 60)}
        exports={exportStatus()}
        counts={await importedCounts(rootDb())}
        script={exportScript()}
      />
    </AdminPage>
  );
}
