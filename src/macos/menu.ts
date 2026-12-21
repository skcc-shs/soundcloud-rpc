import { Menu, shell } from 'electron';

export interface DarwinMenuHandlers {
    checkUpdates: () => void;
    openSettings: () => void;
    goBack: () => void;
    goForward: () => void;
    setAlwaysOnTop: (enabled: boolean) => void;
    isAlwaysOnTop: () => boolean;
}

// macOS shows the first menu under the app name, so it must be the app menu.
function buildTemplate(handlers: DarwinMenuHandlers): Electron.MenuItemConstructorOptions[] {
    return [
        {
            role: 'appMenu',
            submenu: [
                { role: 'about' },
                { label: 'Check for Updates…', click: handlers.checkUpdates },
                { type: 'separator' },
                { label: 'Settings…', accelerator: 'Command+,', click: () => handlers.openSettings() },
                { type: 'separator' },
                { role: 'services' },
                { type: 'separator' },
                { role: 'hide' },
                { role: 'hideOthers' },
                { role: 'unhide' },
                { type: 'separator' },
                { role: 'quit' },
            ],
        },
        {
            label: 'Edit',
            submenu: [
                { role: 'undo' },
                { role: 'redo' },
                { type: 'separator' },
                { role: 'selectAll' },
                { role: 'cut' },
                { role: 'copy' },
                { role: 'paste' },
                { role: 'delete' },
            ],
        },
        {
            label: 'View',
            submenu: [
                { label: 'Back', accelerator: 'Command+[', click: () => handlers.goBack() },
                { label: 'Forward', accelerator: 'Command+]', click: () => handlers.goForward() },
                { type: 'separator' },
                { role: 'reload' },
                { type: 'separator' },
                { role: 'togglefullscreen' },
            ],
        },
        {
            role: 'window',
            submenu: [
                { role: 'minimize' },
                { role: 'zoom' },
                { type: 'separator' },
                {
                    label: 'Keep on Top',
                    type: 'checkbox',
                    accelerator: 'Command+Shift+T',
                    checked: handlers.isAlwaysOnTop(),
                    click: (item) => handlers.setAlwaysOnTop(item.checked),
                },
            ],
        },
        {
            label: 'Help',
            submenu: [
                {
                    label: 'Learn More',
                    click() {
                        shell.openExternal('https://github.com/richardhbtz/soundcloud-rpc');
                    },
                },
            ],
        },
    ];
}

export function setupDarwinMenu(handlers: DarwinMenuHandlers): void {
    const menu = Menu.buildFromTemplate(buildTemplate(handlers));
    Menu.setApplicationMenu(menu);
}

export function setKeepOnTopChecked(checked: boolean): void {
    const item = Menu.getApplicationMenu()
        ?.items.flatMap((top) => top.submenu?.items ?? [])
        .find((sub) => sub.label === 'Keep on Top');
    if (item) item.checked = checked;
}
