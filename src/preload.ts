import { contextBridge, ipcRenderer } from 'electron';
import type { TrackInfo, TrackUpdateReason } from './types';

contextBridge.exposeInMainWorld('soundcloudAPI', {
    sendTrackUpdate: (data: TrackInfo, reason: TrackUpdateReason) => {
        ipcRenderer.send('soundcloud:track-update', {
            data,
            reason,
        });
    },
    captchaRequired: (url: string) => {
        ipcRenderer.send('soundcloud:captcha', url);
    },
});

// Cmd+Left/Right on macOS (Alt+Left/Right elsewhere) navigates history. Inside a text field the
// keys keep their native caret movement, so this cannot be a main-process before-input-event shortcut.
function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    if (target.isContentEditable) return true;
    return Boolean(target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]'));
}

window.addEventListener(
    'keydown',
    (event) => {
        if (event.defaultPrevented || event.repeat) return;
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;

        const isMac = process.platform === 'darwin';
        const navModifier = isMac ? event.metaKey : event.altKey;
        const otherModifier = event.shiftKey || event.ctrlKey || (isMac ? event.altKey : event.metaKey);
        if (!navModifier || otherModifier) return;
        if (isEditableTarget(event.target) || isEditableTarget(document.activeElement)) return;

        event.preventDefault();
        ipcRenderer.send(event.key === 'ArrowLeft' ? 'navigate-back' : 'navigate-forward');
    },
    true,
);
