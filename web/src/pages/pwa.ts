// /js/pwa.js: PWA glue for pages that have no other bundle (service worker, outbox flush, iOS install hint).
// Pages with their own bundle import start() from ../pwa instead.
import { start } from "../pwa";

export * from "../pwa";
start();
