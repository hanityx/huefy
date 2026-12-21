import { createContext } from "react";
import type { TokenKey } from "@/shared/model/models";

export const PreviewTokenSelection = createContext<((key: TokenKey) => void) | null>(null);
