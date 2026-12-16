const { withAppBuildGradle } = require('expo/config-plugins');

// Metro follows linked workspace packages outside apps/cte. Gradle otherwise
// considers the JS bundle current even when the reader or shell has changed.
const inputs = `
tasks.matching { it.name.startsWith("createBundle") && it.name.endsWith("JsAndAssets") }.configureEach {
    inputs.files(fileTree(new File(projectRoot, "../../packages")) {
        include "*/src/**", "*/package.json"
        exclude "**/__tests__/**"
    }).withPropertyName("cteWorkspaceSources")
}
`;
module.exports = config => withAppBuildGradle(config, mod => {
  if (!mod.modResults.contents.includes('cteWorkspaceSources')) mod.modResults.contents += inputs;
  return mod;
});
module.exports.inputs = inputs;
