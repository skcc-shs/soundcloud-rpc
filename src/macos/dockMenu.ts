import { app, Menu, type WebContents } from 'electron';
import { runPlayerAction } from '../services/playerControls';
import type { TranslationService } from '../services/translationService';

interface DockState {
    title: string;
    author: string;
    isPlaying: boolean;
    isLiked: boolean;
}

// The dock menu is rebuilt only when the visible state changes; track updates also fire on seek.
export class DockMenu {
    private lastKey = '';

    constructor(
        private readonly getWebContents: () => WebContents | null | undefined,
        private readonly translationService: TranslationService,
    ) {}

    update(state: DockState): void {
        if (!app.dock) return;

        const key = JSON.stringify(state);
        if (key === this.lastKey) return;
        this.lastKey = key;

        const t = (k: Parameters<TranslationService['translate']>[0]) => this.translationService.translate(k);
        const run = (action: Parameters<typeof runPlayerAction>[1]) => () =>
            runPlayerAction(this.getWebContents(), action);

        const items: Electron.MenuItemConstructorOptions[] = [];
        if (state.title) {
            items.push({ label: state.author ? `${state.author} - ${state.title}` : state.title, enabled: false });
            items.push({ type: 'separator' });
        }
        items.push(
            { label: state.isPlaying ? t('pause') : t('play'), click: run('playPause') },
            { label: t('next'), click: run('next') },
            { label: t('previous'), click: run('previous') },
            { type: 'separator' },
            { label: state.isLiked ? t('unlike') : t('like'), click: run('like') },
        );

        app.dock.setMenu(Menu.buildFromTemplate(items));
    }
}
