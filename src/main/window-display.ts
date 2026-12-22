import { BrowserWindow, screen } from 'electron';
import { IpcChannel, type WindowDisplay, type WindowDisplayPatch, type WindowInterfaceScale, type WindowStartupMode } from '../shared/ipc';
import type { AppDb } from './db';
import { captureWindowPlacement, restoreWindowBounds, type WindowRect } from './window-placement';

type DisplayWindow = Pick<BrowserWindow, 'isFullScreen' | 'setFullScreen' | 'setAutoHideMenuBar' |
  'setMenuBarVisibility' | 'isDestroyed' | 'isMinimized' | 'getBounds' | 'getNormalBounds' | 'webContents'>;
type DisplayDb = Pick<AppDb, 'showWindowMenuBar' | 'setWindowMenuBar' | 'windowStartupMode' | 'setWindowStartupMode' |
  'windowInterfaceScale' | 'setWindowInterfaceScale' | 'rememberWindowPlacement' | 'setRememberWindowPlacement' |
  'windowPlacement' | 'setWindowPlacement'>;

/** The native window is authoritative for fullscreen; app.db keeps local preferences. */
export class WindowDisplayController {
  private readonly tracked = new WeakSet<DisplayWindow>();
  private readonly timers = new WeakMap<DisplayWindow, ReturnType<typeof setTimeout>>();

  constructor(private readonly db: DisplayDb) {}

  get showMenuBar(): boolean { return this.db.showWindowMenuBar(); }
  get startupMode(): WindowStartupMode { return this.db.windowStartupMode(); }
  get interfaceScale(): WindowInterfaceScale { return this.db.windowInterfaceScale(); }

  startupBounds(): WindowRect | undefined {
    const placement = this.db.rememberWindowPlacement() && this.db.windowPlacement();
    if (!placement) return undefined;
    return restoreWindowBounds(placement, screen.getAllDisplays(), screen.getPrimaryDisplay());
  }

  state(win: DisplayWindow): WindowDisplay {
    return { fullscreen: win.isFullScreen(), showMenuBar: this.showMenuBar, startupMode: this.startupMode,
      interfaceScale: this.interfaceScale, rememberPlacement: this.db.rememberWindowPlacement() };
  }

  private applyMenu(win: DisplayWindow): void {
    win.setAutoHideMenuBar(false);
    win.setMenuBarVisibility(this.showMenuBar && !win.isFullScreen());
  }

  private applyScale(win: DisplayWindow): void {
    win.webContents.setZoomFactor(this.interfaceScale / 100);
  }

  private publish(win: DisplayWindow): void {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send(IpcChannel.windowDisplayEvent, this.state(win));
    }
  }

  private capture(win: DisplayWindow): void {
    // Never save fullscreen/minimized rectangles or the artificially offscreen test layout.
    if (!this.tracked.has(win) || win.isDestroyed() || win.isFullScreen() || win.isMinimized()) return;
    try {
      if (!this.db.rememberWindowPlacement()) return;
      const normal = win.getNormalBounds();
      const display = screen.getDisplayMatching(win.getBounds());
      this.db.setWindowPlacement(captureWindowPlacement(normal, display, screen.getDisplayMatching(normal).id));
    } catch (error) {
      // Saving a local convenience must not block resizing or closing the app.
      console.error('[janela] Não foi possível guardar a posição.', error);
    }
  }

  private flush(win: DisplayWindow): void {
    clearTimeout(this.timers.get(win));
    this.timers.delete(win);
    this.capture(win);
  }

  private scheduleCapture(win: DisplayWindow): void {
    if (!this.tracked.has(win) || !this.db.rememberWindowPlacement()) return;
    clearTimeout(this.timers.get(win));
    this.timers.set(win, setTimeout(() => { this.flush(win); }, 250));
  }

  attach(win: BrowserWindow, trackPlacement: boolean): void {
    if (trackPlacement) this.tracked.add(win);
    this.applyMenu(win);
    // Keep the real page zoom isolated to this window, independent of other origins.
    win.webContents.setZoomMode('isolated');
    this.applyScale(win);
    win.webContents.on('did-finish-load', () => { this.applyScale(win); });
    const changed = () => { this.applyMenu(win); this.publish(win); this.scheduleCapture(win); };
    win.on('enter-full-screen', changed);
    win.on('leave-full-screen', changed);
    const moved = () => { this.scheduleCapture(win); };
    win.on('move', moved);
    win.on('resize', moved);
    win.on('maximize', moved);
    win.on('unmaximize', moved);
    win.on('restore', moved);
    win.on('close', () => { this.flush(win); });
    win.on('closed', () => { clearTimeout(this.timers.get(win)); this.timers.delete(win); this.tracked.delete(win); });
    // Intercept the native accelerator even when the menu is hidden, without firing it twice.
    win.webContents.on('before-input-event', (event, input) => {
      if (input.key !== 'F11' || input.alt || input.control || input.meta || input.shift) return;
      event.preventDefault();
      if (input.type === 'keyDown' && !input.isAutoRepeat) this.setFullscreen(win, !win.isFullScreen());
    });
  }

  private setFullscreen(win: DisplayWindow, fullscreen: boolean): void {
    if (fullscreen && !win.isFullScreen()) this.flush(win);
    if (win.isFullScreen() !== fullscreen) win.setFullScreen(fullscreen);
    this.applyMenu(win);
    this.publish(win);
  }

  update(win: DisplayWindow, change: WindowDisplayPatch): WindowDisplay {
    if (change.showMenuBar !== undefined) this.db.setWindowMenuBar(change.showMenuBar);
    if (change.startupMode !== undefined) this.db.setWindowStartupMode(change.startupMode);
    if (change.interfaceScale !== undefined) this.db.setWindowInterfaceScale(change.interfaceScale);
    if (change.rememberPlacement !== undefined) {
      this.db.setRememberWindowPlacement(change.rememberPlacement);
      if (change.rememberPlacement) this.scheduleCapture(win);
    }
    if (change.showMenuBar !== undefined || change.startupMode !== undefined || change.interfaceScale !== undefined || change.rememberPlacement !== undefined) {
      for (const window of BrowserWindow.getAllWindows()) {
        if (change.showMenuBar !== undefined) this.applyMenu(window);
        if (change.interfaceScale !== undefined) this.applyScale(window);
        this.publish(window);
      }
    }
    if (change.fullscreen !== undefined) this.setFullscreen(win, change.fullscreen);
    return this.state(win);
  }
}
