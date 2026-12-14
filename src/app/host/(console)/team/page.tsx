import { requireHostPage } from "@/lib/host-session";
import { listTeam, listTeamRoles, teamTargets } from "@/services/host";
import { PageHead } from "@/components/host/host-shell";
import { TeamManager } from "@/components/host/team-manager";

export const metadata = { title: "Team & roles" };

export default async function TeamPage() {
  const ctx = await requireHostPage("/host/team", { owner: true });
  const [items, targets, roles] = await Promise.all([listTeam(ctx), teamTargets(ctx), listTeamRoles(ctx)]);
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6 md:px-8 md:py-8">
      <PageHead title="Team & roles" sub="Make roles that say what people can do, then give each team member a role and the venues and events they work on." />
      <TeamManager initial={{ items, targets, roles }} />
    </div>
  );
}
