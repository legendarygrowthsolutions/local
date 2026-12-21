import { describe, expect, it } from "vitest";
import { repo } from "@/repositories";
import { setupTestDb, makeUser } from "@/test/db";
import { storeImages } from "./media";
import { ServiceError } from "./errors";

setupTestDb();

const dataUrl = (type: string, bytes: number[]) => `data:${type};base64,${Buffer.from([...bytes, ...new Array(32).fill(0)]).toString("base64")}`;
const ascii = (s: string) => [...Buffer.from(s, "latin1")];
const JPEG = dataUrl("image/jpeg", [0xff, 0xd8, 0xff, 0xe0]);
const WEBP = dataUrl("image/webp", [...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WEBPVP8 ")]);
const AVIF = dataUrl("image/avif", [0, 0, 0, 0x1c, ...ascii("ftypavif"), 0, 0, 0, 0]);
const POSTER = "https://cdn.district.in/assets/events/poster.jpg";

async function refusal(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof ServiceError) return e.message;
    throw e;
  }
  return null;
}

describe("storeImages", () => {
  it("stores JPEG, WebP and AVIF uploads with their real type", async () => {
    const u = await makeUser();
    const urls = await storeImages(u.id, [JPEG, WEBP, AVIF]);
    expect(urls).toHaveLength(3);
    const types = await Promise.all(urls.map(async (url) => (await repo.media.get(url.split("/").pop()!))?.contentType));
    expect(types).toEqual(["image/jpeg", "image/webp", "image/avif"]);
  });

  it("refuses a file that only claims to be an image", async () => {
    const u = await makeUser();
    expect(await refusal(storeImages(u.id, [dataUrl("image/avif", ascii("not an image at all"))]))).toMatch(/Unsupported image/);
  });

  it("keeps photos a record already has, but not new outside links", async () => {
    const u = await makeUser();
    expect(await storeImages(u.id, [POSTER, JPEG], [POSTER])).toEqual([POSTER, expect.stringMatching(/^\/media\//)]);
    expect(await refusal(storeImages(u.id, ["https://example.com/other.jpg"], [POSTER]))).toMatch(/Unsupported image/);
  });
});
