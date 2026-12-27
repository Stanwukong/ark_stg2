import type { Bank } from "./bank";
import { bankA } from "./bank-a";
import { bankB } from "./bank-b";

export const banks: readonly Bank[] = [bankA, bankB];
