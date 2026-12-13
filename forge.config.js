module.exports = {
  packagerConfig: {
    asar: true,
    appBundleId: 'org.lumareader.desktop',
    icon: 'icon',
    ignore: /^\/(?!dist(?:\/|$)|package\.json$)/,
    prune: false,
  },
  makers: [
    {
      name: '@electron-forge/maker-squirrel',
      config: { name: 'Luma', setupExe: 'Luma-Setup.exe', setupIcon: 'icon.ico' },
    },
    { name: '@electron-forge/maker-dmg', config: { format: 'ULFO' } },
  ],
};
