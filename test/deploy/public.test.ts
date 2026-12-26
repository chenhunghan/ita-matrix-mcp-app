/** What the Deploy to Cloudflare button, the releases and people's copies read. */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse } from "../../scripts/merge-wrangler.mjs";
import { SEARCHES } from "../../src/matrix/ask.ts";
import { LIMITS } from "../../src/worker/vault.ts";
import { WORDS } from "../../src/worker/words.ts";

const read = (path: string) => readFileSync(path, "utf8");
const NAME = "ita-matrix-mcp-app";
const wrangler = parse(read("wrangler.jsonc"));
const pkg = JSON.parse(read("package.json"));

describe("the Deploy to Cloudflare button", () => {
  test("asks for OWNER_PIN only, prefills nothing, and says what each field is", () => {
    const asked = read(".dev.vars.example").split("\n").filter((l) => /^\s*[A-Z_]+\s*=/.test(l));
    expect(asked).toEqual(["OWNER_PIN="]);
    expect(Object.keys(pkg.cloudflare.bindings).sort()).toEqual(["OAUTH_KV", "OWNER_PIN"]);
    expect(pkg.cloudflare.bindings.OWNER_PIN.description).toContain(`at least ${LIMITS.leastPin} characters`);
    expect(LIMITS.leastPin).toBeLessThanOrEqual(6);
    expect(wrangler.vars).toBeUndefined();
  });

  // Never change these: a copy would lose its assistants, or not deploy any more
  test("makes the storage under the names that copies have", () => {
    expect(wrangler.name).toBe(NAME);
    expect(wrangler.kv_namespaces).toEqual([{ binding: "OAUTH_KV" }]);
    expect(wrangler.durable_objects.bindings).toEqual([{ name: "FARES", class_name: "Fares" }]);
    expect(wrangler.migrations).toEqual([{ tag: "v1", new_sqlite_classes: ["Fares"] }]);
  });

  test("isn't placed anywhere: the object asks Matrix, and stays where it is", () => {
    expect(wrangler.placement).toBeUndefined();
  });

  test("gives an address, and keeps no logs", () => {
    expect(wrangler.workers_dev).toBe(true);
    expect(wrangler.observability).toEqual({ enabled: false, logs: { enabled: false, invocation_logs: false } });
    expect(wrangler.upload_source_maps).toBe(false);
  });

  test("runs no build of its own: Cloudflare runs a script named build before each deploy", () => {
    expect(pkg.scripts.build).toBeUndefined();
    expect(pkg.scripts.deploy).toMatch(/^node scripts\/update-bootstrap\.mjs && wrangler deploy /);
  });
});

describe("releases", () => {
  const config = JSON.parse(read("release-please-config.json"));

  test("are tagged as the update workflow looks for them", () => {
    expect(pkg.name).toBe(NAME);
    expect(config["release-type"]).toBe("node");
    expect(Object.keys(config.packages)).toEqual(["."]);
    expect(config["include-component-in-tag"]).not.toBe(false);
    expect(read(`docs/update-${NAME}.yml`)).toContain(`refs/tags/${NAME}-v$1`);
    expect(JSON.parse(read(".release-please-manifest.json"))).toEqual({ ".": pkg.version });
  });

  // People's copies have no .github/ of this repository
  test.skipIf(!existsSync(".github/workflows/release-please.yml"))("are made only here, and not published to npm", () => {
    const workflow = read(".github/workflows/release-please.yml");
    expect(workflow).toContain(`if: github.repository == 'chenhunghan/${NAME}'`);
    expect(workflow).not.toContain("npm publish");
    expect(pkg.private).toBe(true);
  });
});

describe("README.md", () => {
  const text = read("README.md");
  const links = [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]!);
  const before = text.slice(0, text.indexOf("deploy.workers.cloudflare.com"));

  test("says before how to get it that it's unofficial, can end any day, only looks, and what 0 trips means", () => {
    for (const said of ["**Unofficial.** Not made, approved or supported by Google or ITA Software.", "Epävirallinen", "**It can stop working any day.**", "check with the airline before you pay", "**Matrix doesn't look at everything.**", "**\"0 trips\" isn't \"no flights\".**", "**Each price says for whom it is:**"]) expect(before).toContain(said);
    // Whoever plans a trip reads this part
    expect(before.slice(before.indexOf("\n"), before.indexOf("## Two ways"))).not.toMatch(/\b(MCP|OAuth|API|endpoint|Worker|JSON|repository|deploy)\b/);
  });

  test("says what Google learns, and what its terms say", () => {
    expect(text).toMatch(/\*\*Google learns the trip:\*\*/);
    for (const said of ["**Google offers no interface for this.**", "by the means described in the documentation of that API", "Whether that's right for you is your decision, also for routines", "Don't use it for a shared or commercial service"]) expect(text).toContain(said);
    expect(text).toContain(`at most ${SEARCHES[0]!.most} searches an hour and ${SEARCHES[1]!.most} a day`);
  });

  test("has the button for this repository, and links only to what's there", () => {
    expect(links).toContain(`https://deploy.workers.cloudflare.com/?url=https://github.com/chenhunghan/${NAME}`);
    const headings = [...text.matchAll(/^#+ (.+)$/gm)].map((m) => `#${m[1]!.toLowerCase().replace(/[^\p{L}\d -]/gu, "").replaceAll(" ", "-")}`);
    for (const link of links.filter((l) => !l.startsWith("https://"))) expect(link.startsWith("#") ? headings.includes(link) : existsSync(link.split("#")[0]!), link).toBe(true);
  });

  test("gives the names and numbers as they are", () => {
    for (const name of [WORDS.en.settings, WORDS.en.updates]) expect(text).toContain(`**${name}**`);
    expect(text).toMatch(new RegExp(`OWNER_PIN\\*\\*.*${LIMITS.leastPin} `));
    // Until the name on npm is ours, anyone could take it
    expect(text).not.toMatch(/npx (-y )?ita-matrix/);
  });
});

test("nobody is told that it's in a registry, before it has worked on a real server", () => {
  expect(existsSync("server.json")).toBe(false);
  expect(JSON.parse(read("release-please-config.json")).packages["."]).toEqual({});
});
