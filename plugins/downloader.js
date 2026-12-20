/**
 * @name Downloader
 * @author soundcloud-rpc
 * @version 1.0.2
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
    // A rate-limited (429) or failing (5xx, network) request is retried this many times with growing waits.
    var MAX_RETRIES = 6;
    var MAX_PACE_MS = 4000;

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
              confirmFolder: function (name, n, folder) {
                  return '"' + name + '" ' + n + '곡을 "' + folder + '" 폴더에 저장할까요? 이미 있는 곡은 건너뜁니다.';
              },
              chooseFolder: '저장 폴더 지정…',
              clearFolder: '폴더 지정 해제',
              folderNone: '저장 폴더 없음 · 매번 저장 창이 뜹니다',
              folderSet: function (name) {
                  return '저장 폴더: ' + name;
              },
              folderDenied:
                  '폴더를 쓸 수 없습니다. 홈·다운로드·문서 폴더 자체는 지정할 수 없으니 그 안에 하위 폴더를 만들어 고르세요',
              folderLost: '저장 폴더에 접근할 수 없어 저장 창으로 대신합니다',
              skippedExisting: '이미 있음',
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
              queued: function (n) {
                  return '대기 중 ' + n + '개 · 지금 것이 끝나면 이어서 받습니다';
              },
              throttled: function (seconds) {
                  return '요청 제한에 걸려 ' + seconds + '초 뒤 다시 시도합니다…';
              },
              retrying: '실패한 곡 다시 시도',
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
              confirmFolder: function (name, n, folder) {
                  return (
                      'Save "' + name + '" (' + n + ' tracks) into "' + folder + '"? Tracks already there are skipped.'
                  );
              },
              chooseFolder: 'Choose save folder…',
              clearFolder: 'Forget save folder',
              folderNone: 'No save folder · a save dialog opens each time',
              folderSet: function (name) {
                  return 'Save folder: ' + name;
              },
              folderDenied:
                  'That folder cannot be used. Home, Downloads and Documents themselves are not allowed; pick a subfolder',
              folderLost: 'The save folder is not accessible; using the save dialog instead',
              skippedExisting: 'already there',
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
              queued: function (n) {
                  return n + ' queued · starts when the current one finishes';
              },
              throttled: function (seconds) {
                  return 'Rate limited, retrying in ' + seconds + 's…';
              },
              retrying: 'Retrying failed tracks',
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

    // ---- retries ----

    // Delay added before each playlist track. It grows whenever SoundCloud answers 429.
    var pace = 0;
    var onThrottle = null;

    function sleep(ms, signal) {
        return new Promise(function (resolve, reject) {
            if (signal && signal.aborted) {
                reject(new Error(T.cancelled));
                return;
            }
            function onAbort() {
                clearTimeout(timer);
                reject(new Error(T.cancelled));
            }
            var timer = setTimeout(function () {
                if (signal) signal.removeEventListener('abort', onAbort);
                resolve();
            }, ms);
            if (signal) signal.addEventListener('abort', onAbort, { once: true });
        });
    }

    async function fetchRetry(url, options, signal) {
        for (var attempt = 0; ; attempt++) {
            var res = null;
            var failure = null;
            try {
                res = await fetch(url, Object.assign({}, options, { signal: signal }));
            } catch (error) {
                if (signal && signal.aborted) throw error;
                failure = error;
            }
            var retryable = !res || res.status === 429 || res.status >= 500;
            if (!retryable) return res;
            if (attempt >= MAX_RETRIES) {
                if (res) return res;
                throw failure;
            }
            if (res && res.status === 429) pace = Math.min(MAX_PACE_MS, Math.max(500, pace * 2));
            var asked = res ? Number(res.headers.get('retry-after')) : 0;
            var wait = asked > 0 ? Math.min(asked * 1000, 60000) : Math.min(2000 * Math.pow(2, attempt), 30000);
            wait += Math.floor(Math.random() * 500);
            if (onThrottle) onThrottle(Math.ceil(wait / 1000));
            await sleep(wait, signal);
        }
    }

    async function api(path, params, signal) {
        var url = new URL(path, API);
        Object.keys(params || {}).forEach(function (key) {
            url.searchParams.set(key, params[key]);
        });
        url.searchParams.set('client_id', await getClientId());
        var res = await fetchRetry(url.toString(), { headers: authHeaders() }, signal);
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

    // A failure that retrying cannot fix.
    function permanent(message) {
        var error = new Error(message);
        error.permanent = true;
        return error;
    }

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
            if (encrypted) throw permanent(T.drm);
            if (
                all.some(function (t) {
                    return t.snipped;
                })
            ) {
                throw permanent(T.preview);
            }
            throw permanent(T.noStream);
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
        var res = await fetchRetry(url, {}, signal);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.arrayBuffer();
    }

    async function fetchHls(url, signal, onProgress) {
        var res = await fetchRetry(url, {}, signal);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        var playlist = parsePlaylist(await res.text(), res.url || url);
        if (playlist.variant) return fetchHls(playlist.variant, signal, onProgress);
        if (playlist.encrypted) throw permanent(T.drm);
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

    // ---- tags and cover art ----

    function bytesOf(text) {
        return new TextEncoder().encode(String(text));
    }

    function joinBytes(list) {
        var total = 0;
        list.forEach(function (item) {
            total += item.length;
        });
        var out = new Uint8Array(total);
        var at = 0;
        list.forEach(function (item) {
            out.set(item, at);
            at += item.length;
        });
        return out;
    }

    function u32(value) {
        return new Uint8Array([(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]);
    }

    function imageMime(bytes) {
        return bytes[0] === 0x89 && bytes[1] === 0x50 ? 'image/png' : 'image/jpeg';
    }

    // "Artist - Title" is how most uploads are named; the account name is only a fallback.
    function describe(track, list, position) {
        var raw = String(track.title || 'track ' + track.id).trim();
        var published = (track.publisher_metadata || {}).artist;
        var artist = published || '';
        var title = raw;
        var cut = raw.indexOf(' - ');
        if (cut > 0 && cut < raw.length - 3) {
            if (!artist) artist = raw.slice(0, cut).trim();
            title = raw.slice(cut + 3).trim();
        }
        if (!artist) artist = (track.user || {}).username || '';

        var isAlbum = Boolean(list && (list.is_album || /album|ep|single|compilation/.test(list.set_type || '')));
        var date = track.release_date || track.display_date || track.created_at || '';
        return {
            title: title,
            artist: artist,
            album: isAlbum ? list.title || '' : (track.publisher_metadata || {}).album_title || '',
            genre: track.genre || '',
            year: /^\d{4}/.test(date) ? date.slice(0, 4) : '',
            track: isAlbum ? position : 0,
            total: isAlbum ? list.tracks.length : 0,
            artUrl: track.artwork_url || (list && list.artwork_url) || (track.user || {}).avatar_url || '',
            art: null,
        };
    }

    var artCache = {};
    async function fetchArt(url, signal) {
        if (!url) return null;
        var big = url.replace(/-(large|t\d+x\d+|badge|small|tiny|crop|original)\./, '-t500x500.');
        if (!(big in artCache)) {
            artCache[big] = fetchBuffer(big, signal)
                .then(function (buffer) {
                    return new Uint8Array(buffer);
                })
                .catch(function () {
                    return null;
                });
        }
        return artCache[big];
    }

    // ID3v2.3 header for mp3.
    function id3Tag(meta) {
        function frame(id, body) {
            return joinBytes([bytesOf(id), u32(body.length), new Uint8Array(2), body]);
        }
        function text(id, value) {
            if (!value) return new Uint8Array(0);
            var s = String(value);
            var body = new Uint8Array(3 + s.length * 2);
            body.set([1, 0xff, 0xfe]);
            for (var i = 0; i < s.length; i++) {
                var code = s.charCodeAt(i);
                body[3 + i * 2] = code & 255;
                body[4 + i * 2] = code >> 8;
            }
            return frame(id, body);
        }
        var frames = [
            text('TIT2', meta.title),
            text('TPE1', meta.artist),
            text('TALB', meta.album),
            text('TCON', meta.genre),
            text('TYER', meta.year),
            text('TRCK', meta.track ? meta.track + (meta.total ? '/' + meta.total : '') : ''),
        ];
        if (meta.art) {
            frames.push(
                frame(
                    'APIC',
                    joinBytes([new Uint8Array([0]), bytesOf(imageMime(meta.art)), new Uint8Array([0, 3, 0]), meta.art]),
                ),
            );
        }
        var body = joinBytes(frames);
        var size = body.length;
        var header = new Uint8Array([
            0x49,
            0x44,
            0x33,
            3,
            0,
            0,
            (size >> 21) & 127,
            (size >> 14) & 127,
            (size >> 7) & 127,
            size & 127,
        ]);
        return joinBytes([header, body]);
    }

    function tagMp3(parts, meta) {
        var first = new Uint8Array(parts[0]);
        // Drop a tag the stream already starts with, so there is exactly one.
        if (first.length > 10 && first[0] === 0x49 && first[1] === 0x44 && first[2] === 0x33) {
            var skip =
                10 + ((first[6] & 127) << 21) + ((first[7] & 127) << 14) + ((first[8] & 127) << 7) + (first[9] & 127);
            if (skip < first.length) first = first.subarray(skip);
        }
        return [id3Tag(meta), first].concat(parts.slice(1));
    }

    function mp4Box(type, payloads) {
        var name = new Uint8Array(4);
        for (var i = 0; i < 4; i++) name[i] = type.charCodeAt(i) & 255;
        var body = joinBytes(payloads);
        return joinBytes([u32(body.length + 8), name, body]);
    }

    function mp4Boxes(data, start, end) {
        var view = new DataView(data.buffer, data.byteOffset, data.byteLength);
        var list = [];
        while (start + 8 <= end) {
            var size = view.getUint32(start);
            var header = 8;
            if (size === 1) {
                size = view.getUint32(start + 8) * 4294967296 + view.getUint32(start + 12);
                header = 16;
            } else if (size === 0) {
                size = end - start;
            }
            if (size < header || start + size > end) break;
            list.push({
                type: String.fromCharCode(data[start + 4], data[start + 5], data[start + 6], data[start + 7]),
                start: start,
                body: start + header,
                end: start + size,
            });
            start += size;
        }
        return list;
    }

    function mp4Tags(meta) {
        function item(type, kind, payload) {
            return mp4Box(type, [mp4Box('data', [u32(kind), u32(0), payload])]);
        }
        var items = [];
        if (meta.title) items.push(item('©nam', 1, bytesOf(meta.title)));
        if (meta.artist) items.push(item('©ART', 1, bytesOf(meta.artist)));
        if (meta.album) items.push(item('©alb', 1, bytesOf(meta.album)));
        if (meta.genre) items.push(item('©gen', 1, bytesOf(meta.genre)));
        if (meta.year) items.push(item('©day', 1, bytesOf(meta.year)));
        if (meta.track) {
            items.push(
                item(
                    'trkn',
                    0,
                    new Uint8Array([0, 0, meta.track >> 8, meta.track & 255, meta.total >> 8, meta.total & 255, 0, 0]),
                ),
            );
        }
        if (meta.art) items.push(item('covr', imageMime(meta.art) === 'image/png' ? 14 : 13, meta.art));
        var handler = mp4Box('hdlr', [u32(0), u32(0), bytesOf('mdir'), bytesOf('appl'), new Uint8Array(9)]);
        return mp4Box('udta', [mp4Box('meta', [u32(0), handler, mp4Box('ilst', items)])]);
    }

    // SoundCloud's AAC arrives as fragmented MP4, which many players and every tagger
    // handle badly. Rebuild it as a plain M4A (one sample table, audio in one mdat) and
    // add the tags. Returns null for anything that is not a single-track AAC stream.
    function remuxM4a(parts, meta) {
        var data = joinBytes(
            parts.map(function (part) {
                return new Uint8Array(part);
            }),
        );
        var view = new DataView(data.buffer);
        function child(parent, type) {
            return mp4Boxes(data, parent.body, parent.end).filter(function (box) {
                return box.type === type;
            })[0];
        }
        function copy(box) {
            return data.slice(box.start, box.end);
        }
        // Patch the duration field of a copied mvhd/tkhd/mdhd, whose layout depends on the version.
        function withDuration(box, value, skipFields) {
            var out = copy(box);
            var patch = new DataView(out.buffer);
            var header = box.body - box.start;
            if (out[header] === 1) {
                var at64 = header + 4 + 16 + skipFields * 4;
                patch.setUint32(at64, Math.floor(value / 4294967296));
                patch.setUint32(at64 + 4, value >>> 0);
            } else {
                patch.setUint32(header + 4 + 8 + skipFields * 4, value >>> 0);
            }
            return out;
        }

        var top = mp4Boxes(data, 0, data.length);
        var moov = top.filter(function (box) {
            return box.type === 'moov';
        })[0];
        if (!moov) return null;
        var traks = mp4Boxes(data, moov.body, moov.end).filter(function (box) {
            return box.type === 'trak';
        });
        if (traks.length !== 1) return null;
        var trak = traks[0];
        var mvhd = child(moov, 'mvhd');
        var tkhd = child(trak, 'tkhd');
        var mdia = child(trak, 'mdia');
        var mdhd = mdia && child(mdia, 'mdhd');
        var hdlr = mdia && child(mdia, 'hdlr');
        var minf = mdia && child(mdia, 'minf');
        var stbl = minf && child(minf, 'stbl');
        var stsd = stbl && child(stbl, 'stsd');
        if (!mvhd || !tkhd || !mdhd || !hdlr || !stsd) return null;
        if (String.fromCharCode.apply(null, data.subarray(stsd.body + 12, stsd.body + 16)) !== 'mp4a') return null;

        var mediaScale = view.getUint32(mdhd.body + (data[mdhd.body] === 1 ? 20 : 12));
        var movieScale = view.getUint32(mvhd.body + (data[mvhd.body] === 1 ? 20 : 12));
        var mvex = child(moov, 'mvex');
        var trex = mvex && child(mvex, 'trex');
        var trexDuration = trex ? view.getUint32(trex.body + 12) : 0;
        var trexSize = trex ? view.getUint32(trex.body + 16) : 0;

        var sizes = [];
        var durations = [];
        var chunks = [];
        for (var t = 0; t < top.length; t++) {
            if (top[t].type !== 'moof') continue;
            var moof = top[t];
            var trafs = mp4Boxes(data, moof.body, moof.end).filter(function (box) {
                return box.type === 'traf';
            });
            for (var f = 0; f < trafs.length; f++) {
                var tfhd = child(trafs[f], 'tfhd');
                if (!tfhd) return null;
                var flags = view.getUint32(tfhd.body) & 0xffffff;
                var p = tfhd.body + 8;
                var base = moof.start;
                var defaultDuration = trexDuration;
                var defaultSize = trexSize;
                if (flags & 0x1) {
                    base = view.getUint32(p) * 4294967296 + view.getUint32(p + 4);
                    p += 8;
                }
                if (flags & 0x2) p += 4;
                if (flags & 0x8) {
                    defaultDuration = view.getUint32(p);
                    p += 4;
                }
                if (flags & 0x10) defaultSize = view.getUint32(p);

                var next = -1;
                var truns = mp4Boxes(data, trafs[f].body, trafs[f].end).filter(function (box) {
                    return box.type === 'trun';
                });
                for (var r = 0; r < truns.length; r++) {
                    var runFlags = view.getUint32(truns[r].body) & 0xffffff;
                    var count = view.getUint32(truns[r].body + 4);
                    var q = truns[r].body + 8;
                    var offset = next;
                    if (runFlags & 0x1) {
                        offset = base + view.getInt32(q);
                        q += 4;
                    }
                    if (offset < 0) return null;
                    if (runFlags & 0x4) q += 4;
                    var length = 0;
                    for (var s = 0; s < count; s++) {
                        var duration = defaultDuration;
                        var size = defaultSize;
                        if (runFlags & 0x100) {
                            duration = view.getUint32(q);
                            q += 4;
                        }
                        if (runFlags & 0x200) {
                            size = view.getUint32(q);
                            q += 4;
                        }
                        if (runFlags & 0x400) q += 4;
                        if (runFlags & 0x800) q += 4;
                        sizes.push(size);
                        durations.push(duration);
                        length += size;
                    }
                    if (offset + length > data.length) return null;
                    chunks.push({ offset: offset, length: length, samples: count });
                    next = offset + length;
                }
            }
        }
        if (!sizes.length) return null;

        var mediaDuration = 0;
        var stts = [];
        durations.forEach(function (duration) {
            mediaDuration += duration;
            var last = stts[stts.length - 1];
            if (last && last[1] === duration) last[0]++;
            else stts.push([1, duration]);
        });
        var stsc = [];
        chunks.forEach(function (chunk, index) {
            var last = stsc[stsc.length - 1];
            if (!last || last[1] !== chunk.samples) stsc.push([index + 1, chunk.samples]);
        });
        var movieDuration = Math.round((mediaDuration * movieScale) / mediaScale);

        function table(type, head, rows) {
            var out = new Uint8Array(4 + head.length * 4 + rows.length * 4);
            var w = new DataView(out.buffer);
            head.concat(rows).forEach(function (value, index) {
                w.setUint32(4 + index * 4, value);
            });
            return mp4Box(type, [out]);
        }
        function flat(rows) {
            return [].concat.apply([], rows);
        }
        function build(firstChunkOffset) {
            var at = firstChunkOffset;
            var offsets = chunks.map(function (chunk) {
                var here = at;
                at += chunk.length;
                return here;
            });
            var sampleTable = mp4Box('stbl', [
                copy(stsd),
                table('stts', [stts.length], flat(stts)),
                table(
                    'stsc',
                    [stsc.length],
                    flat(
                        stsc.map(function (row) {
                            return [row[0], row[1], 1];
                        }),
                    ),
                ),
                table('stsz', [0, sizes.length], sizes),
                table('stco', [offsets.length], offsets),
            ]);
            var mediaInfo = mp4Boxes(data, minf.body, minf.end)
                .filter(function (box) {
                    return box.type !== 'stbl';
                })
                .map(copy);
            var media = mp4Box('mdia', [
                withDuration(mdhd, mediaDuration, 1),
                copy(hdlr),
                mp4Box('minf', mediaInfo.concat([sampleTable])),
            ]);
            // The edit list (encoder delay) is dropped: its length was written for a fragmented file.
            var track = mp4Box('trak', [withDuration(tkhd, movieDuration, 2), media]);
            return mp4Box('moov', [withDuration(mvhd, movieDuration, 1), track, mp4Tags(meta)]);
        }

        var fileType = mp4Box('ftyp', [bytesOf('M4A '), u32(0), bytesOf('M4A mp42isom')]);
        var audioBytes = chunks.reduce(function (sum, chunk) {
            return sum + chunk.length;
        }, 0);
        var headerSize = fileType.length + build(0).length + 8;
        var out = new Uint8Array(headerSize + audioBytes);
        out.set(fileType, 0);
        out.set(build(headerSize), fileType.length);
        out.set(u32(audioBytes + 8), headerSize - 8);
        out.set(bytesOf('mdat'), headerSize - 4);
        var at = headerSize;
        chunks.forEach(function (chunk) {
            out.set(data.subarray(chunk.offset, chunk.offset + chunk.length), at);
            at += chunk.length;
        });
        return [out.buffer];
    }

    // Formats without a tagger here (wav, flac, ogg, opus) are saved as they came.
    function tagFile(result, meta) {
        try {
            if (result.ext === 'mp3') return tagMp3(result.parts, meta);
            if (result.ext === 'm4a') return remuxM4a(result.parts, meta) || result.parts;
        } catch (error) {
            console.warn('[downloader] Could not tag ' + meta.title + ':', error);
        }
        return result.parts;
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

    function fileName(meta) {
        return safeName(meta.artist ? meta.artist + ' - ' + meta.title : meta.title);
    }

    // Fetch the audio, then write title, artist and cover into it.
    async function fetchTagged(track, meta, signal, onProgress) {
        var result = await grabTrack(track, signal, onProgress);
        meta.art = await fetchArt(meta.artUrl, signal);
        return { parts: tagFile(result, meta), ext: result.ext };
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

    // ---- save folder ----

    // A folder picked once is remembered (the handle lives in IndexedDB), and files are
    // then written straight into it with no save dialog.
    var DIR_DB = 'scrpc-downloader';

    function dirStore(mode, action) {
        return new Promise(function (resolve, reject) {
            var open = indexedDB.open(DIR_DB, 1);
            open.onupgradeneeded = function () {
                open.result.createObjectStore('kv');
            };
            open.onerror = function () {
                reject(open.error);
            };
            open.onsuccess = function () {
                var db = open.result;
                var tx = db.transaction('kv', mode);
                var request = action(tx.objectStore('kv'));
                tx.oncomplete = function () {
                    db.close();
                    resolve(request ? request.result : undefined);
                };
                tx.onerror = function () {
                    db.close();
                    reject(tx.error);
                };
            };
        });
    }

    async function savedFolder() {
        try {
            return (
                (await dirStore('readonly', function (store) {
                    return store.get('dir');
                })) || null
            );
        } catch (error) {
            return null;
        }
    }

    // Must start from a click: re-granting access after an app restart needs a user gesture.
    async function openFolder() {
        var handle = await savedFolder();
        if (!handle) return null;
        try {
            var access = { mode: 'readwrite' };
            if ((await handle.queryPermission(access)) === 'granted') return handle;
            if ((await handle.requestPermission(access)) === 'granted') return handle;
        } catch (error) {
            console.warn('[downloader] Save folder permission failed:', error);
        }
        return null;
    }

    async function chooseFolder() {
        if (typeof window.showDirectoryPicker !== 'function') throw new Error(T.folderDenied);
        var handle = await window.showDirectoryPicker({ mode: 'readwrite' });
        await dirStore('readwrite', function (store) {
            store.put(handle, 'dir');
        });
        return handle;
    }

    function forgetFolder() {
        return dirStore('readwrite', function (store) {
            store.delete('dir');
        });
    }

    async function writeFile(folder, name, parts) {
        var file = await folder.getFileHandle(name, { create: true });
        var writable = await file.createWritable();
        await writable.write(new Blob(parts));
        await writable.close();
    }

    // Names (without extension) already in a folder, so a re-run only fetches what is missing.
    async function existingNames(folder) {
        var names = {};
        for await (var entry of folder.values()) {
            if (entry.kind === 'file') names[entry.name.replace(/\.[^.]+$/, '').toLowerCase()] = true;
        }
        return names;
    }

    // ---- progress box ----

    var toastHost = null;
    var toast = null;
    var pendingConfirm = null;
    var controller = null;
    var busy = false;
    var minimized = false;
    var cancelArmed = 0;
    // Downloads requested while one is running wait here and run one after another.
    var queue = [];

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
            '.fails,.log{white-space:pre-wrap;max-height:120px;overflow:auto;margin-top:6px}' +
            '.min{padding:0 8px;line-height:20px}' +
            '.pill{display:none;border-radius:16px;padding:6px 12px;background:#f50;border-color:#f50;color:#fff;' +
            'font:600 12px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.3)}' +
            '.pill:hover{background:#f50}' +
            '</style><button class="pill"></button>' +
            '<div class="panel"><div class="row"><b class="grow cut title"></b><button class="min">–</button></div>' +
            '<div class="msg"></div><div class="bar"><i></i></div><div class="queue muted"></div>' +
            '<div class="log muted"></div><div class="fails muted"></div>' +
            '<div class="row"><span class="grow"></span><button class="go on"></button><button class="stop"></button></div></div>';
        document.body.appendChild(toastHost);
        toast = {
            box: root.querySelector('.panel'),
            title: root.querySelector('.title'),
            msg: root.querySelector('.msg'),
            fill: root.querySelector('.bar i'),
            fails: root.querySelector('.fails'),
            queue: root.querySelector('.queue'),
            log: root.querySelector('.log'),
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
        toast.queue.textContent = queue.length ? T.queued(queue.length) : '';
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

    async function downloadOne(track, signal, folder) {
        var meta = describe(track, null, 0);
        var name = fileName(meta);
        show(name, T.button + '…', 0);
        var result = await fetchTagged(track, meta, signal, function (fraction) {
            show(null, T.button + '…', fraction);
        });
        if (folder) await writeFile(folder, name + '.' + result.ext, result.parts);
        else saveBlob(new Blob(result.parts), name + '.' + result.ext);
    }

    async function downloadList(list, signal, parentFolder, skipConfirm) {
        var listName = list.title || 'playlist';
        var tracks = await hydrate(list.tracks, signal);
        if (!tracks.length) throw new Error(T.empty);
        var question = parentFolder
            ? T.confirmFolder(listName, tracks.length, parentFolder.name + '/' + safeName(listName))
            : T.confirm(listName, tracks.length);
        // Something picked while another download was running was queued on purpose; do not stop to ask.
        if (!skipConfirm && !(await ask(listName, question))) throw new Error(T.cancelled);

        // With a save folder each track is written as soon as it is done, into a folder named
        // after the playlist. Without one, everything is zipped in memory and saved at the end.
        var folder = parentFolder ? await parentFolder.getDirectoryHandle(safeName(listName), { create: true }) : null;
        var existing = folder ? await existingNames(folder) : {};
        var skipped = 0;

        var usedNames = {};
        var files = [];
        var bytes = 0;
        var part = 1;
        var saved = 0;
        var fails = [];

        function flush(isLast) {
            if (!files.length) return;
            if (isLast && fails.length) {
                var report = fails
                    .map(function (fail) {
                        return fail.name + ' — ' + fail.message;
                    })
                    .join('\n');
                files.push({ name: '_failed.txt', parts: [new TextEncoder().encode(report).buffer] });
            }
            var suffix = part > 1 || !isLast ? ' (part ' + part + ')' : '';
            saveBlob(makeZip(files), safeName(listName + suffix) + '.zip');
            files = [];
            bytes = 0;
            part++;
        }

        function showFails() {
            var lines = fails.map(function (fail) {
                return fail.name + ' — ' + fail.message;
            });
            toast.fails.textContent = lines.length ? T.failed + ' ' + lines.length + '\n' + lines.join('\n') : '';
        }

        // Returns null on success, or the failure record.
        async function attempt(index, prefix) {
            var track = tracks[index];
            var meta = describe(track, list, index + 1);
            var name = fileName(meta);
            var label = prefix + (index + 1) + '/' + tracks.length + ' · ' + name;
            show(null, label, index / tracks.length);
            if (existing[name.toLowerCase()]) {
                skipped++;
                return null;
            }
            try {
                if (pace) await sleep(pace, signal);
                var result = await fetchTagged(track, meta, signal, function (fraction) {
                    show(null, label, (index + fraction) / tracks.length);
                });
                var size = result.parts.reduce(function (sum, p) {
                    return sum + p.byteLength;
                }, 0);
                if (!folder && bytes && bytes + size > PART_LIMIT) flush(false);
                // Two tracks can share a name; keep both.
                var unique = name;
                for (var copyNumber = 2; usedNames[(unique + '.' + result.ext).toLowerCase()]; copyNumber++) {
                    unique = name + ' (' + copyNumber + ')';
                }
                usedNames[(unique + '.' + result.ext).toLowerCase()] = true;
                if (folder) {
                    await writeFile(folder, unique + '.' + result.ext, result.parts);
                } else {
                    files.push({ name: unique + '.' + result.ext, parts: result.parts });
                    bytes += size;
                }
                saved++;
                return null;
            } catch (error) {
                return {
                    index: index,
                    name: name,
                    message: error && error.message ? error.message : String(error),
                    permanent: Boolean(error && error.permanent),
                };
            }
        }

        for (var i = 0; i < tracks.length && !signal.aborted; i++) {
            var fail = await attempt(i, '');
            if (fail && !signal.aborted) {
                fails.push(fail);
                showFails();
            }
        }

        // One more pass over whatever failed for a reason that can clear up (rate limits, network).
        var again = fails.filter(function (fail) {
            return !fail.permanent;
        });
        if (again.length && !signal.aborted) {
            try {
                await sleep(5000, signal);
            } catch (error) {}
            for (var j = 0; j < again.length && !signal.aborted; j++) {
                var second = await attempt(again[j].index, T.retrying + ' ');
                if (signal.aborted) break;
                if (second) again[j].message = second.message;
                else fails.splice(fails.indexOf(again[j]), 1);
                showFails();
            }
        }

        if (folder) {
            if (signal.aborted) throw new Error(T.cancelled);
            if (!saved && !skipped) throw new Error(T.empty);
            return saved + '/' + tracks.length + (skipped ? ' (' + T.skippedExisting + ' ' + skipped + ')' : '');
        }
        if (saved) {
            show(null, T.zipping, 1);
            flush(true);
        }
        if (signal.aborted) throw new Error(T.cancelled);
        if (!saved) throw new Error(T.empty);
        return saved + '/' + tracks.length;
    }

    async function run(url, fromQueue) {
        if (busy) {
            queue.push(url);
            toast.queue.textContent = T.queued(queue.length);
            return;
        }
        busy = true;
        controller = new AbortController();
        ensureToast();
        toast.fails.textContent = '';
        if (!fromQueue) toast.log.textContent = '';
        pace = 0;
        onThrottle = function (seconds) {
            if (toast) toast.msg.textContent = T.throttled(seconds);
        };
        show(T.button, T.resolving, 0);
        var label = '';
        var outcome = '';
        try {
            // First, while the click still counts as a user gesture.
            var hadFolder = Boolean(await savedFolder());
            var folder = hadFolder ? await openFolder() : null;
            if (hadFolder && !folder) toast.fails.textContent = T.folderLost;

            var target = String(url || '').split(/[?#]/)[0];
            var item = await api('/resolve', { url: target }, controller.signal);
            label = (item && item.title) || target;
            var summary = '';
            if (item && item.kind === 'track') await downloadOne(item, controller.signal, folder);
            else if (item && Array.isArray(item.tracks)) {
                summary = await downloadList(item, controller.signal, folder, fromQueue);
            } else throw new Error(T.unsupported);
            outcome = T.done + (summary ? ' ' + summary : '');
        } catch (error) {
            var aborted = controller.signal.aborted;
            // Cancelling stops everything, not just the current item.
            if (aborted) queue = [];
            outcome = aborted ? T.cancelled : T.failed + ': ' + (error && error.message ? error.message : error);
        }
        busy = false;
        pendingConfirm = null;
        var failed = outcome.indexOf(T.done) !== 0;
        var lines = [(failed ? '✕ ' : '✓ ') + (label || T.button) + ' — ' + outcome];
        if (toast.fails.textContent) lines.push(toast.fails.textContent);
        // Keep each finished item's result on screen while the queue carries on.
        if (queue.length || fromQueue) {
            toast.log.textContent = [toast.log.textContent].concat(lines).filter(Boolean).join('\n');
            toast.fails.textContent = '';
        }
        show(null, outcome, failed ? 0 : 1);
        if (queue.length) {
            var nextUrl = queue.shift();
            setTimeout(function () {
                run(nextUrl, true);
            }, 1500);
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
        refreshFolderUi();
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
            '</button><hr><div class="muted folder"></div><button class="choose">' +
            kit.esc(T.chooseFolder) +
            '</button><button class="forget">' +
            kit.esc(T.clearFolder) +
            '</button>',
    );

    async function refreshFolderUi() {
        var handle = await savedFolder();
        menu.root.querySelector('.folder').textContent = handle ? T.folderSet(handle.name) : T.folderNone;
        menu.root.querySelector('.forget').style.display = handle ? '' : 'none';
        if (menu.isOpen()) menu.place();
    }
    menu.root.querySelector('.choose').addEventListener('click', async function () {
        try {
            await chooseFolder();
        } catch (error) {
            // Closing the picker is not an error worth reporting.
            if (!error || error.name !== 'AbortError') show(T.button, T.folderDenied, 0);
        }
        refreshFolderUi();
    });
    menu.root.querySelector('.forget').addEventListener('click', async function () {
        try {
            await forgetFolder();
        } catch (error) {}
        refreshFolderUi();
    });
    refreshFolderUi();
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
