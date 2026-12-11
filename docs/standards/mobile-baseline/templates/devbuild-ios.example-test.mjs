// @vitest-environment node
// Copy to <mobile target>/scripts/devbuild-ios.test.mjs and include it in the
// Vitest suite, not in the mobile target's Jest.
import { describe, expect, it } from "vitest";
import {
	expoRunArgs,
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

describe("expoRunArgs", () => {
	it("leaves out Debug, which makes expo start Metro despite --no-bundler", () => {
		const { configuration, rest } = parseArgs([
			"--no-bundler",
			"--port",
			"8091",
		]);
		const args = expoRunArgs("/x/App.app", "UDID", configuration, rest);
		expect(args).toEqual([
			"exec",
			"expo",
			"run:ios",
			"--binary",
			"/x/App.app",
			"--device",
			"UDID",
			"--no-bundler",
		]);
		expect(args).not.toContain("--configuration");
	});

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
	const device = (name, udid, platform, reality, tunnelState) => ({
		deviceProperties: { name },
		hardwareProperties: { udid, platform, reality },
		connectionProperties: { pairingState: "paired", tunnelState },
	});
	const json = (...devices) => ({ result: { devices } });
	const phone = device("My iPhone", "I1", "iOS", "physical", "disconnected");
	const watch = device("My Watch", "W1", "watchOS", "physical", "connected");
	const sim = device("iPhone 17", "S1", "iOS", "simulated", "connected");

	it("takes the only paired iPhone for a bare --device", () => {
		expect(pickPhysicalDevice(json(phone, watch, sim), "")).toEqual({
			name: "My iPhone",
			udid: "I1",
		});
	});

	it("finds an iPhone by name or UDID", () => {
		expect(pickPhysicalDevice(json(phone), "I1").name).toBe("My iPhone");
		expect(() => pickPhysicalDevice(json(phone), "nope")).toThrow(/nope/);
	});

	it("asks for a name when none or several iPhones are paired", () => {
		const other = device("Test iPhone", "I2", "iOS", "physical", "connected");
		expect(() => pickPhysicalDevice(json(phone, other), "")).toThrow(/found 2/);
		const gone = device("Old iPhone", "I3", "iOS", "physical", "unavailable");
		expect(() => pickPhysicalDevice(json(gone, watch), "")).toThrow(/found 0/);
	});
});
