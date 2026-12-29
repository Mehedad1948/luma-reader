module.exports = {
  packagerConfig: {
    asar: {
      unpack:
        '**/{index-worker.cjs,server.cjs,model_quantized.onnx,tokenizer*.json,ort-wasm-simd-threaded.wasm,ort-wasm-simd-threaded.mjs}',
    },
    appBundleId: 'org.lumareader.desktop',
    icon: 'icon',
    // Re-sign the renamed Electron bundle and helpers with a local signature.
    // Ad-hoc signatures have no Developer ID team for hardened library validation.
    osxSign: {
      identity: '-',
      identityValidation: false,
      continueOnError: false,
      preEmbedProvisioningProfile: false,
      preAutoEntitlements: false,
      optionsForFile: () => ({ timestamp: 'none', hardenedRuntime: false, entitlements: [] }),
    },
    ignore: /^\/(?!dist(?:\/|$)|package\.json$)/,
    prune: false,
  },
  makers: [
    {
      name: '@electron-forge/maker-squirrel',
      config: {
        name: 'Luma',
        setupExe: 'Luma-Setup.exe',
        setupIcon: 'icon.ico',
        loadingGif: 'installer-loading.gif',
      },
    },
    { name: '@electron-forge/maker-dmg', config: { format: 'ULFO' } },
  ],
};
