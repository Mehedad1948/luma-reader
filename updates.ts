import { app, autoUpdater, BrowserWindow, dialog } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export function startWindowsUpdates() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  if (!existsSync(join(process.execPath, '..', '..', 'Update.exe'))) return;

  let checking = false;
  const updateFailed = (error: Error) => {
    checking = false;
    console.warn('Luma update failed:', error.message);
  };
  autoUpdater.on('error', updateFailed);
  const feed = `https://update.electronjs.org/Mehedad1948/luma-reader/win32-${process.arch}/${app.getVersion()}`;
  try {
    autoUpdater.setFeedURL({ url: feed });
  } catch (error) {
    console.warn('Luma could not configure automatic updates:', error);
    return;
  }
  const check = () => {
    if (checking) return;
    checking = true;
    try {
      autoUpdater.checkForUpdates();
    } catch (error) {
      updateFailed(error instanceof Error ? error : Error(String(error)));
    }
  };
  const interval = setInterval(check, 10 * 60 * 1000).unref();
  autoUpdater.on('update-not-available', () => { checking = false; });
  autoUpdater.once('update-downloaded', async () => {
    clearInterval(interval);
    const options = {
      type: 'info' as const,
      title: 'به‌روزرسانی لوما',
      message: 'نسخهٔ جدید لوما آمادهٔ نصب است.',
      detail: 'برای اعمال به‌روزرسانی، لوما را دوباره راه‌اندازی کنید.',
      buttons: ['راه‌اندازی دوباره', 'بعداً'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    };
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    try {
      const { response } = await (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options));
      if (response === 0) autoUpdater.quitAndInstall();
    } catch (error) {
      console.warn('Luma could not show the update notice:', error);
    }
  });

  // Squirrel holds its installer lock briefly after the first launch.
  if (process.argv.includes('--squirrel-firstrun')) setTimeout(check, 10_000).unref();
  else check();
}
