import { BrowserView, BrowserWindow, nativeImage } from 'electron';
import * as path from 'path';
import { TranslationService } from './translationService';
import { RESOURCES_PATH } from '../main';
import { runPlayerAction } from './playerControls';
export class ThumbarService {
    private translationService: TranslationService;

    constructor(translationService: TranslationService) {
        this.translationService = translationService;
    }

    public updateThumbarButtons(
        win: BrowserWindow | null,
        isPlaying: boolean,
        isLiked: boolean,
        mainWindow: BrowserView | null,
    ): void {
        if (!win || !mainWindow) return;
        const backwardIcon = nativeImage.createFromPath(path.join(RESOURCES_PATH, '/icons/backward.ico'));
        const playIcon = nativeImage.createFromPath(path.join(RESOURCES_PATH, '/icons/play.ico'));
        const pauseIcon = nativeImage.createFromPath(path.join(RESOURCES_PATH, '/icons/pause.ico'));
        const forwardIcon = nativeImage.createFromPath(path.join(RESOURCES_PATH, '/icons/forward.ico'));
        const likeIcon = nativeImage.createFromPath(path.join(RESOURCES_PATH, '/icons/heart.ico'));
        const unlikeIcon = nativeImage.createFromPath(path.join(RESOURCES_PATH, '/icons/heart-filled.ico'));

        const buttons = [
            {
                tooltip: isLiked
                    ? this.translationService.translate('unlike')
                    : this.translationService.translate('like'),
                icon: isLiked ? unlikeIcon : likeIcon,
                click: () => runPlayerAction(mainWindow.webContents, 'like'),
            },
            {
                tooltip: this.translationService.translate('previous'),
                icon: backwardIcon,
                click: () => runPlayerAction(mainWindow.webContents, 'previous'),
            },
            {
                tooltip: isPlaying
                    ? this.translationService.translate('pause')
                    : this.translationService.translate('play'),
                icon: isPlaying ? pauseIcon : playIcon,
                click: () => {
                    isPlaying = !isPlaying;
                    runPlayerAction(mainWindow.webContents, 'playPause');
                    buttons[2].tooltip = isPlaying
                        ? this.translationService.translate('pause')
                        : this.translationService.translate('play');
                },
            },
            {
                tooltip: this.translationService.translate('next'),
                icon: forwardIcon,
                click: () => runPlayerAction(mainWindow.webContents, 'next'),
            },
        ];
        win.setThumbarButtons(buttons);
    }
}
