import { requireAdminPage } from "@/lib/guards";
import { repo } from "@/repositories";
import { AdminPage } from "@/components/admin/page-bits";
import { GuideEditor } from "../guide-editor";
import { editorOptions } from "../options";

export const metadata = { title: "New guide" };

export default async function NewGuidePage() {
  await requireAdminPage();
  const opts = await editorOptions(repo);
  return (
    <AdminPage title="New guide" sub="Saved as a draft. Publish it from the editor when it's ready." wide>
      <GuideEditor guide={null} targets={{}} publicHref={null} {...opts} />
    </AdminPage>
  );
}
