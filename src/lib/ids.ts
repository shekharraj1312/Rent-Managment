import { v7 as uuidv7 } from "uuid";

/** Time-ordered, non-guessable primary key for business tables. */
export const newId = (): string => uuidv7();
