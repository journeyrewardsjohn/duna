const {
  withXcodeProjectBeta,
} = require("@bacons/apple-targets/build/with-bacons-xcode");

/**
 * @bacons/apple-targets generates a valid watchOS target, but Xcode can inherit
 * the parent iPhone simulator platform while building the embedded Watch app.
 * Pinning the target's supported platforms keeps local and EAS archive builds
 * on the watchOS SDK.
 *
 * The embedded Watch app must also carry the same version and build number as
 * the iPhone app, or the App Store can accept the upload but the Watch refuses
 * to install it. The watch target's versions follow the main app target's
 * (which EAS sets from the remote build number), falling back to app.json.
 */
module.exports = function withWatchPlatforms(config) {
  return withXcodeProjectBeta(config, (modConfig) => {
    const watchTarget = modConfig.modResults.rootObject.props.targets.find(
      (target) => target.props.productName === "DunaWatch",
    );

    if (watchTarget) {
      watchTarget.setBuildSetting(
        "SUPPORTED_PLATFORMS",
        "watchos watchsimulator",
      );
      const version = config.ios?.version ?? config.version;
      const buildNumber = config.ios?.buildNumber;
      if (version) watchTarget.setBuildSetting("MARKETING_VERSION", version);
      if (buildNumber) {
        watchTarget.setBuildSetting("CURRENT_PROJECT_VERSION", buildNumber);
      }
    }

    return modConfig;
  });
};
