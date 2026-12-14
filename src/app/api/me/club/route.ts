import { ClubJoinSchema } from "@/contracts";
import { body, requireUser, route } from "@/lib/api/handler";
import { clubStatus, joinClub, leaveClub } from "@/services/club";

/** tonite membership for the signed-in user. */
export const GET = route(async () => clubStatus((await requireUser()).id));

export const POST = route(async (req) => joinClub(await requireUser(), await body(req, ClubJoinSchema)));

export const DELETE = route(async () => leaveClub(await requireUser()));
