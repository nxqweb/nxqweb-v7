// The made-up driving school as a finished drawing (scripts/fixtures/drawn-driving), the way the artist hands it over. Used by the tests and the walk in a real browser.
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(`../fixtures/${path}`, import.meta.url));
export const drivingFacts = JSON.parse(fs.readFileSync(at("drawn-driving-facts.json"), "utf8"));
export function drivingFiles() { return Object.fromEntries(fs.readdirSync(at("drawn-driving")).map((n) => [n, fs.readFileSync(`${at("drawn-driving")}/${n}`, n.endsWith(".woff2") ? "base64" : "utf8")])); }
export const PIXEL = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q=="; // the smallest real picture
export const drivingPrint = (turn = 0) => Array.from({ length: 160 }, (_, i) => ["b98", "655", "a87", "332", "7a4", "fe9"][(i * 7 + Math.floor(i / 16) * (3 + turn) + turn) % 6]).join("");
export const handover = (files = drivingFiles(), turn = 0) => ({ v: 1, files, pictures: { wide: [PIXEL, PIXEL], phone: [PIXEL, PIXEL] }, prints: [drivingPrint(turn), drivingPrint(turn + 1)] });
export const drivingIdeas = { ideas: [
  { name: "The practice lot", gist: "practice lot from straight above in low sun, a small car does the lesson", see: "An empty lot from straight above, late sun, one small red car between white lines.", scroll: "The car drives the whole lesson: cones, quiet streets, parking in reverse, the roundabout, the lake road.", look: "Road paint lettering on gray asphalt, yellow signs.", why: "You start everybody in the empty lot behind the ice rink.", truth: "A driver parks between two cars by passing the space, stopping beside the front car and backing in. In a roundabout everybody goes round the same way." },
  { name: "The coffee on the dash", gist: "view through a windscreen with steaming coffee on the dashboard", see: "You sit in the car. Two paper cups steam on the dashboard.", scroll: "The weather outside changes from fog to clear.", look: "Soft morning blues and warm paper.", why: "You bring the coffee.", truth: "The driver sits on the left, the second brake is on the teacher's side. Steam rises straight up in a parked car and bends when it moves." },
  { name: "Nineteen years of bus stops", gist: "old city bus route map unrolling as paper", see: "A folded bus map of a town that is learning to drive.", scroll: "The line runs from stop to stop, each one a lesson.", look: "Printed transit colors, small type.", why: "You drove a city bus for nineteen years.", truth: "A bus line stops at every stop in order and turns round at the end. A folded map opens from the middle outward." },
] };
