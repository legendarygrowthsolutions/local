"use client";

import { createContext, useContext } from "react";
import { DEFAULT_DESIGN, type Design } from "@/lib/design";

const DesignContext = createContext<Design>(DEFAULT_DESIGN);

export function DesignProvider({ design, children }: { design: Design; children: React.ReactNode }) {
  return <DesignContext value={design}>{children}</DesignContext>;
}

/** Which design the page renders in (lib/design.ts). */
export function useDesign(): Design {
  return useContext(DesignContext);
}
