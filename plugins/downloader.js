/**
 * @name Downloader
 * @author soundcloud-rpc
 * @version 1.0.0
 * @description Download a single track, or a whole playlist/album as one zip, from SoundCloud's own streams. DRM-protected and preview-only tracks are skipped.
 * @license MIT
 */

// Everything in page() runs inside the SoundCloud page. It is serialised with
// toString(), so it must not reference anything outside its own body.
function page() {
    if (window.__scrpcDownloaderLoaded) return;
    window.__scrpcDownloaderLoaded = true;

    // ---- shared player-bar UI helpers (duplicated in each plugin: plugins are single files) ----
    var kit = (function () {
        var DOCK_ID = 'scrpc-dock';
        var BASE_CSS =
            '.panel{box-sizing:border-box;font:13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;' +
            'color:#222;background:#fff;border:1px solid rgba(0,0,0,.14);border-radius:10px;' +
            'box-shadow:0 8px 30px rgba(0,0,0,.28);padding:12px;width:280px;max-height:70vh;overflow:auto}' +
            '.panel.dark{color:#eee;background:#1c1c1c;border-color:rgba(255,255,255,.16)}' +
            '.panel *{box-sizing:border-box;font-family:inherit}' +
            'h3{margin:0 0 8px;font-size:13px;font-weight:700}' +
            'hr{border:0;border-top:1px solid rgba(128,128,128,.3);margin:10px 0}' +
            'button{font:inherit;font-size:12px;color:inherit;background:rgba(128,128,128,.16);' +
            'border:1px solid rgba(128,128,128,.3);border-radius:6px;padding:5px 9px;cursor:pointer}' +
            'button:hover{background:rgba(128,128,128,.3)}' +
            'button.on{background:#f50;border-color:#f50;color:#fff}' +
            '.row{display:flex;align-items:center;gap:8px;margin:6px 0}' +
            '.wrap{flex-wrap:wrap}.grow{flex:1;min-width:0}' +
            '.muted{opacity:.65;font-size:11px}' +
            '.cut{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
            'input[type=range]{flex:1;min-width:0;accent-color:#f50}' +
            'input[type=checkbox]{accent-color:#f50}';

        function esc(value) {
            return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
                return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
            });
        }

        function isDark() {
            var nodes = [document.querySelector('.playControls__inner'), document.body, document.documentElement];
            for (var i = 0; i < nodes.length; i++) {
                if (!nodes[i]) continue;
                var color = getComputedStyle(nodes[i]).backgroundColor || '';
                var m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?/.exec(color);
                if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) continue;
                return 0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3] < 128;
            }
            return window.matchMedia('(prefers-color-scheme: dark)').matches;
        }

        // One shared container in the player bar holds every plugin's button.
        function dock() {
            var el = document.getElementById(DOCK_ID);
            if (!el) {
                el = document.createElement('div');
                el.id = DOCK_ID;
            }
            var bar = document.querySelector('.playControls__elements');
            var parent = bar || document.body;
            if (parent && el.parentNode !== parent) parent.appendChild(el);
            el.style.cssText = bar
                ? 'display:flex;align-items:center;gap:6px;margin-left:12px;flex:0 0 auto;'
                : 'display:flex;gap:6px;position:fixed;right:16px;bottom:58px;z-index:2147483000;';
            return el;
        }

        function setActive(button, on) {
            button.style.color = on ? '#f50' : 'inherit';
            button.style.borderColor = on ? '#f50' : 'rgba(128,128,128,.5)';
        }

        function button(label, title, onClick) {
            var b = document.createElement('button');
            b.type = 'button';
            b.textContent = label;
            b.title = title;
            b.setAttribute('aria-label', title);
            b.style.cssText =
                'all:unset;box-sizing:border-box;cursor:pointer;height:28px;min-width:30px;padding:0 8px;' +
                'border-radius:14px;border:1px solid rgba(128,128,128,.5);text-align:center;white-space:nowrap;' +
                'font:600 11px/26px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:inherit;';
            b.addEventListener('click', function (event) {
                event.preventDefault();
                event.stopPropagation();
                onClick(event);
            });
            dock().appendChild(b);
            return b;
        }

        // SoundCloud can re-render the player bar; put the button back if it drops out.
        function keepMounted(b) {
            return setInterval(function () {
                var d = dock();
                if (b.parentNode !== d) d.appendChild(b);
            }, 2000);
        }

        function removeButton(b) {
            b.remove();
            var d = document.getElementById(DOCK_ID);
            if (d && !d.children.length) d.remove();
        }

        function panel(anchor, css, html) {
            var host = document.createElement('div');
            host.style.cssText = 'all:initial;position:fixed;z-index:2147483600;display:none;';
            var root = host.attachShadow({ mode: 'open' });
            root.innerHTML = '<style>' + BASE_CSS + (css || '') + '</style><div class="panel">' + html + '</div>';
            document.body.appendChild(host);
            var box = root.querySelector('.panel');

            function isOpen() {
                return host.style.display !== 'none';
            }
            function place() {
                var r = anchor.getBoundingClientRect();
                var w = box.offsetWidth;
                var h = box.offsetHeight;
                var left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w));
                var top = Math.max(8, r.top - h - 10);
                host.style.left = left + 'px';
                host.style.top = top + 'px';
            }
            function open() {
                box.classList.toggle('dark', isDark());
                host.style.display = 'block';
                place();
            }
            function close() {
                host.style.display = 'none';
            }
            function onDown(event) {
                if (!isOpen()) return;
                var path = event.composedPath ? event.composedPath() : [];
                if (path.indexOf(host) === -1 && path.indexOf(anchor) === -1) close();
            }
            function onKey(event) {
                if (event.key === 'Escape') close();
            }
            document.addEventListener('pointerdown', onDown, true);
            document.addEventListener('keydown', onKey, true);

            return {
                root: root,
                box: box,
                isOpen: isOpen,
                place: place,
                open: open,
                close: close,
                toggle: function () {
                    if (isOpen()) close();
                    else open();
                },
                destroy: function () {
                    document.removeEventListener('pointerdown', onDown, true);
                    document.removeEventListener('keydown', onKey, true);
                    host.remove();
                },
            };
        }

        return {
            css: BASE_CSS,
            esc: esc,
            isDark: isDark,
            button: button,
            setActive: setActive,
            keepMounted: keepMounted,
            removeButton: removeButton,
            panel: panel,
        };
    })();
    // ---- end shared helpers ----

    var API = 'https://api-v2.soundcloud.com';
    var SEGMENT_PARALLEL = 6;
    // A zip is built in memory, so long playlists are split into parts of about this size.
    var PART_LIMIT = 1024 * 1024 * 1024;

    var ko = /^ko/i.test(navigator.language || '');
    var T = ko
        ? {
              button: '다운로드',
              nowPlaying: '지금 재생 중인 곡',
              thisPage: '이 페이지 (곡 · 플레이리스트)',
              resolving: '정보를 가져오는 중…',
              confirm: function (name, n) {
                  return '"' + name + '" ' + n + '곡을 zip으로 받을까요?';
              },
              start: '시작',
              cancel: '취소',
              reallyCancel: '정말 취소?',
              minimize: '최소화',
              restore: '다운로드 창 펼치기',
              close: '닫기',
              zipping: 'zip으로 묶는 중…',
              done: '완료',
              failed: '실패',
              cancelled: '취소됨',
              busy: '이미 다운로드가 진행 중입니다',
              nothing: '재생 중인 곡이 없습니다',
              drm: 'DRM 보호 스트림',
              preview: '미리듣기만 제공됨',
              noStream: '받을 수 있는 스트림 없음',
              noClientId: 'SoundCloud client_id를 찾지 못했습니다. 곡을 하나 재생한 뒤 다시 시도하세요',
              unsupported: '곡이나 플레이리스트가 아닙니다',
              empty: '받을 수 있는 곡이 없습니다',
          }
        : {
              button: 'Download',
              nowPlaying: 'Now playing track',
              thisPage: 'This page (track · playlist)',
              resolving: 'Looking it up…',
              confirm: function (name, n) {
                  return 'Download "' + name + '" (' + n + ' tracks) as a zip?';
              },
              start: 'Start',
              cancel: 'Cancel',
              reallyCancel: 'Really cancel?',
              minimize: 'Minimize',
              restore: 'Show download',
              close: 'Close',
              zipping: 'Building zip…',
              done: 'Done',
              failed: 'Failed',
              cancelled: 'Cancelled',
              busy: 'A download is already running',
              nothing: 'Nothing is playing',
              drm: 'DRM-protected stream',
              preview: 'preview only',
              noStream: 'no downloadable stream',
              noClientId: 'Could not find the SoundCloud client_id. Play a track and try again',
              unsupported: 'Not a track or playlist',
              empty: 'No downloadable tracks',
          };

    // ---- SoundCloud API ----

    var clientId = null;

    function clientIdFrom(url) {
        if (String(url).indexOf('api-v2.soundcloud.com') === -1) return null;
        var m = /[?&]client_id=([A-Za-z0-9]{16,})/.exec(url);
        return m ? m[1] : null;
    }

    // The page's own API calls carry the client_id; read it from them.
    var perfObserver = null;
    try {
        perfObserver = new PerformanceObserver(function (list) {
            list.getEntries().forEach(function (entry) {
                clientId = clientIdFrom(entry.name) || clientId;
            });
        });
        perfObserver.observe({ type: 'resource', buffered: true });
    } catch (error) {
        perfObserver = null;
    }

    async function getClientId() {
        if (clientId) return clientId;
        var entries = performance.getEntriesByType('resource');
        for (var i = entries.length - 1; i >= 0 && !clientId; i--) clientId = clientIdFrom(entries[i].name);
        if (clientId) return clientId;

        var sources = Array.from(document.scripts)
            .map(function (script) {
                return script.src;
            })
            .filter(function (src) {
                return /sndcdn\.com\/assets\/.+\.js/.test(src);
            })
            .reverse();
        for (var j = 0; j < sources.length; j++) {
            try {
                var text = await (await fetch(sources[j])).text();
                var m = /client_id\s*[:=]\s*"([A-Za-z0-9]{16,})"/.exec(text);
                if (m) {
                    clientId = m[1];
                    return clientId;
                }
            } catch (error) {}
        }
        throw new Error(T.noClientId);
    }

    function authHeaders() {
        var m = /(?:^|;\s*)oauth_token=([^;]+)/.exec(document.cookie);
        return m ? { Authorization: 'OAuth ' + decodeURIComponent(m[1]) } : {};
    }

    async function api(path, params, signal) {
        var url = new URL(path, API);
        Object.keys(params || {}).forEach(function (key) {
            url.searchParams.set(key, params[key]);
        });
        url.searchParams.set('client_id', await getClientId());
        var res = await fetch(url.toString(), { headers: authHeaders(), signal: signal });
        if (!res.ok) throw new Error('API HTTP ' + res.status);
        return res.json();
    }

    // Playlists list most tracks as bare ids; fetch the full objects in batches.
    async function hydrate(tracks, signal) {
        var missing = tracks
            .filter(function (t) {
                return !t.media || !t.title;
            })
            .map(function (t) {
                return t.id;
            });
        var byId = {};
        for (var i = 0; i < missing.length; i += 50) {
            var list = await api('/tracks', { ids: missing.slice(i, i + 50).join(',') }, signal);
            (list || []).forEach(function (t) {
                byId[t.id] = t;
            });
        }
        return tracks
            .map(function (t) {
                return t.media && t.title ? t : byId[t.id];
            })
            .filter(Boolean);
    }

    // ---- streams ----

    function candidates(track) {
        var all = (track.media || {}).transcodings || [];
        var open = all.filter(function (t) {
            var protocol = (t.format || {}).protocol;
            return (protocol === 'progressive' || protocol === 'hls') && !t.snipped;
        });
        if (!open.length) {
            var encrypted = all.some(function (t) {
                return /encrypted/.test((t.format || {}).protocol || '');
            });
            if (encrypted) throw new Error(T.drm);
            if (
                all.some(function (t) {
                    return t.snipped;
                })
            ) {
                throw new Error(T.preview);
            }
            throw new Error(T.noStream);
        }
        // Most compatible file first: a plain mp3, then mp3 segments, then AAC, then the rest.
        function score(t) {
            var mime = t.format.mime_type || '';
            if (t.format.protocol === 'progressive') return 0;
            if (/mpeg/.test(mime)) return 1;
            if (/mp4|aac/.test(mime)) return 2;
            return 3;
        }
        return open.sort(function (a, b) {
            return score(a) - score(b);
        });
    }

    function parsePlaylist(text, base) {
        var lines = text
            .split(/\r?\n/)
            .map(function (line) {
                return line.trim();
            })
            .filter(Boolean);
        var result = { variant: null, encrypted: false, urls: [] };
        for (var i = 0; i < lines.length; i++) {
            var line = lines[i];
            if (line.indexOf('#EXT-X-STREAM-INF') === 0) {
                for (var j = i + 1; j < lines.length; j++) {
                    if (lines[j][0] !== '#') {
                        result.variant = new URL(lines[j], base).href;
                        return result;
                    }
                }
            } else if (/^#EXT-X-KEY:/.test(line)) {
                if (!/METHOD=NONE/.test(line)) result.encrypted = true;
            } else if (/^#EXT-X-MAP:/.test(line)) {
                var m = /URI="([^"]+)"/.exec(line);
                if (m) result.urls.push(new URL(m[1], base).href);
            } else if (line[0] !== '#') {
                result.urls.push(new URL(line, base).href);
            }
        }
        return result;
    }

    async function fetchBuffer(url, signal) {
        var res = await fetch(url, { signal: signal });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.arrayBuffer();
    }

    async function fetchHls(url, signal, onProgress) {
        var res = await fetch(url, { signal: signal });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        var playlist = parsePlaylist(await res.text(), res.url || url);
        if (playlist.variant) return fetchHls(playlist.variant, signal, onProgress);
        if (playlist.encrypted) throw new Error(T.drm);
        if (!playlist.urls.length) throw new Error(T.noStream);

        var parts = new Array(playlist.urls.length);
        var next = 0;
        var finished = 0;
        async function worker() {
            while (next < playlist.urls.length) {
                var index = next++;
                parts[index] = await fetchBuffer(playlist.urls[index], signal);
                finished++;
                if (onProgress) onProgress(finished / playlist.urls.length);
            }
        }
        var workers = [];
        for (var i = 0; i < Math.min(SEGMENT_PARALLEL, playlist.urls.length); i++) workers.push(worker());
        await Promise.all(workers);
        return parts;
    }

    function sniffExtension(buffer, mime) {
        var b = new Uint8Array(buffer, 0, Math.min(12, buffer.byteLength));
        var head = String.fromCharCode.apply(null, b);
        if (head.indexOf('fLaC') === 0) return 'flac';
        if (head.indexOf('RIFF') === 0) return 'wav';
        if (head.indexOf('FORM') === 0) return 'aiff';
        if (head.indexOf('OggS') === 0) return /opus/.test(mime || '') ? 'opus' : 'ogg';
        if (head.indexOf('ftyp') === 4 || head.indexOf('styp') === 4) return 'm4a';
        if (head.indexOf('ID3') === 0 || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'mp3';
        if (/mp4|aac/.test(mime || '')) return 'm4a';
        if (/ogg|opus/.test(mime || '')) return 'opus';
        return 'mp3';
    }

    // When the uploader enabled downloads, take the original file.
    async function tryOriginal(track, signal) {
        if (!track.downloadable || track.has_downloads_left === false) return null;
        try {
            var data = await api('/tracks/' + track.id + '/download', {}, signal);
            if (!data || !data.redirectUri) return null;
            var buffer = await fetchBuffer(data.redirectUri, signal);
            return { parts: [buffer], ext: sniffExtension(buffer, '') };
        } catch (error) {
            if (signal.aborted) throw error;
            return null;
        }
    }

    async function grabTrack(track, signal, onProgress) {
        var original = await tryOriginal(track, signal);
        if (original) return original;

        var options = candidates(track);
        var lastError = null;
        for (var i = 0; i < options.length; i++) {
            var transcoding = options[i];
            try {
                var params = track.track_authorization ? { track_authorization: track.track_authorization } : {};
                var data = await api(transcoding.url, params, signal);
                if (!data || !data.url) throw new Error(T.noStream);
                var parts =
                    transcoding.format.protocol === 'progressive'
                        ? [await fetchBuffer(data.url, signal)]
                        : await fetchHls(data.url, signal, onProgress);
                return { parts: parts, ext: sniffExtension(parts[0], transcoding.format.mime_type) };
            } catch (error) {
                if (signal.aborted) throw error;
                lastError = error;
            }
        }
        throw lastError || new Error(T.noStream);
    }

    // ---- files ----

    function safeName(name) {
        var cleaned = String(name || '')
            .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
            .replace(/\s+/g, ' ')
            .trim()
            .replace(/\.+$/, '');
        return cleaned.slice(0, 150) || 'soundcloud';
    }

    function trackName(track) {
        var title = track.title || 'track ' + track.id;
        var artist = (track.publisher_metadata || {}).artist || (track.user || {}).username || '';
        // Uploaders often already put "Artist - Title" in the title.
        return safeName(!artist || title.indexOf(' - ') !== -1 ? title : artist + ' - ' + title);
    }

    function saveBlob(blob, name) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () {
            URL.revokeObjectURL(url);
        }, 120000);
    }

    var crcTable = null;
    function crc32(crc, bytes) {
        if (!crcTable) {
            crcTable = new Uint32Array(256);
            for (var n = 0; n < 256; n++) {
                var c = n;
                for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
                crcTable[n] = c >>> 0;
            }
        }
        for (var i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
        return crc;
    }

    // Minimal zip writer: stored (no compression, audio does not compress), UTF-8 names.
    function makeZip(files) {
        var encoder = new TextEncoder();
        var now = new Date();
        var dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
        var dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
        var chunks = [];
        var central = [];
        var offset = 0;
        var centralSize = 0;

        files.forEach(function (file) {
            var name = encoder.encode(file.name);
            var size = 0;
            var crc = 0xffffffff;
            file.parts.forEach(function (part) {
                var bytes = new Uint8Array(part);
                size += bytes.length;
                crc = crc32(crc, bytes);
            });
            crc = (crc ^ 0xffffffff) >>> 0;

            var local = new DataView(new ArrayBuffer(30));
            local.setUint32(0, 0x04034b50, true);
            local.setUint16(4, 20, true);
            local.setUint16(6, 0x0800, true);
            local.setUint16(8, 0, true);
            local.setUint16(10, dosTime, true);
            local.setUint16(12, dosDate, true);
            local.setUint32(14, crc, true);
            local.setUint32(18, size, true);
            local.setUint32(22, size, true);
            local.setUint16(26, name.length, true);
            local.setUint16(28, 0, true);
            chunks.push(local.buffer, name);
            file.parts.forEach(function (part) {
                chunks.push(part);
            });

            var entry = new DataView(new ArrayBuffer(46));
            entry.setUint32(0, 0x02014b50, true);
            entry.setUint16(4, 20, true);
            entry.setUint16(6, 20, true);
            entry.setUint16(8, 0x0800, true);
            entry.setUint16(10, 0, true);
            entry.setUint16(12, dosTime, true);
            entry.setUint16(14, dosDate, true);
            entry.setUint32(16, crc, true);
            entry.setUint32(20, size, true);
            entry.setUint32(24, size, true);
            entry.setUint16(28, name.length, true);
            entry.setUint32(42, offset, true);
            central.push(entry.buffer, name);

            offset += 30 + name.length + size;
            centralSize += 46 + name.length;
        });

        var end = new DataView(new ArrayBuffer(22));
        end.setUint32(0, 0x06054b50, true);
        end.setUint16(8, files.length, true);
        end.setUint16(10, files.length, true);
        end.setUint32(12, centralSize, true);
        end.setUint32(16, offset, true);
        return new Blob(chunks.concat(central, [end.buffer]), { type: 'application/zip' });
    }

    // ---- progress box ----

    var toastHost = null;
    var toast = null;
    var pendingConfirm = null;
    var controller = null;
    var busy = false;
    var minimized = false;
    var cancelArmed = 0;

    function ensureToast() {
        if (toastHost) return;
        toastHost = document.createElement('div');
        toastHost.style.cssText = 'all:initial;position:fixed;right:16px;bottom:64px;z-index:2147483500;display:none;';
        var root = toastHost.attachShadow({ mode: 'open' });
        root.innerHTML =
            '<style>' +
            kit.css +
            '.panel{width:320px}.bar{height:4px;border-radius:2px;background:rgba(128,128,128,.3);overflow:hidden;margin:8px 0}' +
            '.bar i{display:block;height:100%;width:0;background:#f50}' +
            '.fails{white-space:pre-wrap;max-height:120px;overflow:auto;margin-top:6px}' +
            '.min{padding:0 8px;line-height:20px}' +
            '.pill{display:none;border-radius:16px;padding:6px 12px;background:#f50;border-color:#f50;color:#fff;' +
            'font:600 12px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.3)}' +
            '.pill:hover{background:#f50}' +
            '</style><button class="pill"></button>' +
            '<div class="panel"><div class="row"><b class="grow cut title"></b><button class="min">–</button></div>' +
            '<div class="msg"></div><div class="bar"><i></i></div><div class="fails muted"></div>' +
            '<div class="row"><span class="grow"></span><button class="go on"></button><button class="stop"></button></div></div>';
        document.body.appendChild(toastHost);
        toast = {
            box: root.querySelector('.panel'),
            title: root.querySelector('.title'),
            msg: root.querySelector('.msg'),
            fill: root.querySelector('.bar i'),
            fails: root.querySelector('.fails'),
            go: root.querySelector('.go'),
            stop: root.querySelector('.stop'),
            min: root.querySelector('.min'),
            pill: root.querySelector('.pill'),
        };
        toast.min.title = T.minimize;
        toast.min.setAttribute('aria-label', T.minimize);
        toast.pill.title = T.restore;
        toast.min.addEventListener('click', function () {
            setMinimized(true);
        });
        toast.pill.addEventListener('click', function () {
            setMinimized(false);
        });
        toast.go.textContent = T.start;
        toast.go.addEventListener('click', function () {
            if (pendingConfirm) pendingConfirm(true);
        });
        toast.stop.addEventListener('click', function () {
            if (pendingConfirm) pendingConfirm(false);
            else if (busy && controller) confirmCancel();
            else toastHost.style.display = 'none';
        });
    }

    // Cancelling a running download takes two clicks, so a stray click cannot throw away the progress.
    function confirmCancel() {
        if (cancelArmed) {
            disarmCancel();
            controller.abort();
            return;
        }
        toast.stop.textContent = T.reallyCancel;
        toast.stop.classList.add('on');
        cancelArmed = setTimeout(disarmCancel, 3000);
    }

    function disarmCancel() {
        clearTimeout(cancelArmed);
        cancelArmed = 0;
        if (!toast) return;
        toast.stop.classList.remove('on');
        toast.stop.textContent = busy ? T.cancel : T.close;
    }

    function setMinimized(value) {
        minimized = value;
        if (!toast) return;
        toast.box.style.display = minimized ? 'none' : '';
        toast.pill.style.display = minimized ? 'block' : 'none';
    }

    function show(title, message, fraction) {
        ensureToast();
        toast.box.classList.toggle('dark', kit.isDark());
        toastHost.style.display = 'block';
        if (title != null) toast.title.textContent = title;
        toast.msg.textContent = message || '';
        toast.fill.style.width = Math.round(Math.max(0, Math.min(1, fraction || 0)) * 100) + '%';
        toast.go.style.display = 'none';
        if (!cancelArmed) toast.stop.textContent = busy ? T.cancel : T.close;
        toast.pill.textContent = '⬇ ' + toast.fill.style.width;
        // Only a running download stays tucked away; questions and results always open up.
        if (!busy) {
            disarmCancel();
            setMinimized(false);
        }
    }

    function ask(title, message) {
        show(title, message, 0);
        disarmCancel();
        setMinimized(false);
        toast.go.style.display = '';
        toast.stop.textContent = T.cancel;
        return new Promise(function (resolve) {
            pendingConfirm = function (answer) {
                pendingConfirm = null;
                resolve(answer);
            };
        });
    }

    // ---- download flow ----

    async function downloadOne(track, signal) {
        var name = trackName(track);
        show(name, T.button + '…', 0);
        var result = await grabTrack(track, signal, function (fraction) {
            show(null, T.button + '…', fraction);
        });
        saveBlob(new Blob(result.parts), name + '.' + result.ext);
    }

    async function downloadList(list, signal) {
        var listName = list.title || 'playlist';
        var tracks = await hydrate(list.tracks, signal);
        if (!tracks.length) throw new Error(T.empty);
        if (!(await ask(listName, T.confirm(listName, tracks.length)))) throw new Error(T.cancelled);

        var width = String(tracks.length).length;
        var files = [];
        var bytes = 0;
        var part = 1;
        var saved = 0;
        var fails = [];

        function flush(isLast) {
            if (!files.length) return;
            if (isLast && fails.length) {
                files.push({ name: '_failed.txt', parts: [new TextEncoder().encode(fails.join('\n')).buffer] });
            }
            var suffix = part > 1 || !isLast ? ' (part ' + part + ')' : '';
            saveBlob(makeZip(files), safeName(listName + suffix) + '.zip');
            files = [];
            bytes = 0;
            part++;
        }

        for (var i = 0; i < tracks.length; i++) {
            if (signal.aborted) break;
            var track = tracks[i];
            var name = trackName(track);
            var label = i + 1 + '/' + tracks.length + ' · ' + name;
            show(null, label, i / tracks.length);
            try {
                var result = await grabTrack(track, signal, function (fraction) {
                    show(null, label, (i + fraction) / tracks.length);
                });
                var size = result.parts.reduce(function (sum, p) {
                    return sum + p.byteLength;
                }, 0);
                if (bytes && bytes + size > PART_LIMIT) flush(false);
                var number = String(i + 1).padStart(width, '0');
                files.push({ name: number + ' - ' + name + '.' + result.ext, parts: result.parts });
                bytes += size;
                saved++;
            } catch (error) {
                if (signal.aborted) break;
                fails.push(name + ' — ' + (error && error.message ? error.message : error));
                toast.fails.textContent = T.failed + ' ' + fails.length + '\n' + fails.join('\n');
            }
        }

        if (saved) {
            show(null, T.zipping, 1);
            flush(true);
        }
        if (signal.aborted) throw new Error(T.cancelled);
        if (!saved) throw new Error(T.empty);
        return saved + '/' + tracks.length;
    }

    async function run(url) {
        if (busy) {
            show(null, T.busy, 0);
            return;
        }
        busy = true;
        controller = new AbortController();
        ensureToast();
        toast.fails.textContent = '';
        show(T.button, T.resolving, 0);
        try {
            var target = String(url || '').split(/[?#]/)[0];
            var item = await api('/resolve', { url: target }, controller.signal);
            var summary = '';
            if (item && item.kind === 'track') await downloadOne(item, controller.signal);
            else if (item && Array.isArray(item.tracks)) summary = await downloadList(item, controller.signal);
            else throw new Error(T.unsupported);
            busy = false;
            show(null, T.done + (summary ? ' ' + summary : ''), 1);
        } catch (error) {
            busy = false;
            var aborted = controller.signal.aborted;
            show(null, aborted ? T.cancelled : T.failed + ': ' + (error && error.message ? error.message : error), 0);
        } finally {
            busy = false;
            pendingConfirm = null;
        }
    }

    // ---- buttons ----

    function urlFor(button) {
        var item = button.closest(
            '.soundList__item, .searchList__item, .trackList__item, .soundBadgeList__item, .trackItem, .soundBadge',
        );
        if (item) {
            var link = item.querySelector('a.soundTitle__title, a.trackItem__trackTitle, a.soundTitle__titleLink');
            if (link && link.href) return link.href;
        }
        return location.href;
    }

    var scanTimer = 0;
    function scan() {
        scanTimer = 0;
        document.querySelectorAll('.soundActions').forEach(function (group) {
            if (group.querySelector('.scrpc-dl-btn')) return;
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'sc-button sc-button-small sc-button-secondary scrpc-dl-btn';
            b.textContent = '⬇';
            b.title = T.button;
            b.setAttribute('aria-label', T.button);
            b.addEventListener('click', function (event) {
                event.preventDefault();
                event.stopPropagation();
                run(urlFor(b));
            });
            (group.querySelector('.sc-button-group') || group).appendChild(b);
        });
    }
    var observer = new MutationObserver(function () {
        if (!scanTimer) scanTimer = setTimeout(scan, 400);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    scan();

    var menu = null;
    var dockButton = kit.button('⬇', T.button, function () {
        menu.toggle();
    });
    menu = kit.panel(
        dockButton,
        '.panel{width:230px}button{display:block;width:100%;text-align:left;margin:4px 0}',
        '<h3>' +
            kit.esc(T.button) +
            '</h3><button class="playing">' +
            kit.esc(T.nowPlaying) +
            '</button><button class="page">' +
            kit.esc(T.thisPage) +
            '</button>',
    );
    menu.root.querySelector('.playing').addEventListener('click', function () {
        menu.close();
        var link = document.querySelector('.playbackSoundBadge__titleLink');
        if (link && link.href) run(link.href);
        else show(T.button, T.nothing, 0);
    });
    menu.root.querySelector('.page').addEventListener('click', function () {
        menu.close();
        run(location.href);
    });
    var mountTimer = kit.keepMounted(dockButton);

    window.__scrpc_cleanup_downloader = function () {
        if (controller) controller.abort();
        clearTimeout(cancelArmed);
        observer.disconnect();
        clearTimeout(scanTimer);
        clearInterval(mountTimer);
        if (perfObserver) perfObserver.disconnect();
        document.querySelectorAll('.scrpc-dl-btn').forEach(function (b) {
            b.remove();
        });
        menu.destroy();
        kit.removeButton(dockButton);
        if (toastHost) toastHost.remove();
        delete window.__scrpcDownloaderLoaded;
        delete window.__scrpc_cleanup_downloader;
    };
}

module.exports = {
    onEnable() {
        console.log('Downloader enabled');
    },

    onDisable() {
        console.log('Downloader disabled');
    },

    contentScript() {
        return '(' + page.toString() + ')();';
    },
};
