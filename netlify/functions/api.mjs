/**
 * Netlify entry point (optional - only used if you deploy on Netlify instead of Vercel).
 * All logic lives in server/handler.mjs; this file only wires Netlify Blobs as the store.
 */
import { getStore } from "@netlify/blobs";
import { createHandler } from "../../server/handler.mjs";

export default createHandler(() => getStore({ name: "rahma", consistency: "strong" }));

export const config = { path: "/api/*" };
