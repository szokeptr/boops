"use strict";

// Turns the extension expo-sharing generates into Boops' own: our Swift from share-extension/ in
// place of its template, message intents so iOS suggests bots in the share sheet, and the app's
// name. Register it before expo-sharing: mods run in reverse order.

const fs = require("fs");
const path = require("path");
const { withDangerousMod, withXcodeProject } = require("expo/config-plugins");

const TARGET_NAME = "expo-sharing-extension";
const SOURCE_DIRECTORY = path.join(__dirname, "share-extension");
const SWIFT_FILES = fs.readdirSync(SOURCE_DIRECTORY).filter((file) => file.endsWith(".swift"));
// expo-sharing adds this one to the target itself.
const TEMPLATE_FILE = "ShareIntoViewController.swift";

function stripComments(section) {
  return Object.fromEntries(
    Object.entries(section ?? {}).filter(([key]) => !key.endsWith("_comment")),
  );
}

function findByName(section, name) {
  return Object.entries(stripComments(section)).find(([, value]) => value?.name === name) ?? null;
}

function escapeXml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function replaceOrThrow(source, pattern, replacement, what) {
  if (!pattern.test(source)) throw new Error(`Could not set ${what} in ${TARGET_NAME}/Info.plist.`);
  return source.replace(pattern, replacement);
}

function extensionInfoPlist(source, displayName) {
  const named = replaceOrThrow(
    source,
    /(<key>CFBundleDisplayName<\/key>\s*<string>)[^<]*(<\/string>)/,
    (_match, open, close) => `${open}${escapeXml(displayName)}${close}`,
    "CFBundleDisplayName",
  );
  if (named.includes("<key>IntentsSupported</key>")) return named;
  return replaceOrThrow(
    named,
    /(<key>NSExtensionAttributes<\/key>\s*<dict>)/,
    "$1\n        <key>IntentsSupported</key>\n        <array>\n          <string>INSendMessageIntent</string>\n        </array>",
    "IntentsSupported",
  );
}

function withExtensionFiles(config, displayName) {
  return withDangerousMod(config, [
    "ios",
    (cfg) => {
      const directory = path.join(cfg.modRequest.platformProjectRoot, TARGET_NAME);
      const plistPath = path.join(directory, "Info.plist");
      if (!fs.existsSync(plistPath) || !fs.existsSync(path.join(directory, TEMPLATE_FILE))) {
        throw new Error(
          `${TARGET_NAME} was not generated. Register withIosShareExtension before expo-sharing.`,
        );
      }
      for (const file of SWIFT_FILES) {
        fs.copyFileSync(path.join(SOURCE_DIRECTORY, file), path.join(directory, file));
      }
      const source = fs.readFileSync(plistPath, "utf8");
      const next = extensionInfoPlist(source, displayName);
      if (next !== source) fs.writeFileSync(plistPath, next);
      return cfg;
    },
  ]);
}

function addSwiftFile(project, { group, sources, file }) {
  const objects = project.hash.project.objects;
  if (group.children.some((child) => child.comment === file)) return;
  const reference = project.generateUuid();
  objects.PBXFileReference[reference] = {
    isa: "PBXFileReference",
    lastKnownFileType: "sourcecode.swift",
    path: file,
    sourceTree: '"<group>"',
  };
  objects.PBXFileReference[`${reference}_comment`] = file;
  const comment = `${file} in Sources`;
  const buildFile = project.generateUuid();
  objects.PBXBuildFile[buildFile] = {
    isa: "PBXBuildFile",
    fileRef: reference,
    fileRef_comment: file,
  };
  objects.PBXBuildFile[`${buildFile}_comment`] = comment;
  group.children.push({ value: reference, comment: file });
  sources.files.push({ value: buildFile, comment });
}

function withExtensionTarget(config, { displayName, deploymentTarget }) {
  return withXcodeProject(config, (cfg) => {
    const objects = cfg.modResults.hash.project.objects;
    const target = findByName(objects.PBXNativeTarget, TARGET_NAME)?.[1];
    const group = findByName(objects.PBXGroup, TARGET_NAME)?.[1];
    const sourcesId = target?.buildPhases.find((phase) => phase.comment === "Sources")?.value;
    const sources = objects.PBXSourcesBuildPhase?.[sourcesId];
    const configurationList = objects.XCConfigurationList[target?.buildConfigurationList];
    if (!group || !sources || !configurationList) {
      throw new Error(
        `The ${TARGET_NAME} Xcode target was not generated. Register withIosShareExtension before expo-sharing.`,
      );
    }
    for (const file of SWIFT_FILES) {
      if (file !== TEMPLATE_FILE) addSwiftFile(cfg.modResults, { group, sources, file });
    }
    for (const { value } of configurationList.buildConfigurations) {
      const { buildSettings } = objects.XCBuildConfiguration[value];
      buildSettings.INFOPLIST_KEY_CFBundleDisplayName = `"${displayName}"`;
      // The app's own floor; expo-sharing hard-codes an older one.
      buildSettings.IPHONEOS_DEPLOYMENT_TARGET = `"${deploymentTarget}"`;
    }
    return cfg;
  });
}

/**
 * @param {import('expo/config').ExpoConfig} config
 * @param {{ deploymentTarget: string }} props
 */
module.exports = function withIosShareExtension(config, { deploymentTarget }) {
  const displayName = config.name;
  return withExtensionTarget(withExtensionFiles(config, displayName), {
    displayName,
    deploymentTarget,
  });
};
