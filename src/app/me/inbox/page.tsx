import type { Metadata } from "next";
import { requireUserPage } from "@/lib/guards";
import { InboxList } from "@/components/inbox/inbox-list";

export const metadata: Metadata = { title: "Inbox", robots: { index: false } };

export default async function InboxPage() {
  await requireUserPage("/me/inbox");
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-5 pt-4 md:pt-10 lg:mx-0 lg:max-w-3xl lg:px-0 lg:pt-0">
      <InboxList />
    </main>
  );
}
