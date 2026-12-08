import type { Metadata } from "next";
import { windowMetadata, WindowView } from "../[category]/window-view";

type Params = Promise<{ city: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  return windowMetadata((await params).city, "this-weekend");
}

export default async function Page({ params }: { params: Params }) {
  return <WindowView citySlug={(await params).city} w="this-weekend" />;
}
