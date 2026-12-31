"use client";

import type { EventArtProps } from "../art";
import { ButtonKite, HeroKites, KiteSky, PhoneSky } from "./kite-art";
import { KiteFight } from "./kite-fight";
import s from "./kite.module.css";

export default function KiteArt({ slot, children }: EventArtProps) {
  switch (slot) {
    case "backdrop":
      return <KiteSky />;
    case "hero":
      return <HeroKites />;
    case "content":
      return (
        <>
          <PhoneSky />
          <div className={s.content}>{children}</div>
        </>
      );
    case "button":
      return <ButtonKite />;
    case "aside":
      // Only where the window is tall enough to show it under the booking card.
      return <KiteFight className="mt-4 h-[min(380px,calc(100dvh-26rem))] [@media(max-height:660px)]:hidden" />;
    case "phoneEnd":
      return <KiteFight className="h-[300px] md:hidden" />;
  }
}
