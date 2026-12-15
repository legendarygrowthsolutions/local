import { requireHostPage } from "@/lib/host-session";
import { getListingInput } from "@/services/host";
import { or404 } from "@/lib/or404";
import { wizardProps } from "@/features/host-wizard/catalog";
import { ListingWizard } from "@/features/host-wizard/wizard";
import { repo } from "@/repositories";
import { abs } from "@/lib/seo";
import { SharePanel } from "@/components/host/share-panel";
import { regenerateShareTokenAction, setSharePasswordAction } from "@/app/organiser/share-actions";
import { realId } from "@/lib/url-id-server";
import { urlId } from "@/lib/url-id";

export const metadata = { title: "Edit listing" };

export default async function EditListing({ params }: { params: Promise<{ id: string }> }) {
  const id = await realId((await params).id, ["listings", "venues"]);
  const ctx = await requireHostPage(`/host/listings/${urlId(id)}/edit`, { perm: "listings" });
  const [{ input, status, pendingReview, revisionNote }, props] = await Promise.all([or404(getListingInput(ctx, id)), wizardProps(ctx)]);
  const listing = await repo.listings.byId(id);
  const share = listing && listing.visibility === "private" && listing.shareToken ? listing.shareToken : null;
  return (
    <>
      {share && (
        <div className="mx-auto max-w-3xl px-4 pt-6 md:px-8">
          <SharePanel origin={abs("/").replace(/\/$/, "")} shareToken={share} onRegenerateAction={regenerateShareTokenAction.bind(null, id)} hasPassword={!!listing?.hasPassword} onSetPasswordAction={setSharePasswordAction.bind(null, id)} />
        </div>
      )}
      <ListingWizard {...props} id={id} initial={input} status={status} pendingReview={pendingReview} revisionNote={revisionNote} embedded />
    </>
  );
}
