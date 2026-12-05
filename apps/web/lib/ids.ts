import { customAlphabet } from "nanoid";

// Readable room codes: no 0/O or 1/l/I confusion.
export const newRoomId = customAlphabet("23456789abcdefghjkmnpqrstuvwxyz", 10);
export const newId = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyz", 12);
export const ROOM_ID = /^[A-Za-z0-9_-]{4,64}$/;
