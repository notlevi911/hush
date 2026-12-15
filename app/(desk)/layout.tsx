import type { ReactNode } from "react";
import { PaperAccountProvider } from "@/app/paper-account";

export default function DeskLayout({ children }: { children: ReactNode }) {
  return <PaperAccountProvider>{children}</PaperAccountProvider>;
}
