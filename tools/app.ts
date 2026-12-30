// Builds, signs and publishes the Mac and iPhone apps in src-tauri, on Linux. docs/app.md says what it needs.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, X509Certificate } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { APP_ID, appsFolder, FILES, type Build, type Platform } from "../src/apps.ts";
import { openStore } from "../src/store.ts";

const usage = `usage: tools/app.ts share [mac|ios]    builds, signs and publishes the apps: the installed ones then offer it as an update
       tools/app.ts install-mac        puts the published Mac app on the Mac, for the first time
       tools/app.ts check-mac <folder> photographs the Mac app's window on the display the Mac leaves to agents
       tools/app.ts icon               compiles the icon on the Mac, after a change to it`;

const root = dirname(import.meta.dirname);
const tauri = join(root, "src-tauri");
const env = process.env;
const APPLE = env.CHOREO_APPLE_FOLDER ?? join(homedir(), ".local/share/notebook-rust-apple"); // Apple's SDKs, in sdks/
const SIGNING = env.CHOREO_SIGNING_FOLDER ?? join(homedir(), ".config/notebook-rust-signing"); // signing.p12, p12-password and *.mobileprovision
const UPDATE_KEY = env.CHOREO_UPDATE_KEY ?? join(homedir(), ".config/choreo-app/update-key.pem");
const MAC_NAMED = join(homedir(), ".config/choreo-app/mac-host");
const mac = () => env.CHOREO_MAC_HOST ?? (existsSync(MAC_NAMED) ? readFileSync(MAC_NAMED, "utf8").trim() : stop(`Write the Mac's name for ssh in ${MAC_NAMED}`));
const ON_MAC = "/var/tmp/choreo-app";
const LOGGED = join(SIGNING, "choreo-signing.log");

const stop = (why: string): never => { console.error(why); process.exit(1); };
const run = (command: string, args: string[], more: { env?: NodeJS.ProcessEnv; input?: string | Buffer } = {}) => {
  const { status } = spawnSync(command, args, { cwd: root, stdio: [more.input === undefined ? "ignore" : "pipe", "inherit", "inherit"], ...more });
  if (status !== 0) stop(`${command} failed`);
};
const read = (command: string, args: string[], input?: Buffer) => execFileSync(command, args, { input, stdio: ["pipe", "pipe", "ignore"], maxBuffer: 1e8 });
const quoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

type Value = string | number | boolean | Value[] | { [key: string]: Value };
const escaped = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
const xml = (value: Value): string =>
  typeof value === "string" ? `<string>${escaped(value)}</string>` : typeof value === "number" ? `<integer>${value}</integer>` : typeof value === "boolean" ? `<${value}/>`
    : Array.isArray(value) ? `<array>${value.map(xml).join("")}</array>`
      : `<dict>${Object.entries(value).map(([key, each]) => `<key>${escaped(key)}</key>${xml(each)}`).join("\n")}</dict>`;
const plist = (value: Value) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">${xml(value)}</plist>
`;

// Where the app finds Choreo: this machine's name on the tailnet, at the port that Tailscale serves it on.
const server = () => {
  if (env.CHOREO_SERVER) return env.CHOREO_SERVER;
  const name = (JSON.parse(read("tailscale", ["status", "--json"]).toString()) as { CertDomains?: string[] }).CertDomains?.[0];
  return `https://${name ?? stop("Tailscale names no address for this machine")}:4747/`;
};

const TARGETS = {
  mac: { triple: "aarch64-apple-darwin", sdk: "MacOSX", platform: "macos", oldest: "13.0", oldestIn: "MACOSX_DEPLOYMENT_TARGET" },
  ios: { triple: "aarch64-apple-ios", sdk: "iPhoneOS", platform: "ios", oldest: "17.0", oldestIn: "IPHONEOS_DEPLOYMENT_TARGET" },
};
const compile = (platform: Platform, version: string, checks = false) => {
  const { triple, sdk, platform: system, oldest, oldestIn } = TARGETS[platform];
  const link = join(APPLE, `sdks/${sdk}.sdk`);
  if (!existsSync(link)) stop(`There is no Apple SDK at ${link}: see docs/app.md`);
  const at = realpathSync(link);
  const { Version } = JSON.parse(readFileSync(join(at, "SDKSettings.json"), "utf8")) as { Version: string };
  const host = /^host: (.*)$/m.exec(read("rustc", ["-vV"]).toString())![1]!;
  const linker = join(read("rustc", ["--print", "sysroot"]).toString().trim(), `lib/rustlib/${host}/bin/rust-lld`);
  const named = triple.replaceAll("-", "_");
  // The version of the SDK goes into the program: the system gives one built with an older SDK its older looks.
  const flags = ["linker-flavor=ld64.lld", ...["-platform_version", system, oldest, Version].map((each) => `link-arg=${each}`)];
  const out = join(tauri, "target", platform);
  run("livetree", ["task", "--medium", "--", "cargo", "build", "--locked", "--release", "--manifest-path", join(tauri, "Cargo.toml"), "--target", triple, ...(checks ? ["--features", "check"] : [])], {
    env: {
      ...env, SDKROOT: at, [oldestIn]: oldest, [`CC_${named}`]: "clang", [`AR_${named}`]: "llvm-ar", CARGO_TARGET_DIR: out, CHOREO_SERVER: server(),
      TAURI_CONFIG: JSON.stringify({ version }), [`CARGO_TARGET_${named.toUpperCase()}_LINKER`]: linker, [`CARGO_TARGET_${named.toUpperCase()}_RUSTFLAGS`]: flags.map((flag) => `-C ${flag}`).join(" "),
    },
  });
  return join(out, triple, "release/choreo-app");
};

const certificate = () => {
  const args = ["-in", join(SIGNING, "signing.p12"), "-passin", `file:${join(SIGNING, "p12-password")}`, "-nokeys", "-clcerts"];
  try { return new X509Certificate(read("openssl", ["pkcs12", ...args])); } catch { return new X509Certificate(read("openssl", ["pkcs12", "-legacy", ...args])); }
};
// A profile that lets the team's phones run this app: in date, for our certificate, and for any of the team's apps or this one.
const phoneProfile = () => {
  const ours = certificate().raw.toString("base64");
  for (const name of readdirSync(SIGNING).filter((each) => each.endsWith(".mobileprovision"))) {
    const text = read("openssl", ["smime", "-verify", "-noverify", "-inform", "der", "-in", join(SIGNING, name)]).toString();
    const after = (key: string) => new RegExp(`<key>${key}</key>\\s*<(?:string|date)>([^<]*)<`).exec(text)?.[1] ?? "";
    const [team, ...app] = after("application-identifier").split(".");
    const certificates = text.replace(/\s/g, "");
    if (Date.parse(after("ExpirationDate")) > Date.now() && [APP_ID, "*"].includes(app.join(".")) && certificates.includes(ours)) return { path: join(SIGNING, name), team: team!, until: after("ExpirationDate") };
  }
  return stop(`No profile in ${SIGNING} covers ${APP_ID}: see docs/app.md`);
};
// What rcodesign says names the certificate, so it goes only to a file beside the key.
const signApp = (bundle: string, entitlements?: string) => {
  const said = spawnSync("rcodesign", ["sign", "--binary-identifier", APP_ID, "--p12-file", join(SIGNING, "signing.p12"), "--p12-password-file", join(SIGNING, "p12-password"), "--timestamp-url", "none",
    ...(entitlements ? ["--entitlements-xml-file", entitlements] : []), bundle], { encoding: "utf8" });
  writeFileSync(LOGGED, `${said.stdout}${said.stderr}`, { mode: 0o600 });
  if (said.status !== 0) stop(`rcodesign could not sign the app; what it said is in ${LOGGED}`);
};

const about = (version: string, build: number) => ({
  CFBundleIdentifier: APP_ID, CFBundleName: "Choreo", CFBundleDisplayName: "Choreo", CFBundleExecutable: "choreo-app", CFBundlePackageType: "APPL", CFBundleInfoDictionaryVersion: "6.0",
  CFBundleShortVersionString: version, CFBundleVersion: String(build),
});
const bundleMac = (program: string, folder: string, version: string, build: number) => {
  const app = join(folder, "Choreo.app");
  mkdirSync(join(app, "Contents/MacOS"), { recursive: true });
  cpSync(program, join(app, "Contents/MacOS/choreo-app"));
  cpSync(join(tauri, "icon/mac"), join(app, "Contents/Resources"), { recursive: true });
  writeFileSync(join(app, "Contents/Info.plist"), plist({
    ...about(version, build), CFBundleSupportedPlatforms: ["MacOSX"], LSMinimumSystemVersion: TARGETS.mac.oldest, LSApplicationCategoryType: "public.app-category.developer-tools",
    NSHighResolutionCapable: true, NSPrincipalClass: "NSApplication", CFBundleIconFile: "AppIcon", CFBundleIconName: "AppIcon",
  }));
  signApp(app);
  return app;
};
const bundlePhone = (program: string, folder: string, version: string, build: number) => {
  const app = join(folder, "Payload/Choreo.app");
  const { path, team, until } = phoneProfile();
  mkdirSync(app, { recursive: true });
  cpSync(program, join(app, "choreo-app"));
  cpSync(join(tauri, "icon/ios"), app, { recursive: true });
  cpSync(path, join(app, "embedded.mobileprovision"));
  const icon = (...files: string[]) => ({ CFBundlePrimaryIcon: { CFBundleIconFiles: files, CFBundleIconName: "AppIcon" } });
  const ways = ["Portrait", "LandscapeLeft", "LandscapeRight"].map((way) => `UIInterfaceOrientation${way}`);
  writeFileSync(join(app, "Info.plist"), plist({
    ...about(version, build), CFBundleSupportedPlatforms: ["iPhoneOS"], MinimumOSVersion: TARGETS.ios.oldest, LSRequiresIPhoneOS: true, UIDeviceFamily: [1, 2], UIRequiredDeviceCapabilities: ["arm64"],
    UILaunchScreen: {}, NSPhotoLibraryAddUsageDescription: "To save pictures that agents post.", UISupportedInterfaceOrientations: ways, "UISupportedInterfaceOrientations~ipad": [...ways, "UIInterfaceOrientationPortraitUpsideDown"], CADisableMinimumFrameDurationOnPhone: true,
    CFBundleIcons: icon("AppIcon60x60"), "CFBundleIcons~ipad": icon("AppIcon60x60", "AppIcon76x76"),
  }));
  const entitlements = join(folder, "entitlements.plist");
  writeFileSync(entitlements, plist({ "application-identifier": `${team}.${APP_ID}`, "com.apple.developer.team-identifier": team, "get-task-allow": true }));
  signApp(app, entitlements);
  console.log(`Its profile lasts until ${until.slice(0, 10)}`);
};

// The updater's signature is minisign's: Ed25519 over a BLAKE2b hash, with the key's number, and again over that and a comment.
const KEY_NUMBER = Buffer.from("choreo01");
const updateKey = () => {
  if (!existsSync(UPDATE_KEY)) {
    mkdirSync(dirname(UPDATE_KEY), { recursive: true, mode: 0o700 });
    writeFileSync(UPDATE_KEY, generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600, flag: "wx" });
  }
  return createPrivateKey(readFileSync(UPDATE_KEY));
};
const base64 = (text: string) => Buffer.from(text).toString("base64");
const publicUpdateKey = () => {
  const raw = createPublicKey(updateKey()).export({ type: "spki", format: "der" }).subarray(-32);
  return base64(`untrusted comment: minisign public key\n${Buffer.concat([Buffer.from("Ed"), KEY_NUMBER, raw]).toString("base64")}\n`);
};
const updateSignature = (file: Buffer, comment: string) => {
  const key = updateKey();
  const first = sign(null, createHash("blake2b512").update(file).digest(), key);
  const both = sign(null, Buffer.concat([first, Buffer.from(comment)]), key);
  return base64(`untrusted comment: signature\n${Buffer.concat([Buffer.from("ED"), KEY_NUMBER, first]).toString("base64")}\ntrusted comment: ${comment}\n${both.toString("base64")}\n`);
};

const inFolder = <A>(work: (folder: string) => A) => {
  const folder = mkdtempSync(join(tauri, "target/bundle-"));
  try { return work(folder); } finally { rmSync(folder, { recursive: true, force: true }); }
};
const share = (platform: Platform) => {
  const { plugins } = JSON.parse(readFileSync(join(tauri, "tauri.conf.json"), "utf8")) as { plugins: { updater: { pubkey: string } } };
  if (platform === "mac" && plugins.updater.pubkey !== publicUpdateKey()) stop(`src-tauri/tauri.conf.json must hold the public half of ${UPDATE_KEY} as the updater's pubkey:\n${publicUpdateKey()}`);
  const build = Math.floor(Date.now() / 60_000); // Grows with each build, as an update must.
  const version = `1.0.${build}`;
  const program = compile(platform, version);
  const folder = appsFolder(openStore().folder);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  inFolder((made) => {
    const next = join(folder, `next-${FILES[platform]}`);
    rmSync(next, { force: true });
    if (platform === "mac") { bundleMac(program, made, version, build); run("tar", ["--owner=0", "--group=0", "-czf", next, "-C", made, "Choreo.app"]); }
    else { bundlePhone(program, made, version, build); run("sh", ["-c", `cd ${quoted(made)} && zip -qry ${quoted(next)} Payload`]); }
    const about: Build = { build, version, ...(platform === "mac" ? { signature: updateSignature(readFileSync(next), `Choreo ${version}`) } : {}) };
    writeFileSync(join(folder, `next-${platform}.json`), JSON.stringify(about));
    chmodSync(next, 0o600);
    renameSync(next, join(folder, FILES[platform]));
    renameSync(join(folder, `next-${platform}.json`), join(folder, `${platform}.json`));
  });
  console.log(`Published ${platform} ${version}`);
};

const onMac = (script: string, input?: Buffer) => run("ssh", [mac(), script], input ? { input } : {});
const INSTALL = `set -eu
app=/Applications/Choreo.app
if [ -e "$app" ]; then
  [ "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app/Contents/Info.plist")" = ${APP_ID} ] || { echo "$app is another app" >&2; exit 1; }
  ! pgrep -f "$app/Contents/MacOS/" >/dev/null || { echo "Choreo is running there, and updates itself" >&2; exit 1; }
fi
mkdir -p ${ON_MAC}; new=$(mktemp -d ${ON_MAC}/install.XXXXXX); trap 'rm -rf "$new"' EXIT
tar -xzf - -C "$new"
codesign --verify --strict --deep "$new/Choreo.app"
rm -rf "$app"; mv "$new/Choreo.app" "$app"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$app"
echo "Installed $app"`;

const checkMac = (folder: string) => {
  const program = compile("mac", "1.0.0", true);
  mkdirSync(folder, { recursive: true });
  inFolder((made) => {
    bundleMac(program, made, "1.0.0", 0);
    const script = `set -eu
export PATH="$PATH:$(ls -d $HOME/.nvm/versions/node/*/bin | tail -1)"
mkdir -p ${ON_MAC}; at=$(mktemp -d ${ON_MAC}/check.XXXXXX); trap 'rm -rf "$at"' EXIT
tar -xzf - -C "$at"; mkdir "$at/pictures"; cd "$at"
codesign --verify --strict --deep Choreo.app >&2
CHOREO_CHECK_WIDTH=${quoted(env.CHOREO_CHECK_WIDTH ?? "")} CHOREO_CHECK_SCRIPT=${quoted(env.CHOREO_CHECK_SCRIPT ?? "")} livetree task --requires-display agent -- sh -c 'CHOREO_CHECK_REGION="$LIVETREE_DISPLAY_REGION" CHOREO_CHECK_FOLDER="$PWD/pictures" Choreo.app/Contents/MacOS/choreo-app' >&2
echo "it is now version $(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' Choreo.app/Contents/Info.plist)" >&2
codesign --verify --strict --deep Choreo.app >&2
COPYFILE_DISABLE=1 tar -cf - -C pictures .`;
    const pictures = execFileSync("ssh", [mac(), script], { input: read("tar", ["-czf", "-", "-C", made, "Choreo.app"]), stdio: ["pipe", "pipe", "inherit"], maxBuffer: 1e8 });
    run("tar", ["--warning=no-unknown-keyword", "-xf", "-", "-C", folder], { input: pictures });
  });
};

// Only Apple's actool makes an icon of the kind its systems now draw, so what it makes is kept in git.
const icon = () => {
  const source = read("tar", ["-cf", "-", "-C", join(tauri, "icon"), "AppIcon.icon"]);
  for (const [platform, args] of [["mac", "--platform macosx --minimum-deployment-target 13.0 --target-device mac"], ["ios", "--platform iphoneos --minimum-deployment-target 17.0 --target-device iphone --target-device ipad"]] as const) {
    const made = execFileSync("ssh", [mac(), `set -eu; at=$(mktemp -d); trap 'rm -rf "$at"' EXIT; cd "$at"; tar -xf -; mkdir made
xcrun actool AppIcon.icon --compile made --app-icon AppIcon ${args} --output-partial-info-plist partial.plist >&2; COPYFILE_DISABLE=1 tar -cf - -C made .`], { input: source, stdio: ["pipe", "pipe", "inherit"], maxBuffer: 1e8 });
    const folder = join(tauri, "icon", platform);
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder);
    run("tar", ["--warning=no-unknown-keyword", "-xf", "-", "-C", folder], { input: made });
    console.log(`${basename(folder)}: ${readdirSync(folder).join(", ")}`);
  }
};

const [command, argument, ...rest] = process.argv.slice(2);
if (rest.length > 0) stop(usage);
if (command === "share" && (argument === undefined || argument === "mac" || argument === "ios")) for (const platform of argument ? [argument as Platform] : (["mac", "ios"] as const)) share(platform);
else if (command === "install-mac" && !argument) {
  const file = join(appsFolder(openStore().folder), FILES.mac);
  if (!existsSync(file)) stop("No Mac app is published yet: tools/app.ts share mac");
  onMac(INSTALL, readFileSync(file));
} else if (command === "check-mac" && argument) checkMac(argument);
else if (command === "icon" && !argument) icon();
else stop(usage);
