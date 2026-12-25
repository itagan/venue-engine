import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const names = [
  "@itagan/venue-engine",
  "@itagan/venue-seating",
  "@itagan/venue-three",
];

function npm(args) {
  return execFileSync("npm", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });
}

function lookup(pkg, run) {
  let json;
  try {
    json = run([
      "view",
      pkg,
      "dist.integrity",
      "dist-tags",
      "--json",
      "--prefer-online",
    ]);
  } catch (error) {
    // npm reports an absent version as a structured E404. Never turn a
    // transport/authentication error into a publish attempt.
    let code;
    try {
      code = JSON.parse(error.stdout).error?.code;
    } catch {
      throw error;
    }
    if (code === "E404") return undefined;
    throw error;
  }
  return JSON.parse(json);
}

export async function publish(packages, directory, run, gitTag, options = {}) {
  const {
    maxAttempts = 16,
    baseDelayMs = 1500,
    maxDelayMs = 10000,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = options;
  const version = packages[0]?.version;
  const match = /^\d+\.\d+\.\d+(?:-(alpha|beta|rc)\.\d+)?$/.exec(version);
  if (!match || (gitTag && gitTag !== "v" + version))
    throw Error("Invalid release version or tag: " + version);
  const tag = match[1] ?? "latest";
  if (
    packages.length !== names.length ||
    packages.some(
      (p, i) =>
        p.name !== names[i] ||
        p.version !== version ||
        !p.integrity ||
        !p.filename,
    )
  )
    throw Error("Unexpected package set or version drift");

  function check(p, required) {
    const id = p.name + "@" + version;
    const remote = lookup(id, run);
    if (remote === undefined && !required) return false;
    if (remote?.["dist.integrity"] !== p.integrity)
      throw Error(id + " missing or integrity mismatch");
    if (remote["dist-tags"]?.[tag] !== version)
      throw Error(id + " dist-tag mismatch: " + tag);
    return true;
  }
  async function checkWithRetry(p) {
    let lastError;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        check(p, true);
        return;
      } catch (err) {
        lastError = err;
        if (attempt < maxAttempts) {
          const delay = Math.min(baseDelayMs * attempt, maxDelayMs);
          console.log(
            `Waiting for registry consistency (${attempt}/${maxAttempts}) for ${p.name}@${version} (${delay}ms)`,
          );
          await sleep(delay);
        }
      }
    }
    throw lastError;
  }
  // Validate every existing package before writing anything.
  const pending = packages.filter((p) => !check(p, false));
  for (const p of pending) {
    console.log("Publishing", p.name, version, tag);
    run([
      "publish",
      join(directory, p.filename),
      "--access",
      "public",
      "--provenance",
      "--tag",
      tag,
    ]);
  }
  for (const p of packages) await checkWithRetry(p);
  console.log("Verified three packages", version, tag);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const directory = mkdtempSync(join(tmpdir(), "venue-publish-"));
  try {
    const packages = names.map(
      (name) =>
        JSON.parse(
          npm([
            "pack",
            "--ignore-scripts",
            "--json",
            "-w",
            name,
            "--pack-destination",
            directory,
          ]),
        )[0],
    );
    const ref = process.env.GITHUB_REF;
    await publish(
      packages,
      directory,
      npm,
      ref?.startsWith("refs/tags/") ? ref.slice(10) : undefined,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
