import type { WebContents } from 'electron';

// Clicks SoundCloud's own player buttons so playback state stays owned by the page.
const SCRIPTS = {
    previous: `document.querySelector('.skipControl__previous')?.click();`,
    next: `document.querySelector('.skipControl__next')?.click();`,
    playPause: `document.querySelector('.playControl')?.click();`,
    like: `
        (() => {
            const button =
                document.querySelector('.playbackSoundBadge__like') ||
                document.querySelector('.playbackSoundBadge .sc-button-like') ||
                document.querySelector('.sc-button-like');
            if (!button) return false;
            button.click();
            return true;
        })();
    `,
};

export type PlayerAction = keyof typeof SCRIPTS;

export function runPlayerAction(webContents: WebContents | null | undefined, action: PlayerAction): void {
    if (!webContents || webContents.isDestroyed()) return;
    webContents
        .executeJavaScript(SCRIPTS[action])
        .then((result: unknown) => {
            if (action === 'like' && result === false) {
                console.warn('Player like: like button not found in player');
            }
        })
        .catch((error: unknown) => {
            console.error(`Player action '${action}' failed:`, error);
        });
}
