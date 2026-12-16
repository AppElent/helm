// @vitest-environment node
// Copy to <mobile target>/scripts/devbuild-ios.test.mjs and include it in the
// Vitest suite, not in the mobile target's Jest.
import { describe, expect, it } from "vitest";
import {
	expoRunArgs,
	installCommands,
	installMessage,
	parseArgs,
	phoneAppPath,
	pickPhysicalDevice,
	pickSimulator,
} from "./devbuild-ios.mjs";

const PRODUCTS = "/DerivedData/ExampleDev-abc/Build/Products";

/** One `xcodebuild -showBuildSettings -json` entry. */
function target(name, platform, wrapper) {
	return {
		target: name,
		buildSettings: {
			FULL_PRODUCT_NAME: `${name}.${wrapper}`,
			PLATFORM_NAME: platform,
			TARGET_BUILD_DIR: `${PRODUCTS}/Debug-${platform}`,
			WRAPPER_EXTENSION: wrapper,
		},
	};
}

describe("phoneAppPath", () => {
	it("picks the phone app over the watch app, the widgets and the extensions", () => {
		const entries = [
			target("watch", "watchsimulator", "app"),
			target("ExampleDev", "iphonesimulator", "app"),
			target("ShareExtension", "iphonesimulator", "appex"),
			target("Pods-ExampleDev", "iphonesimulator", "framework"),
			target("watchwidget", "watchsimulator", "appex"),
			target("widgets", "iphonesimulator", "appex"),
		];
		expect(phoneAppPath(entries)).toBe(
			`${PRODUCTS}/Debug-iphonesimulator/ExampleDev.app`,
		);
	});

	it("picks the phone app for an iPhone over Debug-watchos", () => {
		const entries = [
			target("watch", "watchos", "app"),
			target("ExampleDev", "iphoneos", "app"),
		];
		expect(phoneAppPath(entries)).toBe(
			`${PRODUCTS}/Debug-iphoneos/ExampleDev.app`,
		);
	});

	it("fails when no iOS app target is listed", () => {
		expect(() =>
			phoneAppPath([target("watch", "watchsimulator", "app")]),
		).toThrow(/found 0/);
	});
});

describe("parseArgs", () => {
	it("takes the device and configuration and passes the rest to expo", () => {
		expect(
			parseArgs(["--device", "iPhone 17", "--max-workers", "2", "--port=8091"]),
		).toEqual({
			device: "iPhone 17",
			port: "8091",
			configuration: "Debug",
			rest: ["--max-workers", "2", "--port", "8091"],
			buildOnly: false,
		});
		expect(
			parseArgs(["-d", "ABC", "--configuration", "Release"]),
		).toMatchObject({ device: "ABC", configuration: "Release", rest: [] });
	});

	it("reads a bare --device as the connected iPhone", () => {
		expect(parseArgs(["--device"]).device).toBe("");
		expect(parseArgs(["--device", "--port", "8084"])).toMatchObject({
			device: "",
			port: "8084",
		});
		expect(parseArgs([]).device).toBeUndefined();
	});

	it("reads --build-only and keeps it from expo", () => {
		expect(parseArgs(["--build-only", "--no-bundler"])).toMatchObject({
			buildOnly: true,
			rest: ["--no-bundler"],
		});
		expect(parseArgs([]).buildOnly).toBe(false);
	});

	it("refuses an empty --device value, which would pick the connected iPhone", () => {
		expect(() => parseArgs(["--no-bundler", "--device", ""])).toThrow(
			/empty value/,
		);
		expect(() => parseArgs(["--device="])).toThrow(/empty value/);
		expect(() => parseArgs(["-d", ""])).toThrow(/empty value/);
	});

	it("defaults the Metro port to the app's own", () => {
		expect(parseArgs([], "8090")).toMatchObject({
			port: "8090",
			rest: ["--port", "8090"],
		});
		expect(parseArgs(["-p", "9000"], "8090")).toMatchObject({
			port: "9000",
			rest: ["--port", "9000"],
		});
	});

	it("keeps the port for the build but not for expo with --no-bundler, which refuses both", () => {
		expect(parseArgs(["--port", "9000", "--no-bundler"])).toMatchObject({
			port: "9000",
			rest: ["--no-bundler"],
		});
	});

	it("refuses --binary, which skips the build", () => {
		expect(() => parseArgs(["--binary", "x.app"])).toThrow(/--binary/);
	});
});

describe("installMessage", () => {
	it("targets the installed Xcode simulator on the selected port", () => {
		const message = installMessage(
			{ name: "My Simulator", physical: false },
			"8090",
		);
		expect(message).toContain("pnpm exec expo start --dev-client --port 8090");
		expect(message).toContain("Press Shift+i and select My Simulator");
		expect(message).toContain("separate Simlock lease");
	});

	it("directs physical devices to the QR code", () => {
		const message = installMessage(
			{ name: "My iPhone", physical: true },
			"9000",
		);
		expect(message).toContain("--port 9000");
		expect(message).toContain("Scan the QR code");
		expect(message).not.toContain("Simlock");
	});
});

describe("installCommands", () => {
	const app = "/x/My App.app";
	const simulator = { udid: "SIM", physical: false, state: "Booted" };
	const install = ["xcrun", "simctl", "install", "SIM", app];

	it("installs without opening or starting Metro with --no-bundler", () => {
		const { configuration, rest } = parseArgs(["--no-bundler"], "8090");
		expect(installCommands(app, simulator, configuration, rest)).toEqual([
			install,
		]);
		expect(
			installCommands(
				app,
				{ ...simulator, state: "Shutdown" },
				configuration,
				rest,
			),
		).toEqual([["xcrun", "simctl", "bootstatus", "SIM", "-b"], install]);
	});

	it("only installs on the paired iPhone with --no-bundler", () => {
		const { configuration, rest } = parseArgs(
			["--device", "--no-bundler"],
			"8092",
		);
		expect(
			installCommands(
				app,
				{ physical: true, udid: "PHONE" },
				configuration,
				rest,
			),
		).toEqual([
			[
				"xcrun",
				"devicectl",
				"device",
				"install",
				"app",
				"--device",
				"PHONE",
				app,
			],
		]);
	});

	it("lets Expo open Debug on the app's port by default", () => {
		const { configuration, rest } = parseArgs([], "8090");
		expect(installCommands(app, simulator, configuration, rest)).toEqual([
			[
				"pnpm",
				"exec",
				"expo",
				"run:ios",
				"--binary",
				app,
				"--device",
				"SIM",
				"--port",
				"8090",
			],
		]);
	});
});

describe("expoRunArgs", () => {
	it("passes any other configuration on", () => {
		expect(expoRunArgs("/x/App.app", "UDID", "Release", [])).toEqual([
			"exec",
			"expo",
			"run:ios",
			"--binary",
			"/x/App.app",
			"--device",
			"UDID",
			"--configuration",
			"Release",
		]);
	});
});

describe("pickSimulator", () => {
	const simulator = (
		name,
		udid,
		type,
		state = "Shutdown",
		isAvailable = true,
	) => ({
		name,
		udid,
		state,
		isAvailable,
		deviceTypeIdentifier: `com.apple.CoreSimulator.SimDeviceType.${type}`,
	});
	const watchOS = {
		"com.apple.CoreSimulator.SimRuntime.watchOS-27-0": [
			simulator("Apple Watch", "W", "Apple-Watch-SE-3-44mm", "Booted"),
		],
	};
	const iOS = (...list) => ({
		...watchOS,
		"com.apple.CoreSimulator.SimRuntime.iOS-27-0": list,
	});

	it("prefers a booted iPhone by device type, never a watch, an iPad or an unavailable one", () => {
		const devices = iOS(
			simulator("iPhone shelf", "P", "iPad-Pro-13-inch-M5", "Booted"),
			simulator("iPhone Air", "C", "iPhone-Air", "Booted", false),
			simulator("iPhone 17 Pro", "A", "iPhone-17-Pro"),
			simulator("iPhone 17", "B", "iPhone-17", "Booted"),
		);
		expect(pickSimulator(devices).udid).toBe("B");
	});

	it.each(["sim-pool-1", "agent-workouts-run-0d7952bf"])(
		"picks a booted iPhone named %s",
		(name) => {
			const devices = iOS(
				simulator("iPhone 17 Pro", "A", "iPhone-17-Pro"),
				simulator(name, "N", "iPhone-17-Pro", "Booted"),
			);
			expect(pickSimulator(devices).udid).toBe("N");
		},
	);

	it("falls back to the first available iPhone, whatever its name", () => {
		const devices = iOS(
			simulator("iPad mini", "P", "iPad-mini-A17-Pro"),
			simulator("sim-pool-1", "N", "iPhone-17-Pro"),
			simulator("iPhone 17", "B", "iPhone-17"),
		);
		expect(pickSimulator(devices).udid).toBe("N");
	});

	it("fails without an iPhone simulator", () => {
		const devices = iOS(simulator("iPad mini", "P", "iPad-mini-A17-Pro"));
		expect(() => pickSimulator(devices)).toThrow(/no available iPhone/);
	});

	it("finds a named or UDID simulator, and none for a watch", () => {
		const devices = iOS(
			simulator("iPad mini", "P", "iPad-mini-A17-Pro"),
			simulator("iPhone 17 Pro", "A", "iPhone-17-Pro"),
		);
		expect(pickSimulator(devices, "iPhone 17 Pro").udid).toBe("A");
		expect(pickSimulator(devices, "P").udid).toBe("P");
		expect(pickSimulator(devices, "W")).toBeUndefined();
	});
});

describe("pickPhysicalDevice", () => {
	const device = (
		name,
		udid,
		platform,
		reality,
		tunnelState,
		deviceType = "iPhone",
	) => ({
		deviceProperties: { name },
		hardwareProperties: { udid, platform, reality, deviceType },
		connectionProperties: { pairingState: "paired", tunnelState },
	});
	const json = (...devices) => ({ result: { devices } });
	const phone = device("My iPhone", "I1", "iOS", "physical", "disconnected");
	const ipad = device("Tablet", "P1", "iOS", "physical", "connected", "iPad");
	const watch = device(
		"My Watch",
		"W1",
		"watchOS",
		"physical",
		"connected",
		"AppleWatch",
	);
	const sim = device("iPhone 17", "S1", "iOS", "simulated", "connected");

	it("takes the only paired iPhone for a bare --device", () => {
		expect(pickPhysicalDevice(json(phone, watch, sim), "")).toEqual({
			name: "My iPhone",
			udid: "I1",
		});
	});

	it("ignores an iPad beside the only paired iPhone", () => {
		expect(pickPhysicalDevice(json(ipad, phone), "").udid).toBe("I1");
	});

	it("asks for an explicit device when only an iPad is paired", () => {
		expect(() => pickPhysicalDevice(json(ipad), "")).toThrow(
			/needs exactly one paired iPhone, found 0 .*pass --device <name\|udid>/,
		);
	});

	it("accepts an iPad by name or UDID", () => {
		const devices = json(phone, ipad);
		expect(pickPhysicalDevice(devices, "Tablet").udid).toBe("P1");
		expect(pickPhysicalDevice(devices, "P1").name).toBe("Tablet");
	});

	it("uses productType when deviceType is missing", () => {
		const legacy = (productType) => ({
			...phone,
			hardwareProperties: {
				...phone.hardwareProperties,
				deviceType: undefined,
				productType,
			},
		});
		expect(pickPhysicalDevice(json(legacy("iPhone17,1")), "").udid).toBe("I1");
		expect(() => pickPhysicalDevice(json(legacy("iPad16,3")), "")).toThrow(
			/found 0/,
		);
	});

	it("finds an iPhone by name or UDID", () => {
		expect(pickPhysicalDevice(json(phone), "I1").name).toBe("My iPhone");
		expect(() => pickPhysicalDevice(json(phone), "nope")).toThrow(
			/paired iPhone or iPad .*nope/,
		);
	});

	it("asks for a name when none or several iPhones are paired", () => {
		const other = device("Test iPhone", "I2", "iOS", "physical", "connected");
		expect(() => pickPhysicalDevice(json(phone, other), "")).toThrow(/found 2/);
		const gone = device("Old iPhone", "I3", "iOS", "physical", "unavailable");
		expect(() => pickPhysicalDevice(json(gone, watch), "")).toThrow(/found 0/);
	});
});
