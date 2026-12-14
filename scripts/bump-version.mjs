#!/usr/bin/env node
/**
 * Checks or updates the application version consistently across:
 *   - package.json
 *   - package-lock.json
 *   - src-tauri/tauri.conf.json
 *   - src-tauri/Cargo.toml
 *   - src-tauri/Cargo.lock
 *
 * Usage:
 *   node scripts/bump-version.mjs --check [--tag vX.Y.Z]
 *   node scripts/bump-version.mjs X.Y.Z
 */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";

const ROOT = resolve(import.meta.dirname, "..");
const SEMVER_RE = /^\d+\.\d+\.\d+$/;

const FILES = {
  packageJson: resolve(ROOT, "package.json"),
  packageLock: resolve(ROOT, "package-lock.json"),
  tauriConf: resolve(ROOT, "src-tauri", "tauri.conf.json"),
  cargoToml: resolve(ROOT, "src-tauri", "Cargo.toml"),
  cargoLock: resolve(ROOT, "src-tauri", "Cargo.lock"),
};

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function writeJson(path, data) {
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function readCargoTomlVersion(content) {
  const match = content.match(/^(\[package\][\s\S]*?^version\s*=\s*")([^"]+)(")/m);
  if (!match) {
    throw new Error("Could not find [package].version in src-tauri/Cargo.toml");
  }
  return match[2];
}

function updateCargoTomlVersion(content, nextVersion) {
  const replaced = content.replace(
    /^(\[package\][\s\S]*?^version\s*=\s*")([^"]+)(")/m,
    `$1${nextVersion}$3`,
  );
  if (replaced === content && readCargoTomlVersion(content) !== nextVersion) {
    throw new Error("Failed to update version in src-tauri/Cargo.toml");
  }
  return replaced;
}

function readCargoLockVersion(content) {
  const match = content.match(
    /(\[\[package\]\]\r?\nname = "lavanderia-pos"\r?\nversion = ")([^"]+)(")/,
  );
  if (!match) {
    throw new Error('Could not find package "lavanderia-pos" in src-tauri/Cargo.lock');
  }
  return match[2];
}

function updateCargoLockVersion(content, nextVersion) {
  const replaced = content.replace(
    /(\[\[package\]\]\r?\nname = "lavanderia-pos"\r?\nversion = ")([^"]+)(")/,
    `$1${nextVersion}$3`,
  );
  if (replaced === content && readCargoLockVersion(content) !== nextVersion) {
    throw new Error('Failed to update "lavanderia-pos" version in src-tauri/Cargo.lock');
  }
  return replaced;
}

function checkAlignment(expectedTag) {
  const pkg = readJson(FILES.packageJson);
  const pkgLock = readJson(FILES.packageLock);
  const tauri = readJson(FILES.tauriConf);
  const cargoToml = readCargoTomlVersion(readFileSync(FILES.cargoToml, "utf8"));
  const cargoLock = readCargoLockVersion(readFileSync(FILES.cargoLock, "utf8"));

  const versions = {
    "package.json": pkg.version,
    "package-lock.json": pkgLock.version,
    'package-lock.json (packages[""])': pkgLock.packages?.[""]?.version,
    "src-tauri/tauri.conf.json": tauri.version,
    "src-tauri/Cargo.toml": cargoToml,
    "src-tauri/Cargo.lock": cargoLock,
  };

  for (const [label, value] of Object.entries(versions)) {
    if (typeof value !== "string" || !SEMVER_RE.test(value)) {
      throw new Error(`Invalid semver "${String(value)}" in ${label}`);
    }
  }

  const unique = new Set(Object.values(versions));
  if (unique.size !== 1) {
    const summary = Object.entries(versions)
      .map(([label, value]) => `  - ${label}: ${value}`)
      .join("\n");
    throw new Error(`Version mismatch across project files:\n${summary}`);
  }

  const version = pkg.version;

  if (expectedTag) {
    const normalizedTag = expectedTag.replace(/^v/, "");
    if (normalizedTag !== version) {
      throw new Error(`Git tag "${expectedTag}" does not match app version "${version}"`);
    }
  }

  // Verify updater configuration invariants in tauri.conf.json
  if (tauri.bundle?.createUpdaterArtifacts !== true) {
    throw new Error('src-tauri/tauri.conf.json must set "bundle.createUpdaterArtifacts": true');
  }

  const updater = tauri.plugins?.updater;
  if (!updater || typeof updater.pubkey !== "string" || updater.pubkey.trim().length < 20) {
    throw new Error('src-tauri/tauri.conf.json must define a valid "plugins.updater.pubkey"');
  }

  if (!Array.isArray(updater.endpoints) || updater.endpoints.length === 0) {
    throw new Error("src-tauri/tauri.conf.json must define at least one updater endpoint");
  }

  for (const endpoint of updater.endpoints) {
    if (typeof endpoint !== "string" || !endpoint.startsWith("https://")) {
      throw new Error(`Updater endpoint must use HTTPS: ${String(endpoint)}`);
    }
  }

  console.log(`Version alignment and updater config OK: v${version}`);
}

function bumpVersion(rawVersion) {
  const nextVersion = rawVersion.trim().replace(/^v/, "");
  if (!SEMVER_RE.test(nextVersion)) {
    throw new Error(`Expected semver X.Y.Z (got "${rawVersion}")`);
  }

  const pkg = readJson(FILES.packageJson);
  pkg.version = nextVersion;
  writeJson(FILES.packageJson, pkg);

  const pkgLock = readJson(FILES.packageLock);
  pkgLock.version = nextVersion;
  if (pkgLock.packages?.[""]) {
    pkgLock.packages[""].version = nextVersion;
  }
  writeJson(FILES.packageLock, pkgLock);

  const tauri = readJson(FILES.tauriConf);
  tauri.version = nextVersion;
  writeJson(FILES.tauriConf, tauri);

  const cargoTomlRaw = readFileSync(FILES.cargoToml, "utf8");
  writeFileSync(FILES.cargoToml, updateCargoTomlVersion(cargoTomlRaw, nextVersion), "utf8");

  const cargoLockRaw = readFileSync(FILES.cargoLock, "utf8");
  writeFileSync(FILES.cargoLock, updateCargoLockVersion(cargoLockRaw, nextVersion), "utf8");

  console.log(`Bumped version to v${nextVersion} across all manifests and lockfiles.`);
}

try {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error("Usage: node scripts/bump-version.mjs --check [--tag vX.Y.Z] | <X.Y.Z>");
    process.exit(1);
  }

  if (args[0] === "--check") {
    const tagFlagIndex = args.indexOf("--tag");
    const tagValue = tagFlagIndex >= 0 ? args[tagFlagIndex + 1] : undefined;
    checkAlignment(tagValue);
  } else {
    bumpVersion(args[0]);
    checkAlignment(`v${args[0].trim().replace(/^v/, "")}`);
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
