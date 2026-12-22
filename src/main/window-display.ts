import { BrowserWindow } from 'electron';
import { IpcChannel, type WindowDisplay, type WindowDisplayPatch, type WindowStartupMode } from '../shared/ipc';
import type { AppDb } from './db';

type DisplayWindow = Pick<BrowserWindow, 'isFullScreen' | 'setFullScreen' | 'setAutoHideMenuBar' |
  'setMenuBarVisibility' | 'isDestroyed' | 'webContents'>;

/** The Electron window is authoritative for fullscreen; the database keeps the window preferences. */
export class WindowDisplayController {
  constructor(private readonly db: Pick<AppDb, 'showWindowMenuBar' | 'setWindowMenuBar' | 'windowStartupMode' | 'setWindowStartupMode'>) {}

  get showMenuBar(): boolean {
    return this.db.showWindowMenuBar();
  }

  get startupMode(): WindowStartupMode {
    return this.db.windowStartupMode();
  }

  state(win: DisplayWindow): WindowDisplay {
    return { fullscreen: win.isFullScreen(), showMenuBar: this.showMenuBar, startupMode: this.startupMode };
  }

  private applyMenu(win: DisplayWindow): void {
    win.setAutoHideMenuBar(false);
    win.setMenuBarVisibility(this.showMenuBar && !win.isFullScreen());
  }

  private publish(win: DisplayWindow): void {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send(IpcChannel.windowDisplayEvent, this.state(win));
    }
  }

  attach(win: BrowserWindow): void {
    this.applyMenu(win);
    const changed = () => { this.applyMenu(win); this.publish(win); };
    win.on('enter-full-screen', changed);
    win.on('leave-full-screen', changed);
    // Intercept the native accelerator even when the menu is hidden, without firing it twice.
    win.webContents.on('before-input-event', (event, input) => {
      if (input.key !== 'F11' || input.alt || input.control || input.meta || input.shift) return;
      event.preventDefault();
      if (input.type === 'keyDown' && !input.isAutoRepeat) this.setFullscreen(win, !win.isFullScreen());
    });
  }

  private setFullscreen(win: DisplayWindow, fullscreen: boolean): void {
    if (win.isFullScreen() !== fullscreen) win.setFullScreen(fullscreen);
    this.applyMenu(win);
    this.publish(win);
  }

  update(win: DisplayWindow, change: WindowDisplayPatch): WindowDisplay {
    if (change.showMenuBar !== undefined) this.db.setWindowMenuBar(change.showMenuBar);
    if (change.startupMode !== undefined) this.db.setWindowStartupMode(change.startupMode);
    if (change.showMenuBar !== undefined || change.startupMode !== undefined) {
      for (const window of BrowserWindow.getAllWindows()) {
        if (change.showMenuBar !== undefined) this.applyMenu(window);
        this.publish(window);
      }
    }
    if (change.fullscreen !== undefined) this.setFullscreen(win, change.fullscreen);
    return this.state(win);
  }
}
